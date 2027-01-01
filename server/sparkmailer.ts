import type { Config } from './config';
import { HttpError } from './errors';

export const SSO_COOKIE = 'sparkmailer_sso';

export type SparkUser = { id: string; email: string; name?: string | null; role: string; licenseId?: string | null };

type SparkResult = { user: SparkUser; ssoToken?: string };

function apiUrl(cfg: Config, path: string) {
  return `${cfg.sparkmailerApiUrl}${path}`;
}

function cookieFromSetCookie(headers: Headers): string | undefined {
  const lines = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  const raw = lines.length ? lines : [headers.get('set-cookie') || ''];
  for (const line of raw) {
    const m = line.match(/(?:^|,\s*)sparkmailer_sso=([^;]+)/);
    if (m?.[1]) return decodeURIComponent(m[1]);
  }
  return undefined;
}

async function sparkFetch(cfg: Config, path: string, init: RequestInit, ip?: string): Promise<Response> {
  const headers = new Headers(init.headers);
  if (ip) {
    headers.set('X-Forwarded-For', ip);
    headers.set('X-Real-IP', ip);
  }
  try {
    return await fetch(apiUrl(cfg, path), { ...init, headers });
  } catch {
    throw new HttpError(503, 'Could not reach SparkMailer. Try again in a moment.');
  }
}

async function readError(res: Response, fallback: string) {
  const data = await res.json().catch(() => ({})) as { error?: unknown };
  return typeof data.error === 'string' && data.error.trim() ? data.error : fallback;
}

export async function sparkLogin(cfg: Config, email: string, password: string, ip?: string): Promise<SparkResult> {
  const res = await sparkFetch(cfg, '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  }, ip);
  if (res.status === 401) throw new HttpError(401, await readError(res, 'Invalid email or password'));
  if (res.status === 403) throw new HttpError(403, await readError(res, 'An active license is required. Activate a license to use SparkMailer and InboxIQ.'));
  if (!res.ok) throw new HttpError(res.status >= 500 ? 503 : 400, await readError(res, 'Could not sign in with SparkMailer'));
  const data = await res.json() as { user?: SparkUser };
  if (!data.user?.id) throw new HttpError(503, 'SparkMailer returned an incomplete sign-in response');
  return { user: data.user, ssoToken: cookieFromSetCookie(res.headers) };
}

export async function sparkVerifySso(cfg: Config, token: string, ip?: string): Promise<SparkUser | null> {
  const res = await sparkFetch(cfg, '/api/auth/sso/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `${SSO_COOKIE}=${token}` },
    body: JSON.stringify({ token }),
  }, ip);
  if (res.status === 401) return null;
  if (res.status === 403) throw new HttpError(403, await readError(res, 'An active license is required. Activate a license to use SparkMailer and InboxIQ.'));
  if (!res.ok) return null;
  const data = await res.json() as { user?: SparkUser };
  return data.user?.id ? data.user : null;
}

export function sparkOwner(userId: string) {
  return `spark:${userId}`;
}
