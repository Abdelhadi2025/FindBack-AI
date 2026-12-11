import { createHash, randomBytes } from 'node:crypto';
import mongoose, { Schema } from 'mongoose';
import { User } from './user.js';
import type { SendEmail } from './transactional-email.js';

const minute = 60_000;
const day = 24 * 60 * minute;
const cooldown = minute;
const dailySends = 80;
const accountSends = 5;

const budgetSchema = new Schema({
  _id: { type: String, required: true },
  used: { type: Number, default: 0 },
  accounts: { type: Schema.Types.Mixed, default: () => ({}) },
  expiresAt: { type: Date, required: true },
}, { autoIndex: false, bufferCommands: false });
budgetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const AccountEmailBudget = mongoose.model('AccountEmailBudget', budgetSchema);

async function reserveSend(account: string, now: Date) {
  const _id = now.toISOString().slice(0, 10);
  try {
    await AccountEmailBudget.updateOne({ _id }, {
      $setOnInsert: { expiresAt: new Date(now.getTime() + 3 * day) },
    }, { upsert: true });
  } catch (error) {
    if (!(error instanceof mongoose.mongo.MongoServerError) || error.code !== 11000) throw error;
  }
  const field = `accounts.${account}`;
  const result = await AccountEmailBudget.updateOne({
    _id, used: { $lt: dailySends },
    $or: [{ [field]: { $exists: false } }, { [field]: { $lt: accountSends } }],
  }, { $inc: { used: 1, [field]: 1 } });
  return result.modifiedCount === 1;
}

type Purpose = 'emailVerification' | 'passwordReset';
const digest = (purpose: Purpose, token: string) => createHash('sha256').update(purpose + ':' + token).digest('hex');
export const validEmailToken = (token: unknown): token is string =>
  typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);

export function createAccountEmail(origin: string, send: SendEmail, enforce: boolean, now = Date.now) {
  const pending: Array<{ purpose: Purpose; email: string; id?: string }> = [];
  let running = false;

  async function deliver({ purpose, email, id }: (typeof pending)[number]) {
    const time = new Date(now());
    const filter = {
      email, ...(id && { _id: id }),
      ...(purpose === 'emailVerification' && { emailVerifiedAt: null }),
      $or: [{ [`${purpose}.issuedAt`]: { $exists: false } },
        { [`${purpose}.issuedAt`]: { $lte: new Date(time.getTime() - cooldown) } }],
    };
    const account = await User.findOne(filter).select('_id').lean();
    if (!account || !await reserveSend(account._id.toHexString(), time)) return;

    const token = randomBytes(32).toString('base64url');
    const verification = purpose === 'emailVerification';
    const expiresAt = new Date(time.getTime() + (verification ? day : 30 * minute));
    const updated = await User.updateOne({ ...filter, _id: account._id }, {
      $set: { [purpose]: { digest: digest(purpose, token), email, issuedAt: time, expiresAt } },
    });
    if (!updated.modifiedCount) return;
    const url = new URL(verification ? '/verifier-email' : '/reinitialiser-mot-de-passe', origin);
    url.hash = token;
    await send({
      to: email,
      subject: verification ? 'Vérifiez votre adresse e-mail FindBack AI' : 'Réinitialisez votre mot de passe FindBack AI',
      text: verification
        ? `Connectez-vous au compte qui a demandé cette vérification, puis ouvrez ce lien valable 24 heures.\n\n${url}\n\nSi vous n’avez rien demandé, ignorez cet e-mail.`
        : `Ouvrez ce lien valable 30 minutes pour choisir un nouveau mot de passe.\n\n${url}\n\nSi vous n’avez rien demandé, ignorez cet e-mail.`,
    });
  }

  async function drain() {
    try {
      for (let job = pending.shift(); job; job = pending.shift()) {
        try {
          await deliver(job);
        } catch {
          console.error(JSON.stringify({ event: 'account_email_delivery_failed' }));
        }
      }
    } finally {
      running = false;
    }
  }

  function enqueue(purpose: Purpose, email: string, id?: string) {
    if (pending.length >= 16) return;
    pending.push({ purpose, email, id });
    if (!running) {
      running = true;
      setImmediate(() => void drain());
    }
  }

  function resetFilter(token: string) {
    return {
      'passwordReset.digest': digest('passwordReset', token),
      'passwordReset.expiresAt': { $gt: new Date(now()) },
      $expr: { $eq: ['$email', '$passwordReset.email'] },
    };
  }

  return {
    enforce,
    sendVerification: (email: string, id: string) => enqueue('emailVerification', email, id),
    requestReset: (email: string) => enqueue('passwordReset', email),
    async verify(email: string, id: string, sessionId: string, token: string) {
      const time = new Date(now());
      const result = await User.updateOne({
        _id: id, email, sessionId, emailVerifiedAt: null, 'emailVerification.email': email,
        'emailVerification.digest': digest('emailVerification', token), 'emailVerification.expiresAt': { $gt: time },
      }, { $set: { emailVerifiedAt: time }, $unset: { emailVerification: 1 } });
      return result.modifiedCount === 1;
    },
    async canReset(token: string) {
      return !!await User.exists(resetFilter(token));
    },
    async reset(token: string, passwordHash: string) {
      const result = await User.updateOne(resetFilter(token), {
        $set: { passwordHash }, $unset: { passwordReset: 1, emailVerification: 1, sessionId: 1 },
      });
      return result.modifiedCount === 1;
    },
  };
}

export type AccountEmail = ReturnType<typeof createAccountEmail>;
