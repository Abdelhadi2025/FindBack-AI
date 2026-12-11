import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import type { Server } from 'node:http';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createApp } from './app.js';
import { Listing } from './listing.js';
import { createListingService, currentVisualInput } from './listing-service.js';
import { PhotoCleanup } from './photo-cleanup.js';
import { maxPhotoBytes } from './photo-image.js';
import { collectUnusedPhotos, createPhotoService, type PhotoStorage } from './photo-service.js';
import { mongoUsers, User } from './user.js';

test('photo API preserves authorization, quotas, references and cleanup across concurrent writes and restart', { timeout: 240_000 }, async context => {
  const database = await MongoMemoryReplSet.create({ binary: { version: '8.3.16' }, replSet: { ip: '127.0.0.1', count: 1 } });
  let server: Server | undefined;
  const stop = async () => {
    if (server?.listening) await new Promise<void>(resolve => server!.close(() => resolve()));
  };
  context.after(async () => {
    try { await stop(); await mongoose.disconnect(); }
    finally { await database.stop(); }
  });
  await mongoose.connect(database.getUri('findback_photo_integration'));
  await Promise.all([Listing.createIndexes(), User.createIndexes(), PhotoCleanup.createIndexes()]);

  const origin = 'http://localhost:3000';
  const secret = randomBytes(32).toString('hex');
  const store = createListingService({ writesPerHour: 7, activePerAccount: 3 });
  const objects = new Map<string, Buffer>();
  const arrivals = new EventEmitter();
  let writeGate: Promise<void> | undefined;
  let failingUpload = false;
  let failingRead: string | undefined;
  let failingCleanup: string | undefined;
  let canUpload = true;
  let canRead = true;
  const storage: PhotoStorage = {
    async put(key, body) {
      objects.set(key, body);
      arrivals.emit('stored');
      await writeGate;
      if (failingUpload) throw new Error('simulated lost upload response');
    },
    async get(key) {
      const body = objects.get(key);
      if (!body || failingRead) throw Object.assign(new Error('simulated photo read failure'), { name: failingRead ?? 'NoSuchKey' });
      return Readable.from([body]);
    },
    async remove(key) {
      if (key === failingCleanup) throw new Error('simulated cleanup failure');
      objects.delete(key);
    },
  };
  let base = '';
  async function start() {
    server = createApp('.', () => true, {
      origin, secure: false, auth: { secret, ready: () => true, users: mongoUsers },
      listings: { store, ready: () => true, photos: createPhotoService(store, storage, {
        canRead: () => canRead, canUpload: () => canUpload,
      }) },
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    base = `http://127.0.0.1:${address.port}/api`;
  }
  await start();
  const request = (path: string, method = 'GET', cookie?: string, body?: Buffer | object, requestOrigin = origin) => fetch(base + path, {
    method,
    headers: {
      Origin: requestOrigin, ...(cookie ? { Cookie: cookie } : {}),
      'Content-Type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json',
    },
    body: Buffer.isBuffer(body) ? new Uint8Array(body) : body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  async function register() {
    const credentials = {
      email: `${randomUUID()}@example.test`, password: randomBytes(24).toString('hex'),
    };
    assert.equal((await request('/auth/register', 'POST', undefined, credentials)).status, 202);
    const response = await request('/auth/login', 'POST', undefined, credentials);
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert(cookie?.startsWith('findback_session='));
    const { user } = await response.json();
    assert(typeof user.id === 'string' && /^[a-f0-9]{24}$/.test(user.id));
    return { cookie, id: user.id as string };
  }
  const { cookie: owner, id: ownerId } = await register();
  const { cookie: other } = await register();
  const input = {
    title: 'Trousseau en violet', description: 'Clés du laboratoire', category: 'KEYS',
    type: 'LOST', zoneId: 'LUCIOLES', eventDate: '2024-02-29', privateDetails: 'Repère privé',
  };
  const creation = await request('/listings', 'POST', owner, input);
  assert.equal(creation.status, 201);
  const { id } = (await creation.json()).listing;
  const path = `/listings/${id}`;
  const photo = path + '/photo';
  const ownerPhoto = `/listings/mine/${id}/photo`;
  const image = (background: string) => sharp({ create: { width: 40, height: 24, channels: 3, background } }).png().toBuffer();
  const original = await image('#8b5cf6');

  const options = await request('/listings/options');
  assert.equal((await options.json()).photosEnabled, true);
  assert.match(options.headers.get('content-security-policy') ?? '', /img-src 'self' blob:;/);
  assert.match(options.headers.get('content-security-policy') ?? '', /script-src 'self';/);
  assert.equal((await request(photo)).status, 404);
  assert.equal((await request(photo, 'PUT', undefined, original)).status, 401);
  assert.equal((await request(photo, 'PUT', other, original)).status, 404);
  assert.equal((await request(photo, 'PUT', owner, original, 'https://other.example')).status, 403);
  assert.equal((await request(photo, 'PUT', owner, Buffer.alloc(maxPhotoBytes + 1))).status, 413);
  assert.equal((await request(photo, 'PUT', owner, Buffer.from('<svg></svg>'))).status, 415);
  assert.equal(objects.size, 0);

  const uploaded = await request(photo, 'PUT', owner, original);
  assert.equal(uploaded.status, 200);
  const initial = (await uploaded.json()).listing.photo;
  assert.deepEqual(Object.keys(initial).sort(), ['bytes', 'height', 'version', 'width']);
  assert.equal(initial.version, 1);
  const [originalKey] = objects.keys();
  assert.match(originalKey, /^[a-f0-9-]{36}\.webp$/);
  await stop();
  await start();
  const read = await request(photo);
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('content-type'), 'image/webp');
  assert.equal(read.headers.get('cache-control'), 'no-store');
  assert.equal(read.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), objects.get(originalKey));
  const catalogue = (await (await request('/listings')).json()).items[0];
  assert.deepEqual(catalogue.photo, initial);
  assert.equal(Object.hasOwn(catalogue, 'privateDetails'), false);
  assert.equal((await request(ownerPhoto, 'GET', other)).status, 404);

  canUpload = false;
  const expiredReadiness = await request(photo);
  assert.equal(expiredReadiness.status, 200);
  await expiredReadiness.arrayBuffer();
  assert.equal((await request(photo, 'PUT', owner, original)).status, 503);
  canRead = false;
  assert.equal((await request(photo)).status, 503);
  canRead = true;
  canUpload = true;

  failingUpload = true;
  const lostResponse = await request(photo, 'PUT', owner, await image('#232323'));
  assert.equal(lostResponse.status, 503);
  failingUpload = false;
  assert.equal((await store.getPhoto(id, ownerId))?.key, originalKey);
  failingRead = 'NoSuchKey';
  const missing = await request(photo);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, 'PHOTO_NOT_FOUND');
  failingRead = 'AccessDenied';
  const denied = await request(photo);
  assert.equal(denied.status, 503);
  assert.equal((await denied.json()).code, 'PHOTO_STORAGE_UNAVAILABLE');
  failingRead = undefined;
  assert.equal((await request(photo, 'DELETE', other)).status, 404);

  let releaseUploads!: () => void;
  writeGate = new Promise(resolve => { releaseUploads = resolve; });
  const candidates = await Promise.all([image('#ff0000'), image('#228833')]);
  const staged = once(arrivals, 'stored', { signal: AbortSignal.timeout(10_000) });
  const active = request(photo, 'PUT', owner, candidates[0]);
  try {
    await staged;
    const objectCount = objects.size;
    const busy = await request(photo, 'PUT', owner, candidates[1]);
    assert.equal(busy.status, 503);
    assert.equal(busy.headers.get('retry-after'), '2');
    assert.equal((await busy.json()).code, 'PHOTO_BUSY');
    assert.equal(objects.size, objectCount);
    assert(await Listing.exists(currentVisualInput(id, 1)));
  } finally {
    releaseUploads();
    writeGate = undefined;
  }
  const replacement = await active;
  assert.equal(replacement.status, 200);
  const replaced = (await replacement.json()).listing.photo;
  assert.equal(replaced.version, 2);
  assert.equal(await Listing.exists(currentVisualInput(id, 1)), null);
  assert(await Listing.exists(currentVisualInput(id, 2)));
  const versions = await Listing.collection.findOne({ _id: new mongoose.Types.ObjectId(id) });
  assert.equal(versions?.textInputVersion, 0);
  assert.equal(versions?.matchInputVersion, 2);
  const current = (await store.getPhoto(id, ownerId))?.key;
  assert(current && current !== originalKey);
  assert.equal(versions?.photo?.sha256, createHash('sha256').update(objects.get(current)!).digest('hex'));

  const leaseExpired = new Date(Date.now() + 16 * 60_000);
  failingCleanup = originalKey;
  assert.equal(await collectUnusedPhotos(storage, leaseExpired), 1);
  assert.deepEqual(new Set(objects.keys()), new Set([originalKey, current]));
  assert(await PhotoCleanup.findById(originalKey).lean());
  failingCleanup = undefined;
  assert.equal(await collectUnusedPhotos(storage, new Date(leaseExpired.getTime() + 61_000)), 0);
  assert.deepEqual([...objects.keys()], [current]);

  const removed = await request(photo, 'DELETE', owner);
  assert.equal(removed.status, 200);
  assert.equal(Object.hasOwn((await removed.json()).listing, 'photo'), false);
  assert.equal(await Listing.exists(currentVisualInput(id, 2)), null);
  assert.equal(await Listing.exists(currentVisualInput(id, 3)), null);
  assert.equal((await request(photo, 'DELETE', owner)).status, 200);
  assert.equal((await request(photo)).status, 404);
  const again = await request(photo, 'PUT', owner, original);
  assert.equal(again.status, 200);
  assert.equal((await again.json()).listing.photo.version, 4);
  const close = await request(path + '/close', 'POST', owner);
  assert.equal(close.status, 200);
  assert.equal(await Listing.exists(currentVisualInput(id, 4)), null);
  assert.equal((await request(photo)).status, 404);
  const privatePhoto = await request(ownerPhoto, 'GET', owner);
  assert.equal(privatePhoto.status, 200);
  await privatePhoto.arrayBuffer();
  assert.equal((await request(ownerPhoto, 'GET', other)).status, 404);
  assert.equal((await request(photo, 'PUT', owner, original)).status, 409);
  assert.equal((await request(path, 'DELETE', owner)).status, 204);
  assert.equal((await request(ownerPhoto, 'GET', owner)).status, 404);
  assert.equal((await request('/listings', 'POST', owner, input)).status, 429);
  assert.equal(await collectUnusedPhotos(storage), 0);
  assert.equal(await collectUnusedPhotos(storage), 0);
  assert.equal(objects.size, 0);
  assert.equal(await PhotoCleanup.countDocuments(), 0);
});
