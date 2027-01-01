import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import {
  CLEANING_OPTIONS, DEFAULT_CLEANING, emptyCounts,
  type CheckMode, type CleaningRules, type CleaningSummary, type EspReport, type EspRow,
  type Job, type JobStatus, type ResultFilter, type ResultRow, type Status, type VerificationResult,
} from '../shared/types';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, expires INTEGER NOT NULL, fingerprint TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  total INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  finished_at TEXT,
  error TEXT,
  cleaning TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  row_num INTEGER NOT NULL,
  original TEXT NOT NULL,
  email TEXT NOT NULL,
  duplicate INTEGER NOT NULL DEFAULT 0,
  status TEXT,
  local_part TEXT NOT NULL DEFAULT '',
  domain TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  check_level TEXT NOT NULL DEFAULT 'syntax',
  suggestion TEXT NOT NULL DEFAULT '',
  disposable INTEGER NOT NULL DEFAULT 0,
  role_based INTEGER NOT NULL DEFAULT 0,
  free_provider INTEGER NOT NULL DEFAULT 0,
  catch_all INTEGER,
  provider TEXT NOT NULL DEFAULT '',
  mx_host TEXT NOT NULL DEFAULT '',
  mx_records TEXT NOT NULL DEFAULT '[]',
  smtp_code INTEGER,
  smtp_message TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_results_job ON results(job_id, row_num);
