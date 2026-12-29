import net from 'node:net';
import type { DnsClient } from '../server/verify/dns';
import type { Settings } from '../shared/types';

const err = (code: string) => Object.assign(new Error(code), { code });

export const MX: Record<string, string[]> = {
  'gmail.com': ['gmail-smtp-in.l.google.com'],
  'acme.io': ['acme-io.mail.protection.outlook.com'],
  'corp.io': ['aspmx.l.google.com'],
  'mailinator.com': ['mail.mailinator.com'],
  'small.io': ['mx.small.io'],
  'catch.io': ['mx.catch.io'],
  'null.io': [''],
  'web.io': [],
};

export const fakeDns = (overrides: Partial<DnsClient> = {}): DnsClient => ({
  async resolveMx(d) {
    if (d === 'flaky.io') throw err('ETIMEOUT');
    if (!(d in MX)) throw err('ENOTFOUND');
    if (!MX[d].length) throw err('ENODATA');
    return MX[d].map((exchange, i) => ({ exchange, priority: i * 10 }));
  },
  async resolve4() { return ['93.184.215.14']; },
  async resolve6() { throw err('ENODATA'); },
  ...overrides,
});

export const settings: Settings = {
  smtpEnabled: true, smtpPerMinute: 600, smtpPerProviderPerMinute: 600, smtpHelo: 'check.example.com',
  smtpFrom: 'v@example.com', concurrency: 5, perDomainConcurrency: 2, maxRows: 1000, customDisposable: [],
};

export async function fakeSmtp(rcpt: (to: string) => string) {
  const commands: string[] = [];
  let connections = 0;
  const server = net.createServer((sock) => {
    connections++;
    sock.on('error', () => {});
    sock.write('220 fake ESMTP\r\n');
    let buf = '';
    sock.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        commands.push(line);
        if (line.startsWith('EHLO')) sock.write('250-fake\r\n250 SIZE 1000\r\n');
        else if (line.startsWith('MAIL')) sock.write('250 ok\r\n');
        else if (line.startsWith('RCPT')) sock.write(rcpt(line.slice(9, -1)) + '\r\n');
        else if (line === 'QUIT') sock.end('221 bye\r\n');
        else sock.write('500 what\r\n');
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    port: (server.address() as net.AddressInfo).port,
    commands,
    connections: () => connections,
    close: () => new Promise((r) => server.close(r)),
  };
}
