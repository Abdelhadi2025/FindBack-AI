import { evaluationCases } from './french-listings.mjs';
import { holdoutCases } from './french-holdout.mjs';
import { baseline, evaluate, selectSettings } from './scoring-experiments.mjs';
import { embeddingIdentity, openAIEmbed, publicEmbeddingInput } from '../dist/embeddings.js';

const categories = {
  cles: ['KEYS', 'KEYS', 'KEYS', 'OTHER', 'KEYS', 'KEYS'],
  ecouteurs: ['ELECTRONICS', 'ELECTRONICS', 'ELECTRONICS', 'DOCUMENTS', 'ELECTRONICS'],
  sac: ['BAGS', 'BAGS', 'BAGS', 'OTHER', 'BAGS'],
  montre: ['ELECTRONICS', 'ELECTRONICS', 'CLOTHING', 'DOCUMENTS', 'ELECTRONICS', 'ELECTRONICS'],
  echarpe: ['CLOTHING', 'CLOTHING', 'ELECTRONICS', 'ELECTRONICS'],
};
const calibration = evaluationCases().map(({ id, source, candidates }) => ({
  id, source: { ...source, category: categories[id][0] },
  candidates: candidates.map((candidate, index) => ({ ...candidate, category: categories[id][index + 1] })),
}));
const holdout = holdoutCases();
const cache = new Map();
let attempts = 0;
let inputTokens = 0;
let missingUsage = 0;
let dimensions;
let failureStatus;
const embed = openAIEmbed(process.env.OPENAI_API_KEY, async (url, options) => {
  attempts++;
  const response = await fetch(url, options);
  if (!response.ok) failureStatus = response.status;
  else {
    const body = await response.clone().json();
    if (Number.isSafeInteger(body.usage?.prompt_tokens)) inputTokens += body.usage.prompt_tokens;
    else missingUsage++;
  }
  return response;
});

async function vectorize(cases) {
  async function index(record) {
    const input = publicEmbeddingInput(record);
    if (!cache.has(input.key)) cache.set(input.key, await embed(input.text));
    const vector = cache.get(input.key);
    dimensions = vector.length;
    return { ...record, vector };
  }
  const queries = [];
  for (const { id, source, candidates } of cases) {
    const query = await index(source);
    const indexed = [];
    for (const candidate of candidates) indexed.push(await index(candidate));
    queries.push({ id, source: query, candidates: indexed });
  }
  return queries;
}

try {
  if (!process.argv.includes('--openai') || !process.env.OPENAI_API_KEY?.trim()) throw new Error();
  const inputKeys = cases => new Set(cases.flatMap(({ source, candidates }) =>
    [source, ...candidates].map(record => publicEmbeddingInput(record).key)));
  const calibrationKeys = inputKeys(calibration);
  const holdoutKeys = inputKeys(holdout);
  if ([...holdoutKeys].some(key => calibrationKeys.has(key)) || calibrationKeys.size + holdoutKeys.size > 60) throw new Error();
  // With the provider's 8192-token input limit and no retries, 60 requests cost at most USD 0.00984.
  const validation = await vectorize(calibration);
  const settings = {
    baseline,
    thresholds: selectSettings(validation),
    category: selectSettings(validation, { categoryPenalty: 8 }),
    reducedGeography: selectSettings(validation, { geographyWeight: 15 }),
    combined: selectSettings(validation, { geographyWeight: 15, categoryPenalty: 8 }),
    noGeographyAblation: { ...baseline, geographyWeight: 0 },
  };
  const test = await vectorize(holdout);
  const compare = cases => Object.fromEntries(Object.entries(settings).map(([name, value]) => [name, evaluate(cases, value)]));
  console.log(JSON.stringify({ model: embeddingIdentity, dimensions, attempts, inputTokens, missingUsage,
    estimatedCostUSD: inputTokens * 0.02 / 1_000_000, validation: compare(validation), test: compare(test) }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ evaluation: 'failed', attempts, inputTokens, missingUsage, failureStatus,
    error: error.name, transport: error.transient === true }));
  process.exitCode = 1;
}
