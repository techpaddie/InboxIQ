import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../server/app';
import { hashPassword } from '../server/auth';
import { loadConfig, type Config } from '../server/config';
import { Store } from '../server/db';
import { Engine } from '../server/verify/engine';
import { extractEmails, parseList } from '../server/parse';
import type { Job } from '../shared/types';
import { fakeDns } from './helpers';

let cfg: Config;
beforeAll(async () => {
  cfg = {
    production: true, host: '127.0.0.1', port: 0, dataDir: '', passwordHash: await hashPassword('correct horse battery'),
    sessionSecret: 'x'.repeat(40), secureCookies: true, trustProxy: false, smtpHelo: '', smtpFrom: '',
    smtpEnabledDefault: false, dnsServers: [], webDir: '/nonexistent',
    sparkmailerApiUrl: '', sparkmailerCookieDomain: '', sparkmailerActivateUrl: 'https://www.sparkmailr.app/activate',
  };
});

async function setup(store = new Store(':memory:'), engine = new Engine(fakeDns())) {
  const app = await buildApp(cfg, store, engine);
  await app.ready();
  const res = await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'correct horse battery' } });
  const cookie = `inboxiq_session=${res.cookies[0].value}`;
  const call = (method: any, url: string, payload?: any) => app.inject({ method, url, payload, headers: { cookie } });
  const wait = async (id: number): Promise<Job> => {
    for (let i = 0; i < 100; i++) {
      const j = (await call('GET', `/api/jobs/${id}`)).json();
      if (j.status === 'completed') return j;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('timeout');
  };
  return { app, store, call, wait, res, cookie };
}

describe('auth', () => {
  it('requires a password in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/PASSWORD_HASH/);
  });
  it('allows SparkMailer auth in production without a local password', () => {
    const loaded = loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(40), SPARKMAILER_API_URL: 'http://api:4000', DATA_DIR: cfg.dataDir || undefined });
    expect(loaded.sparkmailerApiUrl).toBe('http://api:4000');
  });
  it('protects data routes', async () => {
    const { app, call, res } = await setup();
    expect(res.cookies[0]).toMatchObject({ httpOnly: true, secure: true });
    for (const [method, url] of [['GET', '/api/jobs'], ['GET', '/api/settings'], ['POST', '/api/check'], ['POST', '/api/extract'], ['GET', '/api/jobs/1/results'], ['POST', '/api/jobs/1/export'], ['GET', '/api/export-prefs'], ['GET', '/%61pi/jobs']]) {
      const r = await app.inject({ method: method as any, url });
      expect([401, 404], url).toContain(r.statusCode);
      if (!url.includes('%')) expect(r.statusCode).toBe(401);
    }
    expect((await app.inject({ method: 'POST', url: '/api/setup', payload: { password: 'aaaaaaaaaaaa' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'wrong' } })).statusCode).toBe(401);
    expect((await call('POST', '/api/logout')).statusCode).toBe(200);
    expect((await call('GET', '/api/jobs')).statusCode).toBe(401);
    await app.close();
  });
  it('rate limits login attempts', async () => {
    const app = await buildApp({ ...cfg, trustProxy: true }, new Store(':memory:'), new Engine(fakeDns()), { loginLimit: 2 });
    const attempt = (ip: string) => app.inject({ method: 'POST', url: '/api/login', payload: { password: 'nope' }, headers: { 'x-forwarded-for': ip } });
    await attempt('1.1.1.1'); await attempt('1.1.1.1');
    expect((await attempt('1.1.1.1')).statusCode).toBe(429);
    expect((await attempt('2.2.2.2')).statusCode).toBe(401);
    await app.close();
  });
});

