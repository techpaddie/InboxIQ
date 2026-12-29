import net from 'node:net';
import { randomBytes } from 'node:crypto';
import type { DnsClient } from './dns';
import type { ConnectivityResult } from '../../shared/types';

const blocked = new net.BlockList();
for (const [a, p] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as [string, number][]) blocked.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as [string, number][]) blocked.addSubnet(a, p, 'ipv6');
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

export function isPublicIp(ip: string): boolean {
  const v = net.isIP(ip);
  if (v === 4) return !blocked.check(ip, 'ipv4');
  if (v === 6) return globalV6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6');
  return false;
}

export interface Reply { code: number; text: string }

class Session {
  private buf = '';
  private lines: string[] = [];
  private queue: Reply[] = [];
  private waiter?: { res: (r: Reply) => void; rej: (e: Error) => void };
  private err?: Error;
  private sock: net.Socket;
  private timer: NodeJS.Timeout;

  constructor(ip: string, port: number, private timeoutMs: number) {
    this.sock = net.connect({ host: ip, port });
    this.sock.setEncoding('utf8');
    this.sock.on('data', (d: string) => this.onData(d));
    this.sock.on('error', (e) => this.fail(e));
    this.sock.on('close', () => this.fail(new Error('Connection closed by server')));
    this.timer = setTimeout(() => { this.fail(new Error('SMTP session timed out')); this.sock.destroy(); }, timeoutMs * 3);
  }

  private fail(e: Error) {
    this.err ??= e;
    this.waiter?.rej(this.err);
    this.waiter = undefined;
  }

  private onData(d: string) {
    this.buf += d;
    if (this.buf.length > 16_384 || this.lines.length > 100) { this.fail(new Error('SMTP reply too long')); this.sock.destroy(); return; }
    let i: number;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      const m = line.match(/^(\d{3})([ -]?)(.*)$/);
      if (!m) { this.fail(new Error('Malformed SMTP reply')); this.sock.destroy(); return; }
      this.lines.push(m[3]);
      if (m[2] !== '-') {
        const reply = { code: Number(m[1]), text: this.lines.join(' ').slice(0, 500) };
        this.lines = [];
        if (this.waiter) { this.waiter.res(reply); this.waiter = undefined; } else this.queue.push(reply);
      }
    }
  }

  read(): Promise<Reply> {
    const q = this.queue.shift();
    if (q) return Promise.resolve(q);
    if (this.err) return Promise.reject(this.err);
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.fail(new Error('SMTP reply timed out')); this.sock.destroy(); }, this.timeoutMs);
      this.waiter = { res: (r) => { clearTimeout(t); res(r); }, rej: (e) => { clearTimeout(t); rej(e); } };
    });
  }

  cmd(line: string) {
    if (/[\r\n]/.test(line)) throw new Error('Invalid SMTP command');
    this.sock.write(line + '\r\n');
    return this.read();
  }

  close() {
    clearTimeout(this.timer);
    if (!this.sock.destroyed) {
      this.sock.end('QUIT\r\n');
      setTimeout(() => this.sock.destroy(), 500).unref();
    }
  }
}

export type SmtpVerdict = 'accepted' | 'rejected' | 'full' | 'deferred' | 'blocked' | 'error';

export interface SmtpResult {
  verdict: SmtpVerdict;
  code: number | null;
  message: string;
  catchAll: boolean | null;
}

