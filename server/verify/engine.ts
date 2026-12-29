import type { Check, CheckMode, Outcome, Settings, Status, VerificationResult } from '../../shared/types';
import { parseEmail } from './syntax';
import { FREE_DOMAINS, isDisposable, isRoleBased, suggestDomain } from './lists';
import { DomainCache, type DnsClient } from './dns';
import { detectProvider, NO_PROVIDER, OTHER_PROVIDER } from './esp';
import { SmtpChecker } from './smtp';

export interface VerifyOptions {
  mode: CheckMode;
  settings: Settings;
  signal?: AbortSignal;
  maxWaitMs?: number;
}

export class Engine {
  private domains: DomainCache;
  readonly smtp: SmtpChecker;

  constructor(dns: DnsClient, smtp?: SmtpChecker) {
    this.domains = new DomainCache(dns);
    this.smtp = smtp ?? new SmtpChecker(dns);
  }

  async verify(input: string, o: VerifyOptions): Promise<VerificationResult> {
    const p = parseEmail(input);
    const checks: Check[] = [];
    const add = (id: string, label: string, outcome: Outcome, detail: string) => checks.push({ id, label, outcome, detail });
    const r: VerificationResult = {
      email: p.email, original: input, localPart: p.localPart, domain: p.domain, status: 'unknown', score: 0,
      reason: '', checkLevel: 'syntax', suggestion: '', disposable: false, roleBased: false, freeProvider: false,
      catchAll: null, provider: NO_PROVIDER, mxHost: '', mxRecords: [], smtpCode: null, smtpMessage: '',
      checkedAt: new Date().toISOString(), checks,
    };
    const done = (status: Status, score: number, reason: string) => Object.assign(r, { status, score, reason, checkedAt: new Date().toISOString() });

    if (!p.ok) {
      add('syntax', 'Syntax', 'fail', p.error);
      return done('invalid', 0, p.error);
    }
    add('syntax', 'Syntax', 'pass', 'Address format is valid');

    const fix = suggestDomain(p.domain);
    r.suggestion = fix ? `${p.localPart}@${fix}` : '';
    r.disposable = isDisposable(p.domain, o.settings.customDisposable);
    r.roleBased = isRoleBased(p.localPart);
    r.freeProvider = FREE_DOMAINS.has(p.domain);

    const info = await this.domains.get(p.domain);
    r.checkLevel = 'dns';
    if (info.kind === 'nxdomain' || info.kind === 'nullmx' || info.kind === 'nomail') {
      const why = { nxdomain: 'Domain does not exist', nullmx: 'Domain declares that it accepts no mail', nomail: 'Domain has no mail server' }[info.kind];
      add('dns', 'Mail server (DNS)', 'fail', why);
      if (fix) add('typo', 'Typo check', 'warn', `Did you mean ${r.suggestion}?`);
      return done('invalid', 0, why);
    }

    const flags: [string, number][] = [];
    if (r.disposable) flags.push(['Disposable email address', 20]);
    if (fix) flags.push([`Possible typo of ${fix}`, 35]);
    if (r.roleBased) flags.push(['Role-based address', 60]);
    const addFlags = () => {
      add('disposable', 'Disposable', r.disposable ? 'warn' : 'pass', r.disposable ? 'Domain belongs to a temporary inbox service' : 'Not a known disposable domain');
      add('typo', 'Typo check', fix ? 'warn' : 'pass', fix ? `Did you mean ${r.suggestion}?` : 'No likely typo found');
      add('role', 'Role-based', r.roleBased ? 'warn' : 'pass', r.roleBased ? 'Looks like a shared or departmental inbox' : 'Looks like a personal address');
    };

    if (info.kind === 'error') {
      add('dns', 'Mail server (DNS)', 'unknown', `DNS lookup failed (${info.error})`);
      addFlags();
      return done('unknown', 40, `DNS lookup failed (${info.error})`);
    }
    if (!('hosts' in info)) return done('unknown', 40, 'DNS lookup failed');

    const implicit = info.kind === 'implicit';
    r.mxHost = info.hosts[0];
    r.mxRecords = implicit ? [] : info.hosts;
    r.provider = implicit ? OTHER_PROVIDER : detectProvider(p.domain, info.hosts);
    add('dns', 'Mail server (DNS)', implicit ? 'warn' : 'pass',
      implicit ? 'No MX record; mail would fall back to the domain address' : `Mail is handled by ${r.mxHost}`);
    addFlags();

    const risky = (extra: [string, number][] = []) => {
      const all = [...extra, ...flags].sort((a, b) => a[1] - b[1]);
      return all.length ? done('risky', Math.max(5, all[0][1] - (all.length - 1) * 5), all.map((f) => f[0]).join('; ')) : null;
    };

    if (o.mode !== 'smtp') {
      add('smtp', 'Mailbox (SMTP)', 'skipped', 'Mailbox check was not run');
      return risky(implicit ? [['No MX record', 45]] : []) ?? done('valid', 80, 'Passed DNS-level checks');
    }
    if (r.disposable) {
      add('smtp', 'Mailbox (SMTP)', 'skipped', 'Skipped for disposable domains');
      return risky()!;
    }

    const group = r.provider === OTHER_PROVIDER ? r.mxHost : r.provider;
    const s = await this.smtp.check(p.email, p.domain, info.hosts, group, {
      helo: o.settings.smtpHelo, from: o.settings.smtpFrom,
      perMinute: o.settings.smtpPerMinute, perProviderPerMinute: o.settings.smtpPerProviderPerMinute,
    }, { signal: o.signal, maxWaitMs: o.maxWaitMs });
    r.smtpCode = s.code;
    r.smtpMessage = s.message;
    r.catchAll = s.catchAll;

    switch (s.verdict) {
      case 'rejected':
        r.checkLevel = 'smtp';
        add('smtp', 'Mailbox (SMTP)', 'fail', 'Mail server rejected this recipient');
        return done('invalid', 0, 'Mailbox does not exist');
      case 'full':
        r.checkLevel = 'smtp';
        add('smtp', 'Mailbox (SMTP)', 'warn', 'Mailbox is full');
        return risky([['Mailbox is full', 40]])!;
      case 'accepted':
        r.checkLevel = 'smtp';
        add('smtp', 'Mailbox (SMTP)', s.catchAll ? 'warn' : 'pass', s.catchAll ? 'Server accepts any address at this domain' : 'Mail server accepted this recipient');
        add('catchall', 'Catch-all', s.catchAll === null ? 'unknown' : s.catchAll ? 'warn' : 'pass',
          s.catchAll === null ? 'Could not determine' : s.catchAll ? 'Domain is catch-all' : 'Domain rejects unknown recipients');
        return risky(s.catchAll ? [['Catch-all domain', 55]] : []) ?? done('valid', s.catchAll === null ? 90 : 98, 'Mailbox exists');
      default: {
        const why = s.verdict === 'deferred' ? 'Mail server deferred the check' : s.verdict === 'blocked' ? 'Mail server blocked the check' : 'Could not complete the mailbox check';
        add('smtp', 'Mailbox (SMTP)', 'unknown', `${why}: ${s.message}`);
        return done('unknown', 45, why);
      }
    }
  }
}
