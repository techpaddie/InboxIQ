import fs from 'node:fs';
import Fastify, { type FastifyReply } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import type { Config } from './config';
import { normalizeRules, type Store } from './db';
import { registerAuth } from './auth';
import { bad, HttpError } from './errors';
import { safeFilename, selectFields, serialize } from './export';
import { JobRunner } from './jobs';
import { extractFromText } from './extract';
import { extractEmails, parseList, preview } from './parse';
import { getSettings, saveSettings } from './settings';
import type { Engine } from './verify/engine';
import { ESP_FIELDS, RESULT_FIELDS, type ExportFormat, type ExportPrefs } from '../shared/fields';
import { STATUSES, type CheckMode, type ResultFilter, type Status } from '../shared/types';
import { cacheControl, CSP, isSpaPath, publicOrigin, requestPath, requestProto, robotsTag, robotsTxt, sitemapXml } from './seo';

declare module 'fastify' {
  interface FastifyRequest {
    inboxiqAuthed: boolean;
    inboxiqOwner: string;
    inboxiqLicenseError: string;
  }
}

type Body = Record<string, any>;
type IdReq = { Params: { id: string }; Querystring: Record<string, string | undefined> };

const str = (v: unknown) => (typeof v === 'string' ? v : '');

function readProviders(v: unknown): string[] {
  if (v == null || v === '') return [];
  const list = Array.isArray(v) ? v : [v];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') throw bad('Choose valid email providers');
    const name = item.trim().slice(0, 100);
    if (name && !out.includes(name)) out.push(name);
    if (out.length > 80) throw bad('Too many providers selected');
  }
  return out;
}

function readFilter(src: Body = {}): ResultFilter {
  const status = str(src.status);
  if (status && !STATUSES.includes(status as Status)) throw bad('Unknown status filter');
  return {
    q: str(src.q).trim().slice(0, 200),
    status: status as Status | '',
    provider: str(src.provider).slice(0, 100),
    providers: readProviders(src.providers),
    cleaned: src.cleaned === true || src.cleaned === 'true' || src.cleaned === '1',
  };
}

