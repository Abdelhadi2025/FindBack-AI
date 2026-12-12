import mongoose, { Schema, type QueryFilter, type Types } from 'mongoose';
import type { VisualAttributes } from './visual-analysis.js';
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

export interface PhotoReference { key: string; width: number; height: number; bytes: number; sha256?: string }
export interface PhotoView { width: number; height: number; bytes: number; version: number }
export const textAnalysisStates = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'] as const;
export interface TextAnalysis {
  state: typeof textAnalysisStates[number];
  nextAt?: Date;
  deferredReason?: 'QUOTA';
  runId?: string;
  attempts: number;
  manualRetries: number;
  model?: string;
  version?: number;
  vector?: number[];
}

export function pendingTextAnalysis(): TextAnalysis {
  return { state: 'PENDING', nextAt: new Date(), attempts: 0, manualRetries: 0 };
}

export interface VisualAnalysis extends Omit<TextAnalysis, 'vector'> {
  attributes?: VisualAttributes;
}

export function pendingVisualAnalysis(): VisualAnalysis {
  return pendingTextAnalysis();
}

interface ListingRecord extends ListingInput {
  owner: Types.ObjectId;
  status: ListingStatus;
  textInputVersion: number;
  matchInputVersion: number;
  visualInputVersion: number;
  contactRevision?: number;
  textAnalysis?: TextAnalysis;
  visualAnalysis?: VisualAnalysis;
  photo?: PhotoReference;
  createdAt: Date;
  updatedAt: Date;
}

const photoSchema = new Schema<PhotoReference>({
  key: { type: String, required: true },
  width: { type: Number, required: true },
  height: { type: Number, required: true },
  bytes: { type: Number, required: true },
  sha256: { type: String, match: /^[a-f0-9]{64}$/ },
}, { _id: false });

const textAnalysisSchema = new Schema<TextAnalysis>({
  state: { type: String, enum: textAnalysisStates, required: true },
  nextAt: Date,
  deferredReason: { type: String, enum: ['QUOTA'] },
  runId: String,
  attempts: { type: Number, required: true },
  manualRetries: { type: Number, required: true },
  model: String,
  version: Number,
  vector: { type: [Number], default: undefined },
}, { _id: false });

const visualAnalysisSchema = new Schema<VisualAnalysis>({
  state: { type: String, enum: textAnalysisStates, required: true },
  nextAt: Date,
  deferredReason: { type: String, enum: ['QUOTA'] },
  runId: String,
  attempts: { type: Number, required: true },
  manualRetries: { type: Number, required: true },
  model: String,
  version: Number,
  attributes: Schema.Types.Mixed,
}, { _id: false });

const schema = new Schema<ListingRecord>({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  category: { type: String, required: true, enum: listingCategories.map(category => category.id) },
  type: { type: String, required: true, enum: listingTypes, immutable: true },
  zoneId: { type: String, required: true, enum: campusZones.map(zone => zone.id) },
  eventDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  privateDetails: { type: String, default: '', trim: true, maxlength: 500, select: false },
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true, select: false },
  status: { type: String, enum: listingStatuses, required: true, default: 'ACTIVE' },
  textInputVersion: { type: Number, default: 0, select: false },
  matchInputVersion: { type: Number, default: 0, select: false },
  visualInputVersion: { type: Number, default: 0, select: false },
  contactRevision: { type: Number, select: false },
  textAnalysis: { type: textAnalysisSchema, select: false, default: pendingTextAnalysis },
  visualAnalysis: { type: visualAnalysisSchema, select: false },
  photo: { type: photoSchema, default: undefined },
}, { timestamps: true, autoIndex: false, bufferCommands: false });

schema.index({ status: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, type: 1, createdAt: -1, _id: -1 });
schema.index({ owner: 1, createdAt: -1, _id: -1 });
schema.index({ owner: 1, status: 1 });
schema.index({ status: 1, type: 1, eventDate: 1, _id: 1 });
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
  photo?: PhotoView;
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

const publicFields = 'title description category type zoneId eventDate status createdAt updatedAt photo.width photo.height photo.bytes visualInputVersion';
export const ownerFields = publicFields + ' privateDetails';
export const queryDeadlineMs = 2_000;

export function listingView(row: Omit<ListingRecord, 'owner' | 'privateDetails' | 'textInputVersion' | 'matchInputVersion'> & {
  _id: Types.ObjectId;
  privateDetails?: string;
}, own = false): ListingView {
  const { _id, title, description, category, type, zoneId, eventDate, status, createdAt, updatedAt } = row;
  const photo = row.photo && { width: row.photo.width, height: row.photo.height, bytes: row.photo.bytes, version: row.visualInputVersion ?? 0 };
  return {
    id: _id.toHexString(), title, description, category, type, zoneId, eventDate, status, createdAt, updatedAt,
    ...(own ? { privateDetails: row.privateDetails ?? '' } : {}),
    ...(photo ? { photo } : {}),
  };
}

export const mongoListingReads: Pick<ListingStore, 'list' | 'get'> = {
  async list({ page, limit, type, q }, owner) {
    const filter: QueryFilter<ListingRecord> = owner ? { owner } : { status: 'ACTIVE' };
    if (type) filter.type = type;
    if (!owner && q) filter.$text = { $search: q };
    const [rows, total] = await Promise.all([
      Listing.find(filter).select(publicFields).sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit).limit(limit).maxTimeMS(queryDeadlineMs).lean(),
      Listing.countDocuments(filter).maxTimeMS(queryDeadlineMs),
    ]);
    return { items: rows.map(row => listingView(row)), total };
  },
  async get(id, owner) {
    const filter: QueryFilter<ListingRecord> = owner ? { _id: id, owner } : { _id: id, status: 'ACTIVE' };
    const row = await Listing.findOne(filter).select(owner ? ownerFields : publicFields)
      .maxTimeMS(queryDeadlineMs).lean();
    return row && listingView(row, !!owner);
  },
};
