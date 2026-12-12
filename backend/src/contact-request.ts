import mongoose, { Schema, type ClientSession, type Types } from 'mongoose';

export const contactStatuses = ['PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED'] as const;
export type ContactStatus = typeof contactStatuses[number];

export interface ContactRecord {
  sourceListing: Types.ObjectId;
  targetListing: Types.ObjectId;
  sender: Types.ObjectId;
  recipient: Types.ObjectId;
  pair: string;
  message: string;
  evidence?: string;
  senderConsent?: string;
  recipientConsent?: string;
  status: ContactStatus;
  cancellation?: 'SENDER' | 'LISTING_UNAVAILABLE';
  decidedAt?: Date;
  createdAt: Date;
}

const reference = { type: Schema.Types.ObjectId, required: true };
const schema = new Schema<ContactRecord>({
  sourceListing: reference, targetListing: reference, sender: reference, recipient: reference,
  pair: { type: String, required: true },
  message: { type: String, required: true, maxlength: 500 },
  evidence: { type: String, maxlength: 300 },
  senderConsent: String, recipientConsent: String,
  status: { type: String, enum: contactStatuses, required: true },
  cancellation: { type: String, enum: ['SENDER', 'LISTING_UNAVAILABLE'] },
  decidedAt: Date,
}, { timestamps: { createdAt: true, updatedAt: false }, autoIndex: false, bufferCommands: false });

schema.index({ pair: 1 }, { unique: true, partialFilterExpression: { status: 'PENDING' } });
schema.index({ pair: 1, decidedAt: -1 });
schema.index({ sender: 1, _id: -1 });
schema.index({ recipient: 1, _id: -1 });
schema.index({ sender: 1, status: 1 });
schema.index({ sourceListing: 1, status: 1 });
schema.index({ targetListing: 1, status: 1 });
export const ContactRequest = mongoose.model('ContactRequest', schema);

export async function cancelListingContacts(id: string, session: ClientSession, time: Date) {
  const related = { $or: [{ sourceListing: id }, { targetListing: id }] };
  await ContactRequest.updateMany({ ...related, status: 'PENDING' }, {
    $set: { status: 'CANCELLED', cancellation: 'LISTING_UNAVAILABLE', decidedAt: time },
    $unset: { senderConsent: 1, recipientConsent: 1 },
  }, { session });
  await ContactRequest.updateMany({ ...related, status: 'ACCEPTED' }, {
    $unset: { senderConsent: 1, recipientConsent: 1 },
  }, { session });
}
