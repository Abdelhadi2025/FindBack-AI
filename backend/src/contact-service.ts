import { createHash } from 'node:crypto';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { ContactRequest, type ContactRecord, type ContactStatus } from './contact-request.js';
import { Listing, queryDeadlineMs } from './listing.js';
import { User, type PublicUser } from './user.js';

const hour = 3_600_000;
const day = 24 * hour;
const pageSize = 20;
export const contactId = /^[a-f0-9]{24}$/;
const messages = {
  CONTACT_NOT_FOUND: [404, 'Demande introuvable.'],
  CONTACT_INVALID: [400, 'Vérifiez les données de la demande.'],
  CONTACT_MESSAGE_EMAIL: [400, 'Retirez les adresses e-mail du message et des indices.'],
  CONTACT_INCOMPATIBLE: [409, 'Ces annonces ne permettent pas cette demande.'],
  CONTACT_PENDING: [409, 'Une demande est déjà en attente pour ces annonces.'],
  CONTACT_DECIDED: [409, 'Cette demande a déjà été traitée.'],
  CONTACT_ACCOUNT_CHANGED: [409, 'Votre compte ou votre adresse a changé. Rouvrez le formulaire.'],
  CONTACT_COOLDOWN: [429, 'Attendez avant de renvoyer une demande pour ces annonces.'],
  CONTACT_LIMIT: [429, 'Limite de demandes atteinte. Réessayez plus tard.'],
  CONTACT_PENDING_LIMIT: [429, 'Vous avez trop de demandes en attente.'],
} as const;

export class ContactError extends Error {
  readonly status: number;
  constructor(readonly code: keyof typeof messages, readonly retryAfter?: number) {
    super(messages[code][1]);
    this.status = messages[code][0];
  }
}

function consentDigest(email: string, accountId: string, pair: string) {
  return createHash('sha256').update(JSON.stringify([email, accountId, pair])).digest('hex');
}

function consent(user: PublicUser, accountId: unknown, shareEmail: unknown, pair: string) {
  if (accountId !== user.id || (typeof shareEmail === 'string' && shareEmail !== user.email)) {
    throw new ContactError('CONTACT_ACCOUNT_CHANGED');
  }
  return typeof shareEmail === 'string' ? consentDigest(user.email, user.id, pair) : undefined;
}

function fields(body: unknown, allowed: string[]): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !allowed.includes(key))) {
    throw new ContactError('CONTACT_INVALID');
  }
  return body as Record<string, unknown>;
}

function plainText(value: unknown, limit: number, optional = false) {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    throw new ContactError('CONTACT_INVALID');
  }
  if (value.includes('@')) throw new ContactError('CONTACT_MESSAGE_EMAIL');
  return value.trim();
}

function validConsent(value: unknown) {
  return value === undefined || (typeof value === 'string' && value.length <= 254);
}

export function parseSend(body: unknown) {
  const { sourceListing, targetListing, message, evidence, accountId, shareEmail } =
    fields(body, ['sourceListing', 'targetListing', 'message', 'evidence', 'accountId', 'shareEmail']);
  if (typeof sourceListing !== 'string' || !contactId.test(sourceListing) ||
      typeof targetListing !== 'string' || !contactId.test(targetListing) ||
      typeof accountId !== 'string' || !contactId.test(accountId) || !validConsent(shareEmail)) {
    throw new ContactError('CONTACT_INVALID');
  }
  const cleanMessage = plainText(message, 500);
  if (!cleanMessage) throw new ContactError('CONTACT_INVALID');
  return { sourceListing, targetListing, accountId, shareEmail, message: cleanMessage, evidence: plainText(evidence, 300, true) };
}

export function parseDecision(body: unknown, accepts: boolean) {
  const { accountId, shareEmail } = fields(body, accepts ? ['accountId', 'shareEmail'] : ['accountId']);
  if (typeof accountId !== 'string' || !contactId.test(accountId) || !validConsent(shareEmail)) {
    throw new ContactError('CONTACT_INVALID');
  }
  return { accountId, shareEmail };
}

type Decision = 'accept' | 'reject' | 'cancel';
const decisionStatus: Record<Decision, ContactStatus> = { accept: 'ACCEPTED', reject: 'REJECTED', cancel: 'CANCELLED' };
type ContactRow = ContactRecord & { _id: Types.ObjectId };
const visibleTo = (id: string) => ({ $or: [{ sender: id }, { recipient: id }] });