describe('jobs', () => {
  it('runs, cleans, reports, and exports', async () => {
    const { app, call, wait } = await setup();
    const content = 'name,email\nA,a@gmail.com\nB,A@gmail.com\nC,info@acme.io\nD,d@mailinator.com\nE,broken\nF,f@flaky.io';
    const created = await call('POST', '/api/jobs', { content, filename: 'team.csv', mode: 'dns' });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;
    const job = await wait(id);
    expect(job.counts).toEqual({ valid: 2, risky: 2, invalid: 1, unknown: 1 });

    expect((await call('GET', `/api/jobs/${id}/cleaning`)).json()).toMatchObject({ total: 6, remaining: 3 });
    const put = (await call('PUT', `/api/jobs/${id}/cleaning`, { roleBased: true, unknown: true })).json();
    expect(put.summary.remaining).toBe(1);

    const esp = (await call('GET', `/api/jobs/${id}/esp`)).json();
    expect(esp.rows[0]).toMatchObject({ provider: 'Gmail', total: 2, valid: 2 });

    const exp = await call('POST', `/api/jobs/${id}/export`, { format: 'txt', fields: ['email'], header: false, scope: 'cleaned' });
    expect(exp.body).toBe('a@gmail.com\n');
    const f = await call('POST', `/api/jobs/${id}/export`, { format: 'csv', fields: ['provider', 'email'], scope: 'filtered', filter: { provider: 'Microsoft 365' } });
    expect(f.body).toBe('Email provider,Email\r\nMicrosoft 365,info@acme.io\r\n');
    expect((await call('GET', '/api/export-prefs')).json().results.fields).toEqual(['provider', 'email']);
    const multi = await call('POST', `/api/jobs/${id}/export`, { format: 'txt', fields: ['email'], header: false, scope: 'all', providers: ['Gmail', 'Microsoft 365'] });
    expect(multi.body.split('\n').filter(Boolean).sort()).toEqual(['a@gmail.com', 'a@gmail.com', 'info@acme.io']);
    expect((await call('POST', `/api/jobs/${id}/export`, { format: 'csv', fields: ['email'], scope: 'all', providers: [1] })).statusCode).toBe(400);
    expect((await call('POST', `/api/jobs/${id}/export`, { format: 'csv', fields: [], scope: 'all' })).statusCode).toBe(400);
    const rep = await call('POST', `/api/jobs/${id}/esp/export`, { format: 'csv', fields: ['provider', 'total'], cleaned: true });
    expect(rep.body).toBe('Email provider,Addresses\r\nGmail,1\r\n');

    expect((await call('DELETE', `/api/jobs/${id}`)).statusCode).toBe(200);
    expect((await call('GET', `/api/jobs/${id}`)).statusCode).toBe(404);
    await app.close();
  });

  it('resumes an interrupted job on startup', async () => {
    const store = new Store(':memory:');
    const id = store.createJob('x', 'dns', extractEmails(parseList('a@acme.io\nb@acme.io')));
    store.setJobStatus(id, 'running');
    const { app, wait } = await setup(store);
    expect((await wait(id)).processed).toBe(2);
    await app.close();
  });

  it('cancels and resumes', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const base = fakeDns();
    const { app, call, wait } = await setup(undefined, new Engine({ ...base, resolveMx: async (d) => { await gate; return base.resolveMx(d); } }));
    const id = (await call('POST', '/api/jobs', { content: 'a@acme.io' })).json().id;
    expect((await call('POST', `/api/jobs/${id}/cancel`)).json().status).toBe('cancelled');
    release();
    await call('POST', `/api/jobs/${id}/resume`);
    expect((await wait(id)).processed).toBe(1);
    await app.close();
  });

  it('extracts emails from free text', async () => {
    const { app, call } = await setup();
    expect((await call('POST', '/api/extract', { content: '  ' })).statusCode).toBe(400);
    const r = await call('POST', '/api/extract', { content: 'Team: Pat <pat@acme.io>, pat@acme.io, nope@x, zed@univ.edu' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ emails: ['pat@acme.io', 'zed@univ.edu'], unique: 2, duplicates: 1, invalid: 1 });
    await app.close();
  });

  it('validates settings', async () => {
    const { app, call } = await setup();
    expect((await call('PUT', '/api/settings', { smtpEnabled: true })).statusCode).toBe(400);
    expect((await call('POST', '/api/check', { email: 'a@acme.io', mode: 'smtp' })).statusCode).toBe(400);
    await call('PUT', '/api/settings', { customDisposable: ['ACME.io'] });
    expect((await call('POST', '/api/check', { email: 'a@acme.io' })).json().disposable).toBe(true);
    await app.close();
  });
});

