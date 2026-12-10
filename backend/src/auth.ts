import { createHmac, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express, { type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express';
import jwt from 'jsonwebtoken';
import type { PublicUser, UserStore } from './user.js';
import { handleRequestError, limitRequests as limit, logRequestFailure } from './security.js';

const sessionSeconds = 15 * 60;
const absoluteSessionSeconds = 8 * 60 * 60;
const renewWithinSeconds = 5 * 60;
const issuer = 'findback-ai';
const audience = 'findback-web';
const bcryptCost = 12;

export interface AuthOptions {
  secret: string;
  secure: boolean;
  ready: () => boolean;
  users: UserStore;
  now?: () => number;
}

function credentials(body: unknown, minLength: number) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      !('email' in body) || !('password' in body) ||
      Object.keys(body).some(key => key !== 'email' && key !== 'password')) return;

  if (typeof body.email !== 'string' || typeof body.password !== 'string') return;
  const email = body.email.trim().toLowerCase();
  const password = body.password;
  if (email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email) ||
      password.length < minLength || Buffer.byteLength(password) > 72) return;
  return { email, password };
}

function readSession(cookieHeader: string | undefined, cookieName: string, secret: string, now: number) {
  const prefix = cookieName + '=';
  const cookies = cookieHeader?.split(';').map(cookie => cookie.trim())
    .filter(cookie => cookie.startsWith(prefix));
  if (cookies?.length !== 1) return;

  try {
    const claims = jwt.verify(cookies[0].slice(prefix.length), secret, {
      algorithms: ['HS256'], issuer, audience, clockTimestamp: now,
    });
    if (typeof claims !== 'string' && typeof claims.exp === 'number' &&
        typeof claims.sub === 'string' && /^[a-f0-9]{24}$/.test(claims.sub) &&
        typeof claims.jti === 'string' && typeof claims.iat === 'number') {
      // Cookies from the preceding deployment keep their original issued-at time.
      const startedAt: unknown = claims.startedAt ?? claims.iat;
      if (typeof startedAt !== 'number' || !Number.isSafeInteger(startedAt) || startedAt > now) return;
      const absoluteExpiry = startedAt + absoluteSessionSeconds;
      if (absoluteExpiry <= now) return 'expired' as const;
      return { userId: claims.sub, sessionId: claims.jti, expiresAt: Math.min(claims.exp, absoluteExpiry), startedAt };
    }
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) return 'expired' as const;
  }
}

