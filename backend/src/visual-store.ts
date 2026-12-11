import mongoose, { Schema } from 'mongoose';
import { queryDeadlineMs, Listing } from './listing.js';
import { leaseMs } from './embedding-store.js';
import { visionAttemptMicros, type VisualAttributes, type readVisualConfig } from './visual-analysis.js';

const dayMs = 86_400_000;
const cacheAgeMs = 30 * dayMs;
type VisualLimits = Pick<ReturnType<typeof readVisualConfig>, 'callsPerDay' | 'callsPerAccountPerDay' | 'dailyBudgetMicros'>;

const cache = new Schema({
  _id: { type: String, required: true },
  lease: String,
  leaseUntil: Date,
  attributes: { type: Schema.Types.Mixed },
  expiresAt: { type: Date, required: true },
}, { bufferCommands: false, autoIndex: false });
cache.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const VisualCache = mongoose.model('VisualCache', cache);

const budget = new Schema({
  _id: { type: String, required: true },
  used: { type: Number, default: 0 },
  reservedMicros: { type: Number, default: 0 },
  accounts: { type: Schema.Types.Mixed, default: () => ({}) },
  expiresAt: { type: Date, required: true },
}, { bufferCommands: false, autoIndex: false });
budget.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const VisualBudget = mongoose.model('VisualBudget', budget);

export async function prepareVisualIndexes() {
  await Promise.all([VisualCache.createIndexes(), VisualBudget.createIndexes(),
    Listing.collection.createIndex({ status: 1, 'visualAnalysis.nextAt': 1, _id: 1 }, {
      name: 'active_visual_analysis_queue', partialFilterExpression: { 'visualAnalysis.nextAt': { $exists: true } },
    })]);
}

const duplicateKey = (error: unknown) => error instanceof mongoose.mongo.MongoServerError && error.code === 11000;

export async function acquireVisual(key: string, runId: string, now: Date) {
  const cached = await VisualCache.findById(key).maxTimeMS(queryDeadlineMs).lean();
  if (cached?.attributes !== undefined && cached.expiresAt > now) return { attributes: cached.attributes as unknown } as const;
  try {
    await VisualCache.updateOne({ _id: key, $or: [
      { attributes: { $exists: false }, leaseUntil: { $lte: now } },
      { expiresAt: { $lte: now } },
    ] }, {
      $set: { lease: runId, leaseUntil: new Date(now.getTime() + leaseMs), expiresAt: new Date(now.getTime() + cacheAgeMs) },
      $unset: { attributes: '' },
    }, { upsert: true, maxTimeMS: queryDeadlineMs });
    return { claimed: true } as const;
  } catch (error) {
    if (!duplicateKey(error)) throw error;
    return { claimed: false } as const;
  }
}

export function saveVisual(key: string, runId: string, attributes: VisualAttributes, now: Date) {
  return VisualCache.updateOne({ _id: key, lease: runId, leaseUntil: { $gt: now } },
    { $set: { attributes, expiresAt: new Date(now.getTime() + cacheAgeMs) }, $unset: { lease: '', leaseUntil: '' } },
    { maxTimeMS: queryDeadlineMs });
}

export function releaseVisual(key: string, runId: string, now: Date) {
  return VisualCache.updateOne({ _id: key, lease: runId },
    { $set: { leaseUntil: now }, $unset: { lease: '' } }, { maxTimeMS: queryDeadlineMs });
}

export async function reserveVisualCall(owner: string, now: Date, limits: VisualLimits) {
  if (!/^[a-f0-9]{24}$/.test(owner)) throw new Error('Invalid visual budget owner.');
  if (limits.dailyBudgetMicros < visionAttemptMicros) return false;
  const _id = now.toISOString().slice(0, 10);
  try {
    await VisualBudget.updateOne({ _id }, { $setOnInsert: { expiresAt: new Date(now.getTime() + 3 * dayMs) } },
      { upsert: true, maxTimeMS: queryDeadlineMs });
  } catch (error) {
    if (!duplicateKey(error)) throw error;
  }
  const account = `accounts.${owner}`;
  const result = await VisualBudget.updateOne({
    _id, used: { $lt: limits.callsPerDay }, reservedMicros: { $lte: limits.dailyBudgetMicros - visionAttemptMicros },
    $or: [{ [account]: { $exists: false } }, { [account]: { $lt: limits.callsPerAccountPerDay } }],
  }, { $inc: { used: 1, reservedMicros: visionAttemptMicros, [account]: 1 } }, { maxTimeMS: queryDeadlineMs });
  return result.modifiedCount === 1;
}
