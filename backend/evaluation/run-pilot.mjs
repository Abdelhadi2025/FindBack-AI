import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { embeddingIdentity, openAIEmbed, publicEmbeddingInput } from '../dist/embeddings.js';
import { inputKeys, pilotCorpus, pilotFreeze } from './pilot-corpus.mjs';
import { baseline, chooseOnValidation, evaluate, pairedIntervals, prepare } from './pilot-metrics.mjs';

const pricePerToken = 0.02 / 1_000_000;
const maxTokensPerInput = 8192;
const maxCostUSD = 0.10;
const usage = { attempts: 0, inputTokens: 0, unknown: 0 };
let httpStatus;
let stage = 'preflight';

async function provider(mode, modulePath, maxRequests) {
  if (mode === '--openai' && process.env.OPENAI_API_KEY?.trim()) {
    let responseCopy;
    let nextRequestAt = 0;
    const embed = openAIEmbed(process.env.OPENAI_API_KEY, async (url, options) => {
      if (usage.attempts >= maxRequests) throw new Error('Request limit reached.');
      await delay(Math.max(0, nextRequestAt - Date.now()));
      nextRequestAt = Date.now() + 700;
      usage.attempts++;
      const response = await fetch(url, options);
      httpStatus = response.status;
      if (response.ok) responseCopy = response.clone();
      return response;
    });
    return { model: embeddingIdentity, embed: async input => {
      try {
        const vector = await embed(input);
        const payload = await responseCopy.json();
        const tokens = payload.usage?.prompt_tokens;
        if (Number.isSafeInteger(tokens) && tokens >= 0 && tokens <= maxTokensPerInput) usage.inputTokens += tokens;
        else usage.unknown++;
        return vector;
      } catch (error) {
        usage.unknown++;
        if (responseCopy && !responseCopy.bodyUsed) void responseCopy.body?.cancel().catch(() => undefined);
        throw error;
      } finally {
        responseCopy = undefined;
      }
    } };
  }
  if (mode === '--offline' && modulePath) {
    const { env, pipeline } = await import(pathToFileURL(modulePath).href);
    if (process.env.FINDBACK_EVAL_CACHE) env.cacheDir = process.env.FINDBACK_EVAL_CACHE;
    const model = 'Xenova/multilingual-e5-small';
    const revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78';
    const extractor = await pipeline('feature-extraction', model, { dtype: 'q8', device: 'cpu', revision });
    return { model: `${model}@${revision} (q8)`, embed: async input =>
      Array.from((await extractor(input, { pooling: 'mean', normalize: true })).data) };
  }
  throw new Error('Use --openai with the local environment or --offline with a Transformers.js entry file.');
}

async function vectorize(cases, embed, cache) {
  async function index(record) {
    const { key, text } = publicEmbeddingInput(record);
    if (!cache.has(key)) cache.set(key, await embed(text));
    return { ...record, vector: cache.get(key) };
  }
  const outputs = [];
  for (const { id, source, candidates } of cases) {
    const indexedSource = await index(source);
    const indexedCandidates = [];
    for (const candidate of candidates) indexedCandidates.push(await index(candidate));
    outputs.push({ id, source: indexedSource, candidates: indexedCandidates });
  }
  return prepare(outputs);
}

try {
  const { validation, test } = pilotCorpus();
  const frozen = JSON.parse(await readFile(new URL('./pilot-freeze.json', import.meta.url), 'utf8'));
  const hashes = await pilotFreeze({ validation, test });
  if (Object.entries(hashes).some(([key, hash]) => frozen[key] !== hash)) throw new Error('Frozen protocol or fixtures changed.');
  const validationKeys = inputKeys(validation), testKeys = inputKeys(test);
  if ([...testKeys].some(key => validationKeys.has(key))) throw new Error('Shared validation/test text.');
  const maxRequests = validationKeys.size + testKeys.size;
  const maximumEstimatedCostUSD = maxRequests * maxTokensPerInput * pricePerToken;
  if (maximumEstimatedCostUSD > maxCostUSD) throw new Error('Budget ceiling exceeded.');
  const [mode, modulePath] = process.argv.slice(2);
  const { model, embed } = await provider(mode, modulePath, maxRequests);
  const cache = new Map();
  stage = 'validation';
  const validationCases = await vectorize(validation, embed, cache);
  const trials = chooseOnValidation(validationCases);
  const selected = trials[0].settings;
  const validationResults = { baseline: evaluate(validationCases, baseline), selected: evaluate(validationCases, selected), trials };
  stage = 'frozen test';
  const testCases = await vectorize(test, embed, cache);
  const baselineResult = evaluate(testCases, baseline);
  const selectedResult = evaluate(testCases, selected);
  console.log(JSON.stringify({ model, dimensions: cache.values().next().value.length, hashes, maxRequests,
    usage: { ...usage, estimatedUSD: usage.inputTokens * pricePerToken,
      upperEstimateUSD: (usage.inputTokens + usage.unknown * maxTokensPerInput) * pricePerToken,
      preflightUSD: mode === '--openai' ? maximumEstimatedCostUSD : 0 },
    validation: validationResults, test: { baseline: baselineResult, selected: selectedResult,
      pairedIntervals: pairedIntervals(baselineResult.rows, selectedResult.rows) } }, null, 2));
} catch (error) {
  // Transport and provider errors can contain metadata. Keep output restricted to counters and status.
  console.error(JSON.stringify({ stage, name: error.name, httpStatus, ...usage,
    upperEstimateUSD: (usage.inputTokens + usage.unknown * maxTokensPerInput) * pricePerToken }));
  process.exitCode = 1;
}
