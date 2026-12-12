import { randomUUID } from 'node:crypto';
import { campusZones } from './listing-options.js';
import { Listing, pendingTextAnalysis, queryDeadlineMs, type TextAnalysis } from './listing.js';
import { currentTextInput } from './listing-service.js';
import { EmbeddingError, embeddingIdentity, embeddingTimeoutMs, publicEmbeddingInput, validEmbedding, type Embed } from './embeddings.js';
import { acquireEmbedding, EmbeddingBudget, EmbeddingCache, leaseMs, nextUtcDay, releaseEmbedding, reserveEmbeddingCall, saveEmbedding } from './embedding-store.js';
import { detailRankingPolicy, rankMatches, type MatchInput } from './matching-score.js';
import { assessObject } from './object-taxonomy.js';
import { currentVisual, retryVisual, visualStatus } from './visual-worker.js';

const maxAttempts = 3;
const maxManualRetries = 2;
const candidateLimit = 150;
const zones = new Map<string, MatchInput['location']>(campusZones.map(zone => [zone.id, zone]));
const matchingFields = 'title type eventDate zoneId status owner textInputVersion textAnalysis';
type MatchingConfig = { textMinimum: number; overallMinimum: number; callsPerDay: number; callsPerAccountPerDay: number };

export async function prepareMatchingIndexes() {
  await Promise.all([
    EmbeddingBudget.createIndexes(), EmbeddingCache.createIndexes(),
    Listing.collection.createIndex({ status: 1, 'textAnalysis.nextAt': 1, _id: 1 }, {
      name: 'active_text_analysis_queue', partialFilterExpression: { 'textAnalysis.nextAt': { $exists: true } },
    }),
  ]);
}

export function createEmbeddingWorker(config: MatchingConfig, embed: Embed, now = () => new Date()) {
  let running = false;

  async function processOne() {
    const runId = randomUUID();
    const started = now();
    const row = await Listing.findOneAndUpdate({ status: 'ACTIVE', 'textAnalysis.nextAt': { $lte: started } }, {
      $set: { 'textAnalysis.state': 'PROCESSING', 'textAnalysis.runId': runId,
        'textAnalysis.nextAt': new Date(started.getTime() + leaseMs) },
      $inc: { 'textAnalysis.attempts': 1 },
      $unset: { 'textAnalysis.deferredReason': '' },
    }, { sort: { 'textAnalysis.nextAt': 1, _id: 1 }, returnDocument: 'after', maxTimeMS: queryDeadlineMs })
      .select(`${matchingFields} description`).lean();
    if (!row?.textAnalysis) return false;

    const version = row.textInputVersion ?? 0;
    const filter = { ...currentTextInput(row._id.toHexString(), version), 'textAnalysis.runId': runId };
    const { attempts, manualRetries } = row.textAnalysis;
    const finish = (analysis: TextAnalysis) => Listing.updateOne(filter, { $set: { textAnalysis: analysis } }, { maxTimeMS: queryDeadlineMs });
    const complete = (vector: number[]) => finish({ state: 'COMPLETED', model: embeddingIdentity, version, vector, attempts, manualRetries });
    const defer = (nextAt: Date, deferredReason?: 'QUOTA') =>
      finish({ state: 'PENDING', nextAt, deferredReason, attempts: attempts - 1, manualRetries });
    const failed = () => finish({ state: 'FAILED', attempts, manualRetries });
    const input = publicEmbeddingInput(row);
    if (!input) {
      await failed();
      return true;
    }

    const cached = await acquireEmbedding(input.key, runId, now());
    if ('vector' in cached && cached.vector !== undefined) {
      if (validEmbedding(cached.vector)) await complete(cached.vector);
      else await failed();
    } else if (!cached.claimed) {
      await defer(new Date(now().getTime() + 10_000));
    } else {
      try {
        if (attempts > maxAttempts) {
          await failed();
          return true;
        }
        const stillCurrent = (margin: number) => Listing.exists({ ...filter,
          'textAnalysis.nextAt': { $gt: new Date(now().getTime() + embeddingTimeoutMs + margin) },
        }).maxTimeMS(queryDeadlineMs);
        if (!await stillCurrent(queryDeadlineMs * 3)) return true;
        const reservedAt = now();
        if (!await reserveEmbeddingCall(row.owner.toHexString(), reservedAt, config)) {
          await defer(nextUtcDay(reservedAt), 'QUOTA');
          return true;
        }
        if (!await stillCurrent(queryDeadlineMs)) return true;
        let vector: number[];
        try {
          vector = await embed(input.text);
          if (!validEmbedding(vector)) throw new EmbeddingError(false);
        } catch (error) {
          if (error instanceof EmbeddingError && error.transient && attempts < maxAttempts) {
            const delay = attempts === 1 ? 15_000 : 60_000;
            await finish({ state: 'PENDING', nextAt: new Date(now().getTime() + delay), attempts, manualRetries });
          } else {
            await failed();
          }
          return true;
        }
        const stored = await saveEmbedding(input.key, runId, vector);
        if (stored.matchedCount) await complete(vector);
      } finally {
        await releaseEmbedding(input.key, runId, now());
      }
    }
    return true;
  }

  return {
    async runOnce() {
      if (running) return false;
      running = true;
      try { return await processOne(); }
      finally { running = false; }
    },
  };
}

