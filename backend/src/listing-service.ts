import mongoose, { type ClientSession } from 'mongoose';
import { Listing, listingView, mongoListingReads, ownerFields, pendingTextAnalysis, pendingVisualAnalysis, queryDeadlineMs, type ListingInput, type ListingStore,
  type ListingView, type PhotoReference } from './listing.js';
import { PhotoCleanup, queuePhotoCleanup } from './photo-cleanup.js';
import { User } from './user.js';

export const minimumEventDate = '2020-01-01';
const parisCalendar = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short' });
const hourMs = 60 * 60 * 1000;

export function validEventDate(value: unknown, now = new Date()): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < minimumEventDate) return false;
  const date = new Date(value + 'T00:00:00Z');
  const [day, month, year] = parisCalendar.format(now).split('/');
  return value <= `${year}-${month}-${day}` && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const listingErrors = {
  LISTING_WRITE_LIMIT: { status: 429, message: 'Listing write limit reached.' },
  LISTING_ACTIVE_LIMIT: { status: 409, message: 'Active listing quota reached.' },
  LISTING_CLOSED: { status: 409, message: 'Closed listings cannot be edited.' },
  LISTING_TYPE_IMMUTABLE: { status: 409, message: 'Listing type cannot be changed.' },
  PHOTO_CHANGED: { status: 409, message: 'The photo changed during the upload. Refresh before trying again.' },
  SESSION_ACCOUNT_CHANGED: { status: 401, message: 'The current account no longer owns this draft.' },
} as const;

export class ListingError extends Error {
  readonly status: number;

  constructor(readonly code: keyof typeof listingErrors, readonly retryAfter?: number) {
    super(listingErrors[code].message);
    this.status = listingErrors[code].status;
  }
}

// Match this predicate in the same MongoDB write that persists a future text result.
export function currentTextInput(id: string, version: number) {
  return {
    _id: id, status: 'ACTIVE' as const,
    ...(version === 0
      ? { $or: [{ textInputVersion: 0 }, { textInputVersion: { $exists: false } }] }
      : { textInputVersion: version }),
  };
}

// Match this predicate in the same MongoDB write that persists a future visual result.
export function currentVisualInput(id: string, version: number) {
  return { _id: id, status: 'ACTIVE' as const, 'photo.key': { $exists: true },
    ...(version === 0 ? { $or: [{ visualInputVersion: 0 }, { visualInputVersion: { $exists: false } }] } :
      { visualInputVersion: version }) };
}

export interface ListingPhotoStore {
  getPhoto(id: string, owner?: string): Promise<Pick<PhotoReference, 'key' | 'bytes'> | null>;
  preparePhotoChange(id: string, owner: string): Promise<number | null>;
  setPhoto(id: string, owner: string, photo?: PhotoReference & { sha256: string }, expectedVersion?: number): Promise<ListingView | null>;
}

