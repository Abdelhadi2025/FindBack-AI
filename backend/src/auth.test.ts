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

async function fixture(context: TestContext, now?: () => number) {
  const rows = new Map<string, PublicUser & { passwordHash: string; sessionId?: string }>();
  const sensitiveFailure = 'synthetic diagnostics that must never appear in output';
  let failSessionLookup = false;
  const users: UserStore = {
    async create(email, passwordHash) {
      if (rows.has(email)) throw Object.assign(new Error(), { code: 11000 });
      const id = (rows.size + 1).toString(16).padStart(24, '0');
      rows.set(email, { id, email, passwordHash });
      return { id, email };
    },
    async findCredentials(email) {
      return rows.get(email) ?? null;
    },
    async startSession(id, sessionId, passwordHash) {
      const row = [...rows.values()].find(user => user.id === id && user.passwordHash === passwordHash);
      if (!row) return false;
      row.sessionId = sessionId;
      return true;
    },
    async findSession(id, sessionId) {
      if (failSessionLookup) throw new Error(sensitiveFailure);
      const row = [...rows.values()].find(user => user.id === id && user.sessionId === sessionId);
      return row ? { id: row.id, email: row.email } : null;
    },
    async endSession(id, sessionId) {
      const row = [...rows.values()].find(user => user.id === id && user.sessionId === sessionId);
      if (row) delete row.sessionId;
    },
  };
  let ready = true;
  const server = createApp('.', () => ready, { origin, secure: true, auth: { secret, ready: () => ready, users, now } })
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
  const registerAndLogin = async (address = email) => {
    assert.equal((await post('register', { email: address, password })).status, 202);
    return post('login', { email: address, password });
  };
  return {
    send, post, registerAndLogin, rows, sensitiveFailure,
    setAvailable: (available: boolean) => { ready = available; },
    breakSessionLookup: () => { failSessionLookup = true; },
  };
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
  assert.equal(registered.status, 202);
  const user = { id: '000000000000000000000001', email };
  assert.deepEqual(await registered.json(), { accepted: true, emailVerificationAvailable: false });
  assert.equal(registered.headers.has('set-cookie'), false);
  assert.equal(registered.headers.get('cache-control'), 'no-store');
  const stored = rows.get(email);
  assert(stored && stored.passwordHash !== password && await bcrypt.compare(password, stored.passwordHash));

  const loggedIn = await post('login', { email, password });
  assert.equal(loggedIn.status, 200);
  assert.deepEqual(await loggedIn.json(), { user });
  assert.equal(loggedIn.headers.get('x-session-ttl'), '900');
  const originalCookie = sessionCookie(loggedIn);
  const cookie = sessionCookie(await post('login', { email, password }));
  assert.equal((await send('me', { headers: { Cookie: originalCookie } })).status, 401);
  const me = await send('me', { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  assert(Number(me.headers.get('x-session-ttl')) > 0 && Number(me.headers.get('x-session-ttl')) <= 900);
  assert.deepEqual(await me.json(), { user });

  const logout = await post('logout', undefined, { Cookie: cookie });
  assert.equal(logout.status, 204);
  assert(sessionCookie(logout).endsWith('='));
  assert.equal((await send('me', { headers: { Cookie: cookie } })).status, 401);
  assert.equal((await post('logout')).status, 204);
});

test('renews active cookies near their idle deadline within the absolute session lifetime', async context => {
  const start = 1_800_000_000;
  let now = start;
  const { send, post, registerAndLogin } = await fixture(context, () => now);
  const cookie = sessionCookie(await registerAndLogin());
  const headers = { Cookie: cookie };
  assert.equal((await post('renew', {}, { ...headers, Origin: 'https://other.test' })).status, 403);
  const early = await post('renew', {}, headers);
  assert.equal(early.status, 200);
  assert.equal(early.headers.has('set-cookie'), false);
  now += 650;
  const renewal = await post('renew', {}, headers);
  assert.equal(renewal.status, 200);
  assert.equal(renewal.headers.get('x-session-ttl'), '900');
  const renewed = sessionCookie(renewal);
  assert(!renewed.includes(cookie));
  now = start + 900;
  assert.equal((await post('renew', {}, headers)).status, 401);
  assert.equal((await send('me', { headers: { Cookie: renewed } })).status, 200);

  const claims = jwt.decode(renewed.split('=')[1]);
  assert(claims && typeof claims !== 'string');
  // Seed the last idle window directly so this test need not simulate eight hours of activity.
  const maximum = start + 8 * 60 * 60;
  now = maximum - 600;
  const late = jwt.sign({ startedAt: start, iat: now - 650, exp: now + 250 }, secret, {
    subject: claims.sub, jwtid: claims.jti, issuer: 'findback-ai', audience: 'findback-web',
  });
  const final = await post('renew', {}, { Cookie: '__Host-findback_session=' + late });
  assert.equal(final.status, 200);
  assert.equal(final.headers.get('x-session-ttl'), '600');
  assert.equal(final.headers.get('x-session-renewable'), 'false');
  const finalCookie = sessionCookie(final);
  now = maximum - 1;
  assert.equal((await post('renew', {}, { Cookie: finalCookie })).headers.has('set-cookie'), false);
  now = maximum;
  assert.equal((await post('renew', {}, { Cookie: finalCookie })).status, 401);

  const login = sessionCookie(await post('login', { email, password }));
  now += 650;
  const fresh = sessionCookie(await post('renew', {}, { Cookie: login }));
  assert.equal((await post('logout', {}, { Cookie: fresh })).status, 204);
  assert.equal((await post('renew', {}, { Cookie: login })).status, 401);
  assert.equal((await post('renew', {}, { Cookie: fresh })).status, 401);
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
  assert.deepEqual(attempts.map(response => response.status), [202, 202]);
  assert.equal(rows.size, 1);
  assert(attempts.every(response => !response.headers.has('set-cookie')));
  assert.deepEqual(await Promise.all(attempts.map(response => response.json())), [
    { accepted: true, emailVerificationAvailable: false }, { accepted: true, emailVerificationAvailable: false },
  ]);
});

test('rejects invalid credentials, invalid sessions, cross-origin writes and malformed JSON', async context => {
  const { send, post, setAvailable, registerAndLogin } = await fixture(context);
  const active = jwt.decode(sessionCookie(await registerAndLogin()).split('=')[1]);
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
  const cookie = (token: string) => ({ Cookie: '__Host-findback_session=' + token });
  assert.equal((await send('me', { headers: cookie('invalid') })).status, 401);
  const expiredSession = await send('me', { headers: cookie(expired) });
  assert.equal(expiredSession.status, 401);
  assert.equal((await expiredSession.json()).code, 'SESSION_EXPIRED');
  for (const route of ['login', 'register', 'logout']) {
    assert.equal((await post(route, { email, password }, { Origin: 'https://other.test' })).status, 403);
  }
  assert.equal((await send('logout', { method: 'POST' })).status, 403);
  const malformed = await send('login', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{',
  });
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: 'Invalid JSON body.' });
  setAvailable(false);
  assert.equal((await post('login', { email, password })).status, 503);
});

