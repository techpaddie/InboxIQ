import { Resolver } from 'node:dns/promises';

export interface DnsClient {
  resolveMx(d: string): Promise<{ exchange: string; priority: number }[]>;
  resolve4(d: string): Promise<string[]>;
  resolve6(d: string): Promise<string[]>;
}

export type DomainInfo =
  | { kind: 'mx'; hosts: string[] }
  | { kind: 'implicit'; hosts: string[] }
  | { kind: 'nxdomain' | 'nullmx' | 'nomail' }
  | { kind: 'error'; error: string };

export function createDnsClient(servers: string[] = []): DnsClient {
  const r = new Resolver({ timeout: 4000, tries: 2 });
  if (servers.length) r.setServers(servers);
  return r;
}

const code = (e: unknown) => (e as NodeJS.ErrnoException)?.code ?? 'UNKNOWN';
const isEmpty = (e: unknown) => code(e) === 'ENODATA' || code(e) === 'ENOTFOUND';

export async function lookupDomain(dns: DnsClient, domain: string): Promise<DomainInfo> {
  try {
    const mx = await dns.resolveMx(domain);
    if (mx.length) {
      const hosts = [...mx]
        .sort((a, b) => a.priority - b.priority || a.exchange.localeCompare(b.exchange))
        .map((m) => m.exchange.toLowerCase().replace(/\.$/, ''))
        .filter(Boolean);
      return hosts.length ? { kind: 'mx', hosts: [...new Set(hosts)] } : { kind: 'nullmx' };
    }
  } catch (e) {
    if (code(e) === 'ENOTFOUND') return { kind: 'nxdomain' };
    if (!isEmpty(e)) return { kind: 'error', error: code(e) };
  }
  // RFC 5321 implicit MX: fall back to the domain's own address records.
  const settled = await Promise.allSettled([dns.resolve4(domain), dns.resolve6(domain)]);
  if (settled.some((s) => s.status === 'fulfilled' && s.value.length)) return { kind: 'implicit', hosts: [domain] };
  const failed = settled.find((s): s is PromiseRejectedResult => s.status === 'rejected' && !isEmpty(s.reason));
  if (failed) return { kind: 'error', error: code(failed.reason) };
  return { kind: 'nomail' };
}

export class DomainCache {
  private cache = new Map<string, { at: number; value: Promise<DomainInfo> }>();
  constructor(private dns: DnsClient, private ttlMs = 15 * 60_000, private max = 20_000) {}

  get(domain: string): Promise<DomainInfo> {
    const hit = this.cache.get(domain);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.value;
    if (this.cache.size >= this.max) this.cache.delete(this.cache.keys().next().value!);
    const value = lookupDomain(this.dns, domain).then((info) => {
      if (info.kind === 'error') this.cache.delete(domain);
      return info;
    });
    this.cache.set(domain, { at: Date.now(), value });
    return value;
  }
}
