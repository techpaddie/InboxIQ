import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseEmail } from '../server/verify/syntax';
import { isDisposable, isRoleBased, suggestDomain } from '../server/verify/lists';
import { detectProvider } from '../server/verify/esp';
import { lookupDomain } from '../server/verify/dns';
import { classifyRcpt, isPublicIp, RateLimiter, SmtpChecker } from '../server/verify/smtp';
import { Engine } from '../server/verify/engine';
import { extractFromText } from '../server/extract';
import { extractEmails, parseList } from '../server/parse';
import { csvCell, selectFields, serialize } from '../server/export';
import { RESULT_FIELDS } from '../shared/fields';
import type { ResultRow } from '../shared/types';
import { fakeDns, fakeSmtp, settings } from './helpers';

describe('syntax', () => {
  it('normalizes valid addresses', () => {
    expect(parseEmail('  Jane.Doe+x@Gmail.COM ')).toMatchObject({ ok: true, email: 'jane.doe+x@gmail.com' });
    expect(parseEmail('Jane <jane@acme.io>')).toMatchObject({ ok: true, email: 'jane@acme.io' });
    expect(parseEmail('mailto:a@acme.io')).toMatchObject({ ok: true });
    expect(parseEmail('user@bücher.de')).toMatchObject({ ok: true, domain: 'xn--bcher-kva.de' });
  });
  it.each(['', 'plain', '@acme.io', 'a@', 'a@@acme.io', 'a..b@acme.io', '.a@acme.io', 'a b@acme.io', 'a@localhost', 'a@-x.com', 'a@acme.io.', 'a@1.2.3.4', 'a@acme.io/x', `${'a'.repeat(65)}@acme.io`, 'a@acme.io>\r\nRCPT'])('rejects %j', (e) => {
    expect(parseEmail(e).ok).toBe(false);
  });
});

describe('lists', () => {
  it('suggests typo fixes without flagging real domains', () => {
    expect(suggestDomain('gmial.com')).toBe('gmail.com');
    expect(suggestDomain('hotnail.com')).toBe('hotmail.com');
    expect(suggestDomain('acme.con')).toBe('acme.com');
    for (const d of ['gmail.com', 'mail.com', 'ymail.com', 'acme.io']) expect(suggestDomain(d)).toBe('');
  });
  it('detects disposable and role addresses', () => {
    expect(isDisposable('mailinator.com')).toBe(true);
    expect(isDisposable('sub.mailinator.com')).toBe(true);
    expect(isDisposable('gmail.com')).toBe(false);
    expect(isDisposable('acme.io', ['acme.io'])).toBe(true);
    expect(isRoleBased('info')).toBe(true);
    expect(isRoleBased('jane')).toBe(false);
  });
});

describe('providers', () => {
  it.each([
    ['gmail.com', 'gmail-smtp-in.l.google.com', 'Gmail'],
    ['acme.io', 'aspmx.l.google.com', 'Google Workspace'],
    ['acme.io', 'acme-io.mail.protection.outlook.com', 'Microsoft 365'],
    ['hotmail.com', 'hotmail-com.olc.protection.outlook.com', 'Outlook.com'],
    ['yahoo.com', 'mta5.am0.yahoodns.net', 'Yahoo'],
    ['icloud.com', 'mx01.mail.icloud.com', 'iCloud'],
    ['acme.io', 'mx.zoho.eu', 'Zoho Mail'],
    ['acme.io', 'mail.protonmail.ch', 'Proton Mail'],
    ['acme.io', 'mx.notgoogle.com', 'Other'],
  ])('%s via %s is %s', (d, mx, p) => expect(detectProvider(d, [mx])).toBe(p));
});

