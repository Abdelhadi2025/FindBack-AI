import mongoose, { Schema } from 'mongoose';
import { queryDeadlineMs } from './listing.js';

const dayMs = 86_400_000;
const cacheAgeMs = 30 * dayMs;
export const leaseMs = 60_000;

const cacheSchema = new Schema({
  _id: { type: String, required: true },
  lease: String,
  leaseUntil: Date,
  vector: { type: [Number], default: undefined },
  expiresAt: { type: Date, required: true },
}, { autoIndex: false, bufferCommands: false });
cacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const EmbeddingCache = mongoose.model('EmbeddingCache', cacheSchema);

const budgetSchema = new Schema({
  _id: { type: String, required: true },
  used: { type: Number, default: 0 },
  accounts: { type: Schema.Types.Mixed, default: () => ({}) },
  expiresAt: { type: Date, required: true },
}, { autoIndex: false, bufferCommands: false });
budgetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const EmbeddingBudget = mongoose.model('EmbeddingBudget', budgetSchema);

function duplicateKey(error: unknown) {
  return error instanceof mongoose.mongo.MongoServerError && error.code === 11000;
}

export async function acquireEmbedding(key: string, runId: string, now: Date) {
  // The unique hash serializes provider requests for identical text across workers and listings.
  const cached = await EmbeddingCache.findById(key).maxTimeMS(queryDeadlineMs).lean();
  if (cached?.vector) return { vector: cached.vector } as const;
  try {
    await EmbeddingCache.updateOne({ _id: key, vector: { $exists: false }, leaseUntil: { $lte: now } }, {
      $set: { lease: runId, leaseUntil: new Date(now.getTime() + leaseMs), expiresAt: new Date(now.getTime() + cacheAgeMs) },
    }, { upsert: true, maxTimeMS: queryDeadlineMs });
    return { claimed: true } as const;
  } catch (error) {
    if (!duplicateKey(error)) throw error;
    return { claimed: false } as const;
  }
}

export function saveEmbedding(key: string, runId: string, vector: number[]) {
  return EmbeddingCache.updateOne({ _id: key, lease: runId }, {
    $set: { vector }, $unset: { lease: '', leaseUntil: '' },
  }, { maxTimeMS: queryDeadlineMs });
}

export async function releaseEmbedding(key: string, runId: string, now: Date) {
  await EmbeddingCache.updateOne({ _id: key, lease: runId }, {
    $set: { leaseUntil: now }, $unset: { lease: '' },
  }, { maxTimeMS: queryDeadlineMs });
}

export function nextUtcDay(now: Date) {
  return new Date((Math.floor(now.getTime() / dayMs) + 1) * dayMs);
}

export async function reserveEmbeddingCall(owner: string, now: Date, limits: { callsPerDay: number; callsPerAccountPerDay: number }) {
  // Only a stored ObjectId can become a field name. One daily document checks both caps atomically.
  if (!/^[a-f0-9]{24}$/.test(owner)) throw new Error('Invalid embedding budget owner.');
  const _id = now.toISOString().slice(0, 10);
  try {
    await EmbeddingBudget.updateOne({ _id }, { $setOnInsert: { expiresAt: new Date(now.getTime() + 3 * dayMs) } },
      { upsert: true, maxTimeMS: queryDeadlineMs });
  } catch (error) {
    if (!duplicateKey(error)) throw error;
  }
  const account = `accounts.${owner}`;
  const reserved = await EmbeddingBudget.updateOne({
    _id, used: { $lt: limits.callsPerDay },
    $or: [{ [account]: { $exists: false } }, { [account]: { $lt: limits.callsPerAccountPerDay } }],
  }, { $inc: { used: 1, [account]: 1 } }, { maxTimeMS: queryDeadlineMs });
  return reserved.modifiedCount === 1;
}
