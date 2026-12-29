import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Job } from '../../../shared/types';
import { api, dateTime, errMsg, num } from '../api';
import { AppLink } from '../route';
import { ErrorNote, JobBadge, Modal, PageHeader, Spinner, StatusBar } from '../ui';

export default function HistoryPage() {
  const [jobs, setJobs] = useState<Job[]>();
  const [error, setError] = useState('');
  const [doomed, setDoomed] = useState<Job>();

  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const j = await api.get<Job[]>('/jobs');
        if (!live) return;
        setJobs(j);
        if (j.some((x) => x.status === 'running' || x.status === 'queued')) t = setTimeout(load, 2000);
      } catch (e) { if (live) setError(errMsg(e)); }
    };
    load();
    return () => { live = false; clearTimeout(t); };
  }, []);

  const remove = async () => {
    if (!doomed) return;
    try { await api.del(`/jobs/${doomed.id}`); setJobs((j) => j?.filter((x) => x.id !== doomed.id)); }
    catch (e) { setError(errMsg(e)); }
    setDoomed(undefined);
  };

  return (
    <div className="stack">
      <PageHeader title="History" kicker="$ verify.history" sub="Reopen past lists to review, clean, or export them.">
        <AppLink className="btn primary" href="/bulk">New list</AppLink>
      </PageHeader>
      <ErrorNote error={error} />
      {!jobs ? !error && <Spinner /> : jobs.length === 0 ? (
        <div className="card empty"><h2>No lists yet</h2><p className="muted">Lists you verify in bulk will appear here.</p></div>
      ) : (
        <div className="card flush table-wrap">
          <table>
            <thead><tr><th>List</th><th>State</th><th>Checked</th><th className="w-bar">Results</th><th>Created</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td><AppLink href={`/jobs/${j.id}`}><strong>{j.name}</strong></AppLink><div className="muted small">{j.mode === 'smtp' ? 'Mailbox level' : 'DNS level'}</div></td>
                  <td><JobBadge job={j} /></td>
                  <td className="nowrap">{num(j.processed)} / {num(j.total)}</td>
                  <td><StatusBar counts={j.counts} total={j.total} /><div className="muted small">{num(j.counts.valid)} valid, {num(j.counts.invalid)} invalid</div></td>
                  <td className="nowrap">{dateTime(j.createdAt)}</td>
                  <td className="right"><button className="icon-btn" aria-label={`Delete ${j.name}`} onClick={() => setDoomed(j)}><Trash2 size={17} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {doomed && (
        <Modal title="Delete this list?" onClose={() => setDoomed(undefined)} footer={<>
          <button className="btn" onClick={() => setDoomed(undefined)}>Keep list</button>
          <button className="btn danger" onClick={remove}>Delete</button>
        </>}>
          <p><strong>{doomed.name}</strong> and its {num(doomed.processed)} results will be permanently deleted.</p>
        </Modal>
      )}
    </div>
  );
}
