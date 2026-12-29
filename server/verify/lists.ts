import { DISPOSABLE_DATA } from './disposable-data';

const words = (s: string) => s.trim().split(/\s+/);

export const DISPOSABLE = new Set(DISPOSABLE_DATA.split('\n'));

export const FREE_DOMAINS = new Set(words(`
gmail.com googlemail.com yahoo.com ymail.com rocketmail.com yahoo.co.uk yahoo.fr yahoo.de yahoo.es yahoo.it yahoo.ca
yahoo.com.br yahoo.com.mx yahoo.co.in yahoo.in yahoo.com.au yahoo.co.jp yahoo.com.ar outlook.com hotmail.com live.com msn.com
hotmail.co.uk hotmail.fr hotmail.de hotmail.it hotmail.es outlook.es outlook.fr outlook.de live.co.uk live.fr live.ca live.nl
icloud.com me.com mac.com aol.com aim.com proton.me protonmail.com protonmail.ch pm.me tutanota.com tuta.io tuta.com
gmx.com gmx.de gmx.net gmx.at gmx.ch web.de t-online.de freenet.de mail.com email.com zoho.com zohomail.com
yandex.ru yandex.com ya.ru mail.ru inbox.ru list.ru bk.ru rambler.ru qq.com 163.com 126.com sina.com yeah.net foxmail.com
naver.com daum.net hanmail.net rediffmail.com libero.it virgilio.it tiscali.it alice.it orange.fr free.fr laposte.net
wanadoo.fr sfr.fr seznam.cz wp.pl o2.pl interia.pl onet.pl bol.com.br uol.com.br terra.com.br ig.com.br
comcast.net verizon.net att.net sbcglobal.net bellsouth.net cox.net charter.net earthlink.net optonline.net
btinternet.com sky.com shaw.ca rogers.com sympatico.ca bigpond.com optusnet.com.au fastmail.com hey.com
`));

const ROLES = new Set(words(`
abuse accounts accounting admin administrator all billing careers compliance contact contactus customerservice
dev dns do-not-reply donotreply editor enquiries everyone feedback finance help helpdesk hello hi hostmaster hr
info inquiries it jobs legal mail mailer-daemon management marketing media newsletter no-reply noreply office
orders partners postmaster pr press privacy reception root sales security service services shop staff subscribe
support sysadmin team tech unsubscribe webmaster welcome
`));

export function isRoleBased(local: string): boolean {
  return ROLES.has(local.split('+')[0]);
}

/** Matches the domain and any parent domain. */
export function isDisposable(domain: string, custom: Iterable<string> = []): boolean {
  const extra = custom instanceof Set ? (custom as Set<string>) : new Set(custom);
  const labels = domain.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const d = labels.slice(i).join('.');
    if (DISPOSABLE.has(d) || extra.has(d)) return true;
  }
  return false;
}

const POPULAR = words(`
gmail.com yahoo.com hotmail.com outlook.com icloud.com aol.com live.com msn.com protonmail.com proton.me
comcast.net ymail.com googlemail.com yahoo.co.uk hotmail.co.uk hotmail.fr yahoo.fr gmx.de web.de orange.fr
sbcglobal.net verizon.net yandex.ru
`);

const KNOWN_TYPOS: Record<string, string> = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com',
  'gmaill.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmal.com': 'gmail.com', 'gmil.com': 'gmail.com',
  'yaho.com': 'yahoo.com', 'yahoo.co': 'yahoo.com', 'hotmial.com': 'hotmail.com', 'hotmail.co': 'hotmail.com',
  'outlok.com': 'outlook.com', 'iclod.com': 'icloud.com',
};

const TLD_TYPOS: Record<string, string> = {
  con: 'com', cmo: 'com', ocm: 'com', comm: 'com', vom: 'com', xom: 'com', cpm: 'com', coom: 'com',
  nte: 'net', nett: 'net', ogr: 'org', orgg: 'org',
};

/** Real domains that sit one edit away from a popular one. */
const PROTECTED = new Set(words(`
mail.com email.com ymail.com gmx.com gmx.net wahoo.com cloud.com life.com love.com line.com ms.com ge.com
gmx.at gmx.ch live.ca yahoo.ca yahoo.in hotmail.it hotmail.de hotmail.es yahoo.it yahoo.de yahoo.es yahoo.co.in
`));

function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

export function suggestDomain(domain: string): string {
  if (FREE_DOMAINS.has(domain) || PROTECTED.has(domain)) return '';
  if (KNOWN_TYPOS[domain]) return KNOWN_TYPOS[domain];
  const dot = domain.lastIndexOf('.');
  const fixedTld = TLD_TYPOS[domain.slice(dot + 1)];
  if (fixedTld) {
    const fixed = domain.slice(0, dot + 1) + fixedTld;
    return suggestDomain(fixed) || fixed;
  }
  for (const p of POPULAR) {
    if (p.length < 9 || Math.abs(p.length - domain.length) > 1) continue;
    if (distance(domain, p) === 1) return p;
  }
  return '';
}
