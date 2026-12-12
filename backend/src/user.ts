import mongoose, { Schema } from 'mongoose';

interface UserRecord {
  email: string;
  passwordHash: string;
  sessionId?: string;
  listingWriteTimes?: Date[];
  contactSendTimes?: Date[];
  emailVerifiedAt?: Date;
  emailVerification?: EmailToken;
  passwordReset?: EmailToken;
}

interface EmailToken {
  digest: string;
  email: string;
  issuedAt: Date;
  expiresAt: Date;
}

const emailTokenSchema = new Schema<EmailToken>({
  digest: { type: String, required: true },
  email: { type: String, required: true },
  issuedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
}, { _id: false });

const userSchema = new Schema<UserRecord>({
  email: { type: String, required: true, trim: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  sessionId: { type: String, select: false },
  listingWriteTimes: { type: [Date], select: false, default: undefined },
  contactSendTimes: { type: [Date], select: false, default: undefined },
  emailVerifiedAt: Date,
  emailVerification: { type: emailTokenSchema, select: false },
  passwordReset: { type: emailTokenSchema, select: false },
}, { timestamps: true, autoIndex: false, bufferCommands: false });

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ 'passwordReset.digest': 1 }, { unique: true, sparse: true });

export const User = mongoose.model('User', userSchema);

export interface PublicUser {
  id: string;
  email: string;
  emailVerified?: boolean;
}

export interface UserStore {
  create(email: string, passwordHash: string): Promise<PublicUser>;
  findCredentials(email: string): Promise<(PublicUser & { passwordHash: string }) | null>;
  startSession(id: string, sessionId: string, passwordHash: string): Promise<boolean>;
  findSession(id: string, sessionId: string): Promise<PublicUser | null>;
  endSession(id: string, sessionId: string): Promise<void>;
}

export const mongoUsers: UserStore = {
  async create(email, passwordHash) {
    const user = await User.create({ email, passwordHash });
    return { id: user.id, email: user.email, emailVerified: false };
  },
  async findCredentials(email) {
    const user = await User.findOne({ email }).select('+passwordHash').exec();
    return user && { id: user.id, email: user.email, passwordHash: user.passwordHash, emailVerified: !!user.emailVerifiedAt };
  },
  async startSession(id, sessionId, passwordHash) {
    const result = await User.updateOne({ _id: id, passwordHash }, { $set: { sessionId } });
    return result.matchedCount === 1;
  },
  async findSession(id, sessionId) {
    const user = await User.findOne({ _id: id, sessionId }).select('email emailVerifiedAt').exec();
    return user && { id: user.id, email: user.email, emailVerified: !!user.emailVerifiedAt };
  },
  async endSession(id, sessionId) {
    await User.updateOne({ _id: id, sessionId }, { $unset: { sessionId: 1 } });
  },
};