test('limits failures per normalized account without charging successful logins or blocking shared IP users', async context => {
  const { post } = await fixture(context);
  assert.equal((await post('register', { email, password })).status, 202);
  const other = 'other@example.test';
  assert.equal((await post('register', { email: other, password })).status, 202);
  for (let count = 0; count < 9; count++) {
    assert.equal((await post('login', { email, password })).status, 200);
  }
  for (let count = 0; count < 8; count++) {
    assert.equal((await post('login', { email, password: 'wrong' })).status, 401);
  }
  const response = await post('login', { email: email.toUpperCase(), password: 'wrong' });
  assert.equal(response.status, 429);
  assert(response.headers.has('retry-after'));
  assert.equal((await post('login', { email: other, password })).status, 200);
});

test('keeps network ceilings for malformed logins and unauthenticated session requests', async context => {
  const { post, send } = await fixture(context);
  for (let count = 0; count < 120; count++) {
    assert.equal((await post('login', {})).status, 400);
  }
  assert.equal((await post('login', {})).status, 429);
  for (let count = 0; count < 300; count++) {
    assert.equal((await send('me')).status, 401);
  }
  assert.equal((await send('me')).status, 429);
});

test('caps session reads per account without locking out another account on the same network', async context => {
  const { send, registerAndLogin } = await fixture(context);
  const first = sessionCookie(await registerAndLogin());
  const second = sessionCookie(await registerAndLogin('other@example.test'));
  for (let count = 0; count < 30; count++) {
    assert.equal((await send('me', { headers: { Cookie: first } })).status, 200);
  }
  assert.equal((await send('me', { headers: { Cookie: first } })).status, 429);
  assert.equal((await send('me', { headers: { Cookie: second } })).status, 200);
});

test('clears the cookie during an outage and logs a correlation ID without claiming revocation', async context => {
  const logs = context.mock.method(console, 'error', () => {});
  const { post, send, setAvailable, registerAndLogin } = await fixture(context);
  const cookie = sessionCookie(await registerAndLogin());
  setAvailable(false);
  const response = await post('logout', undefined, { Cookie: cookie });
  assert.equal(response.status, 503);
  assert(sessionCookie(response).endsWith('='));
  assert.equal((await response.json()).code, 'SESSION_REVOCATION_UNCONFIRMED');
  assert.deepEqual(JSON.parse(logs.mock.calls[0].arguments[0]), {
    event: 'session_revocation_unconfirmed', requestId: response.headers.get('x-request-id'),
    area: 'auth', method: 'POST', status: 503, reason: 'unexpected',
  });
  setAvailable(true);
  assert.equal((await send('me', { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await post('logout', undefined, { Cookie: cookie })).status, 204);
  assert.equal((await send('me', { headers: { Cookie: cookie } })).status, 401);
});

test('returns a generic server error and logs only an allowlisted event and request ID', async context => {
  const logs = context.mock.method(console, 'error', () => {});
  const { send, breakSessionLookup, sensitiveFailure, registerAndLogin } = await fixture(context);
  const cookie = sessionCookie(await registerAndLogin());
  breakSessionLookup();
  const response = await send('me', { headers: { Cookie: cookie } });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'Request failed.' });
  assert.equal(logs.mock.callCount(), 1);
  const [entry] = logs.mock.calls[0].arguments;
  assert(!entry.includes(sensitiveFailure));
  assert.deepEqual(JSON.parse(entry), {
    event: 'request_failed', requestId: response.headers.get('x-request-id'),
    area: 'auth', method: 'GET', status: 500, reason: 'unexpected',
  });
});
