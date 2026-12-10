import express, { type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express';
import { campusZones, listingCategories, listingTypes, publicListingOptions, type ListingType } from './listing-options.js';
import type { ListingInput, ListingPageQuery, ListingStore } from './listing.js';
import { ListingError, minimumEventDate, validEventDate } from './listing-service.js';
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

export function createListingRoutes(store: ListingStore, ready: () => boolean, requireAuth: RequestHandler[]) {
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
  router.get('/options', (_request, response) => { response.json({ ...publicListingOptions, minimumEventDate }); });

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

  router.post('/', requireAuth, matchDraftAccount, available, json, async (request: Request, response: Response) => {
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
