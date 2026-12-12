import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { leaseMs, nextUtcDay } from './embedding-store.js';
import { Listing, pendingVisualAnalysis, queryDeadlineMs, type PhotoReference, type VisualAnalysis } from './listing.js';
import { currentVisualInput } from './listing-service.js';
import { claimPhotoProcessing, maxPhotoBytes } from './photo-image.js';
import type { PhotoStorage } from './photo-service.js';
import { acquireVisual, releaseVisual, reserveVisualCall, saveVisual, VisualCache } from './visual-store.js';
import { legacyVisualIdentity, maxVisionImageBytes, validatedCurrentVisual, validatedVisual, VisualError, visualIdentity, visualTimeoutMs,
  type AnalyzePhoto, type readVisualConfig, type VisualAttributes } from './visual-analysis.js';

const maxAttempts = 3;
const maxManualRetries = 2;
const visualFields = 'status photo.key photo.bytes photo.sha256 visualInputVersion visualAnalysis';

async function loadPhoto(storage: Pick<PhotoStorage, 'get'>, photo: PhotoReference) {
  if (!Number.isSafeInteger(photo.bytes) || photo.bytes < 1 || photo.bytes > maxPhotoBytes) throw new VisualError(false);
  const body = await storage.get(photo.key, photo.bytes);
  const timer = setTimeout(() => body.destroy(new VisualError(true)), 8_000);
  const bytes = Buffer.alloc(photo.bytes);
  let length = 0;
  try {
    for await (const chunk of body) {
      if (!Buffer.isBuffer(chunk) || length + chunk.length > bytes.length) throw new VisualError(false);
      chunk.copy(bytes, length);
      length += chunk.length;
    }
    if (length !== bytes.length) throw new VisualError(false);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (photo.sha256 && photo.sha256 !== hash) throw new VisualError(false);
    return { bytes, hash };
  } finally {
    clearTimeout(timer);
    body.destroy();
  }
}

