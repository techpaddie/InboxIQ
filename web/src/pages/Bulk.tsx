import { useEffect, useRef, useState } from 'react';
import { FileUp, X } from 'lucide-react';
import type { CheckMode, Job, ParsePreview, Settings } from '../../../shared/types';
import { api, duration, errMsg, num } from '../api';
import { clearHandoff, readHandoff } from '../handoff';
import { navigate } from '../route';
import { ErrorNote, ModePicker, Notice, PageHeader, Spinner } from '../ui';

export default function Bulk({ settings }: { settings: Settings }) {
  const handoff = readHandoff();
  const [content, setContent] = useState(handoff?.content ?? '');
  const [filename, setFilename] = useState('');
  const [name, setName] = useState(handoff?.name ?? '');
  const [column, setColumn] = useState<number>();
  const [hasHeader, setHasHeader] = useState<boolean>();
  const [prev, setPrev] = useState<ParsePreview>();
  const [mode, setMode] = useState<CheckMode>('dns');
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fromExtract] = useState(!!handoff);
  const autoStart = useRef(!!handoff?.autoStart);

  useEffect(() => {
    if (!content.trim()) { setPrev(undefined); return; }
    let live = true;
    const t = setTimeout(() => {
      api.post<ParsePreview>('/parse', { content, filename, column, hasHeader })
        .then((p) => { if (live) { setPrev(p); setError(''); } })
        .catch((e) => { if (live) { setPrev(undefined); setError(errMsg(e)); } });
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [content, filename, column, hasHeader]);

  const reset = () => { setColumn(undefined); setHasHeader(undefined); };

  const loadFile = async (f?: File) => {
    if (!f) return;
    setError('');
    if (!/\.(csv|tsv|txt)$/i.test(f.name)) return setError('Upload a .csv or .txt file.');
    if (f.size > 20 * 1024 * 1024) return setError('That file is larger than 20 MB.');
    const buf = await f.arrayBuffer();
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
    if (!text.trim()) return setError('That file is empty.');
    reset(); setPrev(undefined); setFilename(f.name); setContent(text); setName(f.name.replace(/\.[^.]+$/, ''));
  };

  const start = async () => {
    setBusy(true); setError('');
    try {
      const job = await api.post<Job>('/jobs', { content, filename, name, column, hasHeader, mode });
      clearHandoff();
      navigate(`/jobs/${job.id}`);
    } catch (e) { autoStart.current = false; setError(errMsg(e)); setBusy(false); }
  };

  const tooMany = !!prev && prev.totalRows > settings.maxRows;

  useEffect(() => {
    if (!autoStart.current || !prev || busy || tooMany || !prev.totalRows) return;
    autoStart.current = false;
    clearHandoff();
    start();
  }, [prev, tooMany, busy]);

  return (
    <div className="stack narrow">
      <PageHeader title="Bulk Verifier" kicker="$ verify.bulk" sub={`Paste addresses or upload a CSV or TXT file with up to ${num(settings.maxRows)} rows.`} />
      {fromExtract && <Notice kind="info">Extracted emails were added to this list. Verification starts automatically.</Notice>}
      <section className="card accent stack">
        {filename ? (
          <div className="filechip"><FileUp size={18} /><strong className="grow break">{filename}</strong>
            <button className="icon-btn" aria-label="Remove file" onClick={() => { setFilename(''); setContent(''); setName(''); reset(); }}><X size={18} /></button>
          </div>
        ) : (
          <>
            <label className={`drop ${drag ? 'over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); loadFile(e.dataTransfer.files[0]); }}>
              <input type="file" accept=".csv,.tsv,.txt" className="sr-only" onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ''; }} />
              <FileUp size={26} />
              <span><strong>Choose a file</strong> or drop it here</span>
              <small className="muted">CSV or TXT, up to 20 MB</small>
            </label>
            <label className="field">Or paste a list
              <textarea rows={7} value={content} spellCheck={false} placeholder={'alice@example.com\nbob@example.org'} onChange={(e) => { setContent(e.target.value); reset(); }} />
            </label>
          </>
        )}
        <ErrorNote error={error} />
      </section>

      {prev && (
        <section className="card stack">
          <div className="stats">
            <div><strong>{num(prev.totalRows)}</strong><span>Addresses found</span></div>
            <div><strong>{num(prev.uniqueCount)}</strong><span>Unique</span></div>
            <div><strong>{num(prev.duplicateCount)}</strong><span>Duplicates</span></div>
          </div>
          {(prev.columns.length > 1 || filename) && (
            <>
              <div className="row wrap end">
                <label className="field">Email column
                  <select value={prev.emailColumn} onChange={(e) => setColumn(Number(e.target.value))}>
                    {prev.columns.map((c, i) => <option key={i} value={i}>{c}</option>)}
                  </select>
                </label>
                <label className="check"><input type="checkbox" checked={prev.hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />First row is a header</label>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr>{prev.columns.map((c, i) => <th key={i} className={i === prev.emailColumn ? 'picked' : ''}>{c}</th>)}</tr></thead>
                  <tbody>{prev.sample.map((r, i) => <tr key={i}>{prev.columns.map((_, j) => <td key={j} className={j === prev.emailColumn ? 'picked' : ''}>{r[j]}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </>
          )}
          <label className="field">List name (optional)
            <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Newsletter subscribers" />
          </label>
          <ModePicker mode={mode} onChange={setMode} settings={settings} detail={{
            dns: `Estimated time: ${duration(Math.max(10, prev.uniqueCount / 100))}`,
            smtp: settings.smtpEnabled ? `Estimated time: up to ${duration((prev.uniqueCount / settings.smtpPerMinute) * 60)}` : undefined,
          }} />
          {tooMany && <Notice kind="error">This list exceeds the limit of {num(settings.maxRows)} rows per job. Split it or raise the limit in Settings.</Notice>}
          <div><button className="btn primary" onClick={start} disabled={busy || tooMany || !prev.totalRows}>{busy && <Spinner />}Verify {num(prev.totalRows)} {prev.totalRows === 1 ? 'address' : 'addresses'}</button></div>
        </section>
      )}
    </div>
  );
}
