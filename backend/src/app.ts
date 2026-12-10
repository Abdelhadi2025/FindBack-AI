import express from 'express';
import { extname, join } from 'node:path';
import { createAuth, type AuthOptions } from './auth.js';

export function createApp(
  angularDirectory: string,
  databaseReady: () => boolean,
  auth?: AuthOptions,
  renderProxy = false,
) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_request, response) => {
    const ready = databaseReady();
    response.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'unavailable',
      database: ready ? 'connected' : 'unavailable',
    });
  });

  if (renderProxy) app.set('trust proxy', 1);
  if (auth) app.use('/api/auth', createAuth(auth).router);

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

  return app;
}
