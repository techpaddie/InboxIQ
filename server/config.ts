import path from 'node:path';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';

export interface Config {
  production: boolean;
  host: string;
  port: number;
  dataDir: string;
  passwordHash: string;
  sessionSecret: string;
  secureCookies: boolean;
  trustProxy: boolean;
  smtpHelo: string;
  smtpFrom: string;
  smtpEnabledDefault: boolean;
  dnsServers: string[];
  webDir: string;
  publicUrl?: string;
  sparkmailerApiUrl: string;
  sparkmailerCookieDomain: string;
  sparkmailerActivateUrl: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const dataDir = path.resolve(env.DATA_DIR || 'data');
  const passwordHash = (env.PASSWORD_HASH || '').trim();
  const sparkmailerApiUrl = (env.SPARKMAILER_API_URL || '').trim().replace(/\/+$/, '');
  let sessionSecret = (env.SESSION_SECRET || '').trim();

  if (production) {
    if (!sparkmailerApiUrl && !passwordHash) {
      throw new Error('PASSWORD_HASH is required in production unless SPARKMAILER_API_URL is set. Generate one with: node dist/server/cli.js hash-password');
    }
    if (sessionSecret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters in production.');
  }
  fs.mkdirSync(dataDir, { recursive: true });
  if (!sessionSecret) {
    const file = path.join(dataDir, 'session.secret');
    if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
    sessionSecret = fs.readFileSync(file, 'utf8').trim();
  }

  const publicUrl = (env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  let sparkmailerCookieDomain = (env.SPARKMAILER_COOKIE_DOMAIN || '').trim();
  if (!sparkmailerCookieDomain && publicUrl) {
    try {
      const host = new URL(publicUrl).hostname.replace(/^www\./, '');
      const parts = host.split('.');
      if (parts.length >= 3) sparkmailerCookieDomain = `.${parts.slice(-2).join('.')}`;
    } catch { /* leave unset */ }
  }

  return {
    production,
    host: env.HOST || '127.0.0.1',
    port: Number(env.PORT || 3001),
    dataDir,
    passwordHash,
    sessionSecret,
    secureCookies: env.SECURE_COOKIES ? env.SECURE_COOKIES === 'true' : production,
    trustProxy: env.TRUST_PROXY === 'true',
    smtpHelo: env.SMTP_HELO || '',
    smtpFrom: env.SMTP_FROM || '',
    smtpEnabledDefault: env.SMTP_ENABLED === 'true',
    dnsServers: (env.DNS_SERVERS || '').split(',').map((s) => s.trim()).filter(Boolean),
    webDir: path.resolve(env.WEB_DIR || 'dist/web'),
    publicUrl,
    sparkmailerApiUrl,
    sparkmailerCookieDomain,
    sparkmailerActivateUrl: (env.SPARKMAILER_ACTIVATE_URL || 'https://www.sparkmailr.app/activate').trim(),
  };
}
