import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { mongoUsers, User } from './user.js';

const { port, mongoUri, secret, origin, secure, renderProxy } = readConfig(process.env);
const angularDirectory = fileURLToPath(
  new URL('../../frontend/dist/findback-ai/browser/', import.meta.url),
);
const retryIntervalMs = 10_000;
let authIndexesReady = false;

async function prepareAuthIndexes() {
  try {
    await User.createIndexes();
    authIndexesReady = true;
  } catch {
    console.error('Authentication indexes unavailable. Retrying in 10 seconds.');
    setTimeout(() => void prepareAuthIndexes(), retryIntervalMs);
  }
}

async function connectToDatabase(uri: string) {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 3_000 });
    console.info('MongoDB connected.');
    if (secret) void prepareAuthIndexes();
  } catch {
    console.error('MongoDB connection failed. Retrying in 10 seconds.');
    setTimeout(() => void connectToDatabase(uri), retryIntervalMs);
  }
}

if (mongoUri) {
  void connectToDatabase(mongoUri);
} else {
  console.info('MONGODB_URI is unset. The database health check will return 503.');
}

const databaseReady = () => mongoose.connection.readyState === 1;
const auth = secret ? {
  secret,
  users: mongoUsers,
  ready: () => databaseReady() && authIndexesReady,
} : undefined;
const app = createApp(angularDirectory, databaseReady, { origin, secure, renderProxy, auth });
app.listen(port, '0.0.0.0', () => {
  console.info(`FindBack AI listening on port ${port}.`);
});