describe('dns', () => {
  it('classifies lookups', async () => {
    const dns = fakeDns();
    expect((await lookupDomain(dns, 'null.io')).kind).toBe('nullmx');
    expect((await lookupDomain(dns, 'web.io')).kind).toBe('implicit');
    expect((await lookupDomain(dns, 'nope.io')).kind).toBe('nxdomain');
    expect((await lookupDomain(dns, 'flaky.io')).kind).toBe('error');
    const empty = fakeDns({ resolve4: async () => { throw Object.assign(new Error(), { code: 'ENODATA' }); } });
    expect((await lookupDomain(empty, 'web.io')).kind).toBe('nomail');
  });
});

describe('engine', () => {
  const engine = new Engine(fakeDns());
  const v = (e: string) => engine.verify(e, { mode: 'dns', settings });
  it('assigns statuses', async () => {
    expect(await v('jane@gmail.com')).toMatchObject({ status: 'valid', checkLevel: 'dns', provider: 'Gmail', freeProvider: true });
    expect(await v('info@acme.io')).toMatchObject({ status: 'risky', roleBased: true });
    expect(await v('x@mailinator.com')).toMatchObject({ status: 'risky', disposable: true });
    expect(await v('x@web.io')).toMatchObject({ status: 'risky', provider: 'Other', mxHost: 'web.io' });
    expect(await v('x@gmial.com')).toMatchObject({ status: 'invalid', suggestion: 'x@gmail.com' });
    expect(await v('x@flaky.io')).toMatchObject({ status: 'unknown' });
    expect(await v('nope')).toMatchObject({ status: 'invalid', checkLevel: 'syntax' });
  });
  it('caches DNS per domain', async () => {
    const resolveMx = vi.fn(fakeDns().resolveMx);
    const e = new Engine(fakeDns({ resolveMx }));
    await Promise.all(['a', 'b', 'c'].map((u) => e.verify(`${u}@acme.io`, { mode: 'dns', settings })));
    expect(resolveMx).toHaveBeenCalledTimes(1);
  });
});

describe('smtp', () => {
  let srv: Awaited<ReturnType<typeof fakeSmtp>>;
  const dns = fakeDns({ resolve4: async () => ['127.0.0.1'] });
  const make = () => new Engine(dns, new SmtpChecker(dns, { port: srv.port, allowIp: () => true, timeoutMs: 2000 }));
  beforeAll(async () => {
    srv = await fakeSmtp((to) =>
      to.endsWith('@catch.io') || to.startsWith('good@') ? '250 2.1.5 OK'
        : to.startsWith('slow@') ? '451 4.7.1 Greylisted'
        : to.startsWith('full@') ? '452 4.2.2 Mailbox full'
        : '550 5.1.1 User unknown');
  });
  afterAll(() => srv.close());

  it('verifies mailboxes without sending DATA', async () => {
    const e = make();
    const v = (a: string) => e.verify(a, { mode: 'smtp', settings });
    expect(await v('good@small.io')).toMatchObject({ status: 'valid', checkLevel: 'smtp', catchAll: false, smtpCode: 250 });
    expect(await v('bad@small.io')).toMatchObject({ status: 'invalid', smtpCode: 550 });
    expect(await v('full@small.io')).toMatchObject({ status: 'risky', reason: 'Mailbox is full' });
    expect(await v('any@catch.io')).toMatchObject({ status: 'risky', catchAll: true });
    const n = srv.connections();
    expect(await v('other@catch.io')).toMatchObject({ catchAll: true });
    expect(srv.connections()).toBe(n);
    expect(await v('slow@corp.io')).toMatchObject({ status: 'unknown', checkLevel: 'dns' });
    // The provider is now backing off.
    const m = srv.connections();
    expect(await e.verify('good@corp.io', { mode: 'smtp', settings, maxWaitMs: 100 })).toMatchObject({ status: 'unknown' });
    expect(srv.connections()).toBe(m);
    expect(srv.commands.some((c) => c.startsWith('DATA'))).toBe(false);
  });

  it('refuses private addresses', async () => {
    for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '192.168.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1', 'fe80::1']) expect(isPublicIp(ip)).toBe(false);
    expect(isPublicIp('8.8.8.8')).toBe(true);
    expect(isPublicIp('2607:f8b0::1')).toBe(true);
    const n = srv.connections();
    const r = await new Engine(dns, new SmtpChecker(dns, { port: srv.port })).verify('good@small.io', { mode: 'smtp', settings });
    expect(r.status).toBe('unknown');
    expect(r.smtpMessage).toMatch(/private/);
    expect(srv.connections()).toBe(n);
  });

  it('treats policy blocks as inconclusive', () => {
    expect(classifyRcpt({ code: 554, text: '5.7.1 Service unavailable; Client host blocked using Spamhaus' })).toBe('blocked');
    expect(classifyRcpt({ code: 550, text: '5.4.1 Recipient address rejected: Access denied' })).toBe('rejected');
    expect(classifyRcpt({ code: 550, text: 'Recipient address rejected: User unknown in virtual mailbox table' })).toBe('rejected');
  });

  it('limits the rate', () => {
    const l = new RateLimiter(1000);
    expect(l.tryTake([['*', 2]], 0)).toBe(0);
    expect(l.tryTake([['*', 2]], 100)).toBe(0);
    expect(l.tryTake([['*', 2]], 400)).toBe(600);
    expect(l.tryTake([['*', 2]], 1000)).toBe(0);
  });
});

