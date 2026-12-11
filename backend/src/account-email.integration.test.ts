import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { AccountEmailBudget, createAccountEmail, type AccountEmail } from './account-email.js';
import { createApp } from './app.js';
import { Listing } from './listing.js';
import { createListingService } from './listing-service.js';
import type { EmailMessage } from './transactional-email.js';
import { User, mongoUsers } from './user.js';

const origin = 'https://findback.test';
const oldPassword = 'Old fixture passphrase';
const newPassword = 'New fixture passphrase';
const listing = { title: 'Trousseau indigo', description: 'Clés du laboratoire', category: 'KEYS',
  type: 'LOST', zoneId: 'LUCIOLES', eventDate: '2024-02-29', privateDetails: '' };
const primary = 'legacy@example.test';
const secondary = 'new@example.test';

async function serverFixture(context: TestContext, email?: AccountEmail) {
  const server = createApp('.', () => true, {
    origin, secure: true,
    auth: { secret: randomBytes(32).toString('hex'), users: mongoUsers, ready: () => true, email },
    listings: { store: createListingService({ writesPerHour: 20, activePerAccount: 10 }), ready: () => true },
  }).listen(0, '127.0.0.1');
  context.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return async (path: string, method: 'GET' | 'POST' | 'PUT', body?: object, cookie?: string, site = origin) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, {
      method, signal: AbortSignal.timeout(15_000),
      headers: { Origin: site, ...(cookie && { Cookie: cookie }), 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0],
      json: response.status === 204 ? undefined : await response.json() };
  };
}

