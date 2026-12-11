import mongoose, { Schema, type ClientSession } from 'mongoose';

const schema = new Schema({
  _id: { type: String, required: true },
  retryAt: { type: Date, required: true },
  attachUntil: Date,
}, { autoIndex: false, bufferCommands: false });
schema.index({ retryAt: 1 });

export const PhotoCleanup = mongoose.model('PhotoCleanup', schema);

export async function queuePhotoCleanup(key: string, session: ClientSession) {
  await PhotoCleanup.updateOne({ _id: key }, { $setOnInsert: { retryAt: new Date() } }, { upsert: true, session });
}