export function createListingMatching(config: Pick<MatchingConfig, 'textMinimum' | 'overallMinimum'>, providerReady: () => boolean,
  visual = { enabled: false, ready: () => false }) {
  function current(row: { textAnalysis?: TextAnalysis; textInputVersion?: number }) {
    const analysis = row.textAnalysis;
    return analysis?.state === 'COMPLETED' && analysis.model === embeddingIdentity &&
      analysis.version === (row.textInputVersion ?? 0) && validEmbedding(analysis.vector) ? analysis.vector : null;
  }

  async function get(id: string, owner: string) {
    const row = await Listing.findOne({ _id: id, owner }).select(`${matchingFields} description photo.width visualInputVersion visualAnalysis`)
      .maxTimeMS(queryDeadlineMs).lean();
    if (!row) return null;
    const visualAttributes = visual.enabled ? currentVisual(row) : undefined;
    const object = assessObject(row.title, row.description, visualAttributes);
    const source = { id, title: row.title, type: row.type,
      ...(object.conflict && { objectWarning: 'TEXT_PHOTO_CONFLICT' as const }) };
    const photoAnalysis = visualStatus(visual.enabled ? row : { ...row, visualAnalysis: undefined }, visual.ready());
    const status = (state: TextAnalysis['state'] | 'CLOSED' | 'UNAVAILABLE' | 'NOT_REQUESTED', canRetry = false) =>
      ({ source, analysis: { state, canRetry }, photoAnalysis, matches: [] });
    if (row.status !== 'ACTIVE') return status('CLOSED');
    const vector = current(row);
    if (!vector) {
      if (!providerReady()) return status('UNAVAILABLE');
      if (!row.textAnalysis) return status('NOT_REQUESTED', true);
      if (row.textAnalysis.state === 'FAILED') return status('FAILED', row.textAnalysis.manualRetries < maxManualRetries);
      if (row.textAnalysis.state === 'COMPLETED') return status('NOT_REQUESTED', true);
      if (row.textAnalysis.state === 'PENDING' && row.textAnalysis.deferredReason === 'QUOTA' &&
          row.textAnalysis.nextAt && row.textAnalysis.nextAt.getTime() > Date.now()) {
        return { source, analysis: { state: 'PENDING' as const, canRetry: false,
          deferredReason: 'QUOTA' as const, nextEligibleAt: row.textAnalysis.nextAt.toISOString() }, photoAnalysis, matches: [] };
      }
      return status(row.textAnalysis.state);
    }
    const lost = row.type === 'LOST';
    const order = lost ? 1 : -1;
    const candidates = await Listing.find({
      status: 'ACTIVE', owner: { $ne: owner }, type: lost ? 'FOUND' : 'LOST',
      eventDate: lost ? { $gte: row.eventDate } : { $lte: row.eventDate },
      'textAnalysis.state': 'COMPLETED', 'textAnalysis.model': embeddingIdentity,
    }).select(`${matchingFields} description${visual.enabled ? ' photo.width visualInputVersion visualAnalysis' : ''}`)
      .sort({ eventDate: order, _id: order }).limit(candidateLimit).maxTimeMS(queryDeadlineMs).lean();

    const toInput = (listing: typeof row, vector: number[],
      attributes = visual.enabled ? currentVisual(listing) : undefined, assessment = assessObject(listing.title, listing.description, attributes)) => ({
      id: listing._id.toHexString(), owner: listing.owner.toHexString(), type: listing.type, status: listing.status,
      eventDate: listing.eventDate, location: zones.get(listing.zoneId), vector,
      visualAttributes: attributes, object: assessment,
      title: listing.title, zoneId: listing.zoneId,
    });
    const inputs = candidates.flatMap(candidate => {
      const vector = current(candidate);
      return vector ? [toInput(candidate, vector)] : [];
    });
    const matches = rankMatches(toInput(row, vector, visualAttributes, object), inputs, config, detailRankingPolicy).map(({ candidate, ...evidence }) => ({
      listing: { id: candidate.id, type: candidate.type, title: candidate.title, zoneId: candidate.zoneId,
        zoneLabel: campusZones.find(zone => zone.id === candidate.zoneId)?.label ?? null, eventDate: candidate.eventDate },
      ...evidence,
    }));
    return { source, analysis: { state: 'COMPLETED' as const, canRetry: false }, photoAnalysis, matches };
  }

  async function retry(id: string, owner: string) {
    const row = await Listing.findOne({ _id: id, owner }).select('status textInputVersion textAnalysis').maxTimeMS(queryDeadlineMs).lean();
    if (!row) return 'NOT_FOUND';
    if (row.status !== 'ACTIVE') return 'CONFLICT';
    if (!providerReady()) return 'UNAVAILABLE';
    const analysis = row.textAnalysis;
    const fresh = pendingTextAnalysis();
    const filter = { ...currentTextInput(id, row.textInputVersion ?? 0), owner };
    if (!analysis) Object.assign(filter, { textAnalysis: { $exists: false } });
    else if (analysis.state === 'FAILED' && analysis.manualRetries < maxManualRetries) {
      Object.assign(filter, { 'textAnalysis.state': 'FAILED', 'textAnalysis.manualRetries': analysis.manualRetries });
      fresh.manualRetries = analysis.manualRetries + 1;
    } else if (analysis.state === 'COMPLETED' && !current(row)) {
      Object.assign(filter, { 'textAnalysis.state': 'COMPLETED', 'textAnalysis.model': analysis.model, 'textAnalysis.version': analysis.version });
    } else return 'CONFLICT';
    const updated = await Listing.updateOne(filter, { $set: { textAnalysis: fresh } }, { maxTimeMS: queryDeadlineMs });
    return updated.modifiedCount ? 'QUEUED' : 'CONFLICT';
  }

  return { get, retry, retryPhoto: (id: string, owner: string) => retryVisual(id, owner, visual.ready()) };
}

export type ListingMatching = ReturnType<typeof createListingMatching>;
