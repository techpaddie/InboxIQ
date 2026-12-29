import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, FileUp, ListChecks, Search, X } from 'lucide-react';
import type { ExtractResult, Settings } from '../../../shared/types';
import { api, errMsg, num } from '../api';
import { saveHandoff } from '../handoff';
import { navigate } from '../route';
import { ErrorNote, Notice, PageHeader, Spinner } from '../ui';

const PAGE = 50;
const ACCEPT = '.txt,.csv,.tsv,.html,.htm,.json,.md,.log,.xml,.eml,.text';

function saveBlob(name: string, body: string, type: string) {
  const href = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

async function writeClipboard(value: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) throw new Error('Could not copy to the clipboard.');
  }
}

export default function ExtractPage({ settings }: { settings: Settings }) {
  const [content, setContent] = useState('');
  const [filename, setFilename] = useState('');
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ExtractResult>();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [copied, setCopied] = useState<'all' | string>('');
  const [starting, setStarting] = useState(false);

  const loadFile = async (f?: File) => {
    if (!f) return;
    setError('');
    if (!/\.(txt|csv|tsv|html?|json|md|log|xml|eml|text)$/i.test(f.name)) return setError('Upload a text, CSV, HTML, JSON, Markdown, log, XML, or EML file.');
    if (f.size > 20 * 1024 * 1024) return setError('That file is larger than 20 MB.');
    const buf = await f.arrayBuffer();
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
    if (!text.trim()) return setError('That file is empty.');
    setResult(undefined); setFilename(f.name); setContent(text); setQuery(''); setPage(1);
  };

  const extract = async (value = content) => {
    if (!value.trim()) { setResult(undefined); return; }
    setBusy(true); setError('');
    try {
      const r = await api.post<ExtractResult>('/extract', { content: value });
      setResult(r); setPage(1);
    } catch (e) { setResult(undefined); setError(errMsg(e)); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    if (!content.trim()) { setResult(undefined); return; }
    const t = setTimeout(() => { extract(content); }, content.length > 400_000 ? 700 : 350);
    return () => clearTimeout(t);
  }, [content]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (result?.emails ?? []).filter((e) => !q || e.includes(q));
  }, [result, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const rows = filtered.slice((page - 1) * PAGE, page * PAGE);

  const copy = async (value: string, key: 'all' | string) => {
    try {
      await writeClipboard(value);
      setCopied(key);
      setTimeout(() => setCopied(''), 1600);
    } catch { setError('Could not copy to the clipboard.'); }
  };

  const exportList = (format: 'txt' | 'csv') => {
    if (!result?.emails.length) return;
    if (format === 'txt') saveBlob('extracted-emails.txt', `${result.emails.join('\n')}\n`, 'text/plain');
    else saveBlob('extracted-emails.csv', `Email\r\n${result.emails.map((e) => e.includes(',') ? `"${e}"` : e).join('\r\n')}\r\n`, 'text/csv');
  };

  const bulkVerify = () => {
    if (!result?.emails.length) return;
    if (result.unique > settings.maxRows) {
      setError(`This list has ${num(result.unique)} addresses. The limit is ${num(settings.maxRows)} per job.`);
      return;
    }
    setStarting(true);
    saveHandoff({ content: result.emails.join('\n'), name: filename ? `Extracted from ${filename}` : 'Extracted emails', autoStart: true });
    navigate('/bulk');
  };

  const clear = () => { setFilename(''); setContent(''); setResult(undefined); setQuery(''); setPage(1); setError(''); };

  return (
    <div className="stack">
      <PageHeader title="Email Extractor" kicker="$ verify.extract" sub="Paste or upload content to find, clean, and organize every email address." />
      <section className="card accent stack">
        {filename ? (
          <div className="filechip"><FileUp size={18} /><strong className="grow break">{filename}</strong>
            <button className="icon-btn" aria-label="Remove file" onClick={clear}><X size={18} /></button>
          </div>
        ) : (
          <label className={`drop ${drag ? 'over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); loadFile(e.dataTransfer.files[0]); }}>
            <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ''; }} />
            <FileUp size={26} />
            <span><strong>Choose a file</strong> or drop it here</span>
            <small className="muted">TXT, CSV, HTML, JSON, Markdown, logs, and similar files up to 20 MB</small>
          </label>
        )}
        <label className="field">Or paste content
          <textarea rows={8} value={content} spellCheck={false} placeholder={'Contact Ann at ann@example.com or paste a messy export, webpage, or notes.\nDuplicates and invalid addresses are removed automatically.'} onChange={(e) => { setFilename(''); setContent(e.target.value); }} />
        </label>
        <div className="row wrap">
          <button className="btn primary" type="button" disabled={busy || !content.trim()} onClick={() => extract()}>{busy ? <Spinner /> : <Search size={16} />}{busy ? 'Extracting' : 'Extract emails'}</button>
          {content && <button className="btn" type="button" onClick={clear}>Clear</button>}
        </div>
        {busy && (
          <div className="extract-progress" role="status">
            <div className="history-meter"><span className="indeterminate" /></div>
            <p className="muted small">{content.length > 400_000 ? 'Scanning a large file. This can take a moment.' : 'Scanning content for email addresses…'}</p>
          </div>
        )}
        <ErrorNote error={error} />
      </section>

      {!content.trim() && !result && (
        <div className="card empty"><h2>No content yet</h2><p className="muted">Paste text or upload a file to extract email addresses.</p></div>
      )}

      {result && !busy && result.unique === 0 && (
        <div className="card empty"><h2>No valid emails found</h2><p className="muted">{result.invalid ? `${num(result.invalid)} invalid ${result.invalid === 1 ? 'address was' : 'addresses were'} filtered out.` : 'Try a different file or paste content that includes email addresses.'}</p></div>
      )}

      {result && result.unique > 0 && (
        <section className="card stack extract-results">
          <div className="row between wrap">
            <div>
              <h2>Extracted emails</h2>
              <p className="muted small">Unique addresses, sorted A to Z and ready to copy, export, or verify.</p>
            </div>
            <div className="row wrap">
              <button className="btn" type="button" onClick={() => copy(result.emails.join('\n'), 'all')}>{copied === 'all' ? <Check size={16} /> : <Copy size={16} />}{copied === 'all' ? 'Copied' : 'Copy Emails'}</button>
              <button className="btn" type="button" onClick={() => exportList('txt')}><Download size={16} />TXT</button>
              <button className="btn" type="button" onClick={() => exportList('csv')}><Download size={16} />CSV</button>
              <button className="btn primary" type="button" disabled={starting} onClick={bulkVerify}>{starting ? <Spinner /> : <ListChecks size={16} />}Bulk Verify</button>
            </div>
          </div>
          <div className="extract-stats">
            <div><strong>{num(result.extracted)}</strong><span>Total emails extracted</span></div>
            <div><strong>{num(result.unique)}</strong><span>Unique addresses</span></div>
            <div><strong>{num(result.duplicates)}</strong><span>Duplicates removed</span></div>
            <div><strong>{num(result.invalid)}</strong><span>Invalid filtered out</span></div>
          </div>
          {result.unique > settings.maxRows && <Notice kind="warn">This list exceeds the bulk limit of {num(settings.maxRows)} addresses. You can still copy or export it, or raise the limit in Settings.</Notice>}
          <Notice kind="success">{num(result.unique)} unique {result.unique === 1 ? 'address is' : 'addresses are'} ready.</Notice>
          <label className="field">Search extracted emails
            <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="Filter by address or domain" />
          </label>
          <ol className="extract-list">
            {rows.map((email, i) => (
              <li key={email}>
                <span className="muted">{(page - 1) * PAGE + i + 1}</span>
                <span className="grow break mono">{email}</span>
                <button className="icon-btn" type="button" aria-label={`Copy ${email}`} onClick={() => copy(email, email)}>{copied === email ? <Check size={15} /> : <Copy size={15} />}</button>
              </li>
            ))}
          </ol>
          {!rows.length && <p className="empty muted">No extracted emails match this search.</p>}
          {filtered.length > PAGE && (
            <div className="pager">
              <button className="btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span className="muted small">Page {page} of {pages}</span>
              <button className="btn" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
