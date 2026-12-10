import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { Listing, mongoListings } from './listing.js';
import { User, mongoUsers } from './user.js';

test('real session cookies enforce listing ownership and MongoDB projections', { timeout: 240_000 }, async context => {
  const instance = await MongoMemoryServer.create({
    binary: { version: '8.3.16' },
    instance: { ip: '127.0.0.1' },
  });
  context.after(async () => {
    try { await mongoose.disconnect(); }
    finally { await instance.stop(); }
  });
  // Connect only to the loopback process started above. No application URI is used.
  await mongoose.connect(instance.getUri('findback_integration'), { monitorCommands: true });
  await Promise.all([User.createIndexes(), Listing.createIndexes()]);

  const origin = 'http://localhost:3000';
  const server = createApp('.', () => true, {
    origin, secure: false,
    auth: { secret: randomBytes(32).toString('hex'), users: mongoUsers, ready: () => true },
    listings: { store: mongoListings, ready: () => true },
  }).listen(0, '127.0.0.1');
  context.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const request = async (path: string, method = 'GET', cookie?: string, body?: object, requestOrigin = origin) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, {
      method,
      headers: { Origin: requestOrigin, ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, json: response.status === 204 ? undefined : await response.json() };
  };
  const register = async () => {
    const registered = await request('/auth/register', 'POST', undefined, {
      email: `${randomUUID()}@example.test`, password: randomBytes(24).toString('hex'),
    });
    assert.equal(registered.status, 201);
    const cookie = registered.headers.get('set-cookie')?.split(';')[0];
    assert(cookie?.startsWith('findback_session='), 'Registration must return a session cookie');
    return cookie;
  };
  const owner = await register();
  const other = await register();
  const input = {
    title: 'Trousseau indigo', description: 'Clés du laboratoire', category: 'KEYS',
    type: 'LOST', zoneId: 'LUCIOLES', eventDate: '2024-02-29', privateDetails: 'hibernation',
  };
  assert.equal((await request('/listings', 'POST', undefined, input)).status, 401);
  const created = await request('/listings', 'POST', owner, input);
  assert.equal(created.status, 201);
  assert.equal(created.json.listing.privateDetails, input.privateDetails);
  const path = `/listings/${created.json.listing.id}`;
  const ownPath = `/listings/mine/${created.json.listing.id}`;
  const blocked = await Promise.all([
    request(ownPath, 'GET', other),
    request(path, 'PUT', other, { ...input, title: 'Modification refusée' }),
    request(path + '/close', 'POST', other),
    request(path, 'DELETE', other),
  ]);
  assert.deepEqual(blocked.map(response => response.status), [404, 404, 404, 404]);
  const untouched = await request(ownPath, 'GET', owner);
  assert.equal(untouched.status, 200);
  assert.deepEqual(untouched.json.listing, created.json.listing);
  assert.equal((await request('/listings/mine', 'GET', other)).json.total, 0);

  const commands: { name: string; deadline: unknown }[] = [];
  mongoose.connection.getClient().on('commandStarted', ({ commandName, command }) => {
    if (command.find === 'listings' || command.aggregate === 'listings') {
      commands.push({ name: commandName, deadline: command.maxTimeMS });
    }
  });
  const publicDetail = await request(path, 'GET', other);
  const publicPage = await request('/listings?q=indigo&type=LOST');
  assert.equal(publicDetail.status, 200);
  assert.equal(publicPage.status, 200);
  assert.equal(publicPage.json.total, 1);
  assert.deepEqual(publicPage.json.items, [publicDetail.json.listing]);
  const { privateDetails, ...projected } = created.json.listing;
  assert.deepEqual(publicDetail.json.listing, projected);
  assert.equal(Object.hasOwn(projected, 'owner'), false);
  assert.equal((await request('/listings?q=hibernation')).json.total, 0);
  assert(commands.some(({ name }) => name === 'find'));
  assert(commands.some(({ name }) => name === 'aggregate'));
  assert(commands.every(({ deadline }) => deadline === 2_000));

  assert.equal((await request(path, 'DELETE', owner, undefined, 'https://other.example')).status, 403);
  const updated = await request(path, 'PUT', owner, { ...input, title: 'Trousseau modifié' });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.listing.title, 'Trousseau modifié');
  const closed = await request(path + '/close', 'POST', owner);
  assert.equal(closed.status, 200);
  assert.equal(closed.json.listing.status, 'CLOSED');
  assert.equal((await request(path)).status, 404);
  assert.equal((await request('/listings?q=modifié')).json.total, 0);
  assert.equal((await request(path, 'DELETE', owner)).status, 204);
  assert.equal((await request(ownPath, 'GET', owner)).status, 404);
  assert.equal((await request('/auth/logout', 'POST', owner)).status, 204);
  assert.equal((await request('/listings/mine', 'GET', owner)).status, 401);
});