function transact<T>(operation: (session: ClientSession) => Promise<T>) {
  return mongoose.connection.transaction(operation, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
}

async function lockListings(sourceId: string, targetId: string, sender: string, session: ClientSession, recipient?: string) {
  if (sourceId === targetId) throw new ContactError('CONTACT_INCOMPATIBLE');
  const rows = await Listing.find({ _id: { $in: [sourceId, targetId] }, status: 'ACTIVE' })
    .select('owner type eventDate').sort({ _id: 1 }).session(session).maxTimeMS(queryDeadlineMs).lean();
  const source = rows.find(row => String(row._id) === sourceId);
  const target = rows.find(row => String(row._id) === targetId);
  if (!source || !target || String(source.owner) !== sender) throw new ContactError('CONTACT_INCOMPATIBLE');
  const targetOwner = String(target.owner);
  const lost = source.type === 'LOST' ? source : target;
  const found = source.type === 'FOUND' ? source : target;
  if (targetOwner === sender || (recipient && targetOwner !== recipient) ||
      source.type === target.type || found.eventDate < lost.eventDate) {
    throw new ContactError('CONTACT_INCOMPATIBLE');
  }
  // Write both authorized rows in stable order. Closing, deleting or editing either listing then conflicts with this transaction.
  for (const { _id } of rows) {
    const updated = await Listing.updateOne({ _id, status: 'ACTIVE' }, { $inc: { contactRevision: 1 } },
      { session, timestamps: false, maxTimeMS: queryDeadlineMs });
    if (updated.modifiedCount !== 1) throw new ContactError('CONTACT_INCOMPATIBLE');
  }
  return targetOwner;
}

export function contactSummary(row: ContactRow, userId: string, titles: Map<string, string>) {
  return {
    id: String(row._id), direction: String(row.sender) === userId ? 'outgoing' as const : 'incoming' as const,
    sourceTitle: titles.get(String(row.sourceListing)) ?? null,
    targetTitle: titles.get(String(row.targetListing)) ?? null,
    status: row.status, cancellation: row.cancellation, createdAt: row.createdAt, decidedAt: row.decidedAt,
  };
}

export function createContactService(now = Date.now) {
  return {
    async sources(user: PublicUser, targetId: string) {
      const target = await Listing.findOne({ _id: targetId, status: 'ACTIVE', owner: { $ne: user.id } })
        .select('type eventDate').maxTimeMS(queryDeadlineMs).lean();
      if (!target) throw new ContactError('CONTACT_INCOMPATIBLE');
      const sources = await Listing.find({ owner: user.id, status: 'ACTIVE', type: target.type === 'LOST' ? 'FOUND' : 'LOST',
        eventDate: target.type === 'LOST' ? { $gte: target.eventDate } : { $lte: target.eventDate } })
        .select('title').sort({ _id: -1 }).limit(1000).maxTimeMS(queryDeadlineMs).lean();
      return { sources: sources.map(row => ({ id: String(row._id), title: row.title })) };
    },
    async send(user: PublicUser, input: ReturnType<typeof parseSend>) {
      const { sourceListing, targetListing, message, evidence } = input;
      const pair = [sourceListing, targetListing].sort().join(':');
      const senderConsent = consent(user, input.accountId, input.shareEmail, pair);
      try {
        return await transact(async session => {
          const time = now();
          const account = await User.findById(user.id).select('+contactSendTimes email').session(session).maxTimeMS(queryDeadlineMs).lean();
          if (!account || (senderConsent && account.email !== user.email)) throw new ContactError('CONTACT_ACCOUNT_CHANGED');
          const recent = (account.contactSendTimes ?? []).filter(date => date.getTime() > time - hour);
          if (recent.length >= 5) throw new ContactError('CONTACT_LIMIT', Math.max(1, Math.ceil((recent[0].getTime() + hour - time) / 1000)));
          // Concurrent sends from the same account serialize even when their listing pairs differ.
          await User.updateOne({ _id: user.id }, { $set: { contactSendTimes: [...recent, new Date(time)] } }, { session, timestamps: false });
          const recipient = await lockListings(sourceListing, targetListing, user.id, session);
          if (await ContactRequest.exists({ pair, status: 'PENDING' }).session(session).maxTimeMS(queryDeadlineMs)) {
            throw new ContactError('CONTACT_PENDING');
          }
          const recentDecision = await ContactRequest.findOne({ pair, status: { $in: ['REJECTED', 'CANCELLED'] },
            decidedAt: { $gt: new Date(time - day) } }).sort({ decidedAt: -1 }).select('decidedAt').session(session).maxTimeMS(queryDeadlineMs).lean();
          if (recentDecision?.decidedAt) throw new ContactError('CONTACT_COOLDOWN',
            Math.max(1, Math.ceil((recentDecision.decidedAt.getTime() + day - time) / 1000)));
          if (await ContactRequest.countDocuments({ sender: user.id, status: 'PENDING' }).session(session).maxTimeMS(queryDeadlineMs) >= 20) {
            throw new ContactError('CONTACT_PENDING_LIMIT');
          }
          const row = await new ContactRequest({ sourceListing, targetListing, sender: user.id, recipient, pair,
            message, evidence: evidence || undefined, senderConsent, status: 'PENDING' }).save({ session });
          return { id: String(row._id), status: row.status };
        });
      } catch (error) {
        if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) throw new ContactError('CONTACT_PENDING');
        throw error;
      }
    },
    async list(user: PublicUser, direction: 'incoming' | 'outgoing', before?: string) {
      const rows = await ContactRequest.find({ [direction === 'incoming' ? 'recipient' : 'sender']: user.id,
        ...(before && { _id: { $lt: before } }) }).sort({ _id: -1 }).limit(pageSize + 1)
        .select('sourceListing targetListing sender status cancellation createdAt decidedAt').maxTimeMS(queryDeadlineMs).lean();
      const page = rows.slice(0, pageSize);
      const listings = await Listing.find({ _id: { $in: page.flatMap(row => [row.sourceListing, row.targetListing]) } })
        .select('title').maxTimeMS(queryDeadlineMs).lean();
      const titles = new Map(listings.map(row => [String(row._id), row.title]));
      return { requests: page.map(row => contactSummary(row, user.id, titles)), next: rows.length > pageSize ? String(page.at(-1)!._id) : null };
    },
    async get(user: PublicUser, id: string) {
      return transact(async session => {
        const row = await ContactRequest.findOne({ _id: id, ...visibleTo(user.id) }).session(session).maxTimeMS(queryDeadlineMs).lean();
        if (!row) throw new ContactError('CONTACT_NOT_FOUND');
        const listings = await Listing.find({ _id: { $in: [row.sourceListing, row.targetListing] } })
          .select('title status').session(session).maxTimeMS(queryDeadlineMs).lean();
        const active = listings.length === 2 && listings.every(listing => listing.status === 'ACTIVE');
        const summary = contactSummary(row, user.id, new Map(listings.map(listing => [String(listing._id), listing.title])));
        const counterpartId = String(summary.direction === 'outgoing' ? row.recipient : row.sender);
        const counterpartConsent = summary.direction === 'outgoing' ? row.recipientConsent : row.senderConsent;
        const ownConsent = summary.direction === 'outgoing' ? row.senderConsent : row.recipientConsent;
        let sharedEmail: string | undefined;
        if (row.status === 'ACCEPTED' && active && counterpartConsent) {
          const counterpart = await User.findById(counterpartId).select('email').session(session).maxTimeMS(queryDeadlineMs).lean();
          if (counterpart && consentDigest(counterpart.email, counterpartId, row.pair) === counterpartConsent) sharedEmail = counterpart.email;
        }
        return { ...summary, message: row.message, evidence: row.evidence, sharedEmail,
          sharingOwnEmail: row.status === 'ACCEPTED' && active && ownConsent === consentDigest(user.email, user.id, row.pair),
          listingsUnavailable: !active };
      });
    },
    async decide(user: PublicUser, id: string, decision: Decision, input: ReturnType<typeof parseDecision>) {
      return transact(async session => {
        const role = decision === 'cancel' ? 'sender' : 'recipient';
        const row = await ContactRequest.findOne({ _id: id, [role]: user.id }).session(session).maxTimeMS(queryDeadlineMs).lean();
        if (!row) throw new ContactError('CONTACT_NOT_FOUND');
        if (row.status !== 'PENDING') throw new ContactError('CONTACT_DECIDED');
        const recipientConsent = consent(user, input.accountId, input.shareEmail, row.pair);
        if (decision === 'accept') {
          await lockListings(String(row.sourceListing), String(row.targetListing), String(row.sender), session, user.id);
          if (recipientConsent && !await User.exists({ _id: user.id, email: user.email }).session(session).maxTimeMS(queryDeadlineMs)) {
            throw new ContactError('CONTACT_ACCOUNT_CHANGED');
          }
        }
        const status = decisionStatus[decision];
        const changed = await ContactRequest.updateOne({ _id: id, status: 'PENDING', [role]: user.id }, {
          $set: { status, decidedAt: new Date(now()), ...(decision === 'cancel' && { cancellation: 'SENDER' }),
            ...(recipientConsent && { recipientConsent }) },
          ...(decision !== 'accept' && { $unset: { senderConsent: 1 } }),
        }, { session, maxTimeMS: queryDeadlineMs });
        if (changed.modifiedCount !== 1) throw new ContactError('CONTACT_DECIDED');
        return { id, status };
      });
    },
  };
}