export function createAuth(options: AuthOptions) {
  const { secret, secure, ready, users, now = () => Math.floor(Date.now() / 1000) } = options;
  const cookieName = secure ? '__Host-findback_session' : 'findback_session';
  const cookieOptions = { httpOnly: true, secure, sameSite: 'lax', path: '/' } as const;
  function sessionHeaders(response: Response, startedAt: number, expiresAt: number, current: number) {
    response.set('X-Session-Ttl', String(expiresAt - current));
    response.set('X-Session-Renewable', String(expiresAt < startedAt + absoluteSessionSeconds));
  }
  function issueSession(response: Response, user: PublicUser, sessionId: string, startedAt: number, current: number) {
    const expiresAt = Math.min(current + sessionSeconds, startedAt + absoluteSessionSeconds);
    const token = jwt.sign({ iat: current, exp: expiresAt, startedAt }, secret, {
      algorithm: 'HS256', issuer, audience, subject: user.id, jwtid: sessionId,
    });
    sessionHeaders(response, startedAt, expiresAt, current);
    response.cookie(cookieName, token, { ...cookieOptions, maxAge: (expiresAt - current) * 1000 });
  }
  const router = express.Router();
  const dummyHash = bcrypt.hash(randomUUID(), bcryptCost);

  router.use((_request, response, next) => {
    response.locals.area = 'auth';
    response.set('Cache-Control', 'no-store');
    next();
  });

  const loginNetwork = limit({
    identifier: 'login-network', windowMs: 60_000, limit: 120, skipSuccessfulRequests: true,
    requestWasSuccessful: (_request, response) => response.statusCode < 400 || response.statusCode >= 429,
  });
  const loginAccount = limit({
    identifier: 'login-account', windowMs: 5 * 60_000, limit: 8, skipSuccessfulRequests: true,
    requestWasSuccessful: (_request, response) => response.statusCode !== 401,
    keyGenerator: (_request, response) =>
      createHmac('sha256', secret).update('login:' + response.locals.credentials.email).digest('hex'),
  });

  const requireDatabase: RequestHandler = (_request, response, next) => {
    if (!ready()) {
      response.status(503).json({ error: 'Authentication temporarily unavailable.' });
      return;
    }
    next();
  };
  const sessionFrom = (request: Request) => readSession(request.get('Cookie'), cookieName, secret, now());
  const identifySession: RequestHandler = (request, response, next) => {
    const session = sessionFrom(request);
    if (!session || session === 'expired') {
      response.status(401).json(session === 'expired'
        ? { error: 'Session expired.', code: 'SESSION_EXPIRED' }
        : { error: 'Authentication required.' });
      return;
    }
    response.locals.session = session;
    next();
  };
  const findSessionUser: RequestHandler = async (_request, response, next) => {
    const { userId, sessionId, expiresAt, startedAt } = response.locals.session;
    const user = await users.findSession(userId, sessionId);
    if (!user) {
      response.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const current = now();
    if (expiresAt <= current) {
      response.status(401).json({ error: 'Session expired.', code: 'SESSION_EXPIRED' });
      return;
    }
    response.locals.user = user;
    sessionHeaders(response, startedAt, expiresAt, current);
    next();
  };
  const requireAuth = [identifySession, requireDatabase, findSessionUser];
  const json = express.json({ limit: '4kb' });

  router.post('/register', limit({ identifier: 'registration-network', windowMs: 15 * 60_000, limit: 40 }),
    requireDatabase, json, async (request, response) => {
    const input = credentials(request.body, 12);
    if (!input) {
      response.status(400).json({ error: 'Provide a valid email and a password of at least 12 characters and at most 72 UTF-8 bytes.' });
      return;
    }
    const sessionId = randomUUID();
    const passwordHash = await bcrypt.hash(input.password, bcryptCost);
    try {
      const user = await users.create(input.email, passwordHash, sessionId);
      const current = now();
      issueSession(response, user, sessionId, current, current);
      response.status(201).json({ user });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
        response.status(409).json({ error: 'Email is already registered.' });
        return;
      }
      throw error;
    }
  });

  const validateLogin: RequestHandler = (request, response, next) => {
    const input = credentials(request.body, 1);
    if (!input) {
      response.status(400).json({ error: 'Provide a valid email and password.' });
      return;
    }
    response.locals.credentials = input;
    next();
  };
  router.post('/login', loginNetwork, requireDatabase, json, validateLogin, loginAccount, async (request, response) => {
    const input = response.locals.credentials;
    const user = await users.findCredentials(input.email);
    const fallbackHash = await dummyHash;
    const hash = user?.passwordHash ?? fallbackHash;
    const matches = await bcrypt.compare(input.password, hash);
    const expected = request.get('X-Expected-Account');
    if (!user || !matches || (expected !== undefined && expected !== user.id)) {
      response.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const sessionId = randomUUID();
    if (!await users.startSession(user.id, sessionId)) {
      response.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const publicUser = { id: user.id, email: user.email };
    const current = now();
    issueSession(response, publicUser, sessionId, current, current);
    response.json({ user: publicUser });
  });

  router.post('/logout', async (request, response) => {
    const session = sessionFrom(request);
    response.clearCookie(cookieName, cookieOptions);
    if (session && session !== 'expired') {
      try {
        if (!ready()) throw new Error('Database unavailable');
        await users.endSession(session.userId, session.sessionId);
      } catch (error) {
        logRequestFailure(request, response, 'session_revocation_unconfirmed', 503, error);
        response.status(503).json({
          error: 'The browser cookie was cleared. Server-side revocation could not be confirmed.',
          code: 'SESSION_REVOCATION_UNCONFIRMED',
        });
        return;
      }
    }
    response.status(204).end();
  });
  router.get('/me', limit({ identifier: 'session-network', windowMs: 60_000, limit: 300 }),
    identifySession,
    limit({
      identifier: 'session-account', windowMs: 60_000, limit: 30,
      keyGenerator: (_request, response) => response.locals.session.userId,
    }),
    requireDatabase, findSessionUser, (_request, response) => {
    response.json({ user: response.locals.user });
  });
  router.post('/renew', limit({ identifier: 'renewal-network', windowMs: 60_000, limit: 300 }),
    identifySession,
    limit({
      identifier: 'renewal-account', windowMs: 60_000, limit: 12,
      keyGenerator: (_request, response) => response.locals.session.userId,
    }),
    requireDatabase, findSessionUser, (_request, response) => {
      const { sessionId, startedAt, expiresAt } = response.locals.session;
      const current = now();
      if (expiresAt <= current) {
        response.status(401).json({ error: 'Session expired.', code: 'SESSION_EXPIRED' });
        return;
      }
      if (expiresAt - current <= renewWithinSeconds && expiresAt < startedAt + absoluteSessionSeconds) {
        issueSession(response, response.locals.user, sessionId, startedAt, current);
      }
      response.json({ user: response.locals.user });
    });

  const handleError: ErrorRequestHandler = (error, request, response, next) => {
    switch (error?.type) {
      case 'entity.parse.failed':
        response.status(400).json({ error: 'Invalid JSON body.' });
        break;
      case 'entity.too.large':
        response.status(413).json({ error: 'Request body is too large.' });
        break;
      case 'encoding.unsupported':
      case 'charset.unsupported':
        response.status(415).json({ error: 'Unsupported request encoding.' });
        break;
      default:
        handleRequestError(error, request, response, next);
    }
  };
  router.use(handleError);
  return { router, requireAuth };
}
