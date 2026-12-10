import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test, type TestContext } from 'node:test';
import express from 'express';
import { createApp } from './app.js';
import { Listing, type ListingInput, type ListingStore, type ListingView } from './listing.js';
import { createListingRoutes } from './listing-routes.js';
import { minimumEventDate, validEventDate } from './listing-service.js';
import { apiOrigin } from './security.js';

const origin = 'http://localhost:3000';
const input = {
  title: 'Clés du laboratoire', description: 'Un trousseau orange', category: 'KEYS',
  type: 'LOST', zoneId: 'LUCIOLES', eventDate: '2024-02-29', privateDetails: 'Marque confidentielle',
} as const;

async function fixture(context: TestContext, failure?: Error) {
  const rows = new Map<string, ListingView & { owner: string }>();
  const publicView = ({ owner: _owner, privateDetails: _details, ...row }: ListingView & { owner: string }) => row;
  const ownerView = ({ owner: _owner, ...row }: ListingView & { owner: string }) => row;
  const store: ListingStore = {
    async list({ page, limit, type, q }, owner) {
      if (failure) throw failure;
      const selected = [...rows.values()].reverse().filter(row =>
        (owner ? row.owner === owner : row.status === 'ACTIVE') &&
        (!type || row.type === type) &&
        (!q || `${row.title} ${row.description}`.toLowerCase().includes(q.toLowerCase())));
      return { items: selected.slice((page - 1) * limit, page * limit).map(publicView), total: selected.length };
    },
    async get(id, owner) {
      const row = rows.get(id);
      if (!row) return null;
      return owner ? row.owner === owner ? ownerView(row) : null : row.status === 'ACTIVE' ? publicView(row) : null;
    },
    async create(owner: string, data: ListingInput) {
      const id = (rows.size + 1).toString(16).padStart(24, '0');
      const row = { ...data, id, owner, status: 'ACTIVE' as const, updatedAt: new Date(), createdAt: new Date() };
      rows.set(id, row);
      return ownerView(row);
    },
    async update(id, owner, data) {
      const entry = rows.get(id);
      return entry?.owner === owner ? ownerView(Object.assign(entry, data)) : null;
    },
    async close(id, owner) {
      const entry = rows.get(id);
      if (entry?.owner !== owner) return null;
      entry.status = 'CLOSED';
      return ownerView(entry);
    },
    async remove(id, owner) {
      return rows.get(id)?.owner === owner && rows.delete(id);
    },
  };
  const app = express();
  app.use('/api', apiOrigin(origin));
  app.use('/api/listings', createListingRoutes(store, () => true, [
    (request, response, next) => {
      const id = request.get('x-test-user');
      if (!id) { response.sendStatus(401); return; }
      response.locals.user = { id };
      next();
    },
  ]));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/listings`;
  const request = (path = '', method = 'GET', user?: string, body?: object, requestOrigin = origin) => fetch(base + path, {
    method, headers: {
      Origin: requestOrigin, ...(user ? { 'x-test-user': user } : {}), 'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  return { request, rows, store };
}

test('only the author can edit, close or delete a listing; public records exclude private fields', async context => {
  const { request } = await fixture(context);
  assert.equal((await request('', 'POST', undefined, input)).status, 401);
  const created = await request('', 'POST', 'author', input);
  assert.equal(created.status, 201);
  const { listing } = await created.json();
  assert.equal(listing.privateDetails, input.privateDetails);
  const path = '/' + listing.id;
  const publicRecord = (await (await request(path)).json()).listing;
  assert(!('privateDetails' in publicRecord) && !('owner' in publicRecord));
  assert.equal((await request('/mine' + path, 'GET', 'other')).status, 404);
  assert.equal((await request(path, 'PUT', 'other', input)).status, 404);
  assert.equal((await request(path + '/close', 'POST', 'other')).status, 404);
  assert.equal((await request(path, 'DELETE', 'other')).status, 404);
  assert.equal((await request(path, 'DELETE', 'author', undefined, 'https://other.example')).status, 403);
  const updated = await request(path, 'PUT', 'author', { ...input, title: 'Clés retrouvées' });
  assert.equal((await updated.json()).listing.title, 'Clés retrouvées');
  for (let count = 0; count < 2; count++) {
    const closed = await request(path + '/close', 'POST', 'author');
    assert.equal((await closed.json()).listing.status, 'CLOSED');
  }
  assert.equal((await request(path)).status, 404);
  assert.equal((await (await request()).json()).total, 0);
  assert.equal((await (await request('/mine', 'GET', 'author')).json()).total, 1);
  assert.equal((await request(path, 'DELETE', 'author')).status, 204);
  assert.equal((await request('/mine' + path, 'GET', 'author')).status, 404);
});

test('rejects invalid calendar dates, unknown zones, unsafe payloads, and malformed filters', async context => {
  const { request, rows } = await fixture(context);
  const options = await (await request('/options')).json();
  assert.equal(options.zones.length, 7);
  assert.deepEqual(options.zones[0], { id: 'LUCIOLES', label: 'Site des Lucioles' });
  for (const bad of [
    { eventDate: '2025-02-29' }, { eventDate: '2024-02-29T00:00:00Z' }, { eventDate: '2099-01-01' },
    { eventDate: '2019-12-31' }, { title: '' },
    { zoneId: 'unknown' }, { latitude: 43.61714 }, { owner: 'other' },
    { type: { $ne: 'LOST' } }, { category: 'unknown' }, { status: 'CLOSED' }, { $set: { status: 'CLOSED' } },
  ]) {
    assert.equal((await request('', 'POST', 'author', { ...input, ...bad })).status, 400);
  }
  for (const query of ['?page=0', '?limit=25', '?q[$ne]=keys', '?type=ACTIVE', '?page=1&page=2', '?status=CLOSED']) {
    assert.equal((await request(query)).status, 400);
  }
  assert.equal((await request('/not-an-id')).status, 400);
  assert.equal(rows.size, 0);
});

test('validates the minimum and the current calendar day across Paris midnight and daylight saving time', () => {
  const before = new Date('2026-07-04T21:59:59Z');
  const after = new Date('2026-07-04T22:00:00Z');
  assert.equal(validEventDate('2026-07-05', before), false);
  assert.equal(validEventDate('2026-07-05', after), true);
  assert.equal(validEventDate('2026-12-11', new Date('2026-12-10T23:00:00Z')), true);
  assert.equal(validEventDate('2019-12-31', after), false);
  assert.equal(validEventDate(minimumEventDate, after), true);
  assert.equal(validEventDate('2024-02-29', after), true);
  assert.equal(validEventDate('2025-02-29', after), false);
});

test('filters by type, searches only public text, and paginates results', async context => {
  const { request } = await fixture(context);
  await request('', 'POST', 'author', input);
  await request('', 'POST', 'other', { ...input, type: 'FOUND', title: 'Sac orange', category: 'BAGS' });
  const page = await (await request('?q=orange&limit=1&page=2')).json();
  assert.equal(page.total, 2);
  assert.equal(page.page, 2);
  assert.equal(page.items[0].title, input.title);
  const filtered = await (await request('?type=FOUND&q=orange')).json();
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].type, 'FOUND');
  assert.equal((await (await request('?q=confidentielle')).json()).total, 0);
  assert(Listing.schema.indexes().some(([keys]) =>
    keys.status === 1 && keys.title === 'text' && keys.description === 'text' && !('privateDetails' in keys)));
});

test('health reports 503 until the listing indexes are available without changing the database field', async context => {
  const { store } = await fixture(context);
  let ready = false;
  const server = createApp('.', () => true, {
    origin, secure: false, listings: { store, ready: () => ready },
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api`;
  const unavailable = await fetch(base + '/health');
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { status: 'unavailable', database: 'connected' });
  const catalogue = await fetch(base + '/listings');
  assert.equal(catalogue.status, 503);
  await catalogue.json();
  ready = true;
  const healthy = await fetch(base + '/health');
  assert.equal(healthy.status, 200);
  assert.deepEqual(await healthy.json(), { status: 'ok', database: 'connected' });
});

test('limits shared public catalogue reads independently of authenticated listing management', async context => {
  const { request } = await fixture(context);
  for (let count = 0; count < 300; count++) {
    const allowed = await request();
    assert.equal(allowed.status, 200);
    await allowed.json();
  }
  const blocked = await request('/000000000000000000000001');
  assert.equal(blocked.status, 429);
  assert.match(blocked.headers.get('ratelimit') ?? '', /catalogue-network/);
  assert(Number(blocked.headers.get('retry-after')) > 0);
  await blocked.json();
  const mine = await request('/mine', 'GET', 'author');
  assert.equal(mine.status, 200);
  await mine.json();
});

test('returns a retryable failure without exposing database error details on query timeout', async context => {
  const { request } = await fixture(context, Object.assign(new Error('internal query details'), { code: 50 }));
  const reply = await request();
  assert.equal(reply.status, 503);
  assert.deepEqual(await reply.json(), { error: 'Listings temporarily unavailable.' });
});
