import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { rankMatches, multimodalPolicy } from '../dist/matching-score.js';
import { assessObject } from '../dist/object-taxonomy.js';
import { validatedCurrentVisual } from '../dist/visual-analysis.js';
import { dataset } from './detail-ranking-corpus.mjs';
import { summarize } from './pilot-metrics.mjs';

const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const freeze = JSON.parse(await read('./detail-ranking-freeze.json'));
const hash = createHash('sha256').update((await read('./detail-ranking-corpus.mjs')).replace(/\r\n/g, '\n')).digest('hex');
if (hash !== freeze.corpusSha256) throw new Error('Frozen photo annotation corpus changed.');
const minima = { textMinimum: 50, overallMinimum: 60 };
const location = { latitude: 43.61714, longitude: 7.06451 };

function model(item, id, type) {
  const visualAttributes = validatedCurrentVisual(item.visual) ?? undefined;
  if (item.visual && !visualAttributes) throw new Error(`Invalid photo annotation for ${id}.`);
  const eventDate = new Date(Date.UTC(2026, 2, 1 + item.days)).toISOString().slice(0, 10);
  return { id, owner: id, type, status: 'ACTIVE', eventDate, location,
    vector: [item.cosine, Math.sqrt(1 - item.cosine ** 2)], visualAttributes,
    object: assessObject(item.title, '', visualAttributes), expected: item.expected };
}

function evaluate(cases, detailDiscount) {
  const policy = detailDiscount === undefined ? multimodalPolicy : { ...multimodalPolicy, detailDiscount };
  const rows = cases.map(({ id, source, candidates }) => {
    const target = model(source, id, 'LOST');
    const pool = candidates.map((candidate, index) => model(candidate, `${id}-${index + 1}`, 'FOUND'));
    const ranking = rankMatches(target, pool, minima, policy);
    return {
      id, positive: pool.some(candidate => candidate.expected), rank: ranking.findIndex(row => row.candidate.expected) + 1,
      ordered: ranking.map(row => ({ id: row.candidate.id, expected: row.candidate.expected, flagged: !!row.rankingEvidence })),
      pairs: pool.map(candidate => ({ id: candidate.id, expected: candidate.expected, returned: ranking.some(row => row.candidate.id === candidate.id) })),
    };
  });
  const returned = rows.flatMap(row => row.ordered);
  const firstInNoMatch = rows.filter(row => !row.positive).flatMap(row => row.ordered.slice(0, 1));
  return { ...summarize(rows), flaggedFalsePositives: returned.filter(item => !item.expected && item.flagged).length,
    flaggedTruePositives: returned.filter(item => item.expected && item.flagged).length,
    noMatchWithUnflaggedFirst: firstInNoMatch.filter(item => !item.flagged).length, rows };
}

function membershipUnchanged(baseline, candidate) {
  return baseline.rows.every((row, i) => row.pairs.every((pair, j) => pair.returned === candidate.rows[i].pairs[j].returned));
}
const summary = ({ rows, ...metrics }) => ({ ...metrics, ranks: Object.fromEntries(rows.map(row => [row.id, row.rank])) });
const reference = evaluate(dataset.validation);
const sweep = freeze.discounts.map(discount => ({ discount, result: evaluate(dataset.validation, discount) }));
const selected = sweep.filter(({ result }) => membershipUnchanged(reference, result)).sort((a, b) =>
  b.result.top1 - a.result.top1 || b.result.mrr - a.result.mrr || a.discount - b.discount)[0];
if (!selected) throw new Error('No profile preserved baseline membership.');
const output = { selectedDiscount: selected.discount, validation: { baseline: summary(reference), selected: summary(selected.result),
  sweep: sweep.map(({ discount, result }) => ({ discount, top1: result.top1, mrr: result.mrr })) } };

if (process.argv.includes('--frozen-test')) {
  const saved = JSON.parse(await read('./detail-ranking-selected.json'));
  if (saved.detailDiscount !== selected.discount) throw new Error('Validation result differs from the frozen profile.');
  const base = evaluate(dataset.test);
  const adjustable = evaluate(dataset.test, saved.detailDiscount);
  const preserved = membershipUnchanged(base, adjustable);
  output.frozenTest = { baseline: summary(base), selected: summary(adjustable), baselineMembershipPreserved: preserved };
  if (!preserved || adjustable.top1 < base.top1 || adjustable.mrr < base.mrr) process.exitCode = 1;
}
console.log(JSON.stringify(output, null, 2));
