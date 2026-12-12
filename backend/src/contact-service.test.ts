import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContactError, parseDecision, parseSend } from './contact-service.js';

const sourceListing = '000000000000000000000001';
const targetListing = '000000000000000000000002';
const accountId = '000000000000000000000003';
const form = { sourceListing, targetListing, accountId, message: '  <b>Bonjour</b>  ' };

test('contact input keeps literal text, bounds both fields and rejects email in free text', () => {
  assert.deepEqual(parseSend(form), { ...form, message: '<b>Bonjour</b>', evidence: '', shareEmail: undefined });
  for (const patch of [{ accountId: 'invalid' }, { message: ' ' }, { message: 'x'.repeat(501) },
    { evidence: 'x'.repeat(301) }, { recipient: accountId }, { shareEmail: true }, { evidence: 'hello\u0000' }]) {
    assert.throws(() => parseSend({ ...form, ...patch }), (error: unknown) =>
      error instanceof ContactError && error.code === 'CONTACT_INVALID');
  }
  assert.throws(() => parseSend({ ...form, evidence: 'account@example.test' }), (error: unknown) =>
    error instanceof ContactError && error.code === 'CONTACT_MESSAGE_EMAIL');
});

test('acceptance permits optional individual consent and other decisions reject it', () => {
  const request = { accountId, shareEmail: 'fixture@example.test' };
  assert.deepEqual(parseDecision({ accountId }, true), { accountId, shareEmail: undefined });
  assert.deepEqual(parseDecision(request, true), request);
  assert.throws(() => parseDecision(request, false), ContactError);
  assert.throws(() => parseDecision({ accountId, status: 'ACCEPTED' }, true), ContactError);
});
