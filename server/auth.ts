import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from './config';
import type { Store } from './db';
import { bad, HttpError } from './errors';

declare module 'fastify' {
  interface FastifyRequest {
    inboxiqAuthed: boolean;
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

export function registerAuth(app: FastifyInstance, store: Store, cfg: Config, loginLimit = 8) {
  if (cfg.passwordHash && !isValidHash(cfg.passwordHash)) throw new Error('PASSWORD_HASH is malformed. Generate one with the hash-password command.');
  if (cfg.production && !cfg.passwordHash) throw new Error('PASSWORD_HASH is required in production.');

  const hash = () => cfg.passwordHash || (cfg.production ? '' : store.getKv<string>('devPasswordHash') ?? '');
  const mac = (v: string) => createHmac('sha256', cfg.sessionSecret).update(v).digest('hex');
  const sid = (req: FastifyRequest) => { const c = req.cookies[COOKIE]; return c ? mac(c) : ''; };
  // Tying sessions to the password hash signs everyone out when the password changes.
  const authed = (req: FastifyRequest) => { const id = sid(req); return !!id && !!hash() && store.hasSession(id, mac(hash())); };
  const open = (reply: FastifyReply) => {
    const token = randomBytes(32).toString('hex');
    store.addSession(mac(token), Date.now() + TTL, mac(hash()));
    reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'strict', secure: cfg.secureCookies, maxAge: TTL / 1000 });
  };
  const password = (req: FastifyRequest) => {
    const pw = (req.body as { password?: unknown } | undefined)?.password;
    if (typeof pw !== 'string' || !pw || pw.length > 1024) throw bad('Enter your password');
    return pw;
  };

  app.decorateRequest('inboxiqAuthed', false);
  app.addHook('onRequest', async (req) => {
    req.inboxiqAuthed = authed(req);
    const route = req.routeOptions.url ?? '';
    const path = req.url.split('?')[0];
    if (!route.startsWith('/api') && !path.startsWith('/api')) return;
    if (!cfg.production && !cfg.passwordHash && !['127.0.0.1', 'localhost', '[::1]'].includes(req.hostname)) {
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
    if (!PUBLIC.has(route) && !authed(req)) throw new HttpError(401, 'Please sign in');
  });

  const limited = { config: { rateLimit: { max: loginLimit, timeWindow: '15 minutes' } } };

  app.get('/api/session', async (req) => ({ authenticated: authed(req), needsSetup: !cfg.production && !hash() }));

  app.post('/api/login', limited, async (req, reply) => {
    if (!(await verifyPassword(password(req), hash()))) throw new HttpError(401, 'Incorrect password');
    open(reply);
    return { ok: true };
  });

  if (!cfg.production) {
    // Local development only: choose a password on first run.
    app.post('/api/setup', limited, async (req, reply) => {
      if (hash()) throw new HttpError(409, 'A password is already set');
      const pw = password(req);
      if (pw.length < MIN_PASSWORD) throw bad(`Use at least ${MIN_PASSWORD} characters`);
      const h = await hashPassword(pw);
      if (hash()) throw new HttpError(409, 'A password is already set');
      store.setKv('devPasswordHash', h);
      open(reply);
      return { ok: true };
    });
  }

  app.post('/api/logout', async (req, reply) => {
    store.deleteSession(sid(req));
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });
}
