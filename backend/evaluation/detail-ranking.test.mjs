import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { detailRankingPolicy, multimodalPolicy } from '../dist/matching-score.js';
import { dataset } from './detail-ranking-corpus.mjs';

test('the frozen photo-derived profile preserves baseline candidates and improves held-out ordering', async () => {
  const selected = JSON.parse(await readFile(new URL('./detail-ranking-selected.json', import.meta.url), 'utf8'));
  assert.deepEqual(detailRankingPolicy, { ...multimodalPolicy, ...selected });
  const identities = cases => new Set(cases.flatMap(({ source, candidates }) =>
    [source, ...candidates].filter(item => item.photoId).map(item => dataset.sources[item.photoId].identity)));
  const train = identities(dataset.validation);
  assert([...identities(dataset.test)].every(identity => !train.has(identity)));
  const runner = fileURLToPath(new URL('./run-detail-ranking.mjs', import.meta.url));
  const { frozenTest } = JSON.parse(execFileSync(process.execPath, [runner, '--frozen-test'], { encoding: 'utf8' }));
  assert(frozenTest.baselineMembershipPreserved);
  assert.equal(frozenTest.selected.recall, frozenTest.baseline.recall);
  assert.equal(frozenTest.selected.fp, frozenTest.baseline.fp);
  assert(frozenTest.selected.top1 > frozenTest.baseline.top1);
  assert(frozenTest.selected.mrr > frozenTest.baseline.mrr);
});