export function createListingService(
  { writesPerHour, activePerAccount }: { writesPerHour: number; activePerAccount: number },
  now: () => number = Date.now,
  queueVisual = false,
  cancelContacts?: (id: string, session: ClientSession, time: Date) => Promise<void>,
): ListingStore & ListingPhotoStore {
  async function writeAllowance(owner: string, session?: ClientSession) {
    const time = now();
    const account = await User.findById(owner).select('+listingWriteTimes').session(session ?? null).lean();
    if (!account) throw new ListingError('SESSION_ACCOUNT_CHANGED');
    const recent = (account.listingWriteTimes ?? []).filter(date => date.getTime() > time - hourMs);
    if (recent.length >= writesPerHour) {
      const resumes = recent[recent.length - writesPerHour].getTime() + hourMs;
      throw new ListingError('LISTING_WRITE_LIMIT', Math.max(1, Math.ceil((resumes - time) / 1000)));
    }
    return [...recent, new Date(time)];
  }

  async function reserveWrite(owner: string, session: ClientSession) {
    const listingWriteTimes = await writeAllowance(owner, session);
    // Every committed mutation writes the same account document. Concurrent transactions retry on conflicts.
    await User.updateOne({ _id: owner }, { $set: { listingWriteTimes } }, { session });
  }

  function transact<T>(operation: (session: ClientSession) => Promise<T>) {
    return mongoose.connection.transaction(operation, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  }

  function owned(id: string, owner: string, session: ClientSession) {
    return Listing.findOne({ _id: id, owner }).select(`${ownerFields} photo.key +textInputVersion`).session(session).lean();
  }

  return {
    ...mongoListingReads,
    async getPhoto(id, owner) {
      const filter = owner ? { _id: id, owner } : { _id: id, status: 'ACTIVE' as const };
      const listing = await Listing.findOne(filter).select('photo.key photo.bytes').maxTimeMS(queryDeadlineMs).lean();
      return listing?.photo ?? null;
    },
    async preparePhotoChange(id, owner) {
      const listing = await Listing.findOne({ _id: id, owner }).select('status visualInputVersion').maxTimeMS(queryDeadlineMs).lean();
      if (!listing) return null;
      if (listing.status === 'CLOSED') throw new ListingError('LISTING_CLOSED');
      await writeAllowance(owner);
      return listing.visualInputVersion ?? 0;
    },
    setPhoto(id, owner, photo, expectedVersion) {
      return transact(async session => {
        const existing = await owned(id, owner, session);
        if (!existing) return null;
        if (existing.status === 'CLOSED') throw new ListingError('LISTING_CLOSED');
        if (!photo && !existing.photo) return listingView(existing, true);
        if (photo && (existing.visualInputVersion ?? 0) !== expectedVersion) throw new ListingError('PHOTO_CHANGED');
        await reserveWrite(owner, session);
        if (photo) {
          const claimed = await PhotoCleanup.deleteOne({ _id: photo.key, attachUntil: { $gt: new Date() } }, { session });
          if (claimed.deletedCount !== 1) throw new ListingError('PHOTO_CHANGED');
        }
        const mutation = photo && queueVisual ? { $set: { photo, visualAnalysis: pendingVisualAnalysis() } } :
          photo ? { $set: { photo }, $unset: { visualAnalysis: '' } } : { $unset: { photo: '', visualAnalysis: '' } };
        const listing = await Listing.findOneAndUpdate({ _id: id, owner, status: 'ACTIVE' }, {
          ...mutation, $inc: { visualInputVersion: 1, matchInputVersion: 1 },
        }, { session, returnDocument: 'after', runValidators: true }).select(ownerFields).lean();
        if (!listing) throw new Error('Listing changed during its transaction.');
        if (existing.photo) await queuePhotoCleanup(existing.photo.key, session);
        return listingView(listing, true);
      });
    },
    create(owner, input) {
      return transact(async session => {
        await reserveWrite(owner, session);
        const active = await Listing.countDocuments({ owner, status: 'ACTIVE' }).session(session);
        if (active >= activePerAccount) throw new ListingError('LISTING_ACTIVE_LIMIT');
        const listing = await new Listing({ ...input, owner }).save({ session });
        return listingView(listing, true);
      });
    },
    update(id, owner, input) {
      return transact(async session => {
        const existing = await owned(id, owner, session);
        if (!existing) return null;
        if (existing.status === 'CLOSED') throw new ListingError('LISTING_CLOSED');
        if (existing.type !== input.type) throw new ListingError('LISTING_TYPE_IMMUTABLE');

        const editable: (keyof Omit<ListingInput, 'type'>)[] = [
          'title', 'description', 'category', 'zoneId', 'eventDate', 'privateDetails',
        ];
        const changed = editable.filter(key => (existing[key] ?? '') !== input[key]);
        if (!changed.length) return listingView(existing, true);
        const textChanged = changed.includes('title') || changed.includes('description');
        const matchChanged = changed.some(key => key !== 'privateDetails');
        const $set = { ...Object.fromEntries(changed.map(key => [key, input[key]])),
          ...(textChanged ? { textAnalysis: pendingTextAnalysis() } : {}) };
        const $inc = { ...(textChanged && { textInputVersion: 1 }), ...(matchChanged && { matchInputVersion: 1 }) };
        await reserveWrite(owner, session);
        const filter = { ...currentTextInput(id, existing.textInputVersion ?? 0), owner };
        const listing = await Listing.findOneAndUpdate(filter, { $set, $inc }, {
          session, returnDocument: 'after', runValidators: true,
        }).select(ownerFields).lean();
        if (!listing) throw new Error('Listing changed during its transaction.');
        return listingView(listing, true);
      });
    },
    close(id, owner) {
      return transact(async session => {
        const existing = await owned(id, owner, session);
        if (!existing || existing.status === 'CLOSED') return existing && listingView(existing, true);
        await reserveWrite(owner, session);
        const listing = await Listing.findOneAndUpdate({ _id: id, owner, status: 'ACTIVE' }, { $set: { status: 'CLOSED' } }, {
          session, returnDocument: 'after',
        }).select(ownerFields).lean();
        if (!listing) throw new Error('Listing changed during its transaction.');
        await cancelContacts?.(id, session, new Date(now()));
        return listingView(listing, true);
      });
    },
    remove(id, owner) {
      return transact(async session => {
        const existing = await owned(id, owner, session);
        if (!existing) return false;
        await reserveWrite(owner, session);
        const result = await Listing.deleteOne({ _id: id, owner }, { session });
        if (result.deletedCount !== 1) throw new Error('Listing changed during its transaction.');
        await cancelContacts?.(id, session, new Date(now()));
        if (existing.photo) await queuePhotoCleanup(existing.photo.key, session);
        return true;
      });
    },
  };
}
