import { pathToFileURL } from 'node:url';
import { evaluationCases } from './french-listings.mjs';
import { embeddingIdentity, openAIEmbed, publicEmbeddingInput } from '../dist/embeddings.js';
import { rankMatches } from '../dist/matching-score.js';

const [mode, modulePath] = process.argv.slice(2);
const offlineModel = 'Xenova/multilingual-e5-small';
const revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78';

async function evaluator() {
  if (mode === '--openai' && process.env.OPENAI_API_KEY) {
    // This opt-in evaluation only reads the fixed synthetic corpus and makes at most one call per unique text.
    return { embed: openAIEmbed(process.env.OPENAI_API_KEY), model: embeddingIdentity };
  }
  if (mode === '--offline' && modulePath) {
    const { env, pipeline } = await import(pathToFileURL(modulePath).href);
    if (process.env.FINDBACK_EVAL_CACHE) env.cacheDir = process.env.FINDBACK_EVAL_CACHE;
    const extractor = await pipeline('feature-extraction', offlineModel, { dtype: 'q8', device: 'cpu', revision });
    return {
      model: `${offlineModel}@${revision} (q8)`,
      embed: async input => Array.from((await extractor(input, { pooling: 'mean', normalize: true })).data),
    };
  }
  throw new Error('Use --offline <Transformers.js entry file> or explicitly opt in with --openai and a configured key.');
}

function round(value) { return Number(value.toFixed(3)); }

try {
  const { model, embed } = await evaluator();
  const cache = new Map();
  const vectors = async record => {
    const input = publicEmbeddingInput(record);
    if (!input) throw new Error('Invalid synthetic input.');
    if (!cache.has(input.key)) cache.set(input.key, await embed(input.text));
    return { ...record, vector: cache.get(input.key) };
  };
  const thresholds = { textMinimum: 50, overallMinimum: 60 };
  const rows = [];
  let truePositives = 0;
  let falsePositives = 0;
  let positiveCases = 0;
  let topOne = 0;
  let reciprocalRank = 0;
  for (const { id, source, candidates } of evaluationCases()) {
    const query = await vectors(source);
    const indexed = [];
    for (const candidate of candidates) indexed.push(await vectors(candidate));
    const ranked = rankMatches(query, indexed, thresholds);
    if (candidates.some(candidate => candidate.expected)) {
      positiveCases++;
      const position = ranked.findIndex(match => match.candidate.expected) + 1;
      if (position === 1) topOne++;
      if (position) reciprocalRank += 1 / position;
    }
    for (const match of ranked) {
      if (match.candidate.expected) truePositives++;
      else falsePositives++;
    }
    rows.push({ id, candidates: indexed.length, ranking: ranked.map(({ candidate, score, text }) => ({
      id: candidate.id, scenario: candidate.scenario, expected: candidate.expected, score: round(score), text: round(text),
    })) });
  }
  console.log(JSON.stringify({ model, thresholds, uniqueInputs: cache.size, positiveCases, topOne, truePositives, falsePositives,
    precision: truePositives + falsePositives ? round(truePositives / (truePositives + falsePositives)) : null,
    recall: round(truePositives / positiveCases), meanReciprocalRank: round(reciprocalRank / positiveCases), rows }, null, 2));
} catch (error) {
  // Provider and transport errors may contain request metadata, so this script keeps failures generic.
  console.error('Evaluation could not complete (' + error.name + ').');
  process.exitCode = 1;
}
