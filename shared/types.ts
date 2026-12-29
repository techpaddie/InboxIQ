export type Status = 'valid' | 'risky' | 'invalid' | 'unknown';
export const STATUSES: Status[] = ['valid', 'risky', 'invalid', 'unknown'];
export type StatusCounts = Record<Status, number>;
export const emptyCounts = (): StatusCounts => ({ valid: 0, risky: 0, invalid: 0, unknown: 0 });

export type CheckMode = 'dns' | 'smtp';
export type CheckLevel = 'syntax' | 'dns' | 'smtp';
export type Outcome = 'pass' | 'warn' | 'fail' | 'unknown' | 'skipped';

export interface Check {
  id: string;
  label: string;
  outcome: Outcome;
  detail: string;
}

export interface VerificationResult {
  email: string;
  original: string;
  localPart: string;
  domain: string;
  status: Status;
  score: number;
  reason: string;
  checkLevel: CheckLevel;
  suggestion: string;
  disposable: boolean;
  roleBased: boolean;
  freeProvider: boolean;
  catchAll: boolean | null;
  provider: string;
  mxHost: string;
  mxRecords: string[];
  smtpCode: number | null;
  smtpMessage: string;
  checkedAt: string;
  checks: Check[];
}

export interface ResultRow extends Omit<VerificationResult, 'checks'> {
  id: number;
  row: number;
  duplicate: boolean;
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';

export interface Job {
  id: number;
  name: string;
  mode: CheckMode;
  status: JobStatus;
  total: number;
  processed: number;
  counts: StatusCounts;
  createdAt: string;
  finishedAt: string | null;
  error: string | null;
  cleaning: CleaningRules;
  etaSeconds: number | null;
}

export interface CleaningRules {
  invalid: boolean;
  duplicate: boolean;
  disposable: boolean;
  roleBased: boolean;
  catchAll: boolean;
  typo: boolean;
  unknown: boolean;
}

export const CLEANING_OPTIONS: { key: keyof CleaningRules; label: string; hint: string }[] = [
  { key: 'invalid', label: 'Invalid', hint: 'Bad syntax, no mail server, or mailbox not found' },
  { key: 'duplicate', label: 'Duplicates', hint: 'Repeat occurrences of the same address' },
  { key: 'disposable', label: 'Disposable', hint: 'Temporary inbox services' },
  { key: 'roleBased', label: 'Role-based', hint: 'Shared inboxes such as info@ or support@' },
  { key: 'catchAll', label: 'Catch-all', hint: 'Domains that accept every address' },
  { key: 'typo', label: 'Likely typos', hint: 'Domains that look like misspellings' },
  { key: 'unknown', label: 'Unknown', hint: 'Checks that could not reach a conclusion' },
];

export const DEFAULT_CLEANING: CleaningRules = {
  invalid: true,
  duplicate: true,
  disposable: true,
  roleBased: false,
  catchAll: false,
  typo: true,
  unknown: false,
};

export interface CleaningSummary {
  total: number;
  remaining: number;
  counts: Record<keyof CleaningRules, number>;
}

export interface ResultFilter {
  q?: string;
  status?: Status | '';
  provider?: string;
  providers?: string[];
  cleaned?: boolean;
}

export interface ResultsPage {
  rows: ResultRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface EspRow extends StatusCounts {
  provider: string;
  total: number;
  share: number;
  domains: number;
  topMx: string;
}

export interface EspReport {
  total: number;
  rows: EspRow[];
}

export interface Settings {
  smtpEnabled: boolean;
  smtpPerMinute: number;
  smtpPerProviderPerMinute: number;
  smtpHelo: string;
  smtpFrom: string;
  concurrency: number;
  perDomainConcurrency: number;
  maxRows: number;
  customDisposable: string[];
}

export interface ParsePreview {
  columns: string[];
  hasHeader: boolean;
  emailColumn: number;
  totalRows: number;
  sample: string[][];
  uniqueCount: number;
  duplicateCount: number;
}

export interface ExtractResult {
  emails: string[];
  found: number;
  extracted: number;
  unique: number;
  duplicates: number;
  invalid: number;
}

export interface ConnectivityResult {
  ok: boolean;
  host: string;
  detail: string;
}
