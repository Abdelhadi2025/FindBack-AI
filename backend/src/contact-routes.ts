import express, { type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express';
import { ContactError, contactId, parseDecision, parseSend, type createContactService } from './contact-service.js';
import { isQueryTimeout, limitRequests } from './security.js';
import type { PublicUser } from './user.js';

export function createContactRoutes(service: ReturnType<typeof createContactService>, ready: () => boolean,
  requireAuth: RequestHandler[], requireVerified: RequestHandler) {
  const router = express.Router();
  const user = (response: Response) => response.locals.user as PublicUser;
  const json = express.json({ limit: '8kb' });
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  router.use(limitRequests({ identifier: 'contact-network', windowMs: 60_000, limit: 120 }), requireAuth, requireVerified);
  router.use(limitRequests({ identifier: 'contact-account', windowMs: 60_000, limit: 60,
    keyGenerator: (_request, response) => user(response).id }));
  router.use((_request, response, next) => {
    if (ready()) next();
    else response.status(503).json({ error: 'Demandes temporairement indisponibles.' });
  });
  router.param('id', (_request, _response, next, id: string) => next(contactId.test(id) ? undefined : new ContactError('CONTACT_NOT_FOUND')));
  router.get('/', async (request, response) => {
    const { direction, before } = request.query;
    if ((direction !== 'incoming' && direction !== 'outgoing') ||
        (before !== undefined && (typeof before !== 'string' || !contactId.test(before)))) throw new ContactError('CONTACT_INVALID');
    response.json(await service.list(user(response), direction, before));
  });
  router.get('/sources/:id', async (request: Request<{ id: string }>, response) => {
    response.json(await service.sources(user(response), request.params.id));
  });
  router.post('/', json, async (request: Request, response: Response) => {
    response.status(201).json(await service.send(user(response), parseSend(request.body)));
  });
  router.get('/:id', async (request: Request<{ id: string }>, response) => {
    response.json(await service.get(user(response), request.params.id));
  });
  for (const decision of ['accept', 'reject', 'cancel'] as const) {
    router.post('/:id/' + decision, json, async (request: Request<{ id: string }>, response) => {
      response.json(await service.decide(user(response), request.params.id, decision, parseDecision(request.body, decision === 'accept')));
    });
  }
  const errors: ErrorRequestHandler = (error, _request, response, next) => {
    if (error instanceof ContactError) {
      if (error.retryAfter) response.set('Retry-After', String(error.retryAfter));
      response.status(error.status).json({ code: error.code, error: error.message });
    } else if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
      response.status(error.type === 'entity.too.large' ? 413 : 400).json({ error: 'Données invalides.' });
    } else if (isQueryTimeout(error)) {
      response.status(503).json({ error: 'Demandes temporairement indisponibles.' });
    } else next(error);
  };
  router.use(errors);
  return router;
}
