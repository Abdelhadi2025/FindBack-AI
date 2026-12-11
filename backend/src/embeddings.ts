import { createHash } from 'node:crypto';

export const embeddingModel = 'text-embedding-3-small';
export const embeddingDimensions = 512;
// Increment when normalization, redaction, or serialization changes. The identity
// namespaces cached vectors and determines which stored analysis is current.
export const embeddingPreprocessingVersion = 'public-text-v1';
export const embeddingIdentity = `${embeddingModel}:${embeddingDimensions}:${embeddingPreprocessingVersion}`;
export const embeddingTimeoutMs = 8_000;

export function readMatchingConfig(env: NodeJS.ProcessEnv) {
  function number(name: string, fallback: number, min: number, max: number, integer = true) {
    const raw = env[name];
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (!/^\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(value) || value < min || value > max ||
        (integer && !Number.isInteger(value))) throw new Error(`Invalid ${name}.`);
    return value;
  }
  const enabled = env.AI_EMBEDDINGS_ENABLED ?? 'false';
  if (!['true', 'false'].includes(enabled)) throw new Error('Invalid AI_EMBEDDINGS_ENABLED.');
  const key = env.OPENAI_API_KEY?.trim();
  return {
    key: enabled === 'true' && key && !/\s/.test(key) ? key : undefined,
    requested: enabled === 'true',
    textMinimum: number('MATCH_MIN_TEXT_SCORE', 50, 0, 100, false),
    overallMinimum: number('MATCH_MIN_OVERALL_SCORE', 60, 0, 100, false),
    callsPerDay: number('AI_EMBEDDING_CALLS_PER_DAY', 150, 1, 1000),
    callsPerAccountPerDay: number('AI_EMBEDDING_CALLS_PER_ACCOUNT_PER_DAY', 30, 1, 1000),
  };
}

export function publicEmbeddingInput({ title, description }: { title: string; description: string }) {
  const redact = (value: string) => value.normalize('NFC')
    .replace(/https?:\/\/[^\s]+/gi, ' ')
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}\p{N}-]+/gu, ' ')
    .replace(/(?:\+|00)?\d(?:[ .()\-]*\d){8,}/g, ' ')
    .replace(/[\p{Cc}\s]+/gu, ' ').trim();
  const cleanTitle = redact(title);
  const cleanDescription = redact(description);
  const text = JSON.stringify({ title: cleanTitle, description: cleanDescription });
  if ((!cleanTitle && !cleanDescription) || Buffer.byteLength(text) > 8192) return null;
  return { text, key: createHash('sha256').update(embeddingIdentity + '\0' + text).digest('hex') };
}

export class EmbeddingError extends Error {
  constructor(readonly transient: boolean) { super('Embedding request failed.'); }
}

export type Embed = (input: string) => Promise<number[]>;

export function validEmbedding(value: unknown): value is number[] {
  return Array.isArray(value) && value.length === embeddingDimensions &&
    value.every(number => typeof number === 'number' && Number.isFinite(number) && Math.abs(number) <= 1) &&
    value.some(number => number !== 0);
}

async function embeddingResponse(response: Response): Promise<unknown> {
  if (!response.body) throw new EmbeddingError(false);
  const limit = 64 * 1024;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      throw new EmbeddingError(false);
    }
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks, bytes).toString('utf8')); }
  catch { throw new EmbeddingError(false); }
}

export function openAIEmbed(key: string, fetcher = fetch): Embed {
  return async input => {
    try {
      const response = await fetcher('https://api.openai.com/v1/embeddings', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(embeddingTimeoutMs),
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: embeddingModel, dimensions: embeddingDimensions, encoding_format: 'float', input }),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        throw new EmbeddingError([408, 429].includes(response.status) || response.status >= 500);
      }
      const payload = await embeddingResponse(response) as { model?: unknown; data?: { index?: unknown; embedding?: unknown }[] } | null;
      const item = payload?.data?.[0];
      if (payload?.model !== embeddingModel || !Array.isArray(payload.data) || payload.data.length !== 1 ||
          item?.index !== 0 || !validEmbedding(item.embedding)) throw new EmbeddingError(false);
      return item.embedding;
    } catch (error) {
      if (error instanceof EmbeddingError) throw error;
      throw new EmbeddingError(true);
    }
  };
}
