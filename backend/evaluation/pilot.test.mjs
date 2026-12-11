import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { campusZones } from '../dist/listing-options.js';
import { pilotCorpus, pilotFreeze, inputKeys } from './pilot-corpus.mjs';
import { baseline, chooseOnValidation, configurations, evaluate, pairedIntervals, prepare } from './pilot-metrics.mjs';

test('frozen pilot splits are independent and balance location/date across candidate roles', async () => {
  const corpus = pilotCorpus();
  const frozen = JSON.parse(await readFile(new URL('./pilot-freeze.json', import.meta.url), 'utf8'));
  assert.deepEqual(await pilotFreeze(corpus), frozen);
  const validationKeys = inputKeys(corpus.validation);
  assert.ok([...inputKeys(corpus.test)].every(key => !validationKeys.has(key)));
  assert.equal(configurations.length, 108);
  assert.equal(Math.max(...configurations.map(settings => settings.overallMinimum)), 80);
  for (const cases of Object.values(corpus)) {
    assert.equal(cases.length, 30);
    const zones = new Set(), days = new Set(), byRole = new Map();
    let positiveQueries = 0;
    for (const { source, candidates } of cases) {
      assert.equal(candidates.length, 3);
      assert.ok(campusZones.includes(source.location));
      const positive = candidates.filter(candidate => candidate.expected);
      assert.ok(positive.length <= 1);
      positiveQueries += positive.length;
      assert.ok(candidates.some(candidate => candidate.scenario === 'lookalike' && candidate.category === source.category));
      assert.ok(candidates.some(candidate => candidate.scenario === 'unrelated' && candidate.category !== source.category));
      for (const candidate of candidates) {
        assert.ok(campusZones.includes(candidate.location));
        zones.add(candidate.location.id);
        const gap = (Date.parse(candidate.eventDate) - Date.parse(source.eventDate)) / 86_400_000;
        days.add(gap);
        if (positive.length) {
          const observed = byRole.get(candidate.scenario) ?? [];
          observed.push(`${source.location.id}/${candidate.location.id}/${gap}`);
          byRole.set(candidate.scenario, observed);
        }
      }
    }
    assert.equal(positiveQueries, 24);
    assert.equal(zones.size, 7);
    assert.deepEqual([...days].sort((a, b) => a - b), Array.from({ length: 15 }, (_, i) => i));
    assert.deepEqual(byRole.get('genuine').sort(), byRole.get('lookalike').sort());
    assert.deepEqual(byRole.get('genuine').sort(), byRole.get('unrelated').sort());
  }
});

test('query metrics, validation ordering, and paired bootstrap are deterministic', () => {
  const { validation } = pilotCorpus();
  const cases = prepare(validation.map(({ id, source, candidates }) => ({
    id, source: { ...source, vector: [1, 0] },
    candidates: candidates.map(candidate => ({ ...candidate, vector: candidate.expected ? [1, 0] : [0.6, 0.8] })),
  })));
  const report = evaluate(cases, baseline);
  assert.equal(report.tp, 24);
  assert.equal(report.fp, 66);
  assert.equal(report.fn, 0);
  assert.equal(report.recall, 1);
  assert.equal(report.precision, 24 / 90);
  const selected = chooseOnValidation(cases)[0];
  assert.ok(selected.f1 > report.f1);
  const rows = evaluate(cases, selected.settings).rows;
  assert.deepEqual(pairedIntervals(report.rows, rows, 100), pairedIntervals(report.rows, rows, 100));
  assert.equal(pairedIntervals(report.rows, rows, 100).baseline.recall, null);
  assert.throws(() => pairedIntervals(report.rows, [...rows].reverse(), 100));
});
