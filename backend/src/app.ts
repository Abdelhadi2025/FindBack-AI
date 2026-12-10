import express from 'express';
import { extname, join } from 'node:path';
import { createAuth, type AuthOptions } from './auth.js';
import { apiOrigin, handleRequestError, securityHeaders } from './security.js';

interface AppOptions {
  origin: string;
  secure: boolean;
  renderProxy?: boolean;
  auth?: Omit<AuthOptions, 'secure'>;
}

export function createApp(
  angularDirectory: string,
  databaseReady: () => boolean,
  { origin, secure, renderProxy, auth }: AppOptions = { origin: 'http://localhost:3000', secure: false },
) {
  const app = express();
  app.disable('x-powered-by');
  if (secure) app.set('env', 'production');
  // Public Render ingress is Cloudflare followed by Render's forwarding layers.
  if (renderProxy) app.set('trust proxy', 3);
  app.use(securityHeaders(secure));
  app.use('/api', apiOrigin(origin));

  app.get('/api/health', (_request, response) => {
    const ready = databaseReady();
    response.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'unavailable',
      database: ready ? 'connected' : 'unavailable',
    });
  });

  if (auth) app.use('/api/auth', createAuth({ ...auth, secure }).router);

  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'Endpoint not found.' });
  });

  app.use(express.static(angularDirectory, { index: false }));
  app.get('/{*path}', (request, response, next) => {
    if (extname(request.path) || !request.accepts('html')) {
      next();
      return;
    }

    response.sendFile(join(angularDirectory, 'index.html'));
  });
  app.use(handleRequestError);

  return app;
}
