import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Download, X } from 'lucide-react';
import type { ExportFormat, ExportPrefs, ExportScope, FieldDef } from '../../shared/fields';
import type { EspReport } from '../../shared/types';
import { api, download, errMsg, num } from './api';
import { ErrorNote, Modal, Spinner } from './ui';

interface Props {
  kind: 'results' | 'esp';
  title: string;
  url: string;
  fields: FieldDef<any>[];
  presets: { name: string; fields: string[] }[];
  scopes?: { value: ExportScope; label: string }[];
  initialScope?: ExportScope;
  extra?: Record<string, unknown>;
  jobId?: string;
  initialProviders?: string[];
  onClose: () => void;
}

export default function ExportDialog({ kind, title, url, fields, presets, scopes, initialScope = 'all', extra, jobId, initialProviders = [], onClose }: Props) {
  const [format, setFormat] = useState<ExportFormat>('csv');
  const [selected, setSelected] = useState<string[]>(presets[kind === 'results' ? 1 : 1].fields);
  const [header, setHeader] = useState(true);
  const [scope, setScope] = useState<ExportScope>(initialScope);
  const [providers, setProviders] = useState<string[]>(initialProviders);
  const [espRows, setEspRows] = useState<{ provider: string; total: number }[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get<Record<string, ExportPrefs | null>>('/export-prefs').then((all) => {
      const p = all[kind];
      if (p) {
        const valid = p.fields.filter((k) => fields.some((f) => f.key === k));
        setFormat(p.format); setHeader(p.header);
        if (valid.length) setSelected(valid);
      }
    }).catch(() => {}).finally(() => setReady(true));
  }, [kind, fields]);

  useEffect(() => {
    if (kind !== 'results' || !jobId) return;
    let live = true;
    const cleaned = scope === 'cleaned' ? '?cleaned=true' : '';
    api.get<EspReport>(`/jobs/${jobId}/esp${cleaned}`).then((r) => {
      if (!live) return;
      setEspRows(r.rows.map((row) => ({ provider: row.provider, total: row.total })));
      setProviders((cur) => cur.filter((p) => r.rows.some((row) => row.provider === p)));
    }).catch(() => {});
    return () => { live = false; };
  }, [kind, jobId, scope]);

  const label = (k: string) => fields.find((f) => f.key === k)!.label;
  const groups = [...new Set(fields.map((f) => f.group))];
  const toggle = (k: string) => setSelected((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const toggleProvider = (p: string) => setProviders((s) => (s.includes(p) ? s.filter((x) => x !== p) : [...s, p]));
  const move = (i: number, d: number) => setSelected((s) => { const n = [...s]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });
  const pickFormat = (f: ExportFormat) => {
    if (f === format) return;
    setFormat(f);
    setHeader(f === 'csv' || selected.length > 1);
  };
  const applyPreset = (keys: string[]) => {
    setSelected(keys);
    if (format === 'txt') setHeader(keys.length > 1);
  };

  const submit = async () => {
    setBusy(true); setError('');
    try {
      await download(url, { format, fields: selected, header, ...(scopes ? { scope } : {}), ...(kind === 'results' && providers.length ? { providers } : {}), ...extra });
      onClose();
    } catch (e) { setError(errMsg(e)); setBusy(false); }
  };

  return (
    <Modal title={title} onClose={onClose} footer={<>
      <span className="muted small grow">{selected.length ? `${selected.length} ${selected.length === 1 ? 'field' : 'fields'} selected` : 'Select at least one field'}{providers.length ? ` · ${providers.length} ${providers.length === 1 ? 'provider' : 'providers'}` : ''}</span>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!ready || busy || !selected.length} onClick={submit}>{busy ? <Spinner /> : <Download size={16} />}Download {format.toUpperCase()}</button>
    </>}>
      <div className="stack">
        <ErrorNote error={error} />
        <div className="row wrap end gap-lg">
          <div className="field">Format
            <div className="seg" role="group" aria-label="Format">
              {(['csv', 'txt'] as const).map((f) => <button key={f} aria-pressed={format === f} className={format === f ? 'on' : ''} onClick={() => pickFormat(f)}>{f.toUpperCase()}</button>)}
            </div>
          </div>
          {scopes && (
            <label className="field grow">Rows to include
              <select value={scope} onChange={(e) => setScope(e.target.value as ExportScope)}>
                {scopes.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
          )}
          <label className="check"><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />Include header row</label>
        </div>
        {format === 'txt' && <p className="muted small">{selected.length > 1 ? 'Fields are separated by tabs.' : 'One value per line.'}</p>}
        {kind === 'results' && (
          <div className="stack tight">
            <div className="row between wrap">
              <div>
                <h3>Email providers</h3>
                <p className="muted small">{providers.length ? 'Only addresses from the selected providers will be exported.' : 'Leave providers unselected to export every provider.'}</p>
              </div>
              <div className="row wrap">
                <button className="link" type="button" onClick={() => setProviders(espRows.map((r) => r.provider))}>Select all</button>
                <button className="link" type="button" onClick={() => setProviders([])}>Clear</button>
              </div>
            </div>
            <div className="esp-filter" role="group" aria-label="Filter by email provider">
              {espRows.map((r) => (
                <button key={r.provider} type="button" className={`chip${providers.includes(r.provider) ? ' on' : ''}`} aria-pressed={providers.includes(r.provider)} onClick={() => toggleProvider(r.provider)}>
                  {r.provider}<span className="muted">{num(r.total)}</span>
                </button>
              ))}
              {!espRows.length && <p className="muted small">Providers will appear once results are available.</p>}
            </div>
          </div>
        )}
        <div className="row wrap">
          {presets.map((p) => <button key={p.name} className="chip" onClick={() => applyPreset(p.fields)}>{p.name}</button>)}
          <span className="grow" />
          <button className="link" onClick={() => setSelected((s) => [...s, ...fields.map((f) => f.key).filter((k) => !s.includes(k))])}>Select all</button>
          <button className="link" onClick={() => setSelected([])}>Clear</button>
        </div>
        <div className="export-grid">
          <div className="stack tight">
            {groups.map((g) => (
              <fieldset key={g} className="fieldgroup">
                <legend>{g}</legend>
                {fields.filter((f) => f.group === g).map((f) => (
                  <label key={f.key} className="check"><input type="checkbox" checked={selected.includes(f.key)} onChange={() => toggle(f.key)} />{f.label}</label>
                ))}
              </fieldset>
            ))}
          </div>
          <div>
            <h3>Column order</h3>
            {selected.length === 0 && <p className="muted small">No fields selected.</p>}
            <ol className="order">
              {selected.map((k, i) => (
                <li key={k}>
                  <span className="muted">{i + 1}</span><span className="grow">{label(k)}</span>
                  <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${label(k)} up`}><ArrowUp size={15} /></button>
                  <button className="icon-btn" disabled={i === selected.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${label(k)} down`}><ArrowDown size={15} /></button>
                  <button className="icon-btn" onClick={() => toggle(k)} aria-label={`Remove ${label(k)}`}><X size={15} /></button>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </Modal>
  );
}
