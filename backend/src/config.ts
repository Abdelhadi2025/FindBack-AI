export function readConfig(env: NodeJS.ProcessEnv) {
  const port = Number(env.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const mongoUri = env.MONGODB_URI?.trim();
  if (mongoUri && !/^mongodb(\+srv)?:\/\/[^\s]+$/.test(mongoUri)) {
    throw new Error('MONGODB_URI must be a MongoDB connection URI.');
  }
  if (env.NODE_ENV === 'production' && !mongoUri) {
    throw new Error('MONGODB_URI is required in production.');
  }

  const secret = env.JWT_SECRET || undefined;
  if ((secret !== undefined || env.NODE_ENV === 'production') &&
      (!secret || Buffer.byteLength(secret) < 32 || /\s/.test(secret))) {
    throw new Error('JWT_SECRET must be at least 32 bytes and contain no whitespace.');
  }
  if (!secret) return { port, mongoUri };

  const secure = env.NODE_ENV === 'production';
  const origin = env.APP_ORIGIN ?? env.RENDER_EXTERNAL_URL ?? (secure ? '' : `http://localhost:${port}`);
  try {
    const url = new URL(origin);
    if (url.origin !== origin || (secure ? url.protocol !== 'https:' : !['http:', 'https:'].includes(url.protocol))) {
      throw new Error();
    }
  } catch {
    throw new Error('APP_ORIGIN must be the exact application origin, with HTTPS in production.');
  }

  return { port, mongoUri, auth: { secret, origin, secure } };
}