test('account email preserves legacy data and securely verifies and recovers accounts with mocked delivery',
  { timeout: 240_000 }, async context => {
    const mongo = await MongoMemoryReplSet.create({ binary: { version: '8.3.16' }, replSet: { ip: '127.0.0.1', count: 1 } });
    context.after(async () => { try { await mongoose.disconnect(); } finally { await mongo.stop(); } });
    await mongoose.connect(mongo.getUri('findback_email_test'));
    await Promise.all([User.createIndexes(), Listing.createIndexes(), AccountEmailBudget.createIndexes()]);

    let clock = Date.parse('2030-01-03T03:04:05Z');
    let failDelivery = false;
    const messages: EmailMessage[] = [];
    const send = async (message: EmailMessage) => {
      messages.push(message);
      if (failDelivery) throw new Error('Synthetic provider outage');
    };
    async function link(index: number, recipient: string, path: string) {
      for (let i = 0; i < 100 && !messages[index]; i++) await pause(25);
      const message = messages[index];
      assert(message);
      assert.equal(message.to, recipient);
      const url = new URL(message.text.match(/https:\/\/[^\s]+/)![0]);
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, path);
      assert.equal(url.search, '');
      return url.hash.slice(1);
    }

    const disabled = await serverFixture(context);
    const pilot = await serverFixture(context, createAccountEmail(origin, send, false, () => clock));
    const enforced = await serverFixture(context, createAccountEmail(origin, send, true, () => clock));
    const legacy = await disabled('/auth/register', 'POST', { email: primary, password: oldPassword });
    assert.equal(legacy.status, 202);
    assert.deepEqual(legacy.json, { accepted: true, emailVerificationAvailable: false });
    assert.equal((await disabled('/auth/password/forgot', 'POST', { email: primary })).status, 503);
    assert.equal(messages.length, 0);

    const login = async (request: Awaited<ReturnType<typeof serverFixture>>, email: string, password = oldPassword) => {
      const result = await request('/auth/login', 'POST', { email, password });
      assert.equal(result.status, 200);
      assert(result.cookie);
      return result;
    };
    const disabledLogin = await login(disabled, primary);
    assert.deepEqual(Object.keys(disabledLogin.json.user).sort(), ['email', 'id']);
    const original = await disabled('/listings', 'POST', listing, disabledLogin.cookie);
    assert.equal(original.status, 201);
    const legacyLogin = await login(pilot, primary);
    const legacyCookie = legacyLogin.cookie;
    assert.equal(legacyLogin.json.user.emailVerified, false);
    assert.equal((await pilot('/listings', 'POST', listing, legacyCookie)).status, 201);
    const enforcedLegacy = (await login(enforced, primary)).cookie;
    assert.equal((await enforced('/listings', 'POST', listing, enforcedLegacy)).json.code, 'EMAIL_VERIFICATION_REQUIRED');
    assert.equal((await enforced('/listings/' + original.json.listing.id, 'PUT', listing, enforcedLegacy)).status, 200);

    const accepted = await enforced('/auth/register', 'POST', { email: secondary, password: oldPassword });
    const duplicate = await enforced('/auth/register', 'POST', { email: secondary, password: oldPassword });
    assert.equal(accepted.status, 202);
    assert.equal(duplicate.status, accepted.status);
    assert.deepEqual(duplicate.json, accepted.json);
    assert.equal(duplicate.cookie, accepted.cookie);
    assert.equal(accepted.cookie, undefined);
    const initial = await link(0, secondary, '/verifier-email');
    const row = await User.findOne({ email: secondary }).select('+emailVerification').lean();
    assert.equal(row?.emailVerification?.digest, createHash('sha256').update('emailVerification:' + initial).digest('hex'));
    assert.doesNotMatch(JSON.stringify(row?.emailVerification), new RegExp(initial));
    assert.equal(row?.emailVerifiedAt, undefined);
    const secondarySession = await login(enforced, secondary);
    const cookie = secondarySession.cookie;
    const confirm = (token: string, session = cookie) => enforced('/auth/verification/confirm', 'POST', { token }, session);
    assert.equal((await confirm(initial, enforcedLegacy)).status, 400);
    assert.equal((await enforced('/auth/verification/confirm', 'POST', { token: initial }, cookie, 'https://foreign.test')).status, 403);
    const resend = () => enforced('/auth/verification/resend', 'POST', {}, cookie);
    assert.equal((await resend()).status, 202);
    const same = await User.findOne({ email: secondary }).select('+emailVerification').lean();
    assert.equal(same?.emailVerification?.digest, row?.emailVerification?.digest);
    clock += 60_001;
    await resend();
    const superseding = await link(1, secondary, '/verifier-email');
    assert.equal((await confirm(initial)).status, 400);
    clock += 24 * 60 * 60_000;
    assert.equal((await confirm(superseding)).status, 400);
    await resend();
    const replacement = await link(2, secondary, '/verifier-email');
    assert.notEqual(replacement, initial);
    const outcomes = await Promise.all([confirm(replacement), confirm(replacement)]);
    assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 400]);
    assert.equal((await enforced('/auth/me', 'GET', undefined, cookie)).json.user.emailVerified, true);
    assert.equal((await enforced('/listings', 'POST', listing, cookie)).status, 201);

    const forgot = (email: string) => enforced('/auth/password/forgot', 'POST', { email });
    const unknown = await forgot('not-registered@example.test');
    const known = await forgot(secondary);
    assert.equal(known.status, 202);
    assert.equal(unknown.status, known.status);
    assert.deepEqual(unknown.json, known.json);
    const resetLink = await link(3, secondary, '/reinitialiser-mot-de-passe');
    const reset = (token: string, password = newPassword) => enforced('/auth/password/reset', 'POST', { token, password });
    assert.equal((await reset(replacement)).status, 400);
    assert.equal((await reset(resetLink, 'short')).status, 400);
    clock += 60_001;
    await forgot(secondary);
    const newerReset = await link(4, secondary, '/reinitialiser-mot-de-passe');
    assert.equal((await reset(resetLink)).status, 400);
    clock += 30 * 60_000;
    assert.equal((await reset(newerReset)).status, 400);
    failDelivery = true;
    assert.equal((await forgot(secondary)).status, 202);
    await link(5, secondary, '/reinitialiser-mot-de-passe');
    failDelivery = false;
    clock += 60_001;
    await forgot(secondary);
    const activeReset = await link(6, secondary, '/reinitialiser-mot-de-passe');
    const old = await mongoUsers.findCredentials(secondary);
    assert(old);
    assert.deepEqual((await Promise.all([reset(activeReset), reset(activeReset)])).map(result => result.status).sort(), [204, 400]);
    assert.equal(await mongoUsers.startSession(old.id, 'late-session', old.passwordHash), false);
    assert.equal((await enforced('/auth/me', 'GET', undefined, cookie)).status, 401);
    assert.equal((await enforced('/auth/renew', 'POST', {}, cookie)).status, 401);
    assert.equal((await enforced('/auth/login', 'POST', { email: secondary, password: oldPassword })).status, 401);
    assert.equal((await login(enforced, secondary, newPassword)).json.user.emailVerified, true);
    assert.equal((await forgot(secondary)).status, 202);
    assert.equal((await forgot(secondary.toUpperCase())).status, 429);

    const quota = await AccountEmailBudget.findById('2030-01-04').lean();
    assert.equal(quota?.used, 5);
    assert.equal(quota?.accounts[old.id], 5);
  });