describe('parsing', () => {
  it('splits pasted lists and marks duplicates', () => {
    const rows = extractEmails(parseList('a@x.io, b@x.io\nA@x.io; c@x.io d@x.io'));
    expect(rows.map((r) => r.email)).toEqual(['a@x.io', 'b@x.io', 'a@x.io', 'c@x.io', 'd@x.io']);
    expect(rows.map((r) => r.duplicate)).toEqual([false, false, true, false, false]);
  });
  it('detects CSV headers and the email column', () => {
    const t = parseList('\uFEFFName;Contact;City\r\n"Doe; J";j@x.io;Oslo\r\nK;k@x.io;Rome\r\n', 'list.csv');
    expect(t).toMatchObject({ hasHeader: true, emailColumn: 1, columns: ['Name', 'Contact', 'City'] });
    expect(t.rows[0][0]).toBe('Doe; J');
    expect(parseList('Jo,j@x.io\nAl,a@x.io', 'a.csv')).toMatchObject({ hasHeader: false, emailColumn: 1 });
    expect(parseList('email\na@x.io').rows).toEqual([['a@x.io']]);
  });
  it('extracts, validates, deduplicates, and sorts emails from free text', () => {
    const r = extractFromText('Write Ann <Ann@Example.com>, also ann@example.com. Skip user@x and keep bob@mail.co.uk. Contact mailto:cara@acme.io.');
    expect(r.emails).toEqual(['ann@example.com', 'bob@mail.co.uk', 'cara@acme.io']);
    expect(r).toMatchObject({ unique: 3, duplicates: 1, invalid: 1, extracted: 4 });
  });
});

describe('export', () => {
  const row = { email: 'a@x.io', status: 'valid', score: 80, reason: 'ok, "fine"', disposable: false } as ResultRow;
  it('writes only selected fields in order', () => {
    const f = selectFields(RESULT_FIELDS, ['score', 'email', 'reason']);
    expect(serialize([row], f, 'csv', true)).toBe('Score,Email,Reason\r\n80,a@x.io,"ok, ""fine"""\r\n');
    expect(serialize([row], f, 'txt', false)).toBe('80\ta@x.io\tok, "fine"\n');
    expect(serialize([row], selectFields(RESULT_FIELDS, ['email']), 'txt', false)).toBe('a@x.io\n');
  });
  it('rejects empty or unknown selections', () => {
    expect(() => selectFields(RESULT_FIELDS, [])).toThrow();
    expect(() => selectFields(RESULT_FIELDS, ['nope'])).toThrow();
  });
  it('neutralizes formulas', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });
});
