import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from './app.js';
import { readConfig } from './config.js';

test('configuration allows a local start and requires a URI in production', () => {
  assert.deepEqual(readConfig({}), { port: 3000, mongoUri: undefined });
  assert.equal(readConfig({ PORT: '8080', MONGODB_URI: 'mongodb://localhost/test' }).port, 8080);
  assert.throws(() => readConfig({ PORT: 'invalid' }), /PORT/);
  assert.throws(() => readConfig({ MONGODB_URI: 'https://example.test' }), /MONGODB_URI/);
  assert.throws(() => readConfig({ NODE_ENV: 'production' }), /MONGODB_URI/);
  const production = { NODE_ENV: 'production', MONGODB_URI: 'mongodb://localhost/test' };
  assert.throws(() => readConfig(production), /JWT_SECRET/);
  const jwtSecret = 'test-secret-with-more-than-thirty-two-bytes';
  assert.throws(() => readConfig({ ...production, JWT_SECRET: jwtSecret }), /APP_ORIGIN/);
  assert.deepEqual(readConfig({
    ...production, JWT_SECRET: jwtSecret, RENDER_EXTERNAL_URL: 'https://example.test',
  }).auth, { secret: jwtSecret, origin: 'https://example.test', secure: true });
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
  assert.match(await route.text(), /FindBack AI/);

  const unknownEndpoint = await fetch(`${base}/api/unknown`);
  assert.equal(unknownEndpoint.status, 404);
  assert.deepEqual(await unknownEndpoint.json(), { error: 'Endpoint not found.' });

  const missingAsset = await fetch(`${base}/missing.js`);
  assert.equal(missingAsset.status, 404);
  await missingAsset.text();
});
