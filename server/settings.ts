import type { Settings } from '../shared/types';
import type { Config } from './config';
import type { Store } from './db';
import { bad } from './errors';
import { isValidDomain, normalizeDomain, parseEmail } from './verify/syntax';

const RANGES = {
  smtpPerMinute: [1, 600, 'SMTP checks per minute'],
  smtpPerProviderPerMinute: [1, 600, 'SMTP checks per provider per minute'],
  concurrency: [1, 100, 'Concurrency'],
  perDomainConcurrency: [1, 20, 'Per-domain concurrency'],
  maxRows: [1, 200_000, 'Maximum rows per job'],
} as const;

export function getSettings(store: Store, cfg: Config): Settings {
  return {
    smtpEnabled: cfg.smtpEnabledDefault,
    smtpPerMinute: 5,
    smtpPerProviderPerMinute: 3,
    smtpHelo: cfg.smtpHelo,
    smtpFrom: cfg.smtpFrom,
    concurrency: 20,
    perDomainConcurrency: 4,
    maxRows: 50_000,
    customDisposable: [],
    ...store.getKv<Partial<Settings>>('settings'),
  };
}

export function saveSettings(store: Store, cfg: Config, input: unknown): Settings {
  if (!input || typeof input !== 'object') throw bad('Invalid settings');
  const src = input as Record<string, unknown>;
  const next = getSettings(store, cfg);
  if (typeof src.smtpEnabled === 'boolean') next.smtpEnabled = src.smtpEnabled;
  for (const k of Object.keys(RANGES) as (keyof typeof RANGES)[]) {
    if (src[k] === undefined) continue;
    const [min, max, label] = RANGES[k];
    const v = Number(src[k]);
    if (!Number.isInteger(v) || v < min || v > max) throw bad(`${label} must be a whole number from ${min} to ${max.toLocaleString('en-US')}`);
    next[k] = v;
  }
  if (typeof src.smtpHelo === 'string') {
    const v = src.smtpHelo.trim();
    next.smtpHelo = v ? normalizeDomain(v) : '';
    if (v && !isValidDomain(next.smtpHelo)) throw bad('SMTP hostname must be a full domain name, such as mail.example.com');
  }
  if (typeof src.smtpFrom === 'string') {
    const v = src.smtpFrom.trim();
    const p = parseEmail(v);
    if (v && !p.ok) throw bad('SMTP sender must be a valid email address');
    next.smtpFrom = v ? p.email : '';
  }
  if (Array.isArray(src.customDisposable)) {
    if (src.customDisposable.length > 20_000) throw bad('Too many custom disposable domains');
    const set = new Set<string>();
    for (const raw of src.customDisposable) {
      const v = String(raw).trim();
      if (!v) continue;
      const d = normalizeDomain(v);
      if (!isValidDomain(d)) throw bad(`"${v.slice(0, 80)}" is not a valid domain`);
      set.add(d);
    }
    next.customDisposable = [...set].sort();
  }
  if (next.smtpEnabled && (!next.smtpHelo || !next.smtpFrom)) throw bad('Enter an SMTP hostname and sender address to enable mailbox checks');
  store.setKv('settings', next);
  return next;
}
