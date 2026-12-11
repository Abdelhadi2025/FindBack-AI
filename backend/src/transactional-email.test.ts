import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readEmailConfig, resendEmail } from './transactional-email.js';

test('email delivery and enforcement require independent explicit opt-ins', () => {
  assert.equal(readEmailConfig({}), undefined);
  assert.throws(() => readEmailConfig({ EMAIL_VERIFICATION_REQUIRED: 'true' }), /requires ACCOUNT_EMAIL_ENABLED/);
  assert.throws(() => readEmailConfig({ ACCOUNT_EMAIL_ENABLED: 'true' }), /requires RESEND_API_KEY and EMAIL_FROM/);
  const config = readEmailConfig({ ACCOUNT_EMAIL_ENABLED: 'true', RESEND_API_KEY: 'test-fixture', EMAIL_FROM: 'accounts@example.test' });
  assert.equal(config?.enforce, false);
  assert.equal(readEmailConfig({ ACCOUNT_EMAIL_ENABLED: 'true', EMAIL_VERIFICATION_REQUIRED: 'true',
    RESEND_API_KEY: 'test-fixture', EMAIL_FROM: 'accounts@example.test' })?.enforce, true);
});

test('the HTTPS adapter sends only the configured message and suppresses raw provider error bodies', async () => {
  let requests = 0;
  const send = resendEmail('test-fixture', 'accounts@example.test', async (url, init) => {
    requests++;
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(init?.method, 'POST');
    assert.equal(init?.redirect, 'error');
    assert(init?.signal);
    assert.deepEqual(JSON.parse(String(init?.body)), {
      from: 'accounts@example.test', to: 'recipient@example.test', subject: 'Vérification', text: 'Contenu synthétique',
    });
    return new Response('private provider diagnostics', { status: requests === 1 ? 200 : 429 });
  });
  const message = { to: 'recipient@example.test', subject: 'Vérification', text: 'Contenu synthétique' };
  await send(message);
  await assert.rejects(send(message), { message: 'Transactional email delivery rejected.' });
  assert.equal(requests, 2);
});
