import { createHash, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { ListingPhotoStore } from './listing-service.js';
import { PhotoCleanup } from './photo-cleanup.js';
import { PhotoError, sanitizePhoto } from './photo-image.js';

export interface PhotoStorage {
  put(key: string, body: Buffer): Promise<void>;
  get(key: string, bytes: number): Promise<Readable>;
  remove(key: string): Promise<void>;
}

const uploadLeaseMs = 15 * 60_000;
const retryDelayMs = 60_000;

export function createPhotoService(listings: ListingPhotoStore, storage?: PhotoStorage, readiness?: {
  canRead(): boolean;
  canUpload(): boolean;
}) {
  const canUpload = () => !!storage && (readiness?.canUpload() ?? true);
  return {
    canUpload,
    reference: listings.getPhoto,
    prepare: listings.preparePhotoChange,
    remove: (id: string, owner: string) => listings.setPhoto(id, owner),
    async open(key: string, bytes: number) {
      if (!storage || readiness?.canRead() === false) throw new PhotoError('PHOTO_STORAGE_UNAVAILABLE');
      try {
        return await storage.get(key, bytes);
      } catch (error) {
        // S3 only distinguishes a missing object from AccessDenied when the caller can list the bucket.
        const missing = error instanceof Error && (error.name === 'NoSuchKey' || error.name === 'NotFound');
        throw new PhotoError(missing ? 'PHOTO_NOT_FOUND' : 'PHOTO_STORAGE_UNAVAILABLE');
      }
    },
    async upload(id: string, owner: string, input: Buffer, version: number) {
      if (!storage || !canUpload()) throw new PhotoError('PHOTO_STORAGE_UNAVAILABLE');
      const { body, ...metadata } = await sanitizePhoto(input);
      const sha256 = createHash('sha256').update(body).digest('hex');
      const key = randomUUID() + '.webp';
      const attachUntil = new Date(Date.now() + uploadLeaseMs);
      // Persist the cleanup record before sending bytes. A committed attachment consumes this record.
      await new PhotoCleanup({ _id: key, attachUntil, retryAt: attachUntil }).save({ w: 'majority' });
      if (!canUpload()) throw new PhotoError('PHOTO_STORAGE_UNAVAILABLE');
      await storage.put(key, body).catch(() => { throw new PhotoError('PHOTO_STORAGE_UNAVAILABLE'); });
      return listings.setPhoto(id, owner, { key, ...metadata, sha256 }, version);
    },
  };
}

export type PhotoService = ReturnType<typeof createPhotoService>;

export async function collectUnusedPhotos(storage: PhotoStorage, now = new Date()) {
  let retrying = 0;
  for (let count = 0; count < 10; count++) {
    const job = await PhotoCleanup.findOneAndUpdate({ retryAt: { $lte: now } }, {
      $set: { retryAt: new Date(Math.max(now.getTime(), Date.now()) + retryDelayMs) },
    }, { sort: { retryAt: 1 }, returnDocument: 'after', writeConcern: { w: 'majority' } }).lean();
    if (!job) break;
    try {
      await storage.remove(job._id);
      await PhotoCleanup.deleteOne({ _id: job._id, retryAt: job.retryAt });
    } catch {
      retrying++;
    }
  }
  return retrying;
}