export async function buildApp(cfg: Config, store: Store, engine: Engine, opts: { loginLimit?: number; logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 25 * 1024 * 1024, // Trust only the single reverse proxy hop in front of the app.
    trustProxy: cfg.trustProxy ? (_addr: string, hop: number) => hop === 0 : false });
  const settings = () => getSettings(store, cfg);
  const runner = new JobRunner(store, engine, settings);

  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  app.setErrorHandler((err: any, req, reply) => {
    const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) console.error(req.url, err);
    const message = status === 429 ? 'Too many attempts. Please wait a few minutes and try again.'
      : status === 413 ? 'That list is too large. The upload limit is 25 MB.'
      : status >= 500 ? 'Something went wrong on the server' : err.message;
    reply.code(status).send({ error: message });
  });

  app.addHook('onRequest', async (req, reply) => {
    if (!cfg.production || !cfg.trustProxy) return;
    const forwarded = req.headers['x-forwarded-proto'];
    const proto = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '';
    if (proto === 'http') {
      const host = req.headers.host;
      if (host) return reply.redirect(`https://${host}${req.url}`, 301);
    }
  });

  app.addHook('onSend', async (req, reply) => {
    const path = requestPath(req.url);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    reply.header('Content-Security-Policy', CSP);
    reply.header('X-Robots-Tag', robotsTag(path, !!req.inboxiqAuthed));
    reply.header('Cache-Control', cacheControl(req.url));
    if (cfg.production && requestProto(req, cfg) === 'https') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    const type = reply.getHeader('content-type');
    if (typeof type === 'string' && /^(text\/|application\/(javascript|json|xml|manifest\+json))/i.test(type) && !/charset=/i.test(type)) {
      reply.header('Content-Type', `${type}; charset=utf-8`);
    }
  });

  registerAuth(app, store, cfg, opts.loginLimit);

  const body = (b: unknown): Body => (b && typeof b === 'object' ? (b as Body) : {});
  const job = (req: { params: { id: string }; inboxiqOwner: string }) => {
    const j = /^\d+$/.test(req.params.id) ? store.getJob(Number(req.params.id), req.inboxiqOwner || 'local') : undefined;
    if (!j) throw new HttpError(404, 'List not found');
    return j;
  };
  const mode = (v: unknown): CheckMode => {
    if (v === undefined || v === 'dns') return 'dns';
    if (v !== 'smtp') throw bad('Unknown check mode');
    const s = settings();
    if (!s.smtpEnabled) throw bad('Turn on mailbox checks in Settings first');
    if (!s.smtpHelo || !s.smtpFrom) throw bad('Enter an SMTP hostname and sender address in Settings first');
    return 'smtp';
  };

  app.post('/api/check', async (req) => {
    const b = body(req.body);
    const email = str(b.email).trim();
    if (!email) throw bad('Enter an email address');
    if (email.length > 500) throw bad('Address is too long');
    return engine.verify(email, { mode: mode(b.mode), settings: settings(), maxWaitMs: 15_000 });
  });

  const table = (b: Body) => {
    const content = str(b.content);
    if (!content.trim()) throw bad('Paste or upload a list first');
    const t = parseList(content, str(b.filename), typeof b.hasHeader === 'boolean' ? b.hasHeader : undefined);
    const col = b.column === undefined || b.column === null ? t.emailColumn : Number(b.column);
    if (!Number.isInteger(col) || col < 0 || col >= t.columns.length) throw bad('Unknown column');
    return { t, col };
  };

  app.post('/api/parse', async (req) => {
    const { t, col } = table(body(req.body));
    return preview(t, col);
  });

  app.post('/api/extract', async (req) => {
    const content = str(body(req.body).content);
    if (!content.trim()) throw bad('Paste or upload content first');
    return extractFromText(content);
  });

  app.get('/api/jobs', async (req) => store.listJobs(req.inboxiqOwner || 'local').map((j) => runner.withEta(j)));

  app.post('/api/jobs', async (req, reply) => {
    const b = body(req.body);
    const m = mode(b.mode);
    const { t, col } = table(b);
    const rows = extractEmails(t, col);
    if (!rows.length) throw bad('No addresses found in that column');
    const max = settings().maxRows;
    if (rows.length > max) throw bad(`This list has ${rows.length.toLocaleString('en-US')} addresses. The limit is ${max.toLocaleString('en-US')} per job.`);
    if (m === 'smtp') {
      const c = await engine.smtp.connectivity();
      if (!c.ok) throw bad(c.detail);
    }
    const name = str(b.name).trim().slice(0, 120) || str(b.filename).slice(0, 120) || `Pasted list ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
    const id = store.createJob(name, m, rows, req.inboxiqOwner || 'local');
    runner.start();
    reply.code(201);
    return runner.withEta(store.getJob(id)!);
  });

  app.get<IdReq>('/api/jobs/:id', async (req) => runner.withEta(job(req)));

  app.post<IdReq>('/api/jobs/:id/cancel', async (req) => {
    const j = job(req);
    if (j.status !== 'running' && j.status !== 'queued') throw new HttpError(409, 'This job is not running');
    runner.cancel(j.id);
    return store.getJob(j.id);
  });

  app.post<IdReq>('/api/jobs/:id/resume', async (req) => {
    const j = job(req);
    if (j.status !== 'cancelled' && j.status !== 'failed') throw new HttpError(409, 'Only cancelled or failed jobs can be resumed');
    mode(j.mode);
    store.setJobStatus(j.id, 'queued');
    runner.start();
    return runner.withEta(store.getJob(j.id)!);
  });

  app.delete<IdReq>('/api/jobs/:id', async (req) => {
    const j = job(req);
    if (j.status === 'running' || j.status === 'queued') runner.cancel(j.id);
    store.deleteJob(j.id);
    return { ok: true };
  });

  app.get<IdReq>('/api/jobs/:id/results', async (req) => {
    const j = job(req);
    const f = readFilter(req.query);
    const pageSize = Math.min(200, Math.max(1, Math.floor(Number(req.query.pageSize)) || 50));
    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
    return { rows: store.results(j, f, pageSize, (page - 1) * pageSize), total: store.countResults(j, f), page, pageSize };
  });

  app.get<IdReq>('/api/jobs/:id/cleaning', async (req) => store.cleaningSummary(job(req)));
  app.put<IdReq>('/api/jobs/:id/cleaning', async (req) => {
    const j = job(req);
    j.cleaning = normalizeRules(req.body, j.cleaning);
    store.setCleaning(j.id, j.cleaning);
    return { rules: j.cleaning, summary: store.cleaningSummary(j) };
  });

  app.get<IdReq>('/api/jobs/:id/esp', async (req) => store.espReport(job(req), !!readFilter(req.query).cleaned));

  const send = (reply: FastifyReply, kind: string, name: string, suffix: string, b: Body, format: ExportFormat, header: boolean, content: string) => {
    store.setKv(`export:${kind}`, { format, fields: b.fields, header } satisfies ExportPrefs);
    return reply
      .header('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${safeFilename(name, suffix, format)}"`)
      .send(content);
  };
  const format = (b: Body): ExportFormat => {
    if (b.format !== 'csv' && b.format !== 'txt') throw bad('Choose CSV or TXT');
    return b.format;
  };

  app.post<IdReq>('/api/jobs/:id/export', async (req, reply) => {
    const j = job(req);
    const b = body(req.body);
    const fmt = format(b);
    const fields = selectFields(RESULT_FIELDS, b.fields);
    const header = b.header !== false;
    let f: ResultFilter;
    if (b.scope === 'all') f = {};
    else if (b.scope === 'cleaned') f = { cleaned: true };
    else if (b.scope === 'filtered') f = readFilter(body(b.filter));
    else throw bad('Unknown export scope');
    const providers = readProviders(b.providers);
    if (providers.length) f = { ...f, providers, provider: '' };
    const suffix = providers.length ? `${b.scope}-providers` : String(b.scope);
    return send(reply, 'results', j.name, suffix, b, fmt, header, serialize(store.results(j, f), fields, fmt, header));
  });

  app.post<IdReq>('/api/jobs/:id/esp/export', async (req, reply) => {
    const j = job(req);
    const b = body(req.body);
    const fmt = format(b);
    const fields = selectFields(ESP_FIELDS, b.fields);
    const header = b.header !== false;
    return send(reply, 'esp', j.name, 'providers', b, fmt, header, serialize(store.espReport(j, b.cleaned === true).rows, fields, fmt, header));
  });

  app.get('/api/export-prefs', async () => ({
    results: store.getKv<ExportPrefs>('export:results') ?? null,
    esp: store.getKv<ExportPrefs>('export:esp') ?? null,
  }));

  app.get('/api/settings', async () => settings());
  app.put('/api/settings', async (req) => saveSettings(store, cfg, req.body));
  app.post('/api/settings/test-smtp', async () => engine.smtp.connectivity());

  app.get('/robots.txt', async (req, reply) => {
    reply.type('text/plain; charset=utf-8');
    return robotsTxt(publicOrigin(req, cfg));
  });
  app.get('/sitemap.xml', async (req, reply) => {
    reply.type('application/xml; charset=utf-8');
    return sitemapXml(publicOrigin(req, cfg));
  });

  const hasWeb = fs.existsSync(`${cfg.webDir}/index.html`);
  if (hasWeb) {
    await app.register(fastifyStatic, { root: cfg.webDir, cacheControl: false });
    app.get('/', async (_req, reply) => reply.sendFile('index.html'));
  }
  app.setNotFoundHandler((req, reply) => {
    const path = requestPath(req.url);
    if (hasWeb && (req.method === 'GET' || req.method === 'HEAD') && !path.startsWith('/api') && !/\.\w+$/.test(path)) {
      if (path.length > 1 && path.endsWith('/')) return reply.redirect(path.replace(/\/+$/, '') + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''), 301);
      if (isSpaPath(path)) return reply.sendFile('index.html');
      if (fs.existsSync(`${cfg.webDir}/404.html`)) return reply.code(404).type('text/html; charset=utf-8').sendFile('404.html');
      return reply.code(404).type('text/html; charset=utf-8').send('<!doctype html><title>Page not found — InboxIQ</title><h1>Page not found</h1>');
    }
    return reply.code(404).send({ error: 'Not found' });
  });

  app.addHook('onReady', async () => runner.start());
  app.addHook('preClose', async () => runner.stop());
  return app;
}
