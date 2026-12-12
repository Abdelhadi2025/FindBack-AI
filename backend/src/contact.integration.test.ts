import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { createAccountEmail } from './account-email.js';
import { createApp } from './app.js';
import { ContactRequest, cancelListingContacts } from './contact-request.js';
import { createContactService } from './contact-service.js';
import { Listing } from './listing.js';
import { createListingService } from './listing-service.js';
import { User, mongoUsers } from './user.js';

test('contact requests enforce consent, authorization, quotas and lifecycle races with real sessions', { timeout: 240_000 }, async context => {
  const mongo = await MongoMemoryReplSet.create({ binary: { version: '8.3.16' }, replSet: { ip: '127.0.0.1', count: 1 } });
  context.after(async () => { try { await mongoose.disconnect(); } finally { await mongo.stop(); } });
  await mongoose.connect(mongo.getUri('findback_contact_test'));
  await Promise.all([Listing.createIndexes(), User.createIndexes(), ContactRequest.createIndexes()]);
  const origin = 'http://localhost:3000';
  const secret = randomBytes(32).toString('hex');
  let clock = Date.now();
  const store = createListingService({ writesPerHour: 50, activePerAccount: 30 }, () => clock, false, cancelListingContacts);
  const contacts = { service: createContactService(() => clock), ready: () => true };
  async function serve(enforce: boolean) {
    const server = createApp('.', () => true, {
      origin, secure: false, auth: { secret, users: mongoUsers, ready: () => true,
        ...(enforce && { email: createAccountEmail(origin, async () => assert.fail('Unexpected email'), true) }) },
      listings: { store, ready: () => true }, contacts,
    }).listen(0, '127.0.0.1');
    context.after(() => new Promise<void>(resolve => server.close(() => resolve())));
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    return async (path: string, method = 'GET', who?: { cookie: string }, body?: object, site = origin) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, { method, signal: AbortSignal.timeout(15_000),
        headers: { Origin: site, 'Content-Type': 'application/json', ...(who && { Cookie: who.cookie }) },
        body: body && JSON.stringify(body) });
      return { status: response.status, headers: response.headers, json: response.status === 204 ? undefined : await response.json() };
    };
  }
  const api = await serve(false), enforced = await serve(true);
  async function account(name: string) {
    const credentials = { email: name + '@example.test', password: randomBytes(24).toString('hex') };
    assert.equal((await api('/auth/register', 'POST', undefined, credentials)).status, 202);
    const response = await api('/auth/login', 'POST', undefined, credentials);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert(cookie);
    return { id: response.json.user.id as string, email: credentials.email, cookie };
  }
  const a = await account('sender'), b = await account('recipient'), c = await account('outsider');
  const base = '/contact-requests';
  const listingInput = { title: 'Sacoche pilote', description: 'Sacoche avec une poignée courte', category: 'BAGS',
    type: 'LOST' as const, zoneId: 'LUCIOLES', eventDate: '2024-02-29', privateDetails: 'Indice privé original' };
  const lost = () => store.create(a.id, listingInput);
  const found = (owner = b.id) => store.create(owner, { ...listingInput, type: 'FOUND' });
  const aListing = await lost(), bListing = await found(), ownFound = await found(a.id);
  const request = (source = aListing.id, target = bListing.id, accountId = a.id) =>
    ({ sourceListing: source, targetListing: target, accountId, message: '<script>exemple</script>', evidence: '<b>indice</b>' });

  assert.equal((await api(base + '?direction=incoming')).status, 401);
  assert.equal((await enforced(base + '?direction=outgoing', 'GET', a)).json.code, 'EMAIL_VERIFICATION_REQUIRED');
  await User.updateOne({ _id: c.id }, { $set: { emailVerifiedAt: new Date() } });
  assert.equal((await enforced(base + '?direction=incoming', 'GET', c)).status, 200);
  assert.equal((await api(base, 'POST', a, request(), 'https://other.example.test')).status, 403);
  assert.equal((await api(base, 'POST', a, request(aListing.id, ownFound.id))).json.code, 'CONTACT_INCOMPATIBLE');
  assert.equal((await api(base, 'POST', c, request(aListing.id, bListing.id, c.id))).status, 409);
  assert.equal((await api(base, 'POST', a, { ...request(), accountId: b.id })).json.code, 'CONTACT_ACCOUNT_CHANGED');
  assert.equal((await api(base, 'POST', a, { ...request(), shareEmail: b.email })).json.code, 'CONTACT_ACCOUNT_CHANGED');
  assert.deepEqual((await api(base + '/sources/' + bListing.id, 'GET', a)).json.sources.map((row: { id: string }) => row.id), [aListing.id]);

  const attempts = await Promise.all([
    api(base, 'POST', a, { ...request(), shareEmail: a.email }),
    api(base, 'POST', a, { ...request(), shareEmail: a.email }),
  ]);
  assert.deepEqual(attempts.map(result => result.status).sort(), [201, 409]);
  assert.equal((await api(base, 'POST', b, request(bListing.id, aListing.id, b.id))).json.code, 'CONTACT_PENDING');
  const id = attempts.find(result => result.status === 201)!.json.id as string;
  const path = base + '/' + id;
  const pending = await api(path, 'GET', b);
  assert.equal(pending.headers.get('cache-control'), 'no-store');
  assert.equal(pending.json.message, '<script>exemple</script>');
  assert.equal(pending.json.evidence, '<b>indice</b>');
  assert(!JSON.stringify(pending.json).includes(a.email));
  assert.equal(pending.json.sharingOwnEmail, false);
  assert.deepEqual((await api(path, 'GET', c)).json, (await api(base + '/000000000000000000000000', 'GET', c)).json);
  assert.equal((await api(base + '?direction=incoming', 'GET', c)).json.requests.length, 0);
  assert.equal((await api(path + '/accept', 'POST', a, { accountId: a.id })).status, 404);
  assert.equal((await api(path + '/cancel', 'POST', b, { accountId: b.id })).status, 404);
  assert.equal((await api(path + '/accept', 'POST', b, { accountId: b.id })).status, 200);
  assert.equal((await api(path + '/accept', 'POST', b, { accountId: b.id })).status, 409);
  assert.equal((await api(path, 'GET', b)).json.sharedEmail, a.email);
  const senderView = (await api(path, 'GET', a)).json;
  assert.equal(senderView.sharingOwnEmail, true);
  assert(!Object.hasOwn(senderView, 'sharedEmail'));
  const publicView = JSON.stringify((await api('/listings/' + aListing.id)).json);
  for (const value of [a.email, b.email, listingInput.privateDetails, '<script>exemple</script>', '<b>indice</b>']) {
    assert(!publicView.includes(value), 'Public listing must omit private fixture data');
  }
  assert.equal((await api('/listings/' + bListing.id + '/close', 'POST', b, {})).status, 200);
  const closed = (await api(path, 'GET', b)).json;
  assert.equal(closed.status, 'ACCEPTED');
  assert.equal(closed.listingsUnavailable, true);
  assert(!Object.hasOwn(closed, 'sharedEmail'));
  assert.equal((await ContactRequest.findById(id).lean())?.senderConsent, undefined);

  async function fresh() {
    clock += 3_600_001;
    const target = await found();
    const result = await api(base, 'POST', a, request(aListing.id, target.id));
    assert.equal(result.status, 201);
    return { target: target.id, path: base + '/' + result.json.id };
  }
  const noConsent = await fresh();
  assert.equal((await api(noConsent.path + '/accept', 'POST', b, { accountId: b.id })).status, 200);
  const accepted = (await api(noConsent.path, 'GET', b)).json;
  assert.equal(accepted.status, 'ACCEPTED');
  assert(!Object.hasOwn(accepted, 'sharedEmail'));
  assert.equal(accepted.sharingOwnEmail, false);

  const rejected = await fresh();
  assert.equal((await api(rejected.path + '/reject', 'POST', b, { accountId: b.id })).status, 200);
  assert.equal((await api(base, 'POST', a, request(aListing.id, rejected.target))).json.code, 'CONTACT_COOLDOWN');

  const simultaneous = await fresh();
  const actions = await Promise.all([
    api(simultaneous.path + '/accept', 'POST', b, { accountId: b.id, shareEmail: b.email }),
    api(simultaneous.path + '/cancel', 'POST', a, { accountId: a.id }),
  ]);
  assert.deepEqual(actions.map(action => action.status).sort(), [200, 409]);
  const final = (await api(simultaneous.path, 'GET', a)).json;
  assert.equal(final.status, actions[0].status === 200 ? 'ACCEPTED' : 'CANCELLED');
  assert.equal(final.sharedEmail, actions[0].status === 200 ? b.email : undefined);

  const closing = await fresh();
  const [accept, close] = await Promise.all([
    api(closing.path + '/accept', 'POST', b, { accountId: b.id, shareEmail: b.email }),
    api('/listings/' + closing.target + '/close', 'POST', b, {}),
  ]);
  assert.equal(close.status, 200);
  const afterClose = (await api(closing.path, 'GET', a)).json;
  assert.equal(afterClose.status, accept.status === 200 ? 'ACCEPTED' : 'CANCELLED');
  assert.equal(afterClose.sharedEmail, undefined);
  assert([200, 409].includes(accept.status));

  const deleting = await fresh();
  assert.equal((await api('/listings/' + deleting.target, 'DELETE', b)).status, 204);
  const afterDelete = (await api(deleting.path, 'GET', a)).json;
  assert.equal(afterDelete.status, 'CANCELLED');
  assert.equal(afterDelete.cancellation, 'LISTING_UNAVAILABLE');
  assert.equal(afterDelete.targetTitle, null);
  assert.equal((await api(deleting.path + '/accept', 'POST', b, { accountId: b.id })).status, 409);
  assert.equal((await api(base, 'POST', a, request(aListing.id, deleting.target))).status, 409);

  clock += 3_600_001;
  const targets = [];
  for (let n = 0; n < 6; n++) targets.push(await found());
  const quota = await Promise.all(targets.map(target => api(base, 'POST', a, request(aListing.id, target.id))));
  assert.equal(quota.filter(result => result.status === 201).length, 5);
  assert.equal(quota.filter(result => result.json.code === 'CONTACT_LIMIT').length, 1);
  assert(Number(quota.find(result => result.status === 429)?.headers.get('retry-after')) > 0);
  const sent = (await api(base + '?direction=outgoing', 'GET', a)).json.requests;
  assert(sent.every((row: object) => !Object.hasOwn(row, 'message') && !Object.hasOwn(row, 'sharedEmail')));
});
