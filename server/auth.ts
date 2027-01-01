import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from './config';
import type { Store } from './db';
import { bad, HttpError } from './errors';
import { sparkLogin, sparkOwner, sparkVerifySso, SSO_COOKIE, type SparkUser } from './sparkmailer';

export type SessionUser = { name: string | null; email: string };

declare module 'fastify' {
  interface FastifyRequest {
    inboxiqAuthed: boolean;
    inboxiqOwner: string;
    inboxiqLicenseError: string;
    inboxiqUser: SessionUser | null;
  }
}

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, o: object) => Promise<Buffer>;
const PARAMS = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
export const MIN_PASSWORD = 10;

/** Uses ':' separators so the value is safe in .env files and docker compose. */
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32, PARAMS);
  return `scrypt:${salt.toString('hex')}:${key.toString('hex')}`;
}

export const isValidHash = (h: string) => /^scrypt:[0-9a-f]{32}:[0-9a-f]{64}$/.test(h);

export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  if (!isValidHash(hash)) return false;
  const [, salt, key] = hash.split(':');
  const got = await scrypt(pw, Buffer.from(salt, 'hex'), 32, PARAMS);
  return timingSafeEqual(got, Buffer.from(key, 'hex'));
}

const COOKIE = 'inboxiq_session';
const TTL = 7 * 24 * 3600_000;
const PUBLIC = new Set(['/api/login', '/api/session', '/api/setup']);

export function sparkAuthEnabled(cfg: Config) {
  return !!cfg.sparkmailerApiUrl;
}

