import { useState, type FormEvent } from 'react';
import type { ConnectivityResult, Settings } from '../../../shared/types';
import { api, errMsg } from '../api';
import { ErrorNote, Notice, PageHeader, Spinner } from '../ui';

type NumKey = 'smtpPerMinute' | 'smtpPerProviderPerMinute' | 'concurrency' | 'perDomainConcurrency' | 'maxRows';

export default function SettingsPage({ settings, onSave }: { settings: Settings; onSave: (s: Settings) => void }) {
  const [s, setS] = useState(settings);
  const [domains, setDomains] = useState(settings.customDisposable.join('\n'));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const [conn, setConn] = useState<ConnectivityResult>();

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => { setS((p) => ({ ...p, [k]: v })); setSaved(false); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(''); setSaved(false);
    try {
      const next = await api.put<Settings>('/settings', { ...s, customDisposable: domains.split(/[\s,;]+/).filter(Boolean) });
      setS(next); setDomains(next.customDisposable.join('\n')); onSave(next); setSaved(true);
    } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  };
  const test = async () => {
    setTesting(true); setConn(undefined);
    try { setConn(await api.post<ConnectivityResult>('/settings/test-smtp')); }
    catch (e) { setConn({ ok: false, host: '', detail: errMsg(e) }); } finally { setTesting(false); }
  };

  const numField = (k: NumKey, label: string, max: number, hint: string) => (
    <label className="field">{label}
      <input type="number" min={1} max={max} required value={Number.isNaN(s[k]) ? '' : s[k]} onChange={(e) => set(k, e.target.valueAsNumber)} />
      <small className="muted">{hint}</small>
    </label>
  );

  return (
    <form className="stack narrow" onSubmit={submit}>
      <PageHeader title="Settings" kicker="$ verify.settings" sub="Changes apply to new checks. SMTP rate limits also apply to a running list." />
      <section className="card stack">
        <h2>Mailbox checks (SMTP)</h2>
        <p className="muted">InboxIQ asks the recipient's mail server whether a mailbox exists and disconnects without sending a message. This needs outbound access on port 25.</p>
        <div><button type="button" className="btn" onClick={test} disabled={testing}>{testing && <Spinner />}Test port 25 connectivity</button></div>
        {conn && <Notice kind={conn.ok ? 'success' : 'warn'}><span className="break">{conn.detail}</span></Notice>}
        <label className="check"><input type="checkbox" checked={s.smtpEnabled} onChange={(e) => set('smtpEnabled', e.target.checked)} /><strong>Enable mailbox checks</strong></label>
        <div className="form-grid">
          <label className="field">SMTP hostname
            <input value={s.smtpHelo} placeholder="mail.example.com" required={s.smtpEnabled} onChange={(e) => set('smtpHelo', e.target.value)} />
            <small className="muted">Should match the reverse DNS (PTR) record of this server.</small>
          </label>
          <label className="field">Sender address
            <input type="email" value={s.smtpFrom} placeholder="verify@example.com" required={s.smtpEnabled} onChange={(e) => set('smtpFrom', e.target.value)} />
            <small className="muted">A real address on a domain you control.</small>
          </label>
          {numField('smtpPerMinute', 'Checks per minute', 600, 'Hostinger VPS limits sending to 5 per minute.')}
          {numField('smtpPerProviderPerMinute', 'Checks per provider per minute', 600, 'Checks pause automatically when a provider defers or blocks them.')}
        </div>
      </section>
      <section className="card stack">
        <h2>Bulk processing</h2>
        <div className="form-grid">
          {numField('concurrency', 'Concurrent checks', 100, 'How many addresses are checked at once.')}
          {numField('perDomainConcurrency', 'Concurrent checks per domain', 20, 'Limits load on any single domain.')}
          {numField('maxRows', 'Maximum rows per list', 200000, 'Up to 200,000.')}
        </div>
      </section>
      <section className="card stack">
        <h2>Custom disposable domains</h2>
        <label className="field">One domain per line
          <textarea rows={6} value={domains} spellCheck={false} placeholder="throwaway.example" onChange={(e) => { setDomains(e.target.value); setSaved(false); }} />
          <small className="muted">These are added to the built-in list. Subdomains are included.</small>
        </label>
      </section>
      <ErrorNote error={error} />
      {saved && <Notice kind="success">Settings saved.</Notice>}
      <div><button className="btn primary" disabled={busy}>{busy && <Spinner />}Save settings</button></div>
    </form>
  );
}
