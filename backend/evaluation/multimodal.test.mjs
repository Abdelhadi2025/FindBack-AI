import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { multimodalPolicy } from '../dist/matching-score.js';
import { validation, test as heldOut } from './multimodal-corpus.mjs';

test('the frozen multimodal profile is wired into ranking and retains baseline true pairs', async () => {
  const profile = JSON.parse(await readFile(new URL('./multimodal-selected.json', import.meta.url), 'utf8'));
  assert.deepEqual(multimodalPolicy, profile.policy);
  assert(validation.every(([id]) => !heldOut.some(([testId]) => id === testId)));
  const runner = fileURLToPath(new URL('./run-multimodal.mjs', import.meta.url));
  const results = JSON.parse(execFileSync(process.execPath, [runner, '--frozen-test'], { encoding: 'utf8' }));
  for (const { baseline, selected } of [results.validation, results.frozenTest]) {
    assert.deepEqual(selected.baselineTrueMatchesLost, []);
    assert.equal(selected.categoryFalseExclusions, 0);
    assert.equal(selected.recall, baseline.recall);
    assert(selected.incompatibleFalsePositives < baseline.incompatibleFalsePositives);
    assert(selected.fp < baseline.fp);
  }
});
