import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, CircleHelp, CircleX, Info, LoaderCircle, Minus, Moon, Sun, TriangleAlert, X } from 'lucide-react';
import { AppLink } from './route';
import { applyTheme, readTheme, type Theme } from './theme';
import { STATUS_LABELS } from '../../shared/fields';
import { STATUSES, type CheckMode, type Job, type Outcome, type Settings, type Status, type StatusCounts } from '../../shared/types';
import { num } from './api';

export const Spinner = () => <LoaderCircle size={16} className="spin" aria-hidden />;

export function ThemeToggle({ compact }: { compact?: boolean }) {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    const sync = () => setTheme(readTheme());
    addEventListener('inboxiq-theme', sync);
    addEventListener('storage', sync);
    return () => {
      removeEventListener('inboxiq-theme', sync);
      removeEventListener('storage', sync);
    };
  }, []);
  const next = theme === 'light' ? 'dark' : 'light';
  return (
    <button type="button" className="theme-toggle" onClick={() => { applyTheme(next); setTheme(next); }} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
      {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
      {!compact && <span>{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>}
    </button>
  );
}

export function Badge({ status }: { status: Status }) {
  return <span className={`badge ${status}`}>{STATUS_LABELS[status]}</span>;
}

export function JobBadge({ job }: { job: Job }) {
  const label = { queued: 'Queued', running: 'Running', completed: 'Completed', cancelled: 'Cancelled', failed: 'Failed' }[job.status];
  return <span className={`tag job-${job.status}`}>{label}</span>;
}

export function OutcomeIcon({ outcome }: { outcome: Outcome }) {
  const I = { pass: CircleCheck, warn: TriangleAlert, fail: CircleX, unknown: CircleHelp, skipped: Minus }[outcome];
  return <I size={18} className={`outcome ${outcome}`} aria-label={outcome} />;
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'error' | 'success' | 'warn'; children: ReactNode }) {
  const I = kind === 'error' || kind === 'warn' ? TriangleAlert : kind === 'success' ? CircleCheck : Info;
  return (
    <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <I size={17} aria-hidden />
      <div>{children}</div>
    </div>
  );
}

export const ErrorNote = ({ error }: { error: string }) => (error ? <Notice kind="error">{error}</Notice> : null);

export function StatusBar({ counts, total }: { counts: StatusCounts; total: number }) {
  return (
    <div className="statusbar" aria-hidden>
      {STATUSES.map((s) => counts[s] > 0 && <span key={s} className={`fill-${s}`} style={{ width: `${(counts[s] / Math.max(total, 1)) * 100}%` }} title={`${STATUS_LABELS[s]}: ${num(counts[s])}`} />)}
    </div>
  );
}

export function PageHeader({ title, sub, kicker, children }: { title: string; sub?: ReactNode; kicker?: string; children?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        {kicker && <p className="kicker">{kicker}</p>}
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  );
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="modal" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === ref.current && onClose()} aria-label={title}>
      <div className="modal-inner">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </dialog>
  );
}

export function ModePicker({ mode, onChange, settings, detail }: { mode: CheckMode; onChange: (m: CheckMode) => void; settings: Settings; detail?: Partial<Record<CheckMode, string>> }) {
  const opt = (m: CheckMode, title: string, text: string, disabled = false) => (
    <label className={`choice ${mode === m ? 'on' : ''} ${disabled ? 'off' : ''}`}>
      <input type="radio" name="mode" checked={mode === m} disabled={disabled} onChange={() => onChange(m)} />
      <span>
        <strong>{title}</strong>
        <small>{text}</small>
        {detail?.[m] && <small className="eta">{detail[m]}</small>}
      </span>
    </label>
  );
  return (
    <fieldset className="choices">
      <legend>Check depth</legend>
      {opt('dns', 'DNS level', 'Syntax, domain, mail server, disposable, role, and typo checks.')}
      {opt('smtp', 'Mailbox level', settings.smtpEnabled ? `Also asks the mail server whether each mailbox exists, at up to ${settings.smtpPerMinute} per minute.` : 'Turned off.', !settings.smtpEnabled)}
      {!settings.smtpEnabled && <p className="muted small full">Enable mailbox checks in <AppLink href="/settings">Settings</AppLink>.</p>}
    </fieldset>
  );
}
