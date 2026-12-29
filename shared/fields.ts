import type { CheckLevel, EspRow, ResultRow, Status } from './types';

export const STATUS_LABELS: Record<Status, string> = {
  valid: 'Valid',
  risky: 'Risky',
  invalid: 'Invalid',
  unknown: 'Unknown',
};

export const LEVEL_LABELS: Record<CheckLevel, string> = {
  syntax: 'Syntax only',
  dns: 'DNS level',
  smtp: 'Mailbox level',
};

export interface FieldDef<T> {
  key: string;
  label: string;
  group: string;
  get: (row: T) => string | number;
}

const yn = (v: boolean | null) => (v === null ? '' : v ? 'Yes' : 'No');

export const RESULT_FIELDS: FieldDef<ResultRow>[] = [
  { key: 'email', label: 'Email', group: 'Address', get: (r) => r.email },
  { key: 'original', label: 'Original input', group: 'Address', get: (r) => r.original },
  { key: 'row', label: 'Row number', group: 'Address', get: (r) => r.row },
  { key: 'localPart', label: 'Username', group: 'Address', get: (r) => r.localPart },
  { key: 'domain', label: 'Domain', group: 'Address', get: (r) => r.domain },
  { key: 'status', label: 'Status', group: 'Verdict', get: (r) => STATUS_LABELS[r.status] },
  { key: 'score', label: 'Score', group: 'Verdict', get: (r) => r.score },
  { key: 'reason', label: 'Reason', group: 'Verdict', get: (r) => r.reason },
  { key: 'checkLevel', label: 'Check level', group: 'Verdict', get: (r) => LEVEL_LABELS[r.checkLevel] },
  { key: 'suggestion', label: 'Suggested correction', group: 'Verdict', get: (r) => r.suggestion },
  { key: 'checkedAt', label: 'Checked at', group: 'Verdict', get: (r) => r.checkedAt },
  { key: 'duplicate', label: 'Duplicate', group: 'Flags', get: (r) => yn(r.duplicate) },
  { key: 'disposable', label: 'Disposable', group: 'Flags', get: (r) => yn(r.disposable) },
  { key: 'roleBased', label: 'Role-based', group: 'Flags', get: (r) => yn(r.roleBased) },
  { key: 'freeProvider', label: 'Free provider', group: 'Flags', get: (r) => yn(r.freeProvider) },
  { key: 'catchAll', label: 'Catch-all', group: 'Flags', get: (r) => yn(r.catchAll) },
  { key: 'provider', label: 'Email provider', group: 'Mail server', get: (r) => r.provider },
  { key: 'mxHost', label: 'Primary MX', group: 'Mail server', get: (r) => r.mxHost },
  { key: 'mxRecords', label: 'All MX records', group: 'Mail server', get: (r) => r.mxRecords.join('; ') },
  { key: 'smtpCode', label: 'SMTP code', group: 'Mail server', get: (r) => r.smtpCode ?? '' },
  { key: 'smtpMessage', label: 'SMTP response', group: 'Mail server', get: (r) => r.smtpMessage },
];

export const RESULT_PRESETS: { name: string; fields: string[] }[] = [
  { name: 'Emails only', fields: ['email'] },
  { name: 'Summary', fields: ['email', 'status', 'score', 'reason', 'provider'] },
  { name: 'Detailed', fields: ['email', 'status', 'score', 'reason', 'checkLevel', 'suggestion', 'duplicate', 'disposable', 'roleBased', 'catchAll', 'provider', 'mxHost'] },
  { name: 'Everything', fields: RESULT_FIELDS.map((f) => f.key) },
];

export const ESP_FIELDS: FieldDef<EspRow>[] = [
  { key: 'provider', label: 'Email provider', group: 'Provider', get: (r) => r.provider },
  { key: 'total', label: 'Addresses', group: 'Provider', get: (r) => r.total },
  { key: 'share', label: 'Share (%)', group: 'Provider', get: (r) => r.share },
  { key: 'domains', label: 'Domains', group: 'Provider', get: (r) => r.domains },
  { key: 'topMx', label: 'Most common MX', group: 'Provider', get: (r) => r.topMx },
  { key: 'valid', label: 'Valid', group: 'Status breakdown', get: (r) => r.valid },
  { key: 'risky', label: 'Risky', group: 'Status breakdown', get: (r) => r.risky },
  { key: 'invalid', label: 'Invalid', group: 'Status breakdown', get: (r) => r.invalid },
  { key: 'unknown', label: 'Unknown', group: 'Status breakdown', get: (r) => r.unknown },
];

export const ESP_PRESETS = [
  { name: 'Summary', fields: ['provider', 'total', 'share'] },
  { name: 'Everything', fields: ESP_FIELDS.map((f) => f.key) },
];

export type ExportFormat = 'csv' | 'txt';
export type ExportScope = 'all' | 'cleaned' | 'filtered';

export interface ExportPrefs {
  format: ExportFormat;
  fields: string[];
  header: boolean;
}