async function prepareImage(bytes: Buffer) {
  try {
    const input = sharp(bytes, { limitInputPixels: 1600 * 1600, failOn: 'warning' });
    const { format, width, height, pages = 1 } = await input.metadata();
    if (format !== 'webp' || pages !== 1 || !width || !height || width > 1600 || height > 1600) throw new VisualError(false);
    const image = await input.resize(768, 768, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    if (!image.length || image.length > maxVisionImageBytes) throw new VisualError(false);
    return image;
  } catch {
    throw new VisualError(false);
  }
}

export function createVisualWorker(config: ReturnType<typeof readVisualConfig>, storage: Pick<PhotoStorage, 'get'>,
  analyze: AnalyzePhoto, now = () => new Date(), storageVerified = () => true) {
  let running = false;
  async function processOne() {
    const runId = randomUUID();
    const started = now();
    const row = await Listing.findOneAndUpdate({
      status: 'ACTIVE', 'photo.key': { $exists: true }, 'visualAnalysis.nextAt': { $lte: started },
    }, {
      $set: { 'visualAnalysis.state': 'PROCESSING', 'visualAnalysis.runId': runId,
        'visualAnalysis.nextAt': new Date(started.getTime() + leaseMs) },
      $inc: { 'visualAnalysis.attempts': 1 },
      $unset: { 'visualAnalysis.deferredReason': '' },
    }, { sort: { 'visualAnalysis.nextAt': 1, _id: 1 }, returnDocument: 'after', maxTimeMS: queryDeadlineMs })
      .select(`${visualFields} +owner`).lean();
    if (!row?.visualAnalysis || !row.photo) return false;
    const version = row.visualInputVersion ?? 0;
    const { attempts, manualRetries } = row.visualAnalysis;
    const filter = { ...currentVisualInput(row._id.toHexString(), version), 'photo.key': row.photo.key, 'visualAnalysis.runId': runId };
    const finish = (analysis: VisualAnalysis) => Listing.updateOne({ ...filter, 'visualAnalysis.nextAt': { $gt: now() } },
      { $set: { visualAnalysis: analysis } }, { maxTimeMS: queryDeadlineMs });
    const complete = (attributes: VisualAttributes) => finish({ state: 'COMPLETED', model: visualIdentity, version, attributes, attempts, manualRetries });
    const defer = (nextAt: Date, deferredReason?: 'QUOTA') => finish({ state: 'PENDING', nextAt, deferredReason, attempts: attempts - 1, manualRetries });
    const fail = () => finish({ state: 'FAILED', attempts, manualRetries });
    let loaded: Awaited<ReturnType<typeof loadPhoto>> | undefined;
    let claim: string | undefined;
    let releaseImage = row.photo.sha256 ? undefined : claimPhotoProcessing();
    try {
      if (!row.photo.sha256 && !releaseImage) {
        await defer(new Date(now().getTime() + 5_000));
        return true;
      }
      if (!row.photo.sha256) loaded = await loadPhoto(storage, row.photo);
      const key = `${visualIdentity}:${row.photo.sha256 ?? loaded?.hash}`;
      const cached = await acquireVisual(key, runId, now());
      if ('attributes' in cached && cached.attributes !== undefined) {
        const attributes = validatedCurrentVisual(cached.attributes);
        if (attributes) await complete(attributes);
        else await fail();
        return true;
      }
      if (!cached.claimed) {
        await defer(new Date(now().getTime() + 10_000));
        return true;
      }
      claim = key;
      if (attempts > maxAttempts) {
        await fail();
        return true;
      }
      releaseImage ??= claimPhotoProcessing();
      if (!releaseImage) {
        await defer(new Date(now().getTime() + 5_000));
        return true;
      }
      loaded ??= await loadPhoto(storage, row.photo);
      const image = await prepareImage(loaded.bytes);
      loaded = undefined;
      releaseImage();
      releaseImage = undefined;
      const stillCurrent = async (margin: number) => {
        const until = new Date(now().getTime() + visualTimeoutMs + margin);
        const [listing, cache] = await Promise.all([
          Listing.exists({ ...filter, 'visualAnalysis.nextAt': { $gt: until } }).maxTimeMS(queryDeadlineMs),
          VisualCache.exists({ _id: key, lease: runId, leaseUntil: { $gt: until } }).maxTimeMS(queryDeadlineMs),
        ]);
        return listing && cache;
      };
      if (!await stillCurrent(queryDeadlineMs * 3) || !storageVerified()) {
        await defer(new Date(now().getTime() + 5_000));
        return true;
      }
      const reservedAt = now();
      if (!await reserveVisualCall(row.owner.toHexString(), reservedAt, config)) {
        await defer(nextUtcDay(reservedAt), 'QUOTA');
        return true;
      }
      if (!await stillCurrent(queryDeadlineMs) || !storageVerified()) {
        await defer(new Date(now().getTime() + 5_000));
        return true;
      }
      const attributes = validatedCurrentVisual(await analyze(image));
      if (!attributes) throw new VisualError(false);
      if ((await complete(attributes)).matchedCount) await saveVisual(key, runId, attributes, now());
      return true;
    } catch (error) {
      if (error instanceof VisualError && !error.transient || attempts >= maxAttempts) await fail();
      else await finish({ state: 'PENDING', nextAt: new Date(now().getTime() + (attempts === 1 ? 15_000 : 60_000)),
        attempts, manualRetries });
      return true;
    } finally {
      releaseImage?.();
      if (claim) await releaseVisual(claim, runId, now());
    }
  }
  return { async runOnce() {
    if (running) return false;
    running = true;
    try { return await processOne(); } finally { running = false; }
  } };
}

export function currentVisual(row: { visualAnalysis?: VisualAnalysis; visualInputVersion?: number; photo?: object }) {
  const analysis = row.visualAnalysis;
  if (!row.photo || analysis?.state !== 'COMPLETED' ||
      analysis.version !== (row.visualInputVersion ?? 0)) return undefined;
  if (analysis.model === visualIdentity) return validatedCurrentVisual(analysis.attributes) ?? undefined;
  if (analysis.model === legacyVisualIdentity) {
    const attributes = validatedVisual(analysis.attributes);
    if (attributes && !attributes.observability) return attributes;
  }
}

export function visualStatus(row: { status: string; photo?: object; visualAnalysis?: VisualAnalysis; visualInputVersion?: number }, ready: boolean) {
  const status = (state: VisualAnalysis['state'] | 'CLOSED' | 'UNAVAILABLE' | 'NOT_REQUESTED' | 'NO_PHOTO', canRetry = false) =>
    ({ state, canRetry });
  if (row.status !== 'ACTIVE') return status('CLOSED');
  if (!row.photo) return status('NO_PHOTO');
  if (currentVisual(row)) {
    return { ...status('COMPLETED'), ...(ready && row.visualAnalysis?.model === legacyVisualIdentity && { canUpgrade: true as const }) };
  }
  if (!ready) return status('UNAVAILABLE');
  const analysis = row.visualAnalysis;
  if (!analysis || analysis.state === 'COMPLETED') return status('NOT_REQUESTED', true);
  if (analysis.state === 'FAILED') return status('FAILED', analysis.manualRetries < maxManualRetries);
  if (analysis.state === 'PENDING' && analysis.deferredReason === 'QUOTA' && analysis.nextAt && analysis.nextAt.getTime() > Date.now()) {
    return { ...status('PENDING'), deferredReason: 'QUOTA' as const, nextEligibleAt: analysis.nextAt.toISOString() };
  }
  return status(analysis.state);
}

export async function retryVisual(id: string, owner: string, ready: boolean) {
  const row = await Listing.findOne({ _id: id, owner }).select(visualFields).maxTimeMS(queryDeadlineMs).lean();
  if (!row) return 'NOT_FOUND';
  if (row.status !== 'ACTIVE' || !row.photo) return 'CONFLICT';
  if (!ready) return 'UNAVAILABLE';
  const filter = { ...currentVisualInput(id, row.visualInputVersion ?? 0), owner, 'photo.key': row.photo.key };
  const fresh = pendingVisualAnalysis();
  const analysis = row.visualAnalysis;
  if (!analysis) Object.assign(filter, { visualAnalysis: { $exists: false } });
  else if (analysis.state === 'FAILED' && analysis.manualRetries < maxManualRetries) {
    Object.assign(filter, { 'visualAnalysis.state': 'FAILED', 'visualAnalysis.manualRetries': analysis.manualRetries });
    fresh.manualRetries = analysis.manualRetries + 1;
  } else if (analysis.state === 'COMPLETED' && (analysis.model === legacyVisualIdentity || !currentVisual(row))) {
    Object.assign(filter, { 'visualAnalysis.state': 'COMPLETED', 'visualAnalysis.model': analysis.model, 'visualAnalysis.version': analysis.version });
  } else return 'CONFLICT';
  const updated = await Listing.updateOne(filter, { $set: { visualAnalysis: fresh } }, { maxTimeMS: queryDeadlineMs });
  return updated.modifiedCount ? 'QUEUED' : 'CONFLICT';
}
