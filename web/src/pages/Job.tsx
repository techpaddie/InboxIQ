import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Play, Square } from 'lucide-react';
import { ESP_FIELDS, ESP_PRESETS, LEVEL_LABELS, RESULT_FIELDS, RESULT_PRESETS, STATUS_LABELS } from '../../../shared/fields';
import { CLEANING_OPTIONS, STATUSES, type CleaningRules, type CleaningSummary, type EspReport, type Job, type ResultFilter, type ResultRow, type ResultsPage, type Status } from '../../../shared/types';
import { api, dateTime, duration, errMsg, num, query } from '../api';
import ExportDialog from '../ExportDialog';
import { AppLink } from '../route';
import { Badge, ErrorNote, JobBadge, Modal, Notice, PageHeader, Spinner, StatusBar } from '../ui';

const isActive = (j: Job) => j.status === 'running' || j.status === 'queued';

function flags(r: ResultRow) {
  return [r.duplicate && 'Duplicate', r.disposable && 'Disposable', r.roleBased && 'Role', r.catchAll && 'Catch-all', r.suggestion && 'Typo'].filter(Boolean) as string[];
}

function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

export default function JobPage({ id }: { id: string }) {
  const [job, setJob] = useState<Job>();
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'results' | 'esp'>('results');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [status, setStatus] = useState<Status | ''>('');
  const [provider, setProvider] = useState('');
  const [cleaned, setCleaned] = useState(false);
  const [espCleaned, setEspCleaned] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ResultsPage>();
  const [summary, setSummary] = useState<CleaningSummary>();
  const [report, setReport] = useState<EspReport>();
  const [providers, setProviders] = useState<string[]>([]);
  const [exporting, setExporting] = useState<'results' | 'esp'>();
  const [detail, setDetail] = useState<ResultRow>();
  const [poll, setPoll] = useState(0);

  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const j = await api.get<Job>(`/jobs/${id}`);
        if (!live) return;
        setJob(j);
        if (isActive(j)) t = setTimeout(load, j.mode === 'smtp' ? 3000 : 1000);
      } catch (e) { if (live) setError(errMsg(e)); }
    };
    load();
    return () => { live = false; clearTimeout(t); };
  }, [id, poll]);
  useEffect(() => {
    if (job?.name) document.title = `${job.name} — InboxIQ`;
  }, [job?.name]);

  useEffect(() => setPage(1), [q, status, provider, cleaned]);

  const version = job ? `${job.processed}:${job.status}:${JSON.stringify(job.cleaning)}` : '';
  const filter: ResultFilter = { q, status, provider, cleaned };
  const qs = query({ ...filter, page, pageSize: 50 });

  useEffect(() => {
    if (!version) return;
    let live = true;
    api.get<ResultsPage>(`/jobs/${id}/results?${qs}`).then((d) => live && setData(d)).catch((e) => live && setError(errMsg(e)));
    return () => { live = false; };
  }, [id, qs, version]);

  useEffect(() => {
    if (!version) return;
    let live = true;
    Promise.all([
      api.get<CleaningSummary>(`/jobs/${id}/cleaning`),
      api.get<EspReport>(`/jobs/${id}/esp`),
      espCleaned ? api.get<EspReport>(`/jobs/${id}/esp?cleaned=true`) : null,
    ]).then(([s, all, c]) => {
      if (!live) return;
      setSummary(s); setProviders(all.rows.map((r) => r.provider)); setReport(c ?? all);
    }).catch((e) => live && setError(errMsg(e)));
    return () => { live = false; };
  }, [id, version, espCleaned]);

  if (!job) return error ? <div className="stack"><ErrorNote error={error} /><AppLink href="/history">Back to history</AppLink></div> : <Spinner />;

  const act = async (a: 'cancel' | 'resume') => {
    setError('');
    try { setJob(await api.post<Job>(`/jobs/${id}/${a}`)); setPoll((p) => p + 1); } catch (e) { setError(errMsg(e)); }
  };
  const setRule = async (key: keyof CleaningRules, v: boolean) => {
    setCleaned(true);
    try {
      const r = await api.put<{ rules: CleaningRules; summary: CleaningSummary }>(`/jobs/${id}/cleaning`, { [key]: v });
      setSummary(r.summary);
      setJob((j) => j && { ...j, cleaning: r.rules });
    } catch (e) { setError(errMsg(e)); }
  };
  const filtered = !!(q || status || provider);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const pct = job.total ? Math.floor((job.processed / job.total) * 100) : 0;

  return (
    <div className="stack">
      <AppLink href="/history" className="back"><ArrowLeft size={15} />History</AppLink>
      <PageHeader title={job.name} kicker="$ verify.job" sub={<><JobBadge job={job} /> {job.mode === 'smtp' ? 'Mailbox-level checks' : 'DNS-level checks'} · {dateTime(job.createdAt)}</>}>
        {isActive(job) && <button className="btn" onClick={() => act('cancel')}><Square size={14} />Cancel</button>}
        {(job.status === 'cancelled' || job.status === 'failed') && <button className="btn" onClick={() => act('resume')}><Play size={14} />Resume</button>}
        <button className="btn primary" disabled={!job.processed} onClick={() => setExporting('results')}><Download size={16} />Export</button>
      </PageHeader>
      <ErrorNote error={error || job.error || ''} />

      {job.status !== 'completed' && (
        <div className="card stack tight">
          <div className="row between wrap">
            <strong>{num(job.processed)} of {num(job.total)} checked ({pct}%)</strong>
            <span className="muted small">{job.status === 'queued' ? 'Waiting for another list to finish' : job.etaSeconds !== null ? `About ${duration(job.etaSeconds)} remaining` : ''}</span>
          </div>
          <progress max={job.total} value={job.processed} aria-label="Progress" />
          {isActive(job) && <p className="muted small">You can leave this page. Checking continues in the background.</p>}
        </div>
      )}

      <div className="tiles">
        {STATUSES.map((s) => (
          <button key={s} className={`tile ${s} ${status === s ? 'on' : ''}`} aria-pressed={status === s} onClick={() => { setStatus(status === s ? '' : s); setTab('results'); }}>
            <span>{STATUS_LABELS[s]}</span><strong>{num(job.counts[s])}</strong>
            <small>{job.processed ? Math.round((job.counts[s] / job.processed) * 100) : 0}%</small>
          </button>
        ))}
      </div>
      {job.mode === 'dns' && job.counts.valid > 0 && <Notice>Addresses marked Valid passed DNS-level checks only. Individual mailboxes were not confirmed.</Notice>}

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'results'} onClick={() => setTab('results')}>Results and cleaning</button>
        <button role="tab" aria-selected={tab === 'esp'} onClick={() => setTab('esp')}>Provider report</button>
      </div>

      {tab === 'results' ? (
        <div className="job-grid">
          <aside className="card stack tight cleaning">
            <h2>Clean list</h2>
            {summary && (
              <div className="remaining">
                <strong>{num(summary.remaining)}</strong> of {num(summary.total)} remain
                <div className="muted small">{num(summary.total - summary.remaining)} removed</div>
              </div>
            )}
            <p className="muted small">Choose what to remove. Your original results are kept.</p>
            {CLEANING_OPTIONS.map((o) => (
              <label key={o.key} className="rule" title={o.hint}>
                <input type="checkbox" checked={job.cleaning[o.key]} onChange={(e) => setRule(o.key, e.target.checked)} />
                <span className="grow">{o.label}<small className="muted">{o.hint}</small></span>
                <span className="count">{summary ? num(summary.counts[o.key]) : ''}</span>
              </label>
            ))}
          </aside>
          <section className="card flush min0">
            <div className="toolbar">
              <div className="seg" role="group" aria-label="View">
                <button className={!cleaned ? 'on' : ''} aria-pressed={!cleaned} onClick={() => setCleaned(false)}>All</button>
                <button className={cleaned ? 'on' : ''} aria-pressed={cleaned} onClick={() => setCleaned(true)}>Cleaned</button>
              </div>
              <input type="search" className="grow" placeholder="Search results" aria-label="Search results" value={search} onChange={(e) => setSearch(e.target.value)} />
              <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as Status | '')}>
                <option value="">All statuses</option>
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
              <select aria-label="Filter by provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
                <option value="">All providers</option>
                {[...new Set([...providers, ...(provider ? [provider] : [])])].map((p) => <option key={p}>{p}</option>)}
              </select>
              {filtered && <button className="link" onClick={() => { setSearch(''); setStatus(''); setProvider(''); }}>Clear filters</button>}
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Email</th><th>Status</th><th>Score</th><th>Reason</th><th>Provider</th></tr></thead>
                <tbody>
                  {data?.rows.map((r) => (
                    <tr key={r.id}>
                      <td><button className="link left break" onClick={() => setDetail(r)}>{r.email}</button>
                        <div className="flags">{flags(r).map((f) => <span key={f} className="tag">{f}</span>)}</div></td>
                      <td><Badge status={r.status} /></td>
                      <td>{r.score}</td>
                      <td>{r.reason}</td>
                      <td>{r.provider}{r.provider === 'Other' && <div className="muted small break">{r.mxHost}</div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data && !data.rows.length && <p className="empty muted">{job.processed ? 'No results match this view.' : 'No results yet.'}</p>}
            </div>
            {data && data.total > 0 && (
              <div className="pager">
                <span className="muted small">{num(data.total)} {data.total === 1 ? 'result' : 'results'}</span>
                <span className="row">
                  <button className="icon-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft size={18} /></button>
                  <span className="small">Page {page} of {num(pages)}</span>
                  <button className="icon-btn" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight size={18} /></button>
                </span>
              </div>
            )}
          </section>
        </div>
      ) : (
        <section className="card flush">
          <div className="toolbar">
            <div className="seg" role="group" aria-label="Report scope">
              <button className={!espCleaned ? 'on' : ''} aria-pressed={!espCleaned} onClick={() => setEspCleaned(false)}>All results</button>
              <button className={espCleaned ? 'on' : ''} aria-pressed={espCleaned} onClick={() => setEspCleaned(true)}>Cleaned list</button>
            </div>
            <span className="grow muted small">Select a provider to see its addresses.</span>
            <button className="btn" disabled={!report?.rows.length} onClick={() => setExporting('esp')}><Download size={16} />Export report</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Provider</th><th className="right">Addresses</th><th className="w-bar">Share</th><th className="w-bar">Status mix</th>{STATUSES.map((s) => <th key={s} className="right">{STATUS_LABELS[s]}</th>)}<th className="right">Domains</th></tr></thead>
              <tbody>
                {report?.rows.map((r) => (
                  <tr key={r.provider}>
                    <td><button className="link left" onClick={() => { setProvider(r.provider); setStatus(''); setSearch(''); setCleaned(espCleaned); setTab('results'); }}><strong>{r.provider}</strong></button>
                      <div className="muted small break">{r.provider === 'None' ? 'No mail server found' : r.topMx}</div></td>
                    <td className="right">{num(r.total)}</td>
                    <td><div className="share"><span style={{ width: `${r.share}%` }} /></div><span className="small">{r.share}%</span></td>
                    <td><StatusBar counts={r} total={r.total} /></td>
                    {STATUSES.map((s) => <td key={s} className="right">{num(r[s])}</td>)}
                    <td className="right">{num(r.domains)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {report && !report.rows.length && <p className="empty muted">No results to report on.</p>}
          </div>
        </section>
      )}

      {exporting === 'results' && (
        <ExportDialog kind="results" title="Export results" url={`/jobs/${id}/export`} fields={RESULT_FIELDS} presets={RESULT_PRESETS}
          jobId={id} initialProviders={provider ? [provider] : []}
          initialScope={filtered ? 'filtered' : cleaned ? 'cleaned' : 'all'}
          scopes={[
            { value: 'all', label: `All results (${num(job.processed)})` },
            { value: 'cleaned', label: `Cleaned list${summary ? ` (${num(summary.remaining)})` : ''}` },
            ...(filtered ? [{ value: 'filtered' as const, label: `Current filter${data ? ` (${num(data.total)})` : ''}` }] : []),
          ]}
          extra={{ filter }} onClose={() => setExporting(undefined)} />
      )}
      {exporting === 'esp' && (
        <ExportDialog kind="esp" title="Export provider report" url={`/jobs/${id}/esp/export`} fields={ESP_FIELDS} presets={ESP_PRESETS}
          extra={{ cleaned: espCleaned }} onClose={() => setExporting(undefined)} />
      )}
      {detail && (
        <Modal title={detail.email} onClose={() => setDetail(undefined)}>
          <dl className="facts cols">
            {RESULT_FIELDS.map((f) => {
              const v = f.key === 'checkedAt' ? dateTime(detail.checkedAt) : f.key === 'checkLevel' ? LEVEL_LABELS[detail.checkLevel] : f.get(detail);
              return v === '' ? null : <div key={f.key}><dt>{f.label}</dt><dd>{v}</dd></div>;
            })}
          </dl>
        </Modal>
      )}
    </div>
  );
}
