import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { readConfig } from './config.js';

const { port, mongoUri } = readConfig(process.env);
const angularDirectory = fileURLToPath(
  new URL('../../frontend/dist/findback-ai/browser/', import.meta.url),
);
const retryIntervalMs = 10_000;

async function connectToDatabase(uri: string) {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 3_000 });
    console.info('MongoDB connected.');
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

const app = createApp(angularDirectory, () => mongoose.connection.readyState === 1);
app.listen(port, '0.0.0.0', () => {
  console.info(`FindBack AI listening on port ${port}.`);
});
