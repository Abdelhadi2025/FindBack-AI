import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createApp } from './app.js';
import { embeddingDimensions, embeddingIdentity } from './embeddings.js';
import { Listing } from './listing.js';
import { createListingMatching, prepareMatchingIndexes } from './listing-matching.js';
import { createListingService } from './listing-service.js';
import { createPhotoService } from './photo-service.js';
import { mongoUsers, User } from './user.js';
import { legacyVisualIdentity, readVisualConfig, validatedCurrentVisual, VisualError, visualIdentity } from './visual-analysis.js';
import { acquireVisual, prepareVisualIndexes, VisualBudget, VisualCache, reserveVisualCall, saveVisual } from './visual-store.js';
import { createVisualWorker } from './visual-worker.js';

class Fixture {
  constructor(readonly id: string, readonly cookie: string) {}

  get path() { return `/listings/${this.id}`; }
  get mine() { return `/listings/mine/${this.id}`; }

  async addTextEvidence() {
    const row = await Listing.findById(this.id).select('+textInputVersion').lean();
    await Listing.updateOne({ _id: this.id }, { $set: { textAnalysis: {
      state: 'COMPLETED', model: embeddingIdentity, version: row?.textInputVersion ?? 0, attempts: 1, manualRetries: 0,
      vector: Array.from({ length: embeddingDimensions }, (_, index) => Number(index === 0)),
    } } });
  }
}

