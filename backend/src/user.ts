import mongoose, { Schema } from 'mongoose';

interface UserRecord {
  email: string;
  passwordHash: string;
  sessionId?: string;
  listingWriteTimes?: Date[];
}

const userSchema = new Schema<UserRecord>({
  email: { type: String, required: true, trim: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  sessionId: { type: String, select: false },
  listingWriteTimes: { type: [Date], select: false, default: undefined },
}, { timestamps: true, autoIndex: false, bufferCommands: false });

userSchema.index({ email: 1 }, { unique: true });

export const User = mongoose.model('User', userSchema);

export interface PublicUser {
  id: string;
  email: string;
}

export interface UserStore {
  create(email: string, passwordHash: string, sessionId: string): Promise<PublicUser>;
  findCredentials(email: string): Promise<(PublicUser & { passwordHash: string }) | null>;
  startSession(id: string, sessionId: string): Promise<boolean>;
  findSession(id: string, sessionId: string): Promise<PublicUser | null>;
  endSession(id: string, sessionId: string): Promise<void>;
}

export const mongoUsers: UserStore = {
  async create(email, passwordHash, sessionId) {
    const user = await User.create({ email, passwordHash, sessionId });
    return { id: user.id, email: user.email };
  },
  async findCredentials(email) {
    const user = await User.findOne({ email }).select('+passwordHash').exec();
    return user && { id: user.id, email: user.email, passwordHash: user.passwordHash };
  },
  async startSession(id, sessionId) {
    const result = await User.updateOne({ _id: id }, { $set: { sessionId } });
    return result.matchedCount === 1;
  },
  async findSession(id, sessionId) {
    const user = await User.findOne({ _id: id, sessionId }).select('email').exec();
    return user && { id: user.id, email: user.email };
  },
  async endSession(id, sessionId) {
    await User.updateOne({ _id: id, sessionId }, { $unset: { sessionId: 1 } });
  },
};
