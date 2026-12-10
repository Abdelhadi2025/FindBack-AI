import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express, { type ErrorRequestHandler, type Request, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import type { PublicUser, UserStore } from './user.js';

const sessionSeconds = 15 * 60;
const issuer = 'findback-ai';
const audience = 'findback-web';
const bcryptCost = 12;

export interface AuthOptions {
  secret: string;
  origin: string;
  secure: boolean;
  ready: () => boolean;
  users: UserStore;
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

function readSession(cookieHeader: string | undefined, cookieName: string, secret: string) {
  const prefix = cookieName + '=';
  const cookies = cookieHeader?.split(';').map(cookie => cookie.trim())
    .filter(cookie => cookie.startsWith(prefix));
  if (cookies?.length !== 1) return;

  try {
    const claims = jwt.verify(cookies[0].slice(prefix.length), secret, {
      algorithms: ['HS256'], issuer, audience,
    });
    if (typeof claims !== 'string' && typeof claims.exp === 'number' &&
        typeof claims.sub === 'string' && /^[a-f0-9]{24}$/.test(claims.sub) &&
        typeof claims.jti === 'string') {
      return { userId: claims.sub, sessionId: claims.jti };
    }
  } catch {
    // Invalid and expired cookies receive the same response as a missing cookie.
  }
}

export function createAuth(options: AuthOptions) {
  const { secret, origin, secure, ready, users } = options;
  const cookieName = secure ? '__Host-findback_session' : 'findback_session';
  const cookieOptions = { httpOnly: true, secure, sameSite: 'lax', path: '/' } as const;
  const createToken = (user: PublicUser, sessionId: string) => jwt.sign({}, secret, {
    algorithm: 'HS256', issuer, audience, subject: user.id, jwtid: sessionId,
    expiresIn: sessionSeconds,
  });
  const router = express.Router();
  const dummyHash = bcrypt.hash(randomUUID(), bcryptCost);

  router.use((request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (request.method === 'POST' && request.get('Origin') !== origin) {
      response.status(403).json({ error: 'Origin not allowed.' });
      return;
    }
    next();
  });

  const limit = (max: number) => rateLimit({
    windowMs: 15 * 60 * 1000, limit: max, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_request, response) => {
      response.status(429).json({ error: 'Too many requests. Try again later.' });
    },
  });
  router.use(limit(120));

  const requireDatabase: RequestHandler = (_request, response, next) => {
    if (!ready()) {
      response.status(503).json({ error: 'Authentication temporarily unavailable.' });
      return;
    }
    next();
  };
  const sessionFrom = (request: Request) => readSession(request.get('Cookie'), cookieName, secret);
  const requireAuth: RequestHandler = async (request, response, next) => {
    const session = sessionFrom(request);
    const user = session && await users.findSession(session.userId, session.sessionId);
    if (!user) {
      response.status(401).json({ error: 'Authentication required.' });
      return;
    }
    response.locals.user = user;
    next();
  };
  const json = express.json({ limit: '4kb' });

  router.post('/register', limit(8), requireDatabase, json, async (request, response) => {
    const input = credentials(request.body, 12);
    if (!input) {
      response.status(400).json({ error: 'Provide a valid email and a password of at least 12 characters and at most 72 UTF-8 bytes.' });
      return;
    }
    const sessionId = randomUUID();
    const passwordHash = await bcrypt.hash(input.password, bcryptCost);
    try {
      const user = await users.create(input.email, passwordHash, sessionId);
      response.cookie(cookieName, createToken(user, sessionId), {
        ...cookieOptions, maxAge: sessionSeconds * 1000,
      }).status(201).json({ user });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
        response.status(409).json({ error: 'Email is already registered.' });
        return;
      }
      throw error;
    }
  });

  router.post('/login', limit(15), requireDatabase, json, async (request, response) => {
    const input = credentials(request.body, 1);
    if (!input) {
      response.status(400).json({ error: 'Provide a valid email and password.' });
      return;
    }
    const user = await users.findCredentials(input.email);
    const fallbackHash = await dummyHash;
    const hash = user?.passwordHash ?? fallbackHash;
    const matches = await bcrypt.compare(input.password, hash);
    if (!user || !matches) {
      response.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const sessionId = randomUUID();
    if (!await users.startSession(user.id, sessionId)) {
      response.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const publicUser = { id: user.id, email: user.email };
    response.cookie(cookieName, createToken(publicUser, sessionId), {
      ...cookieOptions, maxAge: sessionSeconds * 1000,
    }).json({ user: publicUser });
  });

  router.post('/logout', requireDatabase, async (request, response) => {
    const session = sessionFrom(request);
    if (session) {
      await users.endSession(session.userId, session.sessionId);
    }
    response.clearCookie(cookieName, cookieOptions).status(204).end();
  });
  router.get('/me', requireDatabase, requireAuth, (_request, response) => {
    response.json({ user: response.locals.user });
  });

  const handleError: ErrorRequestHandler = (error, _request, response, _next) => {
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
        response.status(500).json({ error: 'Authentication request failed.' });
    }
  };
  router.use(handleError);
  return { router, requireAuth };
}
