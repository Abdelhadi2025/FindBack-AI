import mongoose, { Schema, type QueryFilter, type Types } from 'mongoose';
import {
  campusZones, listingCategories, listingStatuses, listingTypes,
  type ListingStatus, type ListingType,
} from './listing-options.js';

export interface ListingInput {
  title: string;
  description: string;
  category: string;
  type: ListingType;
  zoneId: string;
  eventDate: string;
  privateDetails: string;
}

interface ListingRecord extends ListingInput {
  owner: Types.ObjectId;
  status: ListingStatus;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<ListingRecord>({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  category: { type: String, required: true, enum: listingCategories.map(category => category.id) },
  type: { type: String, required: true, enum: listingTypes },
  zoneId: { type: String, required: true, enum: campusZones.map(zone => zone.id) },
  eventDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  privateDetails: { type: String, default: '', trim: true, maxlength: 500, select: false },
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true, select: false },
  status: { type: String, enum: listingStatuses, required: true, default: 'ACTIVE' },
}, { timestamps: true, autoIndex: false, bufferCommands: false });

schema.index({ status: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, type: 1, createdAt: -1, _id: -1 });
schema.index({ owner: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, title: 'text', description: 'text' }, {
  default_language: 'french', weights: { title: 3, description: 1 },
});

export const Listing = mongoose.model('Listing', schema);

export interface ListingView extends Omit<ListingInput, 'privateDetails'> {
  id: string;
  status: ListingStatus;
  createdAt: Date;
  updatedAt: Date;
  privateDetails?: string;
}

export interface ListingPageQuery { page: number; limit: number; type?: ListingType; q?: string }
type ListingPage = { items: ListingView[]; total: number };

export interface ListingStore {
  list(query: ListingPageQuery, owner?: string): Promise<ListingPage>;
  get(id: string, owner?: string): Promise<ListingView | null>;
  create(owner: string, input: ListingInput): Promise<ListingView>;
  update(id: string, owner: string, input: ListingInput): Promise<ListingView | null>;
  close(id: string, owner: string): Promise<ListingView | null>;
  remove(id: string, owner: string): Promise<boolean>;
}

const publicFields = 'title description category type zoneId eventDate status createdAt updatedAt';
const ownerFields = publicFields + ' privateDetails';
const queryDeadlineMs = 2_000;

function view(row: Omit<ListingRecord, 'owner' | 'privateDetails'> & {
  _id: Types.ObjectId;
  privateDetails?: string;
}, own = false): ListingView {
  const { _id, title, description, category, type, zoneId, eventDate, status, createdAt, updatedAt } = row;
  return {
    id: _id.toHexString(), title, description, category, type, zoneId, eventDate, status, createdAt, updatedAt,
    ...(own ? { privateDetails: row.privateDetails ?? '' } : {}),
  };
}

export const mongoListings: ListingStore = {
  async list({ page, limit, type, q }, owner) {
    const filter: QueryFilter<ListingRecord> = owner ? { owner } : { status: 'ACTIVE' };
    if (type) filter.type = type;
    if (!owner && q) filter.$text = { $search: q };
    const [rows, total] = await Promise.all([
      Listing.find(filter).select(publicFields).sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit).limit(limit).maxTimeMS(queryDeadlineMs).lean(),
      Listing.countDocuments(filter).maxTimeMS(queryDeadlineMs),
    ]);
    return { items: rows.map(row => view(row)), total };
  },
  async get(id, owner) {
    const filter: QueryFilter<ListingRecord> = owner ? { _id: id, owner } : { _id: id, status: 'ACTIVE' };
    const row = await Listing.findOne(filter).select(owner ? ownerFields : publicFields)
      .maxTimeMS(queryDeadlineMs).lean();
    return row && view(row, !!owner);
  },
  async create(owner, input) {
    return view(await Listing.create({ ...input, owner }), true);
  },
  async update(id, owner, input) {
    const row = await Listing.findOneAndUpdate({ _id: id, owner }, { $set: input }, {
      returnDocument: 'after', runValidators: true,
    }).select(ownerFields).maxTimeMS(queryDeadlineMs).lean();
    return row && view(row, true);
  },
  async close(id, owner) {
    const row = await Listing.findOneAndUpdate({ _id: id, owner, status: 'ACTIVE' }, { $set: { status: 'CLOSED' } }, {
      returnDocument: 'after', runValidators: true,
    }).select(ownerFields).maxTimeMS(queryDeadlineMs).lean();
    return row ? view(row, true) : this.get(id, owner);
  },
  async remove(id, owner) {
    return (await Listing.deleteOne({ _id: id, owner }).maxTimeMS(queryDeadlineMs)).deletedCount === 1;
  },
};
