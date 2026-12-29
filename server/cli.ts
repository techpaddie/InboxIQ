import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword, MIN_PASSWORD } from './auth';
import { createDnsClient } from './verify/dns';
import { SmtpChecker } from './verify/smtp';

function askHidden(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
    process.stdout.write(prompt);
    (rl as any)._writeToOutput = () => {};
    rl.question('', (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}

const [cmd, arg] = process.argv.slice(2);

if (cmd === 'hash-password') {
  const pw = await askHidden('New password: ');
  if (pw.length < MIN_PASSWORD) { console.error(`Use at least ${MIN_PASSWORD} characters.`); process.exit(1); }
  console.log(await hashPassword(pw));
} else if (cmd === 'test-smtp') {
  const servers = (process.env.DNS_SERVERS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const r = await new SmtpChecker(createDnsClient(servers)).connectivity();
  console.log(r.detail);
  process.exit(r.ok ? 0 : 1);
} else if (cmd === 'backup') {
  const src = path.resolve(process.env.DATA_DIR || 'data', 'inboxiq.db');
  if (!fs.existsSync(src)) { console.error(`No database at ${src}`); process.exit(1); }
  const dest = path.resolve(arg || `inboxiq-${new Date().toISOString().slice(0, 10)}.db`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.rmSync(dest, { force: true });
  const db = new DatabaseSync(src);
  db.exec('PRAGMA busy_timeout = 10000');
  db.prepare('VACUUM INTO ?').run(dest);
  db.close();
  console.log(`Backup written to ${dest}`);
} else {
  console.error('Usage: cli <hash-password | test-smtp | backup [file]>');
  process.exit(1);
}
