import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPhotoReadiness, UnsafePhotoBucketError } from './photo-readiness.js';

test('refreshes validity, preserves reads during outages, and fails closed on unsafe configuration', async () => {
  let time = 0;
  let failure: Error | undefined = new Error('simulated timeout');
  const readiness = createPhotoReadiness(async () => { if (failure) throw failure; }, () => time);
  assert.equal(await readiness.refresh(), 'transient');
  assert(!readiness.canRead() && !readiness.canUpload());

  failure = undefined;
  assert.equal(await readiness.refresh(), 'ready');
  time += 60_000;
  assert.equal(await readiness.refresh(), 'ready');
  time += 240_001;
  failure = new Error('simulated network error');
  assert.equal(await readiness.refresh(), 'transient');
  assert(readiness.canRead() && readiness.canUpload());
  time += 60_000;
  assert(readiness.canRead() && !readiness.canUpload());

  failure = new UnsafePhotoBucketError();
  assert.equal(await readiness.refresh(), 'unsafe');
  assert(!readiness.canRead() && !readiness.canUpload());
  failure = new Error('still unavailable');
  assert.equal(await readiness.refresh(), 'transient');
  assert(!readiness.canRead() && !readiness.canUpload());
  failure = undefined;
  assert.equal(await readiness.refresh(), 'ready');
  assert(readiness.canRead() && readiness.canUpload());
});