export function registerAuth(app: FastifyInstance, store: Store, cfg: Config, loginLimit = 8) {
  const spark = sparkAuthEnabled(cfg);
  if (cfg.passwordHash && !isValidHash(cfg.passwordHash)) throw new Error('PASSWORD_HASH is malformed. Generate one with the hash-password command.');
  if (!spark && cfg.production && !cfg.passwordHash) throw new Error('PASSWORD_HASH is required in production.');

  const hash = () => cfg.passwordHash || (cfg.production ? '' : store.getKv<string>('devPasswordHash') ?? '');
  const mac = (v: string) => createHmac('sha256', cfg.sessionSecret).update(v).digest('hex');
  const sid = (req: FastifyRequest) => { const c = req.cookies[COOKIE]; return c ? mac(c) : ''; };
  const fingerprint = (owner: string) => mac(owner === 'local' ? (hash() || 'local') : owner);
  const sessionOwner = (req: FastifyRequest) => {
    const id = sid(req);
    if (!id) return '';
    const owner = store.sessionOwner(id) || '';
    if (!owner || !store.hasSession(id, fingerprint(owner))) return '';
    if (!spark && owner !== 'local') return '';
    if (spark && owner === 'local' && !hash()) return '';
    return owner;
  };
  const cookieOpts = { path: '/', httpOnly: true, sameSite: spark ? 'lax' as const : 'strict' as const, secure: cfg.secureCookies, maxAge: TTL / 1000 };
  const ssoOpts = () => ({
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: cfg.secureCookies,
    maxAge: TTL / 1000,
    ...(cfg.sparkmailerCookieDomain ? { domain: cfg.sparkmailerCookieDomain } : {}),
  });
  const open = (reply: FastifyReply, owner: string) => {
    const token = randomBytes(32).toString('hex');
    store.addSession(mac(token), Date.now() + TTL, fingerprint(owner), owner);
    reply.setCookie(COOKIE, token, cookieOpts);
  };
  const setSso = (reply: FastifyReply, token: string) => {
    reply.setCookie(SSO_COOKIE, token, ssoOpts());
  };
  const clearSso = (reply: FastifyReply) => {
    reply.clearCookie(SSO_COOKIE, { path: '/', ...(cfg.sparkmailerCookieDomain ? { domain: cfg.sparkmailerCookieDomain } : {}) });
  };
  const clientIp = (req: FastifyRequest) => req.ip;
  const localPassword = (req: FastifyRequest) => {
    const pw = (req.body as { password?: unknown } | undefined)?.password;
    if (typeof pw !== 'string' || !pw || pw.length > 1024) throw bad('Enter your password');
    return pw;
  };
  const sparkCredentials = (req: FastifyRequest) => {
    const body = (req.body as { email?: unknown; password?: unknown } | undefined) ?? {};
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !email.includes('@')) throw bad('Enter your SparkMailer email');
    if (!password || password.length > 1024) throw bad('Enter your SparkMailer password');
    return { email, password };
  };

  const profileKey = (owner: string) => `profile:${owner}`;
  const publicUser = (user: SparkUser): SessionUser => ({ name: user.name?.trim() || null, email: user.email });
  const rememberUser = (owner: string, user: SparkUser) => store.setKv(profileKey(owner), publicUser(user));
  const cachedUser = (owner: string) => owner.startsWith('spark:') ? store.getKv<SessionUser>(profileKey(owner)) ?? null : null;

  const attachSso = async (req: FastifyRequest, reply: FastifyReply): Promise<string> => {
    if (!spark) return sessionOwner(req);
    const token = req.cookies[SSO_COOKIE];
    const current = sessionOwner(req);
    if (!token) {
      if (current.startsWith('spark:')) {
        store.deleteSession(sid(req));
        reply.clearCookie(COOKIE, { path: '/' });
        return '';
      }
      return current;
    }
    try {
      const user = await sparkVerifySso(cfg, token, clientIp(req));
      if (!user) {
        if (current.startsWith('spark:')) {
          store.deleteSession(sid(req));
          reply.clearCookie(COOKIE, { path: '/' });
        }
        clearSso(reply);
        return current.startsWith('spark:') ? '' : current;
      }
      const owner = sparkOwner(user.id);
      rememberUser(owner, user);
      req.inboxiqUser = publicUser(user);
      if (current !== owner) open(reply, owner);
      return owner;
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 403) {
        if (current.startsWith('spark:')) {
          store.deleteSession(sid(req));
          reply.clearCookie(COOKIE, { path: '/' });
        }
        clearSso(reply);
        throw err;
      }
      if (current) req.inboxiqUser = cachedUser(current);
      return current;
    }
  };

  app.decorateRequest('inboxiqAuthed', false);
  app.decorateRequest('inboxiqOwner', '');
  app.decorateRequest('inboxiqLicenseError', '');
  app.decorateRequest('inboxiqUser', null);
  app.addHook('onRequest', async (req, reply) => {
    const route = req.routeOptions.url ?? '';
    const path = req.url.split('?')[0];
    req.inboxiqUser = null;
    if (spark && (route === '/api/session' || path === '/api/session')) {
      try {
        req.inboxiqOwner = await attachSso(req, reply);
        req.inboxiqAuthed = !!req.inboxiqOwner;
        if (req.inboxiqAuthed && !req.inboxiqUser) req.inboxiqUser = cachedUser(req.inboxiqOwner);
      } catch (err) {
        req.inboxiqAuthed = false;
        req.inboxiqOwner = '';
        req.inboxiqUser = null;
        if (err instanceof HttpError && err.statusCode === 403) req.inboxiqLicenseError = err.message;
        else throw err;
      }
    } else {
      req.inboxiqOwner = sessionOwner(req);
      req.inboxiqAuthed = !!req.inboxiqOwner;
    }
    if (!route.startsWith('/api') && !path.startsWith('/api')) return;
    if (!spark && !cfg.production && !cfg.passwordHash && !['127.0.0.1', 'localhost', '[::1]'].includes(req.hostname)) {
      throw new HttpError(403, 'Set PASSWORD_HASH to use InboxIQ from a non-local address');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      if (origin) {
        let host = '';
        try { host = new URL(origin).host; } catch { /* rejected below */ }
        if (host !== req.host) throw new HttpError(403, 'Cross-origin request rejected');
      }
    }
    if (!PUBLIC.has(route) && !req.inboxiqAuthed) throw new HttpError(401, 'Please sign in');
  });

  const limited = { config: { rateLimit: { max: loginLimit, timeWindow: '15 minutes' } } };

  app.get('/api/session', async (req) => ({
    authenticated: req.inboxiqAuthed,
    needsSetup: !spark && !cfg.production && !hash(),
    sparkmailer: spark,
    activateUrl: spark ? cfg.sparkmailerActivateUrl : undefined,
    licenseError: req.inboxiqLicenseError || undefined,
    user: req.inboxiqAuthed ? req.inboxiqUser : undefined,
  }));

  app.post('/api/login', limited, async (req, reply) => {
    if (spark) {
      const { email, password } = sparkCredentials(req);
      const result = await sparkLogin(cfg, email, password, clientIp(req));
      const owner = sparkOwner(result.user.id);
      rememberUser(owner, result.user);
      open(reply, owner);
      if (result.ssoToken) setSso(reply, result.ssoToken);
      return { ok: true };
    }
    if (!(await verifyPassword(localPassword(req), hash()))) throw new HttpError(401, 'Incorrect password');
    open(reply, 'local');
    return { ok: true };
  });

  if (!cfg.production && !spark) {
    // Local development only: choose a password on first run.
    app.post('/api/setup', limited, async (req, reply) => {
      if (hash()) throw new HttpError(409, 'A password is already set');
      const pw = localPassword(req);
      if (pw.length < MIN_PASSWORD) throw bad(`Use at least ${MIN_PASSWORD} characters`);
      const h = await hashPassword(pw);
      if (hash()) throw new HttpError(409, 'A password is already set');
      store.setKv('devPasswordHash', h);
      open(reply, 'local');
      return { ok: true };
    });
  }

  app.post('/api/logout', async (req, reply) => {
    store.deleteSession(sid(req));
    reply.clearCookie(COOKIE, { path: '/' });
    if (spark) clearSso(reply);
    return { ok: true };
  });
}
