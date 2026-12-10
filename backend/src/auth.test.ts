import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test, type TestContext } from 'node:test';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createApp } from './app.js';
import { User, type PublicUser, type UserStore } from './user.js';

const origin = 'https://findback.test';
const secret = 'test-fixture-secret-with-no-deployment-value';
const email = 'person@example.test';
const password = 'Synthetic test passphrase';

async function fixture(context: TestContext) {
  const rows = new Map<string, PublicUser & { passwordHash: string; sessionId?: string }>();
  const users: UserStore = {
    async create(email, passwordHash, sessionId) {
      if (rows.has(email)) throw Object.assign(new Error(), { code: 11000 });
      const id = (rows.size + 1).toString(16).padStart(24, '0');
      rows.set(email, { id, email, passwordHash, sessionId });
      return { id, email };
    },
    async findCredentials(email) {
      return rows.get(email) ?? null;
    },
    async startSession(id, sessionId) {
      const row = [...rows.values()].find(user => user.id === id);
      if (!row) return false;
      row.sessionId = sessionId;
      return true;
    },
    async findSession(id, sessionId) {
      const row = [...rows.values()].find(user => user.id === id && user.sessionId === sessionId);
      return row ? { id: row.id, email: row.email } : null;
    },
    async endSession(id, sessionId) {
      const row = [...rows.values()].find(user => user.id === id && user.sessionId === sessionId);
      if (row) delete row.sessionId;
    },
  };
  let ready = true;
  const server = createApp('.', () => ready, { secret, origin, secure: true, ready: () => ready, users })
    .listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const send = (path: string, init?: RequestInit) =>
    fetch(`http://127.0.0.1:${address.port}/api/auth/${path}`, init);
  const post = (path: string, body?: unknown, headers: Record<string, string> = {}) => send(path, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { send, post, rows, setUnavailable: () => { ready = false; } };
}

function sessionCookie(response: Response) {
  const value = response.headers.get('set-cookie');
  assert(value !== null);
  assert(value.includes('HttpOnly') && value.includes('Secure') && value.includes('SameSite=Lax'));
  assert(value.includes('Path=/') && !value.includes('Domain='));
  assert(value.startsWith('__Host-findback_session='));
  return value.split(';')[0];
}

test('registers, authenticates, rotates and revokes sessions without exposing credentials', async context => {
  const { send, post, rows } = await fixture(context);
  const registered = await post('register', { email: ' Person@Example.Test ', password });
  assert.equal(registered.status, 201);
  const user = { id: '000000000000000000000001', email };
  assert.deepEqual(await registered.json(), { user });
  const registrationCookie = sessionCookie(registered);
  assert.equal(registered.headers.get('cache-control'), 'no-store');
  const stored = rows.get(email);
  assert(stored && stored.passwordHash !== password && await bcrypt.compare(password, stored.passwordHash));

  const loggedIn = await post('login', { email, password });
  assert.equal(loggedIn.status, 200);
  assert.deepEqual(await loggedIn.json(), { user });
  const cookie = sessionCookie(loggedIn);
  assert.equal((await send('me', { headers: { Cookie: registrationCookie } })).status, 401);
  const me = await send('me', { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), { user });

  const logout = await post('logout', undefined, { Cookie: cookie });
  assert.equal(logout.status, 204);
  assert(sessionCookie(logout).endsWith('='));
  assert.equal((await send('me', { headers: { Cookie: cookie } })).status, 401);
  assert.equal((await post('logout')).status, 204);
});

test('validates input and uses the unique-email conflict path under concurrent registrations', async context => {
  const { post, rows } = await fixture(context);
  assert(User.schema.indexes().some(([key, options]) => key.email === 1 && options.unique));
  assert.equal((await post('register', { email, password, role: 'admin' })).status, 400);
  assert.equal((await post('register', { email: 'invalid', password })).status, 400);
  assert.equal((await post('register', { email, password: 'é'.repeat(37) })).status, 400);
  const attempts = await Promise.all([
    post('register', { email, password }),
    post('register', { email: email.toUpperCase(), password }),
  ]);
  assert.deepEqual(attempts.map(response => response.status).sort(), [201, 409]);
  assert.equal(rows.size, 1);
  const conflict = attempts.find(response => response.status === 409);
  assert.deepEqual(await conflict?.json(), { error: 'Email is already registered.' });
});

test('rejects invalid credentials, invalid sessions, cross-origin writes and malformed JSON', async context => {
  const { send, post, setUnavailable } = await fixture(context);
  const registered = await post('register', { email, password });
  assert.equal(registered.status, 201);
  const active = jwt.decode(sessionCookie(registered).split('=')[1]);
  assert(active && typeof active !== 'string' && active.sub && active.jti);
  for (const input of [{ email, password: 'wrong' }, { email: 'missing@example.test', password }]) {
    const result = await post('login', input);
    assert.equal(result.status, 401);
    assert.deepEqual(await result.json(), { error: 'Invalid email or password.' });
    assert.equal(result.headers.has('set-cookie'), false);
  }
  assert.equal((await send('me')).status, 401);
  const expired = jwt.sign({}, secret, {
    subject: active.sub, jwtid: active.jti, issuer: 'findback-ai',
    audience: 'findback-web', expiresIn: -1,
  });
  for (const token of ['invalid', expired]) {
    assert.equal((await send('me', { headers: { Cookie: '__Host-findback_session=' + token } })).status, 401);
  }
  for (const route of ['login', 'register', 'logout']) {
    assert.equal((await post(route, { email, password }, { Origin: 'https://other.test' })).status, 403);
  }
  assert.equal((await send('logout', { method: 'POST' })).status, 403);
  const malformed = await send('login', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{',
  });
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: 'Invalid JSON body.' });
  setUnavailable();
  assert.equal((await post('login', { email, password })).status, 503);
});

test('rate limits repeated login requests', async context => {
  const { post } = await fixture(context);
  for (let count = 0; count < 15; count++) {
    assert.equal((await post('login', {})).status, 400);
  }
  const response = await post('login', {});
  assert.equal(response.status, 429);
  assert(response.headers.has('retry-after'));
});
