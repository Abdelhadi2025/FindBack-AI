import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';

export function limitRequests(options: Partial<Options>) {
  return rateLimit({
    keyGenerator: request => {
      const ip = request.ip;
      return ipKeyGenerator(ip && isIP(ip) ? ip : request.socket.remoteAddress ?? 'unknown');
    },
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_request, response) => {
      response.status(429).json({ error: 'Too many requests. Try again later.' });
    },
    ...options,
  });
}

const policy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

export function securityHeaders(secure: boolean): RequestHandler {
  return (_request, response, next) => {
    response.set({
      'Content-Security-Policy': policy,
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    if (secure) response.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  };
}

export function apiOrigin(origin: string): RequestHandler {
  return (request, response, next) => {
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS' ||
        request.get('Origin') === origin) {
      next();
      return;
    }
    response.set('Cache-Control', 'no-store').status(403).json({ error: 'Origin not allowed.' });
  };
}

export function logRequestFailure(response: Response, event: 'request_failed' | 'session_revocation_unconfirmed') {
  const requestId = randomUUID();
  if (!response.headersSent) response.set('X-Request-Id', requestId);
  console.error(JSON.stringify({ event, requestId }));
}

export const handleRequestError: ErrorRequestHandler = (_error, _request, response, _next) => {
  logRequestFailure(response, 'request_failed');
  if (response.headersSent) {
    // Close an already-started response without passing a raw error to Express logging.
    response.destroy();
    return;
  }
  response.set('Cache-Control', 'no-store').status(500).json({ error: 'Request failed.' });
};
