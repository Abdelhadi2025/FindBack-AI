import express, { type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { campusZones, listingCategories, listingTypes, publicListingOptions, type ListingType } from './listing-options.js';
import type { ListingInput, ListingPageQuery, ListingStore } from './listing.js';
import { ListingError, minimumEventDate, validEventDate } from './listing-service.js';
import { claimPhotoProcessing, maxPhotoBytes, PhotoError } from './photo-image.js';
import type { PhotoService } from './photo-service.js';
import type { ListingMatching } from './listing-matching.js';
import { handleRequestError, isQueryTimeout, limitRequests, logRequestFailure } from './security.js';

const editable = new Set(['title', 'description', 'category', 'type', 'zoneId', 'eventDate', 'privateDetails']);
const zoneIds = new Set<string>(campusZones.map(zone => zone.id));
const categoryIds = new Set<string>(listingCategories.map(category => category.id));
const objectId = /^[a-f0-9]{24}$/i;

function isListingType(value: unknown): value is ListingType {
  return listingTypes.some(type => type === value);
}

function boundedText(value: unknown, max: number) {
  if (typeof value !== 'string' || value.length > max) return undefined;
  return value.trim();
}

function listingInput(body: unknown): ListingInput | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !editable.has(key))) return;
  const values = body as Record<string, unknown>;
  const title = boundedText(values.title, 120);
  const description = boundedText(values.description, 2000);
  const privateDetails = values.privateDetails === undefined ? '' : boundedText(values.privateDetails, 500);
  const { type, category, zoneId, eventDate } = values;
  if (!title || !description || privateDetails === undefined || !isListingType(type) ||
      typeof category !== 'string' || !categoryIds.has(category) ||
      typeof zoneId !== 'string' || !zoneIds.has(zoneId) ||
      !validEventDate(eventDate)) return;
  return { title, description, privateDetails, type, category, zoneId, eventDate };
}

function pageNumber(value: unknown, fallback: number, max: number) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9]\d{0,3}$/.test(value) || Number(value) > max) return;
  return Number(value);
}

function listingQuery(query: Record<string, unknown>, own: boolean): ListingPageQuery | undefined {
  const keys = own ? ['page', 'limit', 'type'] : ['page', 'limit', 'type', 'q'];
  if (Object.keys(query).some(key => !keys.includes(key))) return;
  const page = pageNumber(query.page, 1, 1000);
  const limit = pageNumber(query.limit, 12, 24);
  if (!page || !limit || (query.type !== undefined && !isListingType(query.type))) return;
  const term = query.q === undefined ? '' : boundedText(query.q, 100);
  if (term === undefined) return;
  const q = term.match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ');
  if (term && !q) return;
  return { page, limit, type: query.type, q };
}

