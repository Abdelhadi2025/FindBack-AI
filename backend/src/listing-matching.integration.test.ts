import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { EmbeddingBudget, EmbeddingCache, nextUtcDay, reserveEmbeddingCall } from './embedding-store.js';
import { EmbeddingError, embeddingDimensions, embeddingIdentity, embeddingPreprocessingVersion } from './embeddings.js';
import { Listing } from './listing.js';
import { createEmbeddingWorker, createListingMatching, prepareMatchingIndexes } from './listing-matching.js';
import { createListingService } from './listing-service.js';
import { mongoUsers, User } from './user.js';

const config = { textMinimum: 50, overallMinimum: 60, callsPerDay: 30, callsPerAccountPerDay: 10 };
const fixture = Array.from({ length: embeddingDimensions }, (_, index) => Number(index === 0));

test('real cookies and MongoDB preserve matching ownership, caching, leased jobs, retries, quotas and stale-result guards',
  { timeout: 240_000 }, async context => {
    const database = await MongoMemoryReplSet.create({ binary: { version: '8.3.16' }, replSet: { ip: '127.0.0.1', count: 1 } });
    context.after(async () => {
      try { await mongoose.disconnect(); }
      finally { await database.stop(); }
    });
    const uri = database.getUri('findback_matching_integration');
    await mongoose.connect(uri);
    await Promise.all([Listing.createIndexes(), User.createIndexes(), prepareMatchingIndexes()]);

    const origin = 'http://localhost:3000';
    const store = createListingService({ writesPerHour: 20, activePerAccount: 10 });
    let ready = true;
    const matching = createListingMatching(config, () => ready);
    const server = createApp('.', () => true, {
      origin, secure: false, auth: { secret: randomBytes(32).toString('hex'), users: mongoUsers, ready: () => true },
      listings: { store, matching, ready: () => true },
    }).listen(0, '127.0.0.1');
    context.after(() => new Promise<void>(resolve => server.close(() => resolve())));
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    const request = async (path: string, method = 'GET', cookie?: string, body?: object, requestOrigin = origin) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, {
        method, signal: AbortSignal.timeout(10_000),
        headers: { Origin: requestOrigin, ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
      });
      return { status: response.status, headers: response.headers, json: response.status === 204 ? undefined : await response.json() };
    };
    async function register() {
      const credentials = {
        email: `${randomUUID()}@example.test`, password: randomBytes(24).toString('hex'),
      };
      assert.equal((await request('/auth/register', 'POST', undefined, credentials)).status, 202);
      const response = await request('/auth/login', 'POST', undefined, credentials);
      assert.equal(response.status, 200);
      const cookie = response.headers.get('set-cookie')?.split(';')[0];
      assert(cookie?.startsWith('findback_session='));
      return cookie;
    }
    const owner = await register();
    const other = await register();
    const input = { title: 'Trousseau mauve', description: 'Clés du laboratoire.', type: 'LOST', zoneId: 'LUCIOLES',
      category: 'KEYS', eventDate: '2024-03-30', privateDetails: 'repère réservé' };
    async function publish(fields = input, cookie = owner) {
      const response = await request('/listings', 'POST', cookie, fields);
      assert.equal(response.status, 201);
      return String(response.json.listing.id);
    }
    const source = await publish();
    const candidate = await publish({ ...input, type: 'FOUND', privateDetails: 'mon secret' }, other);
    const path = `/listings/mine/${source}`;
    const matches = () => request(`${path}/matches`, 'GET', owner);
    const retry = `${path}/analysis/retry`;
    assert.equal((await request(`${path}/matches`)).status, 401);
    assert.equal((await request(`${path}/matches`, 'GET', other)).status, 404);
    assert.equal((await request(retry, 'POST', other)).status, 404);
    assert.equal((await request(retry, 'POST', owner, {}, 'https://other.example')).status, 403);
    assert.equal((await matches()).json.analysis.state, 'PENDING');
    assert.equal((await request(retry, 'POST', owner)).status, 409);

    let clock = Date.now() + 5_000;
    const now = () => new Date(clock);
    let hold: Promise<void> | undefined;
    let arrived: (() => void) | undefined;
    let fail = false;
    const received: string[] = [];
    const embed = async (text: string) => {
      received.push(text);
      arrived?.();
      await hold;
      if (fail) throw new EmbeddingError(true);
      return fixture;
    };
    function holdNext() {
      let release!: () => void;
      hold = new Promise(resolve => { release = resolve; });
      const arrival = new Promise<void>(resolve => { arrived = resolve; });
      return {
        wait: (run: Promise<boolean>) => Promise.race([arrival, run.then(() => { throw new Error('Expected the provider to be called.'); })]),
        release: () => { arrived = undefined; hold = undefined; release(); },
      };
    }
    const worker = createEmbeddingWorker(config, embed, now);
    const anotherWorker = createEmbeddingWorker(config, embed, now);
    const initialHold = holdNext();
    const initialRun = worker.runOnce();
    await initialHold.wait(initialRun);
    try {
      assert.equal(await worker.runOnce(), false);
      assert.equal(await anotherWorker.runOnce(), true);
      assert.equal(received.length, 1);
    } finally { initialHold.release(); }
    assert.equal(await initialRun, true);
    clock += 11_000;
    assert.equal(await anotherWorker.runOnce(), true);
    assert.deepEqual(received, [JSON.stringify({ title: input.title, description: input.description })]);
    const ranked = await matches();
    assert.equal(ranked.headers.get('cache-control'), 'no-store');
    assert.equal(ranked.json.analysis.state, 'COMPLETED');
    assert.equal(ranked.json.matches[0]?.listing.id, candidate);
    assert.equal(ranked.json.matches[0]?.completeness, 70);
    for (const privateValue of ['mon secret', 'repère réservé', 'vector', 'model', 'owner']) {
      assert(!JSON.stringify(ranked.json).includes(privateValue));
    }
    assert.equal((await request(`/listings/${source}`)).json.listing.textAnalysis, undefined);

    await mongoose.disconnect();
    await mongoose.connect(uri);
    assert.equal((await matches()).json.matches[0]?.listing.id, candidate, 'analysis survived reconnection');
    const locationEdit = { ...input, zoneId: 'EURECOM', eventDate: '2024-03-29' };
    assert.equal((await request(`/listings/${source}`, 'PUT', owner, locationEdit)).status, 200);
    const refreshed = (await matches()).json.matches[0];
    assert.equal(refreshed.daysElapsed, 1);
    assert(refreshed.distanceKm > 0);
    assert.equal(await worker.runOnce(), false, 'location and date edits reuse embeddings');

    const interim = { ...locationEdit, title: 'Premier texte modifié' };
    assert.equal((await request(`/listings/${source}`, 'PUT', owner, interim)).status, 200);
    const lateHold = holdNext();
    const lateRun = worker.runOnce();
    await lateHold.wait(lateRun);
    try {
      assert.equal((await matches()).json.analysis.state, 'PROCESSING');
      assert.equal((await request(`/listings/${source}`, 'PUT', owner, { ...interim, title: 'Texte plus récent' })).status, 200);
    } finally { lateHold.release(); }
    await lateRun;
    const stale = await matches();
    assert.equal(stale.json.analysis.state, 'PENDING');
    assert.deepEqual(stale.json.matches, []);
    fail = true;
    await worker.runOnce();
    assert.equal((await matches()).json.analysis.state, 'PENDING');
    assert.equal(await worker.runOnce(), false, 'transient failure backs off');
    clock += 16_000;
    await worker.runOnce();
    clock += 61_000;
    await worker.runOnce();
    assert.equal((await request('/listings')).status, 200, 'provider outage keeps catalogue available');
    assert.equal((await matches()).json.analysis.state, 'FAILED');
    const simultaneous = await Promise.all([request(retry, 'POST', owner), request(retry, 'POST', owner)]);
    assert.deepEqual(simultaneous.map(result => result.status).sort(), [202, 409]);
    fail = false;
    const rowId = new mongoose.Types.ObjectId(source);
    // Simulate process loss after a lease was issued to the queued report.
    await Listing.collection.updateOne({ _id: rowId }, { $set: {
      'textAnalysis.state': 'PROCESSING', 'textAnalysis.runId': 'previous-worker',
      'textAnalysis.nextAt': new Date(clock - 1), 'textAnalysis.attempts': 1,
    } });
    await anotherWorker.runOnce();
    assert.equal((await matches()).json.analysis.state, 'COMPLETED');

    const legacy = await publish({ ...input, title: 'Annonce antérieure aux embeddings' });
    const legacyPath = `/listings/mine/${legacy}`;
    await Listing.collection.updateOne({ _id: new mongoose.Types.ObjectId(legacy) }, { $unset: { textAnalysis: '' } });
    ready = false;
    assert.equal((await request(`${legacyPath}/matches`, 'GET', owner)).json.analysis.state, 'UNAVAILABLE');
    assert.equal((await request(`${legacyPath}/analysis/retry`, 'POST', owner)).status, 503);
    assert.equal((await matches()).json.analysis.state, 'COMPLETED', 'existing matches survive provider disablement');
    ready = true;
    assert.equal((await request(`${legacyPath}/matches`, 'GET', owner)).json.analysis.state, 'NOT_REQUESTED');
    assert.equal((await request(`${legacyPath}/analysis/retry`, 'POST', owner)).status, 202);
    const closingHold = holdNext();
    const closingRun = worker.runOnce();
    await closingHold.wait(closingRun);
    try { assert.equal((await request(`/listings/${legacy}/close`, 'POST', owner)).status, 200); }
    finally { closingHold.release(); }
    await closingRun;
    assert.equal((await request(`${legacyPath}/matches`, 'GET', owner)).json.analysis.state, 'CLOSED');
    assert.equal((await Listing.collection.findOne({ _id: new mongoose.Types.ObjectId(legacy) }))?.textAnalysis?.vector, undefined);

    const candidateId = new mongoose.Types.ObjectId(candidate);
    await Listing.collection.updateOne({ _id: candidateId }, { $set: {
      'textAnalysis.model': embeddingIdentity.replace(embeddingPreprocessingVersion, 'public-text-obsolete'),
    } });
    assert.deepEqual((await matches()).json.matches, [], 'old preprocessing identities are excluded from ranking');
    assert.equal((await request(`/listings/mine/${candidate}/matches`, 'GET', other)).json.analysis.state, 'NOT_REQUESTED');

    clock = new Date('2030-01-03T03:04:05Z').getTime();
    const ownerId = (await Listing.collection.findOne({ _id: rowId }))!.owner.toHexString();
    const limited = { ...config, callsPerAccountPerDay: 1 };
    assert.equal(await reserveEmbeddingCall(ownerId, now(), limited), true);
    const quotaListing = await publish({ ...input, title: 'Annonce différée par quota' });
    const quotaPath = `/listings/mine/${quotaListing}`;
    const quotaWorker = createEmbeddingWorker(limited, embed, now);
    const callsBeforeDeferral = received.length;
    assert.equal(await quotaWorker.runOnce(), true);
    assert.equal(received.length, callsBeforeDeferral);
    const nextEligibleAt = nextUtcDay(now()).toISOString();
    assert.deepEqual((await request(`${quotaPath}/matches`, 'GET', owner)).json.analysis, {
      state: 'PENDING', canRetry: false, deferredReason: 'QUOTA', nextEligibleAt,
    });
    assert.equal((await request(`${quotaPath}/matches`, 'GET', other)).status, 404);
    assert.equal(await quotaWorker.runOnce(), false);
    clock = Date.parse(nextEligibleAt);
    assert.equal(await quotaWorker.runOnce(), true);
    assert.equal(received.length, callsBeforeDeferral + 1);
    assert.deepEqual((await request(`${quotaPath}/matches`, 'GET', owner)).json.analysis, {
      state: 'COMPLETED', canRetry: false,
    });

    const staleBeforeReservation = await publish({ ...input, title: 'Annonce modifiée avant réservation' });
    const oldUpdateOne = EmbeddingCache.updateOne.bind(EmbeddingCache);
    const before = await EmbeddingBudget.findById(nextEligibleAt.slice(0, 10)).lean();
    const acquisition = context.mock.method(EmbeddingCache, 'updateOne', (...args: Parameters<typeof oldUpdateOne>) => {
      if (args[2]?.upsert) {
        return oldUpdateOne(...args).then(async result => {
          await Listing.collection.updateOne({ _id: new mongoose.Types.ObjectId(staleBeforeReservation) },
            { $set: { status: 'CLOSED' } });
          return result;
        });
      }
      return oldUpdateOne(...args);
    });
    try { assert.equal(await worker.runOnce(), true); }
    finally { acquisition.mock.restore(); }
    const after = await EmbeddingBudget.findById(nextEligibleAt.slice(0, 10)).lean();
    assert.equal(before?.used, after?.used, 'invalidated job does not reserve a provider call');
    assert.equal(received.length, callsBeforeDeferral + 1);

    const budgetTime = new Date('2030-01-02T03:04:05Z');
    const limits = { callsPerDay: 3, callsPerAccountPerDay: 2 };
    const actors = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId().toHexString());
    const accountResults = await Promise.all(Array.from({ length: 6 }, () => reserveEmbeddingCall(actors[0], budgetTime, limits)));
    assert.equal(accountResults.filter(Boolean).length, 2);
    const globalResults = await Promise.all(actors.slice(1).map(actor => reserveEmbeddingCall(actor, budgetTime, limits)));
    assert.equal(globalResults.filter(Boolean).length, 1);
    assert.equal(await reserveEmbeddingCall(actors[0], new Date('2030-01-05T00:00:00Z'), limits), true);
  });