test('visual analysis uses the real photo lifecycle, private routes, budget, cache and stale-write guards',
  { timeout: 240_000 }, async context => {
    const database = await MongoMemoryReplSet.create({ binary: { version: '8.3.16' },
      instanceOpts: [{ launchTimeout: 25_000 }], replSet: { ip: '127.0.0.1', count: 1 } });
    context.after(async () => { try { await mongoose.disconnect(); } finally { await database.stop(); } });
    const memoryScope = process.env.FINDBACK_VISUAL_MEMORY_CGROUP;
    if (memoryScope) await writeFile(`${memoryScope}/cgroup.procs`, '0');
    await mongoose.connect(database.getUri('findback_vision_test'));
    await Promise.all([User.createIndexes(), prepareMatchingIndexes(), prepareVisualIndexes()]);
    const origin = 'http://localhost:3000';
    const store = createListingService({ writesPerHour: 100, activePerAccount: 20 }, Date.now, true);
    const data = new Map<string, Buffer>();
    let reads = 0;
    const storage = {
      async put(key: string, value: Buffer) { data.set(key, value); },
      async get(key: string) { reads++; return Readable.from([data.get(key)!]); },
      async remove(key: string) { data.delete(key); },
    };
    const photos = createPhotoService(store, storage);
    const minima = { textMinimum: 50, overallMinimum: 60 };
    const matching = createListingMatching(minima, () => true, { enabled: true, ready: () => true });
    const server = createApp('.', () => true, {
      origin, secure: false, auth: { secret: randomBytes(32).toString('hex'), users: mongoUsers, ready: () => true },
      listings: { store, photos, matching, ready: () => true },
    }).listen(0, '127.0.0.1');
    context.after(() => new Promise<void>(resolve => server.close(() => resolve())));
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    const { port } = address;
    async function request(path: string, method: string, cookie?: string, value?: object | Buffer, site = origin) {
      const response = await fetch(`http://127.0.0.1:${port}/api${path}`, {
        method, signal: AbortSignal.timeout(10_000), headers: { Origin: site, ...(cookie ? { Cookie: cookie } : {}),
          'Content-Type': Buffer.isBuffer(value) ? 'image/png' : 'application/json' },
        body: Buffer.isBuffer(value) ? new Uint8Array(value) : value ? JSON.stringify(value) : undefined,
      });
      return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0],
        json: response.status === 204 ? undefined : await response.json() };
    }
    async function register() {
      const credentials = { email: `${randomUUID()}@example.test`, password: randomUUID() };
      assert.equal((await request('/auth/register', 'POST', undefined, credentials)).status, 202);
      const user = await request('/auth/login', 'POST', undefined, credentials);
      assert.equal(user.status, 200);
      assert(user.cookie);
      return { cookie: user.cookie, id: user.json.user.id as string };
    }
    const owner = await register(), other = await register();
    const fixed = { title: 'Sacoche de test', description: 'Pochette bleue pour ordinateur.', zoneId: 'LUCIOLES',
      type: 'LOST', category: 'BAGS', eventDate: '2026-03-16' };
    async function publish(cookie: string, type = 'LOST'): Promise<Fixture> {
      const result = await request('/listings', 'POST', cookie, { ...fixed, type });
      assert.equal(result.status, 201);
      const id: string = result.json.listing.id;
      const fixture = new Fixture(id, cookie);
      await fixture.addTextEvidence();
      return fixture;
    }
    const upload = async (item: Fixture, color = '#3a59a1', large = false) => {
      const dimensions = large ? { width: 4000, height: 3000 } : { width: 900, height: 675 };
      const buffer = await sharp({ create: { ...dimensions, channels: 3, background: color } })
        .withExif({ IFD0: { Artist: 'Synthetic only' } }).png().toBuffer();
      assert.equal((await request(item.path + '/photo', 'PUT', item.cookie, buffer)).status, 200);
    };
    const view = (item: Fixture) => request(item.mine + '/matches', 'GET', item.cookie);
    const attributes = validatedCurrentVisual({ category: 'bag', colors: ['blue'], shape: 'rectangular', material: 'fabric',
      brand: null, patterns: null, features: ['zipper'], objectSubtype: 'bag', observability: 'clear' })!;
    let clock = Date.now() + 2_000, calls = 0, reject = false;
    let hold: Promise<void> | undefined, arrived: (() => void) | undefined;
    const config = { ...readVisualConfig({}), callsPerDay: 30, callsPerAccountPerDay: 20, dailyBudgetMicros: 120_000 };
    const worker = createVisualWorker(config, storage, async body => {
      calls++;
      const output = await sharp(body).metadata();
      assert.equal(output.format, 'webp');
      assert.equal(output.width, 768);
      assert.equal(output.exif, undefined);
      arrived?.();
      await hold;
      if (reject) throw new VisualError(false);
      return attributes;
    }, () => new Date(clock));
    const source = await publish(owner.cookie), candidate = await publish(other.cookie, 'FOUND');
    assert.equal((await view(source)).json.photoAnalysis.state, 'NO_PHOTO');
    await upload(source);
    await upload(candidate);
    assert.equal((await view(source)).json.photoAnalysis.state, 'PENDING');
    assert.equal((await request(source.mine + '/photo-analysis/retry', 'POST', other.cookie)).status, 404);
    assert.equal((await request(source.mine + '/photo-analysis/retry', 'POST', source.cookie, undefined, 'https://example.test')).status, 403);
    const settle = async () => { clock = Math.max(clock + 2_000, Date.now() + 2_000); return worker.runOnce(); };
    assert.equal(await settle(), true);
    assert.equal(await settle(), true);
    assert.equal(calls, 1);
    assert.equal(reads, 1);
    const scored = (await view(source)).json;
    assert.equal(scored.photoAnalysis.state, 'COMPLETED');
    assert.equal(scored.matches[0].listing.id, candidate.id);
    assert.equal(scored.matches[0].visual, 100);
    assert.equal(scored.matches[0].completeness, 100);
    assert.equal(scored.matches[0].visualEvidence.compared, 5);
    const disabled = await createListingMatching(minima, () => true).get(source.id, owner.id);
    assert.equal(disabled?.photoAnalysis.state, 'UNAVAILABLE');
    assert.equal(disabled?.matches[0].visual, null);
    assert.doesNotMatch(JSON.stringify(scored), /attributes|photo\.key|\bvector\b/);
    assert.equal((await request(source.path, 'PUT', source.cookie, { ...fixed, title: 'Nouveau titre de test' })).status, 200);
    assert.equal((await view(source)).json.photoAnalysis.state, 'COMPLETED');
    assert.equal((await view(source)).json.analysis.state, 'PENDING');
    await source.addTextEvidence();
    await upload(source, '#111111');
    assert.equal((await view(source)).json.analysis.state, 'COMPLETED');
    reject = true;
    await settle();
    assert.equal((await view(source)).json.photoAnalysis.state, 'FAILED');
    assert.equal((await view(source)).json.matches[0].completeness, 70);
    const retry = source.mine + '/photo-analysis/retry';
    assert.deepEqual((await Promise.all([request(retry, 'POST', source.cookie), request(retry, 'POST', source.cookie)]))
      .map(value => value.status).sort(), [202, 409]);
    reject = false;
    await settle();
    assert.equal((await view(source)).json.photoAnalysis.state, 'COMPLETED');
    assert.equal((await view(source)).json.analysis.state, 'COMPLETED');

    for (const [index, mutation] of [
      async (item: Fixture) => { await upload(item, '#fcfaef'); return 'PENDING'; },
      async (item: Fixture) => { assert.equal((await request(item.path + '/photo', 'DELETE', item.cookie)).status, 200); return 'NO_PHOTO'; },
      async (item: Fixture) => { assert.equal((await request(item.path + '/close', 'POST', item.cookie)).status, 200); return 'CLOSED'; },
      async (item: Fixture) => { assert.equal((await request(item.path, 'DELETE', item.cookie)).status, 204); return undefined; },
    ].entries()) {
      const item = await publish(owner.cookie);
      await upload(item, ['#e042c0', '#f04422', '#2fedab', '#afb905'][index]);
      const photo = await Listing.findById(item.id).select('photo.sha256').lean();
      assert(photo?.photo?.sha256);
      const staleKey = `${visualIdentity}:${photo.photo.sha256}`;
      let release!: () => void;
      hold = new Promise<void>(resolve => { release = resolve; });
      const started = new Promise<void>(resolve => { arrived = resolve; });
      const job = settle();
      try {
        await Promise.race([started, job.then(() => { throw new Error(`Expected visual provider call for lifecycle case ${index}.`); })]);
        assert.equal(await worker.runOnce(), false);
        if (index === 0 && process.env.FINDBACK_VISUAL_MEMORY_PROBE === '1') {
          await Promise.all([upload(candidate, '#bdbdf9', true), ...Array.from({ length: 4 }, () => view(item))]);
        }
        const state = await mutation(item);
        release();
        await job;
        assert.equal((await VisualCache.findById(staleKey).lean())?.attributes, undefined);
        const result = await view(item);
        if (state) assert.equal(result.json.photoAnalysis.state, state);
        else assert.equal(result.status, 404);
        if (index === 0) await settle(); // Drain the first queued replacement before testing other jobs.
      } finally {
        release();
        hold = undefined;
        arrived = undefined;
        await job;
      }
      if (index === 0 && process.env.FINDBACK_VISUAL_MEMORY_PROBE === '1') await settle();
    }

    // At a later UTC day, one account exhausts its quota while another can still use the global budget.
    clock = new Date('2030-01-03T03:04:05Z').getTime();
    const small = { ...config, callsPerDay: 5, callsPerAccountPerDay: 1, dailyBudgetMicros: 8_000 };
    const now = new Date(clock);
    assert.equal(await reserveVisualCall(owner.id, now, small), true);
    assert.equal(await reserveVisualCall(owner.id, now, small), false);
    const queued = await publish(owner.cookie);
    await upload(queued, '#ef5612');
    const limited = createVisualWorker(small, storage, async () => { calls++; return attributes; }, () => new Date(clock));
    const before = calls;
    await limited.runOnce();
    const deferred = (await view(queued)).json.photoAnalysis;
    assert.deepEqual(deferred, { state: 'PENDING', canRetry: false, deferredReason: 'QUOTA', nextEligibleAt: '2030-01-04T00:00:00.000Z' });
    assert.equal(calls, before);
    assert.equal(await reserveVisualCall(other.id, now, small), true);
    const third = new mongoose.Types.ObjectId().toHexString();
    assert.equal(await reserveVisualCall(third, now, small), false);
    assert.equal((await VisualBudget.findById('2030-01-03').lean())?.reservedMicros, 8_000);
    clock = Date.parse(deferred.nextEligibleAt);
    await limited.runOnce();
    assert.equal((await view(queued)).json.photoAnalysis.state, 'COMPLETED');
    assert.equal(calls, before + 1);
    await context.test('shared cache honors expiry before TTL cleanup and rejects expired lease writes', async () => {
      const key = 'fixture:cache-deadlines';
      const start = new Date();
      const expiredLease = new Date(start.getTime() + 60_000);
      assert.deepEqual(await acquireVisual(key, 'first', start), { claimed: true });
      assert.equal((await saveVisual(key, 'first', attributes, expiredLease)).matchedCount, 0);
      assert.deepEqual(await acquireVisual(key, 'second', expiredLease), { claimed: true });
      assert.equal((await saveVisual(key, 'second', attributes, expiredLease)).matchedCount, 1);
      assert.deepEqual(await acquireVisual(key, 'cached', expiredLease), { attributes });
      const expiredCache = new Date(expiredLease.getTime() + 30 * 86_400_000);
      assert.deepEqual(await acquireVisual(key, 'refresh', expiredCache), { claimed: true });
      assert.deepEqual(await acquireVisual(key, 'concurrent', expiredCache), { claimed: false });
    });
    await context.test('verification loss prevents a provider call and preserves the pending job', async () => {
      const item = await publish(other.cookie);
      await upload(item, '#abcdef');
      let verified = false;
      const guarded = createVisualWorker(config, storage, async () => { calls++; return attributes; },
        () => new Date(clock), () => verified);
      const beforeVerification = calls;
      await guarded.runOnce();
      assert.equal(calls, beforeVerification);
      assert.deepEqual((await view(item)).json.photoAnalysis, { state: 'PENDING', canRetry: false });
      verified = true;
      clock += 5_000;
      await guarded.runOnce();
      assert.equal(calls, beforeVerification + 1);
      assert.equal((await view(item)).json.photoAnalysis.state, 'COMPLETED');
    });
    await context.test('current v2 conflicts are owner-only and legacy evidence is usable until explicitly upgraded', async () => {
      const { objectSubtype: _subtype, observability: _observability, ...legacy } = attributes;
      const record = await Listing.findById(source.id).select('visualInputVersion visualAnalysis').lean();
      assert(record?.visualAnalysis);
      const write = (item: Fixture, model: string, value: object, version: number) => Listing.updateOne({ _id: item.id },
        { $set: { title: 'Veste noire', description: 'Objet trouvé près de l’entrée',
          visualAnalysis: { state: 'COMPLETED', model, version, attempts: 1, manualRetries: 0, attributes: value } } });
      await write(source, legacyVisualIdentity, legacy, record.visualInputVersion);
      const legacyView = (await view(source)).json;
      assert.deepEqual(legacyView.photoAnalysis, { state: 'COMPLETED', canRetry: false, canUpgrade: true });
      assert.equal(legacyView.matches.find((match: { listing: { id: string } }) => match.listing.id === candidate.id).visual, 100);
      assert.equal((await request(source.mine + '/photo-analysis/retry', 'POST', other.cookie)).status, 404);
      assert.equal((await request(source.mine + '/photo-analysis/retry', 'POST', source.cookie)).status, 202);
      assert.equal((await request(source.mine + '/photo-analysis/retry', 'POST', source.cookie)).status, 409);
      const beforeUpgrade = calls;
      clock = Date.now() + 2_000;
      await settle();
      assert.equal(calls, beforeUpgrade); // The active v2 hash already has a valid cache entry.
      assert.equal((await view(source)).json.photoAnalysis.canUpgrade, undefined);
      const candidateRecord = await Listing.findById(candidate.id).select('visualInputVersion').lean();
      assert(candidateRecord);
      await write(source, visualIdentity, { ...attributes, objectSubtype: 'jacket', category: 'clothing' }, record.visualInputVersion);
      const sneaker = { ...attributes, objectSubtype: 'sneaker', category: 'sports' };
      await write(candidate, visualIdentity, sneaker, candidateRecord.visualInputVersion + 1);
      assert.equal((await view(candidate)).json.source.objectWarning, undefined);
      await write(candidate, visualIdentity, sneaker, candidateRecord.visualInputVersion);
      assert.equal((await view(candidate)).json.source.objectWarning, 'TEXT_PHOTO_CONFLICT');
      assert.equal((await request(candidate.mine + '/matches', 'GET', owner.cookie)).status, 404);
      assert.doesNotMatch(JSON.stringify((await request(candidate.path, 'GET', owner.cookie)).json), /objectWarning|objectSubtype/);
      assert(!(await view(source)).json.matches.some((match: { listing: { id: string } }) => match.listing.id === candidate.id));
    });
    if (memoryScope) console.info(`application_peak_rss_kib=${process.resourceUsage().maxRSS}`);
  });
