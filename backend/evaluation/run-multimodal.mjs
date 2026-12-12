import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { assessObject, incompatibleObjects } from '../dist/object-taxonomy.js';
import { diagnosticVisualWeights, rankMatches } from '../dist/matching-score.js';
import { validatedCurrentVisual } from '../dist/visual-analysis.js';
import { validation, test } from './multimodal-corpus.mjs';
import { summarize } from './pilot-metrics.mjs';

const freeze = JSON.parse(await readFile(new URL('./multimodal-freeze.json', import.meta.url), 'utf8'));
const corpus = await readFile(new URL('./multimodal-corpus.mjs', import.meta.url), 'utf8');
const hash = createHash('sha256').update(corpus.replace(/\r\n/g, '\n')).digest('hex');
if (hash !== freeze.corpusSha256) throw new Error('Frozen multimodal corpus changed.');
const baseline = { textMinimum: 50, overallMinimum: 60 };
const location = { latitude: 43.61714, longitude: 7.06451 };
const otherZone = { latitude: 43.61517, longitude: 7.07151 };
const candidatesFor = cases => cases.map(([id, title, photo, candidates]) => {
  const source = item(id, title, photo, 1, 'LOST', 0);
  return { id, source, candidates: candidates.map(([name, attributes, text, expected, days, remote], index) =>
    ({ ...item(`${id}-${index + 1}`, name, attributes, text, 'FOUND', days, remote), expected })) };
});

function item(id, title, photo, cosine, type, days, remote) {
  const visualAttributes = validatedCurrentVisual(photo) ?? undefined;
  if (photo && !visualAttributes) throw new Error(`Invalid fixture attributes for ${id}.`);
  return { id, owner: id, type, status: 'ACTIVE', eventDate: new Date(Date.UTC(2026, 2, 1 + days)).toISOString().slice(0, 10),
    location: remote ? otherZone : location, vector: [cosine, Math.sqrt(1 - cosine ** 2)], visualAttributes,
    object: assessObject(title, '', visualAttributes) };
}

function run(cases, minima, policy) {
  const rows = cases.map(({ id, source, candidates }) => {
    const ranked = rankMatches(source, candidates, minima, policy).map(match => match.candidate.id);
    const pairs = candidates.map(candidate => ({ id: candidate.id, expected: candidate.expected, returned: ranked.includes(candidate.id),
      incompatible: incompatibleObjects(source.object, candidate.object) }));
    return { id, positive: candidates.some(candidate => candidate.expected),
      rank: ranked.findIndex(candidateId => pairs.find(pair => pair.id === candidateId).expected) + 1, pairs };
  });
  return { ...summarize(rows), rows,
    categoryFalseExclusions: policy?.categoryGate ? rows.flatMap(row => row.pairs).filter(pair => pair.expected && pair.incompatible).length : 0,
    incompatibleFalsePositives: rows.flatMap(row => row.pairs).filter(pair => !pair.expected && pair.returned && pair.incompatible).length,
    noMatchQueriesWithSuggestions: rows.filter(row => !row.positive && row.pairs.some(pair => pair.returned)).length };
}

function lostBaselineMatches(reference, challenger) {
  return reference.rows.flatMap((row, i) => row.pairs.filter((pair, j) =>
    pair.expected && pair.returned && !challenger.rows[i].pairs[j].returned).map(pair => pair.id));
}
function metrics({ rows, ...summary }, reference) {
  return { ...summary, baselineTrueMatchesLost: lostBaselineMatches(reference, { rows }) };
}

const fit = candidatesFor(validation);
const reference = run(fit, baseline);
const gateOnly = { categoryGate: true, objectMinimum: 0 };
const grid = freeze.textMinimum.flatMap(textMinimum => freeze.overallMinimum.flatMap(overallMinimum =>
  freeze.objectMinimum.flatMap(objectMinimum => freeze.visualProfiles.map(profile => {
    const minima = { textMinimum, overallMinimum };
    const policy = { ...gateOnly, objectMinimum, ...(profile === 'diagnostic' && { visualWeights: diagnosticVisualWeights }) };
    return { minima, policy, profile, result: run(fit, minima, policy) };
  }))));
const thresholdChanges = ({ minima }) => Number(minima.textMinimum !== baseline.textMinimum) + Number(minima.overallMinimum !== baseline.overallMinimum);
const winner = grid.filter(entry => !lostBaselineMatches(reference, entry.result).length)
  .sort((a, b) => b.result.f1 - a.result.f1 || b.result.mrr - a.result.mrr || b.result.top1 - a.result.top1 ||
    thresholdChanges(a) - thresholdChanges(b) || a.policy.objectMinimum - b.policy.objectMinimum ||
    Number(a.profile !== 'uniform') - Number(b.profile !== 'uniform'))[0];
if (!winner) throw new Error('No validation profile preserved baseline true matches.');
const variants = (cases, ref) => ({
  baseline: metrics(ref, ref),
  categoryGate: metrics(run(cases, baseline, gateOnly), ref),
  selected: metrics(run(cases, winner.minima, winner.policy), ref),
});
const output = { gridSize: grid.length, selected: { minima: winner.minima, policy: winner.policy, profile: winner.profile },
  validation: variants(fit, reference) };
if (process.argv.includes('--exploratory')) {
  // Sensitivity checks after selection are reported on validation only and cannot change the frozen profile.
  output.validationExploratory = {
    partialSetOverlap: metrics(run(fit, winner.minima, { ...winner.policy, partialSets: true }), reference),
    excludeCategoryWeight: metrics(run(fit, winner.minima, { ...winner.policy,
      visualWeights: { ...diagnosticVisualWeights, category: 0 } }), reference),
  };
}
if (process.argv.includes('--frozen-test')) {
  const selected = JSON.parse(await readFile(new URL('./multimodal-selected.json', import.meta.url), 'utf8'));
  if (JSON.stringify(output.selected) !== JSON.stringify(selected)) throw new Error('Validation selection differs from the frozen profile.');
  const heldOut = candidatesFor(test);
  output.frozenTest = variants(heldOut, run(heldOut, baseline));
}
console.log(JSON.stringify(output, null, 2));
if (output.frozenTest?.selected.baselineTrueMatchesLost.length) process.exitCode = 1;
