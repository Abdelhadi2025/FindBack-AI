import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { readConfig, readListingLimits } from './config.js';
import { mongoUsers, User } from './user.js';
import { Listing } from './listing.js';
import { createListingService } from './listing-service.js';
import { PhotoCleanup } from './photo-cleanup.js';
import { createPhotoReadiness } from './photo-readiness.js';
import { collectUnusedPhotos, createPhotoService } from './photo-service.js';
import { createS3PhotoStorage, readPhotoStorageConfig } from './s3-photo-storage.js';
import { openAIEmbed, readMatchingConfig } from './embeddings.js';
import { createEmbeddingWorker, createListingMatching, prepareMatchingIndexes } from './listing-matching.js';
import { openAIAnalyzePhoto, readVisualConfig } from './visual-analysis.js';
import { prepareVisualIndexes } from './visual-store.js';
import { createVisualWorker } from './visual-worker.js';
import { AccountEmailBudget, createAccountEmail } from './account-email.js';
import { readEmailConfig, resendEmail } from './transactional-email.js';
import { ContactRequest, cancelListingContacts } from './contact-request.js';
import { createContactService } from './contact-service.js';

const { port, mongoUri, secret, origin, secure, renderProxy } = readConfig(process.env);
const emailConfig = readEmailConfig(process.env);
const angularDirectory = fileURLToPath(
  new URL('../../frontend/dist/findback-ai/browser/', import.meta.url),
);
const retryIntervalMs = 10_000;
let authIndexesReady = false;
let listingIndexesReady = false;
let photoIndexesReady = false;
let matchingIndexesReady = false;
let contactIndexesReady = false;

const matchingConfig = readMatchingConfig(process.env);
if (matchingConfig.requested && !matchingConfig.key) console.warn('Text analysis is disabled because its provider key is unavailable.');
const embeddingWorker = matchingConfig.key && createEmbeddingWorker(matchingConfig, openAIEmbed(matchingConfig.key));

async function maintainTextAnalysis() {
  if (!embeddingWorker) return;
  let delay = 3_000;
  try {
    if (!matchingIndexesReady) {
      await prepareMatchingIndexes();
      matchingIndexesReady = true;
    }
    if (await embeddingWorker.runOnce()) delay = 1_000;
  } catch {
    delay = retryIntervalMs;
    console.error(JSON.stringify({ event: 'text_analysis_worker_retry' }));
  } finally {
    setTimeout(() => void maintainTextAnalysis(), delay).unref();
  }
}

function configuredPhotoStorage() {
  try {
    const config = readPhotoStorageConfig(process.env);
    return config && createS3PhotoStorage(config);
  } catch {
    console.error('Photo storage configuration is incomplete.');
    return undefined;
  }
}

const photoStorage = configuredPhotoStorage();
const photoReadiness = photoStorage && createPhotoReadiness(() => photoStorage.verifyPrivateBucket());
const visualConfig = readVisualConfig(process.env);
const visualStorageVerified = () => photoReadiness?.canUpload() === true;
const visualWorker = visualConfig.key && photoStorage && createVisualWorker(visualConfig, photoStorage,
  openAIAnalyzePhoto(visualConfig.key), undefined, visualStorageVerified);
let visualIndexesReady = false;
if (visualConfig.enabled && !visualWorker) console.warn('Photo analysis provider or storage is unavailable.');

async function maintainVisualAnalysis() {
  if (!visualWorker) return;
  let delay = 3_000;
  try {
    if (!visualIndexesReady) {
      await prepareVisualIndexes();
      visualIndexesReady = true;
    }
    if (visualStorageVerified() && await visualWorker.runOnce()) delay = 1_000;
  } catch {
    delay = retryIntervalMs;
    console.error(JSON.stringify({ event: 'visual_analysis_worker_retry' }));
  } finally {
    setTimeout(() => void maintainVisualAnalysis(), delay).unref();
  }
}

async function refreshPhotoBucket() {
  if (!photoReadiness) return;
  const result = await photoReadiness.refresh();
  if (result === 'unsafe') console.error('Photo storage disabled because its bucket could not be trusted.');
  if (result === 'transient') console.error('Photo bucket verification will retry.');
  setTimeout(() => void refreshPhotoBucket(), result === 'ready' ? 60_000 : 10_000).unref();
}

async function maintainPhotoCleanup() {
  if (!photoStorage) return;
  try {
    if (!photoIndexesReady) {
      await PhotoCleanup.createIndexes();
      photoIndexesReady = true;
    }
    if (photoReadiness?.canRead() && await collectUnusedPhotos(photoStorage)) console.error('Photo cleanup will retry.');
  } catch {
    console.error('Photo cleanup check failed and will retry.');
  } finally {
    setTimeout(() => void maintainPhotoCleanup(), 30_000).unref();
  }
}

async function prepareListingIndexes() {
  try {
    await Listing.createIndexes();
    listingIndexesReady = true;
  } catch {
    console.error('Listing indexes unavailable. Retrying in 10 seconds.');
    setTimeout(() => void prepareListingIndexes(), retryIntervalMs);
  }
}

async function prepareContactIndexes() {
  try {
    await ContactRequest.createIndexes();
    contactIndexesReady = true;
  } catch {
    console.error('Contact request indexes unavailable. Retrying in 10 seconds.');
    setTimeout(() => void prepareContactIndexes(), retryIntervalMs).unref();
  }
}

async function prepareAuthIndexes() {
  try {
    await User.createIndexes();
    authIndexesReady = true;
  } catch {
    console.error('Authentication indexes unavailable. Retrying in 10 seconds.');
    setTimeout(() => void prepareAuthIndexes(), retryIntervalMs);
  }
}

async function prepareAccountEmailIndexes() {
  try {
    await AccountEmailBudget.createIndexes();
  } catch {
    console.error('Account email budget indexes unavailable. Retrying in 10 seconds.');
    setTimeout(() => void prepareAccountEmailIndexes(), retryIntervalMs).unref();
  }
}

async function connectToDatabase(uri: string) {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 3_000 });
    console.info('MongoDB connected.');
    if (secret) void prepareAuthIndexes();
    if (secret && emailConfig) void prepareAccountEmailIndexes();
    void prepareListingIndexes();
    if (secret) void prepareContactIndexes();
    void refreshPhotoBucket();
    void maintainPhotoCleanup();
    void maintainTextAnalysis();
    void maintainVisualAnalysis();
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
  email: emailConfig && createAccountEmail(origin, resendEmail(emailConfig.key, emailConfig.from), emailConfig.enforce),
  ready: () => databaseReady() && authIndexesReady,
} : undefined;
const store = createListingService(readListingLimits(process.env), Date.now, !!visualWorker, secret ? cancelListingContacts : undefined);
const photos = createPhotoService(store, photoStorage, {
  canRead: () => photoReadiness?.canRead() === true,
  canUpload: () => photoIndexesReady && photoReadiness?.canUpload() === true,
});
const matching = createListingMatching(matchingConfig, () => !!embeddingWorker && matchingIndexesReady && databaseReady(), {
  enabled: visualConfig.enabled,
  ready: () => !!visualWorker && visualIndexesReady && databaseReady() && visualStorageVerified(),
});
const listings = { store, photos, matching, ready: () => databaseReady() && listingIndexesReady };
const contacts = { service: createContactService(), ready: () => databaseReady() && listingIndexesReady && contactIndexesReady };
const app = createApp(angularDirectory, databaseReady, { origin, secure, renderProxy, auth, listings, contacts });
app.listen(port, '0.0.0.0', () => {
  console.info(`FindBack AI listening on port ${port}.`);
});
