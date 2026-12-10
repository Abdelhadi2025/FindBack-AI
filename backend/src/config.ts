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

  return { port, mongoUri };
}
