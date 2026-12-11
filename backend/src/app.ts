import express from 'express';
import { extname, join } from 'node:path';
import { createAuth, requireVerifiedEmail, type AuthOptions } from './auth.js';
import { apiOrigin, handleRequestError, requestCorrelation, securityHeaders } from './security.js';
import { createListingRoutes } from './listing-routes.js';
import type { ListingStore } from './listing.js';
import type { PhotoService } from './photo-service.js';
import type { ListingMatching } from './listing-matching.js';

interface AppOptions {
  origin: string;
  secure: boolean;
  renderProxy?: boolean;
  auth?: Omit<AuthOptions, 'secure'>;
  listings?: { store: ListingStore; ready: () => boolean; photos?: PhotoService; matching?: ListingMatching };
}

export function createApp(
  angularDirectory: string,
  databaseReady: () => boolean,
  { origin, secure, renderProxy, auth, listings }: AppOptions = { origin: 'http://localhost:3000', secure: false },
) {
  const app = express();
  app.disable('x-powered-by');
  if (secure) app.set('env', 'production');
  // Public Render ingress is Cloudflare followed by Render's forwarding layers.
  if (renderProxy) app.set('trust proxy', 3);
  app.use(securityHeaders(secure));
  app.use('/api', requestCorrelation, apiOrigin(origin));

  app.get('/api/health', (_request, response) => {
    const connected = databaseReady();
    const ready = connected && (!listings || listings.ready());
    response.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'unavailable',
      database: connected ? 'connected' : 'unavailable',
    });
  });

  const authentication = auth && createAuth({ ...auth, secure });
  if (authentication) app.use('/api/auth', authentication.router);
  if (listings) {
    const requireAuth = authentication?.requireAuth ?? [(_request, response) => {
      response.status(401).json({ error: 'Authentication required.' });
    }] satisfies import('express').RequestHandler[];
    app.use('/api/listings', createListingRoutes(listings.store, listings.ready, requireAuth, listings.photos, listings.matching,
      requireVerifiedEmail(auth?.email?.enforce === true)));
  }

  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'Endpoint not found.' });
  });

  app.use(express.static(angularDirectory, { index: false }));
  app.get('/{*path}', (request, response, next) => {
    if (extname(request.path) || !request.accepts('html')) {
      next();
      return;
    }

    if (['/verifier-email', '/reinitialiser-mot-de-passe'].includes(request.path)) {
      response.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    }
    response.sendFile(join(angularDirectory, 'index.html'));
  });
  app.use(handleRequestError);

  return app;
}
