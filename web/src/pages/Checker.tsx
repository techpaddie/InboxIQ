import { useState, type FormEvent } from 'react';
import { LEVEL_LABELS } from '../../../shared/fields';
import type { CheckMode, Settings, VerificationResult } from '../../../shared/types';
import { api, errMsg } from '../api';
import { Badge, ErrorNote, ModePicker, Notice, OutcomeIcon, PageHeader, Spinner } from '../ui';

export default function Checker({ settings }: { settings: Settings }) {
  const [email, setEmail] = useState('');
  const [mode, setMode] = useState<CheckMode>(settings.smtpEnabled ? 'smtp' : 'dns');
  const [result, setResult] = useState<VerificationResult>();
  const [recent, setRecent] = useState<VerificationResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (value: string) => {
    setEmail(value); setBusy(true); setError('');
    try {
      const r = await api.post<VerificationResult>('/check', { email: value, mode });
      setResult(r);
      setRecent((prev) => [r, ...prev.filter((p) => p.email !== r.email)].slice(0, 6));
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <div className="stack narrow">
      <PageHeader title="Email Checker" kicker="$ verify.email" sub="Check a single address and see how it was scored." />
      <form className="card accent stack" onSubmit={(e: FormEvent) => { e.preventDefault(); run(email); }}>
        <div className="row">
          <input className="grow big" aria-label="Email address" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required maxLength={500} spellCheck={false} autoComplete="off" />
          <button className="btn primary big" disabled={busy || !email.trim()}>{busy && <Spinner />}{busy ? 'Checking' : 'Check email'}</button>
        </div>
        {busy && mode === 'smtp' && <p className="muted small">Contacting the mail server. This can take up to a minute.</p>}
        <ModePicker mode={mode} onChange={setMode} settings={settings} />
      </form>
      <ErrorNote error={error} />
      {result && (
        <section className="card stack result-card" aria-live="polite">
          <div className="verdict">
            <div className={`score ${result.status}`}><strong>{result.score}</strong><small>of 100</small></div>
            <div className="grow">
              <div className="row wrap"><h2 className="break">{result.email}</h2><Badge status={result.status} /></div>
              <p>{result.reason}</p>
              <p className="muted small">Check level: {LEVEL_LABELS[result.checkLevel]}</p>
            </div>
          </div>
          {result.suggestion && (
            <Notice kind="warn">Did you mean <button className="link" onClick={() => run(result.suggestion)}>{result.suggestion}</button>?</Notice>
          )}
          {result.status === 'valid' && result.checkLevel === 'dns' && (
            <Notice>This address passed DNS-level checks only. The mailbox itself was not confirmed.</Notice>
          )}
          <div className="split">
            <ul className="checks">
              {result.checks.map((c) => (
                <li key={c.id}><OutcomeIcon outcome={c.outcome} /><div><strong>{c.label}</strong><p className="muted small break">{c.detail}</p></div></li>
              ))}
            </ul>
            <dl className="facts">
              <dt>Email provider</dt><dd>{result.provider}</dd>
              <dt>Domain</dt><dd>{result.domain || '—'}</dd>
              <dt>Free provider</dt><dd>{result.freeProvider ? 'Yes' : 'No'}</dd>
              <dt>MX records</dt>
              <dd>{result.mxRecords.length ? result.mxRecords.map((m) => <div key={m} className="mono">{m}</div>) : '—'}</dd>
              {result.smtpMessage && <><dt>SMTP response</dt><dd className="mono">{result.smtpCode ?? ''} {result.smtpMessage}</dd></>}
            </dl>
          </div>
        </section>
      )}
      {recent.length > 1 && (
        <section className="card">
          <h3>Recent checks</h3>
          <ul className="recent">
            {recent.map((r) => (
              <li key={r.email}><button onClick={() => { setResult(r); setEmail(r.email); }}><span className="break">{r.email}</span><Badge status={r.status} /></button></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
