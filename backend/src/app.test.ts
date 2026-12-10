import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from './app.js';
import { readConfig, readListingLimits } from './config.js';

test('configuration allows a local start and requires a URI in production', () => {
  assert.deepEqual(readConfig({}), {
    port: 3000, mongoUri: undefined, secret: undefined, origin: 'http://localhost:3000', secure: false, renderProxy: false,
  });
  assert.equal(readConfig({ PORT: '8080', MONGODB_URI: 'mongodb://localhost/test' }).port, 8080);
  assert.throws(() => readConfig({ PORT: 'invalid' }), /PORT/);
  assert.throws(() => readConfig({ MONGODB_URI: 'https://example.test' }), /MONGODB_URI/);
  assert.throws(() => readConfig({ NODE_ENV: 'production' }), /MONGODB_URI/);
  const production = { NODE_ENV: 'production', MONGODB_URI: 'mongodb://localhost/test' };
  assert.throws(() => readConfig(production), /JWT_SECRET/);
  const jwtSecret = 'test-secret-with-more-than-thirty-two-bytes';
  assert.throws(() => readConfig({ ...production, JWT_SECRET: jwtSecret }), /APP_ORIGIN/);
  const render = { RENDER: 'true', NODE_ENV: 'development', RENDER_EXTERNAL_URL: 'https://example.test' };
  assert.throws(() => readConfig(render), /MONGODB_URI/);
  assert.throws(() => readConfig({ ...render, MONGODB_URI: production.MONGODB_URI }), /JWT_SECRET/);
  assert.throws(() => readConfig({
    ...render, MONGODB_URI: production.MONGODB_URI, JWT_SECRET: jwtSecret, APP_ORIGIN: 'http://example.test',
  }), /APP_ORIGIN/);
  assert.deepEqual(readConfig({
    ...render, MONGODB_URI: production.MONGODB_URI, JWT_SECRET: jwtSecret,
  }), {
    port: 3000, mongoUri: production.MONGODB_URI, secret: jwtSecret,
    origin: 'https://example.test', secure: true, renderProxy: true,
  });
});

test('listing limits default to finite values and reject invalid configuration', () => {
  assert.deepEqual(readListingLimits({}), { writesPerHour: 20, activePerAccount: 10 });
  assert.deepEqual(readListingLimits({ LISTING_WRITES_PER_HOUR: '8', LISTING_ACTIVE_LIMIT: '5' }), {
    writesPerHour: 8, activePerAccount: 5,
  });
  assert.throws(() => readListingLimits({ LISTING_WRITES_PER_HOUR: '0' }), /LISTING_WRITES_PER_HOUR/);
  assert.throws(() => readListingLimits({ LISTING_ACTIVE_LIMIT: '1001' }), /LISTING_ACTIVE_LIMIT/);
});

test('Express serves the UI and keeps API responses separate', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'findback-'));
  await writeFile(join(directory, 'index.html'), '<title>FindBack AI</title>');

  let ready = false;
  const server = createApp(directory, () => ready).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await unlink(join(directory, 'index.html'));
    await rmdir(directory);
  });

  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const unavailable = await fetch(`${base}/api/health`);
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { status: 'unavailable', database: 'unavailable' });

  ready = true;
  const connected = await fetch(`${base}/api/health`);
  assert.equal(connected.status, 200);
  assert.deepEqual(await connected.json(), { status: 'ok', database: 'connected' });

  const route = await fetch(`${base}/etat-du-service`);
  assert.equal(route.status, 200);
  assert.match(route.headers.get('content-security-policy') ?? '', /script-src 'self'.*frame-ancestors 'none'/);
  assert.equal(route.headers.get('x-frame-options'), 'DENY');
  assert.equal(route.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(route.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(route.headers.has('strict-transport-security'), false);
  assert.match(await route.text(), /FindBack AI/);

  const unknownEndpoint = await fetch(`${base}/api/unknown`);
  assert.equal(unknownEndpoint.status, 404);
  assert.deepEqual(await unknownEndpoint.json(), { error: 'Endpoint not found.' });

  const missingAsset = await fetch(`${base}/missing.js`);
  assert.equal(missingAsset.status, 404);
  await missingAsset.text();
});

test('enforces API origin across unsafe methods and trusts only the Render hop boundary', async context => {
  const origin = 'https://findback.test';
  const app = createApp('.', () => true, { origin, secure: true, renderProxy: true });
  assert.equal(app.get('trust proxy'), 3);
  assert.equal(createApp('.', () => true).get('trust proxy'), false);
  const trust = app.get('trust proxy fn');
  assert.equal(trust('127.0.0.1', 2), true);
  assert.equal(trust('127.0.0.1', 3), false);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/api/future-resource`;
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await fetch(url, { method })).status, 403);
    assert.equal((await fetch(url, { method, headers: { Origin: 'https://other.test' } })).status, 403);
    assert.equal((await fetch(url, { method, headers: { Origin: origin } })).status, 404);
  }
  const read = await fetch(url);
  assert.equal(read.status, 404);
  assert.equal(read.headers.get('strict-transport-security'), 'max-age=31536000');
});