describe('seo and headers', () => {
  it('exposes robots, sitemap, and security headers', async () => {
    const app = await buildApp(cfg, new Store(':memory:'), new Engine(fakeDns()));
    await app.ready();
    const robots = await app.inject({ method: 'GET', url: '/robots.txt', headers: { host: 'inboxiq.test' } });
    expect(robots.statusCode).toBe(200);
    expect(robots.headers['content-type']).toMatch(/text\/plain/);
    expect(robots.body).toContain('Disallow: /login');
    expect(robots.body).toContain('Sitemap: http://inboxiq.test/sitemap.xml');
    const sitemap = await app.inject({ method: 'GET', url: '/sitemap.xml', headers: { host: 'inboxiq.test' } });
    expect(sitemap.statusCode).toBe(200);
    expect(sitemap.body).toContain('<loc>http://inboxiq.test/</loc>');
    const home = await app.inject({ method: 'GET', url: '/', headers: { host: 'inboxiq.test' } });
    expect(home.headers['x-robots-tag']).toBe('index,follow');
    expect(home.headers['content-security-policy']).toContain("script-src 'self'");
    expect(home.headers['x-content-type-options']).toBe('nosniff');
    expect(home.headers['referrer-policy']).toBe('no-referrer');
    expect(home.headers['strict-transport-security']).toBeUndefined();
    const login = await app.inject({ method: 'GET', url: '/login' });
    expect(login.headers['x-robots-tag']).toBe('noindex,nofollow');
    const api = await app.inject({ method: 'GET', url: '/api/session' });
    expect(api.headers['cache-control']).toBe('no-store');
    expect(api.headers['x-robots-tag']).toBe('noindex,nofollow');
    await app.close();
  });

  it('redirects HTTP to HTTPS and sends HSTS in production', async () => {
    const app = await buildApp({ ...cfg, trustProxy: true }, new Store(':memory:'), new Engine(fakeDns()));
    await app.ready();
    const redirected = await app.inject({ method: 'GET', url: '/extract', headers: { host: 'inboxiq.test', 'x-forwarded-proto': 'http' } });
    expect(redirected.statusCode).toBe(301);
    expect(redirected.headers.location).toBe('https://inboxiq.test/extract');
    const secure = await app.inject({ method: 'GET', url: '/robots.txt', headers: { host: 'inboxiq.test', 'x-forwarded-proto': 'https' } });
    expect(secure.headers['strict-transport-security']).toMatch(/max-age=31536000/);
    await app.close();
  });

  it('serves the homepage and returns 404 for unknown pages', async () => {
    const webDir = mkdtempSync(join(tmpdir(), 'inboxiq-web-'));
    writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>InboxIQ</title><div id="root"></div>');
    writeFileSync(join(webDir, '404.html'), '<!doctype html><title>Page not found — InboxIQ</title><h1>Page not found</h1>');
    const app = await buildApp({ ...cfg, webDir }, new Store(':memory:'), new Engine(fakeDns()));
    await app.ready();
    const home = await app.inject({ method: 'GET', url: '/' });
    expect(home.statusCode).toBe(200);
    expect(home.headers['content-type']).toMatch(/text\/html/);
    expect(home.body).toContain('id="root"');
    const missing = await app.inject({ method: 'GET', url: '/no-such-page' });
    expect(missing.statusCode).toBe(404);
    expect(missing.body).toContain('Page not found');
    const spa = await app.inject({ method: 'GET', url: '/extract' });
    expect(spa.statusCode).toBe(200);
    await app.close();
  });
});

describe('sparkmailer auth', () => {
  it('signs in licensed users and accepts the SSO cookie', async () => {
    const users = new Map([['sso-token', { id: 'user-1', email: 'pat@acme.io', name: 'Pat Lee', role: 'USER', licenseId: 'lic-1' }]]);
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c as Buffer));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
        if (req.url === '/api/auth/login') {
          if (body.email === 'pat@acme.io' && body.password === 'spark-pass') {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'sparkmailer_sso=sso-token; Path=/' });
            res.end(JSON.stringify({ user: users.get('sso-token') }));
            return;
          }
          if (body.email === 'nolice@acme.io') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'An active license is required. Activate a license to use SparkMailer and InboxIQ.' }));
            return;
          }
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid email or password' }));
          return;
        }
        if (req.url === '/api/auth/sso/verify') {
          const token = body.token || String(req.headers.cookie || '').split('sparkmailer_sso=')[1];
          const user = users.get(token);
          if (!user) {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Not signed in' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ user }));
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const sparkCfg = { ...cfg, passwordHash: '', sparkmailerApiUrl: `http://127.0.0.1:${port}` };
    const app = await buildApp(sparkCfg, new Store(':memory:'), new Engine(fakeDns()));
    await app.ready();

    expect((await app.inject({ method: 'GET', url: '/api/session' })).json()).toMatchObject({ authenticated: false, sparkmailer: true });
    expect((await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'pat@acme.io', password: 'wrong' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'nolice@acme.io', password: 'spark-pass' } })).statusCode).toBe(403);

    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'pat@acme.io', password: 'spark-pass' } });
    expect(login.statusCode).toBe(200);
    const sessionCookie = login.cookies.find((c) => c.name === 'inboxiq_session');
    expect(sessionCookie).toBeTruthy();
    const authed = await app.inject({ method: 'GET', url: '/api/jobs', headers: { cookie: `inboxiq_session=${sessionCookie!.value}` } });
    expect(authed.statusCode).toBe(200);

    const ssoCookie = login.cookies.find((c) => c.name === 'sparkmailer_sso');
    const loginSession = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: `inboxiq_session=${sessionCookie!.value}; sparkmailer_sso=${ssoCookie?.value || 'sso-token'}` } });
    expect(loginSession.json()).toMatchObject({ authenticated: true, sparkmailer: true, user: { name: 'Pat Lee', email: 'pat@acme.io' } });
    const sso = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: 'sparkmailer_sso=sso-token' } });
    expect(sso.json()).toMatchObject({ authenticated: true, sparkmailer: true, user: { name: 'Pat Lee', email: 'pat@acme.io' } });
    const ssoSession = sso.cookies.find((c) => c.name === 'inboxiq_session');
    expect(ssoSession).toBeTruthy();
    expect((await app.inject({ method: 'GET', url: '/api/jobs', headers: { cookie: `inboxiq_session=${ssoSession!.value}` } })).statusCode).toBe(200);

    await app.close();
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  });
});
