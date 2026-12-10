import express from 'express';
import { extname, join } from 'node:path';

export function createApp(angularDirectory: string, databaseReady: () => boolean) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_request, response) => {
    const ready = databaseReady();
    response.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'unavailable',
      database: ready ? 'connected' : 'unavailable',
    });
  });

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