export function createListingRoutes(store: ListingStore, ready: () => boolean, requireAuth: RequestHandler[],
  photos?: PhotoService, matching?: ListingMatching, requireVerified: RequestHandler = (_request, _response, next) => next()) {
  const router = express.Router();
  const json = express.json({ limit: '16kb' });
  const publicReads = limitRequests({ identifier: 'catalogue-network', windowMs: 60_000, limit: 300 });
  router.use((_request, response, next) => {
    response.locals.area = 'listings';
    response.set('Cache-Control', 'no-store');
    next();
  });
  const available: RequestHandler = (_request, response, next) => {
    if (ready()) next();
    else response.status(503).json({ error: 'Listings temporarily unavailable.' });
  };
  router.param('id', (_request, response, next, id: string) => {
    if (objectId.test(id)) next();
    else response.status(400).json({ error: 'Invalid listing ID.' });
  });
  router.get('/options', (_request, response) => {
    response.json({ ...publicListingOptions, minimumEventDate, photosEnabled: photos?.canUpload() ?? false });
  });

  const matchDraftAccount: RequestHandler = (request, response, next) => {
    const expected = request.get('X-Expected-Account');
    if (expected !== undefined && expected !== response.locals.user.id) {
      next(new ListingError('SESSION_ACCOUNT_CHANGED'));
      return;
    }
    next();
  };

  const catalogue = (own: boolean): RequestHandler => async (request, response) => {
    const query = listingQuery(request.query, own);
    if (!query) {
      response.status(400).json({ error: 'Invalid listing filters or pagination.' });
      return;
    }
    const { items, total } = await store.list(query, own ? response.locals.user.id : undefined);
    response.json({ items, page: query.page, limit: query.limit, total });
  };
  const detail = (own: boolean): RequestHandler<{ id: string }> => async (request, response) => {
    const listing = await store.get(request.params.id, own ? response.locals.user.id : undefined);
    if (listing) response.json({ listing });
    else response.status(404).json({ error: 'Listing not found.' });
  };
  router.get('/', publicReads, available, catalogue(false));
  router.use('/mine', requireAuth, available);
  router.get('/mine', catalogue(true));
  router.get('/mine/:id', detail(true));
  router.get('/:id', publicReads, available, detail(false));

  if (matching) {
    let activeReads = 0;
    const reads = limitRequests({ identifier: 'matching-read-account', windowMs: 60_000, limit: 30,
      keyGenerator: (_request, response) => response.locals.user.id });
    const retries = limitRequests({ identifier: 'matching-retry-account', windowMs: 60_000, limit: 6,
      keyGenerator: (_request, response) => response.locals.user.id });
    const photoRetries = limitRequests({ identifier: 'visual-retry-account', windowMs: 60_000, limit: 6,
      keyGenerator: (_request, response) => response.locals.user.id });
    router.get<{ id: string }>('/mine/:id/matches', reads, async (request, response) => {
      if (activeReads >= 4) {
        response.set('Retry-After', '2').status(503).json({ error: 'Matches temporarily unavailable.' });
        return;
      }
      activeReads++;
      try {
        const result = await matching.get(request.params.id, response.locals.user.id);
        if (result) response.json(result);
        else response.status(404).json({ error: 'Listing not found.' });
      } finally {
        activeReads--;
      }
    });
    router.post<{ id: string }>('/mine/:id/analysis/retry', retries, async (request, response) => {
      const result = await matching.retry(request.params.id, response.locals.user.id);
      switch (result) {
        case 'QUEUED': response.status(202).json({ state: 'PENDING' }); break;
        case 'NOT_FOUND': response.status(404).json({ error: 'Listing not found.' }); break;
        case 'CONFLICT': response.status(409).json({ code: 'ANALYSIS_RETRY_UNAVAILABLE', error: 'Analysis cannot be retried.' }); break;
        case 'UNAVAILABLE': response.status(503).json({ code: 'ANALYSIS_UNAVAILABLE', error: 'Text analysis is unavailable.' }); break;
      }
    });
    router.post<{ id: string }>('/mine/:id/photo-analysis/retry', photoRetries, async (request, response) => {
      const result = await matching.retryPhoto(request.params.id, response.locals.user.id);
      switch (result) {
        case 'QUEUED': response.status(202).json({ state: 'PENDING' }); break;
        case 'NOT_FOUND': response.status(404).json({ error: 'Listing not found.' }); break;
        case 'CONFLICT': response.status(409).json({ code: 'ANALYSIS_RETRY_UNAVAILABLE', error: 'Analysis cannot be retried.' }); break;
        case 'UNAVAILABLE': response.status(503).json({ code: 'ANALYSIS_UNAVAILABLE', error: 'Photo analysis is unavailable.' }); break;
      }
    });
  }

  if (photos) {
    const rawPhoto = express.raw({ type: () => true, limit: maxPhotoBytes, inflate: false });
    const reads = limitRequests({ identifier: 'photo-read-network', windowMs: 60_000, limit: 1200 });
    const uploads = limitRequests({ identifier: 'photo-upload-network', windowMs: 60_000, limit: 90 });
    const accountUploads = limitRequests({
      identifier: 'photo-upload-account', windowMs: 60_000, limit: 8,
      keyGenerator: (_request, response) => response.locals.user.id,
    });
    const uploadAvailable: RequestHandler = (_request, _response, next) => {
      next(photos.canUpload() ? undefined : new PhotoError('PHOTO_STORAGE_UNAVAILABLE'));
    };
    const readPhoto = (own: boolean): RequestHandler<{ id: string }> => async (request, response) => {
      const photo = await photos.reference(request.params.id, own ? response.locals.user.id : undefined);
      if (!photo) {
        response.status(404).json({ error: 'Photo not found.' });
        return;
      }
      const stream = await photos.open(photo.key, photo.bytes);
      response.set({
        'Content-Type': 'image/webp', 'Content-Length': String(photo.bytes),
        'Cross-Origin-Resource-Policy': 'same-origin',
      });
      if (request.method === 'HEAD') {
        stream.destroy();
        response.end();
      } else {
        await pipeline(stream, response, { signal: AbortSignal.timeout(20_000) });
      }
    };
    router.get('/mine/:id/photo', reads, readPhoto(true));
    router.get('/:id/photo', reads, available, readPhoto(false));
    router.put('/:id/photo', uploads, requireAuth, matchDraftAccount, available, uploadAvailable, accountUploads,
      async (request: Request<{ id: string }>, response: Response) => {
        const release = claimPhotoProcessing();
        if (!release) throw new PhotoError('PHOTO_BUSY');
        const owner = response.locals.user.id;
        const id = request.params.id;
        try {
          const version = await photos.prepare(id, owner);
          if (version === null) {
            response.status(404).json({ error: 'Listing not found.' });
            return;
          }
          const deadline = setTimeout(() => request.destroy(), 45_000);
          try {
            await new Promise<void>((resolve, reject) => rawPhoto(request, response, error => error ? reject(error) : resolve()));
          } finally {
            clearTimeout(deadline);
          }
          if (!Buffer.isBuffer(request.body)) throw new PhotoError('PHOTO_FORMAT');
          const listing = await photos.upload(id, owner, request.body, version);
          if (listing) response.json({ listing });
          else response.status(404).json({ error: 'Listing not found.' });
        } finally {
          release();
        }
      });
    router.delete('/:id/photo', requireAuth, matchDraftAccount, available,
      async (request: Request<{ id: string }>, response: Response) => {
        const listing = await photos.remove(request.params.id, response.locals.user.id);
        if (listing) response.json({ listing });
        else response.status(404).json({ error: 'Listing not found.' });
      });
  }

  router.post('/', requireAuth, matchDraftAccount, requireVerified, available, json, async (request: Request, response: Response) => {
    const input = listingInput(request.body);
    if (!input) {
      response.status(400).json({ error: 'Invalid listing fields.' });
      return;
    }
    const listing = await store.create(response.locals.user.id, input);
    response.location(`/api/listings/mine/${listing.id}`).status(201).json({ listing });
  });
  router.put('/:id', requireAuth, matchDraftAccount, available, json, async (request: Request<{ id: string }>, response: Response) => {
    const input = listingInput(request.body);
    if (!input) {
      response.status(400).json({ error: 'Invalid listing fields.' });
      return;
    }
    const listing = await store.update(request.params.id, response.locals.user.id, input);
    if (listing) response.json({ listing });
    else response.status(404).json({ error: 'Listing not found.' });
  });
  router.post('/:id/close', requireAuth, available, async (request: Request<{ id: string }>, response: Response) => {
    const listing = await store.close(request.params.id, response.locals.user.id);
    if (listing) response.json({ listing });
    else response.status(404).json({ error: 'Listing not found.' });
  });
  router.delete('/:id', requireAuth, available, async (request: Request<{ id: string }>, response: Response) => {
    if (await store.remove(request.params.id, response.locals.user.id)) response.status(204).end();
    else response.status(404).json({ error: 'Listing not found.' });
  });

  const handleError: ErrorRequestHandler = (error, request, response, next) => {
    if (error instanceof PhotoError) {
      if (error.code === 'PHOTO_BUSY') response.set('Retry-After', '2');
      if (error.code === 'PHOTO_STORAGE_UNAVAILABLE') logRequestFailure(request, response, 'request_failed', 503, error);
      response.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    if (error instanceof ListingError) {
      if (error.retryAfter !== undefined) response.set('Retry-After', String(error.retryAfter));
      response.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    if (isQueryTimeout(error)) {
      logRequestFailure(request, response, 'request_failed', 503, error);
      response.status(503).json({ error: 'Listings temporarily unavailable.' });
      return;
    }
    switch (error?.type) {
      case 'entity.parse.failed': response.status(400).json({ error: 'Invalid JSON body.' }); break;
      case 'entity.too.large': response.status(413).json({ error: 'Request body is too large.' }); break;
      case 'charset.unsupported':
      case 'encoding.unsupported': response.status(415).json({ error: 'Unsupported request encoding.' }); break;
      default: handleRequestError(error, request, response, next);
    }
  };
  router.use(handleError);
  return router;
}
