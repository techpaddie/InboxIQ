import { domainToASCII } from 'node:url';

export type Parsed =
  | { ok: true; email: string; localPart: string; domain: string }
  | { ok: false; email: string; localPart: string; domain: string; error: string };

/** Strips wrappers commonly found in pasted lists: mailto:, <addr>, "Name <addr>", quotes. */
export function unwrap(input: string): string {
  let s = input.trim();
  const angle = s.match(/<([^<>]*@[^<>]*)>\s*$/);
  if (angle) s = angle[1].trim();
  s = s.replace(/^mailto:/i, '');
  if (/^(["']).*\1$/.test(s)) s = s.slice(1, -1).trim();
  return s;
}

export function normalizeDomain(d: string): string {
  const lower = d.trim().toLowerCase().replace(/\.$/, '');
  if (!lower || /[\s/\\?#@:%\[\]]/.test(lower)) return '';
  return domainToASCII(lower);
}

export function isValidDomain(d: string): boolean {
  if (!d || d.length > 253) return false;
  const labels = d.split('.');
  if (labels.length < 2) return false;
  if (!labels.every((l) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return false;
  return /^(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(labels[labels.length - 1]);
}

const LOCAL = /^[\p{L}\p{N}\p{M}!#$%&'*+/=?^_`{|}~-]+(?:\.[\p{L}\p{N}\p{M}!#$%&'*+/=?^_`{|}~-]+)*$/u;

export function parseEmail(input: string): Parsed {
  const s = unwrap(input).normalize('NFC');
  const fallback = s.toLowerCase();
  const fail = (error: string, localPart = '', domain = ''): Parsed => ({ ok: false, email: fallback, localPart, domain, error });

  if (!s) return fail('Address is empty');
  if (s.length > 320) return { ok: false, email: fallback.slice(0, 320), localPart: '', domain: '', error: 'Address is too long' };
  const at = s.lastIndexOf('@');
  if (at < 0) return fail('Missing @ symbol');
  const local = s.slice(0, at).toLowerCase();
  const rawDomain = s.slice(at + 1);
  if (!local) return fail('Missing username before @');
  if (!rawDomain) return fail('Missing domain after @', local);
  if (local.includes('@')) return fail('More than one @ symbol');
  if (/\s/.test(s)) return fail('Address contains spaces');
  if (Buffer.byteLength(local) > 64) return fail('Username is longer than 64 characters');
  if (!LOCAL.test(local)) return fail('Username has invalid characters or misplaced dots');
  if (rawDomain.endsWith('.') || rawDomain.startsWith('.')) return fail('Domain starts or ends with a dot', local);
  const domain = normalizeDomain(rawDomain);
  if (!isValidDomain(domain)) return fail('Domain is not valid', local);
  const email = `${local}@${domain}`;
  if (Buffer.byteLength(email) > 254) return fail('Address is longer than 254 characters');
  return { ok: true, email, localPart: local, domain };
}