const BLOCK_RE = /spamhaus|block ?list|black ?list|blocked|banned|\brbl\b|\bdnsbl\b|reputation|spam|policy|client host|your ip|access denied|relay|not permitted|too many|rate limit|service unavailable|ptr|reverse dns|helo|authenticat|5\.7\./i;
const NOUSER_RE = /5\.1\.[0-6]|5\.2\.1|5\.4\.1|does ?n[o']t exist|no such|not exist|unknown|not found|invalid (recipient|mailbox|address)|recipient.*(rejected|invalid|not)|user.*(unknown|invalid|not)|no mailbox|unrouteable|undeliverable|disabled|inactive|mailbox unavailable|address rejected|bad destination/i;

export function classifyRcpt(r: Reply): SmtpVerdict {
  if (r.code >= 200 && r.code < 300) return 'accepted';
  const t = r.text;
  if (r.code === 552 || /[45]\.2\.2|mailbox (is )?full|over quota|quota exceeded|insufficient storage/i.test(t)) return 'full';
  if (r.code >= 400 && r.code < 500) return 'deferred';
  if (r.code >= 500) {
    if (/5\.1\.1|5\.4\.1|5\.2\.1|5\.1\.10/.test(t)) return 'rejected';
    if (/5\.7\.\d|spamhaus|block ?list|black ?list|banned|client host|your ip|reputation/i.test(t)) return 'blocked';
    if (NOUSER_RE.test(t)) return 'rejected';
    if (BLOCK_RE.test(t)) return 'blocked';
    return r.code === 550 || r.code === 551 || r.code === 553 ? 'rejected' : 'error';
  }
  return 'error';
}

/** Sliding one-minute window limiter. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private windowMs = 60_000) {}

  /** Milliseconds until a slot is free for every [key, limit]; takes the slots when 0. */
  tryTake(limits: [string, number][], now = Date.now()): number {
    let wait = 0;
    for (const [key, limit] of limits) {
      const h = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
      this.hits.set(key, h);
      if (h.length >= limit) wait = Math.max(wait, h[h.length - limit] + this.windowMs - now);
    }
    if (wait === 0) for (const [key] of limits) this.hits.get(key)!.push(now);
    return wait;
  }
}

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((res, rej) => {
    if (signal?.aborted) return rej(new Error('Aborted'));
    const onAbort = () => { clearTimeout(t); rej(new Error('Aborted')); };
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); res(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

export interface SmtpOptions {
  helo: string;
  from: string;
  perMinute: number;
  perProviderPerMinute: number;
}

export interface SmtpTransport {
  port?: number;
  timeoutMs?: number;
  allowIp?: (ip: string) => boolean;
  backoffBaseMs?: number;
  windowMs?: number;
}

export class SmtpChecker {
  private limiter: RateLimiter;
  private catchAll = new Map<string, { at: number; value: boolean }>();
  private backoff = new Map<string, { until: number; strikes: number }>();
  private port: number;
  private timeoutMs: number;
  private allowIp: (ip: string) => boolean;
  private backoffBase: number;

  constructor(private dns: DnsClient, t: SmtpTransport = {}) {
    this.port = t.port ?? 25;
    this.timeoutMs = t.timeoutMs ?? 10_000;
    this.allowIp = t.allowIp ?? isPublicIp;
    this.backoffBase = t.backoffBaseMs ?? 30_000;
    this.limiter = new RateLimiter(t.windowMs ?? 60_000);
  }

  private async resolve(host: string): Promise<{ ip?: string; refused: boolean }> {
    let refused = false;
    for (const fn of [() => this.dns.resolve4(host), () => this.dns.resolve6(host)]) {
      const ips = await fn().catch(() => [] as string[]);
      const ip = ips.find((i) => this.allowIp(i));
      if (ip) return { ip, refused };
      if (ips.length) refused = true;
    }
    return { refused };
  }

  private penalize(key: string) {
    const strikes = Math.min((this.backoff.get(key)?.strikes ?? 0) + 1, 6);
    this.backoff.set(key, { strikes, until: Date.now() + this.backoffBase * 2 ** (strikes - 1) });
  }

  async check(
    email: string, domain: string, hosts: string[], group: string, o: SmtpOptions,
    opts: { signal?: AbortSignal; maxWaitMs?: number } = {},
  ): Promise<SmtpResult> {
    const fail = (verdict: SmtpVerdict, message: string, code: number | null = null): SmtpResult => ({ verdict, code, message, catchAll: null });
    const cached = this.catchAll.get(domain);
    const known = cached && Date.now() - cached.at < 6 * 3600_000 ? cached.value : null;
    if (known) return { verdict: 'accepted', code: 250, message: 'Domain accepts all recipients', catchAll: true };

    let ip: string | undefined;
    let refused = false;
    for (const h of hosts.slice(0, 3)) {
      const r = await this.resolve(h);
      refused ||= r.refused;
      if (r.ip) { ip = r.ip; break; }
    }
    if (!ip) return fail('error', refused ? 'Refused: mail server resolves to a private or internal address' : 'Could not resolve mail server address');

    const started = Date.now();
    for (;;) {
      const b = this.backoff.get(group);
      const now = Date.now();
      if (b && b.until > now && (b.strikes >= 4 || opts.maxWaitMs !== undefined)) {
        return fail('deferred', 'Paused checks for this provider after repeated deferrals or blocks');
      }
      const wait = b && b.until > now ? b.until - now : this.limiter.tryTake([['*', o.perMinute], [group, o.perProviderPerMinute]]);
      if (wait <= 0) break;
      if (opts.maxWaitMs !== undefined && now - started + wait > opts.maxWaitMs) {
        return fail('deferred', `SMTP rate limit reached. Try again in ${Math.ceil(wait / 1000)} seconds.`);
      }
      await sleep(wait, opts.signal);
    }

    const s = new Session(ip, this.port, this.timeoutMs);
    try {
      const pre = (r: Reply): SmtpResult => {
        this.penalize(group);
        return fail(r.code >= 500 ? 'blocked' : 'deferred', r.text, r.code);
      };
      let r = await s.read();
      if (r.code !== 220) return pre(r);
      r = await s.cmd(`EHLO ${o.helo}`);
      if (r.code >= 500) r = await s.cmd(`HELO ${o.helo}`);
      if (r.code !== 250) return pre(r);
      r = await s.cmd(`MAIL FROM:<${o.from}>`);
      if (r.code !== 250) return pre(r);

      r = await s.cmd(`RCPT TO:<${email}>`);
      const verdict = classifyRcpt(r);
      if (verdict === 'deferred' || verdict === 'blocked') this.penalize(group);
      else this.backoff.delete(group);

      let catchAll: boolean | null = null;
      if (verdict === 'accepted') {
        catchAll = known;
        if (catchAll === null) {
          try {
            const probe = await s.cmd(`RCPT TO:<${randomBytes(10).toString('hex')}@${domain}>`);
            const v = classifyRcpt(probe);
            if (v === 'accepted' || v === 'rejected') {
              catchAll = v === 'accepted';
              if (this.catchAll.size > 20_000) this.catchAll.clear();
              this.catchAll.set(domain, { at: Date.now(), value: catchAll });
            }
          } catch { /* keep the recipient verdict */ }
        }
      }
      return { verdict, code: r.code, message: r.text, catchAll };
    } catch (e) {
      return fail('error', (e as Error).message);
    } finally {
      s.close();
    }
  }

  async connectivity(host = 'gmail-smtp-in.l.google.com'): Promise<ConnectivityResult> {
    const { ip } = await this.resolve(host);
    if (!ip) return { ok: false, host, detail: `Could not resolve ${host}. Check DNS on the server.` };
    const s = new Session(ip, this.port, Math.min(this.timeoutMs, 8000));
    try {
      const r = await s.read();
      return { ok: true, host, detail: `Connected on port ${this.port}. Server replied ${r.code} ${r.text}` };
    } catch (e) {
      return { ok: false, host, detail: `Could not reach ${host} on port ${this.port} (${(e as Error).message}). Outbound port 25 is likely blocked by this network or a firewall.` };
    } finally {
      s.close();
    }
  }
}