CREATE INDEX IF NOT EXISTS idx_results_email ON results(job_id, email);
CREATE INDEX IF NOT EXISTS idx_results_status ON results(job_id, status);
`;

const RULE_SQL: Record<keyof CleaningRules, string> = {
  invalid: "status = 'invalid'",
  duplicate: 'duplicate = 1',
  disposable: 'disposable = 1',
  roleBased: 'role_based = 1',
  catchAll: 'COALESCE(catch_all, 0) = 1',
  typo: "suggestion <> ''",
  unknown: "status = 'unknown'",
};

export function normalizeRules(input: unknown, base: CleaningRules = DEFAULT_CLEANING): CleaningRules {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out = { ...base };
  for (const { key } of CLEANING_OPTIONS) if (typeof src[key] === 'boolean') out[key] = src[key] as boolean;
  return out;
}

type Raw = Record<string, any>;

function toRow(r: Raw): ResultRow {
  return {
    id: r.id, row: r.row_num, original: r.original, email: r.email, duplicate: !!r.duplicate,
    status: r.status, localPart: r.local_part, domain: r.domain, score: r.score, reason: r.reason,
    checkLevel: r.check_level, suggestion: r.suggestion, disposable: !!r.disposable,
    roleBased: !!r.role_based, freeProvider: !!r.free_provider,
    catchAll: r.catch_all === null ? null : !!r.catch_all, provider: r.provider, mxHost: r.mx_host,
    mxRecords: JSON.parse(r.mx_records), smtpCode: r.smtp_code, smtpMessage: r.smtp_message,
    checkedAt: r.checked_at,
  };
}

export class Store {
  readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
    this.db.exec(SCHEMA);
    this.migrate();
  }

  private migrate() {
    const cols = (table: string) => new Set(this.all(`PRAGMA table_info(${table})`).map((r) => r.name as string));
    if (!cols('sessions').has('owner')) this.db.exec("ALTER TABLE sessions ADD COLUMN owner TEXT NOT NULL DEFAULT 'local'");
    if (!cols('jobs').has('owner')) this.db.exec("ALTER TABLE jobs ADD COLUMN owner TEXT NOT NULL DEFAULT ''");
  }

  close() { this.db.close(); }

  private all(sql: string, ...p: SQLInputValue[]): Raw[] { return this.db.prepare(sql).all(...p) as Raw[]; }
  private get(sql: string, ...p: SQLInputValue[]): Raw | undefined { return this.db.prepare(sql).get(...p) as Raw | undefined; }
  private run(sql: string, ...p: SQLInputValue[]) { return this.db.prepare(sql).run(...p); }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try { const v = fn(); this.db.exec('COMMIT'); return v; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  getKv<T>(key: string): T | undefined {
    const r = this.get('SELECT value FROM kv WHERE key = ?', key);
    return r ? JSON.parse(r.value) : undefined;
  }
  setKv(key: string, value: unknown) {
    this.run('INSERT INTO kv(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
  }

  addSession(id: string, expires: number, fp: string, owner = 'local') {
    this.run('DELETE FROM sessions WHERE expires < ?', Date.now());
    this.run('INSERT INTO sessions(id, expires, fingerprint, owner) VALUES(?, ?, ?, ?)', id, expires, fp, owner);
  }
  hasSession(id: string, fp: string) {
    return !!this.get('SELECT 1 FROM sessions WHERE id = ? AND expires > ? AND fingerprint = ?', id, Date.now(), fp);
  }
  sessionOwner(id: string): string | undefined {
    return this.get('SELECT owner FROM sessions WHERE id = ? AND expires > ?', id, Date.now())?.owner;
  }
  deleteSession(id: string) { this.run('DELETE FROM sessions WHERE id = ?', id); }

  createJob(name: string, mode: CheckMode, rows: { original: string; email: string; duplicate: boolean }[], owner = ''): number {
    return this.tx(() => {
      const id = Number(this.run(
        "INSERT INTO jobs(name, mode, status, total, created_at, cleaning, owner) VALUES(?, ?, 'queued', ?, ?, ?, ?)",
        name, mode, rows.length, new Date().toISOString(), JSON.stringify(DEFAULT_CLEANING), owner,
      ).lastInsertRowid);
      const ins = this.db.prepare('INSERT INTO results(job_id, row_num, original, email, duplicate) VALUES(?, ?, ?, ?, ?)');
      rows.forEach((r, i) => ins.run(id, i + 1, r.original, r.email, r.duplicate ? 1 : 0));
      return id;
    });
  }

  private toJob(r: Raw): Job {
    const counts = emptyCounts();
    let processed = 0;
    for (const c of this.all('SELECT status, COUNT(*) n FROM results WHERE job_id = ? AND status IS NOT NULL GROUP BY status', r.id)) {
      counts[c.status as Status] = c.n;
      processed += c.n;
    }
    return {
      id: r.id, name: r.name, mode: r.mode, status: r.status, total: r.total, processed, counts,
      createdAt: r.created_at, finishedAt: r.finished_at, error: r.error,
      cleaning: normalizeRules(JSON.parse(r.cleaning)), etaSeconds: null,
    };
  }

  getJob(id: number, owner?: string): Job | undefined {
    const r = this.get('SELECT * FROM jobs WHERE id = ?', id);
    if (!r) return undefined;
    if (owner !== undefined && !this.owns(r.owner || '', owner)) return undefined;
    return this.toJob(r);
  }
  listJobs(owner?: string): Job[] {
    const rows = owner === undefined ? this.all('SELECT * FROM jobs ORDER BY id DESC')
      : owner === 'local' ? this.all("SELECT * FROM jobs WHERE owner IN ('', 'local') ORDER BY id DESC")
      : this.all('SELECT * FROM jobs WHERE owner = ? ORDER BY id DESC', owner);
    return rows.map((r) => this.toJob(r));
  }
  private owns(jobOwner: string, owner: string) {
    if (owner === 'local') return jobOwner === '' || jobOwner === 'local';
    return jobOwner === owner;
  }
  nextJob(): Job | undefined {
    const r = this.get("SELECT * FROM jobs WHERE status IN ('queued','running') ORDER BY id LIMIT 1");
    return r ? this.toJob(r) : undefined;
  }
  setJobStatus(id: number, status: JobStatus, error: string | null = null) {
    const done = status === 'completed' || status === 'cancelled' || status === 'failed';
    this.run('UPDATE jobs SET status = ?, error = ?, finished_at = ? WHERE id = ?', status, error, done ? new Date().toISOString() : null, id);
  }
  setCleaning(id: number, rules: CleaningRules) { this.run('UPDATE jobs SET cleaning = ? WHERE id = ?', JSON.stringify(rules), id); }
  deleteJob(id: number) { this.run('DELETE FROM jobs WHERE id = ?', id); }

  pending(jobId: number): { email: string; original: string }[] {
    return this.all(
      'SELECT email, original FROM results WHERE job_id = ? AND status IS NULL AND duplicate = 0 ORDER BY row_num', jobId,
    ) as { email: string; original: string }[];
  }
  pendingCount(jobId: number): number {
    return this.get('SELECT COUNT(*) n FROM results WHERE job_id = ? AND status IS NULL AND duplicate = 0', jobId)!.n;
  }

  saveResult(jobId: number, r: VerificationResult) {
    this.run(
      `UPDATE results SET status=?, local_part=?, domain=?, score=?, reason=?, check_level=?, suggestion=?, disposable=?,
       role_based=?, free_provider=?, catch_all=?, provider=?, mx_host=?, mx_records=?, smtp_code=?, smtp_message=?, checked_at=?
       WHERE job_id = ? AND email = ?`,
      r.status, r.localPart, r.domain, r.score, r.reason, r.checkLevel, r.suggestion, +r.disposable,
      +r.roleBased, +r.freeProvider, r.catchAll === null ? null : +r.catchAll, r.provider, r.mxHost,
      JSON.stringify(r.mxRecords), r.smtpCode, r.smtpMessage, r.checkedAt, jobId, r.email,
    );
  }

  private where(job: Job, f: ResultFilter): { sql: string; params: SQLInputValue[] } {
    const parts = ['job_id = ?', 'status IS NOT NULL'];
    const params: SQLInputValue[] = [job.id];
    if (f.status) { parts.push('status = ?'); params.push(f.status); }
    if (f.providers?.length) {
      parts.push(`provider IN (${f.providers.map(() => '?').join(',')})`);
      params.push(...f.providers);
    } else if (f.provider) { parts.push('provider = ?'); params.push(f.provider); }
    if (f.q) {
      const like = `%${f.q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
      parts.push("(email LIKE ? ESCAPE '\\' OR reason LIKE ? ESCAPE '\\' OR provider LIKE ? ESCAPE '\\' OR mx_host LIKE ? ESCAPE '\\')");
      params.push(like, like, like, like);
    }
    if (f.cleaned) {
      for (const { key } of CLEANING_OPTIONS) if (job.cleaning[key]) parts.push(`NOT (${RULE_SQL[key]})`);
    }
    return { sql: parts.join(' AND '), params };
  }

  countResults(job: Job, f: ResultFilter): number {
    const w = this.where(job, f);
    return this.get(`SELECT COUNT(*) n FROM results WHERE ${w.sql}`, ...w.params)!.n;
  }

  results(job: Job, f: ResultFilter, limit = -1, offset = 0): ResultRow[] {
    const w = this.where(job, f);
    return this.all(`SELECT * FROM results WHERE ${w.sql} ORDER BY row_num LIMIT ? OFFSET ?`, ...w.params, limit, offset).map(toRow);
  }

  cleaningSummary(job: Job): CleaningSummary {
    const cols = CLEANING_OPTIONS.map(({ key }) => `COALESCE(SUM(CASE WHEN ${RULE_SQL[key]} THEN 1 ELSE 0 END), 0) AS ${key}`);
    const r = this.get(`SELECT COUNT(*) total, ${cols.join(', ')} FROM results WHERE job_id = ? AND status IS NOT NULL`, job.id)!;
    const { total, ...counts } = r;
    return { total, remaining: this.countResults(job, { cleaned: true }), counts: counts as CleaningSummary['counts'] };
  }

  espReport(job: Job, cleaned: boolean): EspReport {
    const w = this.where(job, { cleaned });
    const rows = this.all(
      `SELECT provider, COUNT(*) total, COUNT(DISTINCT NULLIF(domain, '')) domains,
        SUM(status='valid') valid, SUM(status='risky') risky, SUM(status='invalid') invalid, SUM(status='unknown') unknown
       FROM results WHERE ${w.sql} GROUP BY provider ORDER BY total DESC, provider`, ...w.params,
    );
    const top = new Map<string, string>();
    for (const m of this.all(
      `SELECT provider, mx_host, COUNT(*) n FROM results WHERE ${w.sql} AND mx_host <> '' GROUP BY provider, mx_host ORDER BY n DESC, mx_host`, ...w.params,
    )) if (!top.has(m.provider)) top.set(m.provider, m.mx_host);
    const total = rows.reduce((s, r) => s + r.total, 0);
    return {
      total,
      rows: rows.map((r): EspRow => ({
        provider: r.provider, total: r.total, domains: r.domains,
        share: total ? Math.round((r.total / total) * 1000) / 10 : 0,
        valid: r.valid, risky: r.risky, invalid: r.invalid, unknown: r.unknown,
        topMx: top.get(r.provider) ?? '',
      })),
    };
  }
}
