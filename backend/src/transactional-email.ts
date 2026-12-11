export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export type SendEmail = (message: EmailMessage) => Promise<void>;

export function readEmailConfig(env: NodeJS.ProcessEnv) {
  function flag(name: string) {
    const value = env[name] ?? 'false';
    if (value !== 'false' && value !== 'true') throw new Error(`Invalid ${name}.`);
    return value === 'true';
  }
  const enabled = flag('ACCOUNT_EMAIL_ENABLED');
  const enforce = flag('EMAIL_VERIFICATION_REQUIRED');
  if (enforce && !enabled) throw new Error('EMAIL_VERIFICATION_REQUIRED requires ACCOUNT_EMAIL_ENABLED.');
  if (!enabled) return undefined;
  const key = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!key || /\s/.test(key) || !from || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(from)) {
    throw new Error('Account email requires RESEND_API_KEY and EMAIL_FROM.');
  }
  return { key, from, enforce };
}

export function resendEmail(key: string, from: string, fetcher = fetch): SendEmail {
  return async message => {
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, ...message }),
    });
    void response.body?.cancel().catch(() => undefined);
    if (!response.ok) throw new Error('Transactional email delivery rejected.');
  };
}
