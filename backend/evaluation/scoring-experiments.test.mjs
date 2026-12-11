import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baseline, evaluate, selectSettings } from './scoring-experiments.mjs';

const source = { id: 'lost', owner: 'first', type: 'LOST', status: 'ACTIVE', eventDate: '2026-03-16',
  location: { latitude: 43.61714, longitude: 7.06451 }, category: 'KEYS', vector: [1, 0] };
const found = { ...source, owner: 'second', type: 'FOUND', vector: [0.8, 0.6] };

test('pair metrics count misses and false suggestions on no-match queries', () => {
  const expected = { ...found, id: 'true', expected: true };
  const decoy = { ...found, id: 'false', vector: [1, 0] };
  const missed = { ...expected, id: 'missed', eventDate: '2026-03-15' };
  const report = evaluate([
    { source, candidates: [expected, decoy] },
    { source, candidates: [missed] },
    { source, candidates: [decoy] },
  ], baseline);
  assert.deepEqual([report.tp, report.fp, report.fn], [1, 2, 1]);
  assert.deepEqual([report.precision, report.recall, report.f1], [1 / 3, 0.5, 0.4]);
  assert.deepEqual([report.top1, report.mrr], [0, 0.25]);
  assert.equal(report.rows[1].pairs[0].eligible, false);
});

test('category penalties keep OTHER neutral and geography changes remote eligibility', () => {
  const remote = { ...found, id: 'remote', expected: true, category: 'OTHER',
    location: { ...source.location, latitude: 44.1 } };
  const incompatible = { ...found, id: 'incompatible', category: 'BAGS' };
  const cases = [{ source, candidates: [remote, incompatible] }];
  assert.deepEqual(evaluate(cases, baseline).rows[0].ranking, ['incompatible']);
  const variant = evaluate(cases, { ...baseline, geographyWeight: 0, categoryPenalty: 8 });
  assert.deepEqual(variant.rows[0].ranking, ['remote', 'incompatible']);
  assert.equal(variant.rows[0].pairs[0].incompatible, false);
  assert.equal(variant.rows[0].pairs[1].incompatible, true);
});

test('threshold selection uses deterministic validation tie breaks without mutating defaults', () => {
  const cases = [{ source, candidates: [{ ...found, id: 'true', expected: true }] }];
  assert.deepEqual(selectSettings(cases), baseline);
  assert.deepEqual(selectSettings(cases, { categoryPenalty: 8 }), { ...baseline, categoryPenalty: 8 });
});
