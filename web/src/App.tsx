import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { History, ListChecks, LogOut, MailCheck, Menu, ScanSearch, Settings as SettingsIcon, X } from 'lucide-react';
import type { Settings } from '../../shared/types';
import { api, errMsg, onUnauthorized } from './api';
import Ambient from './Ambient';
import { Logo } from './Logo';
import { AppLink, navigate, usePath } from './route';
import { applySeo, seoFor } from './seo';
import { ErrorNote, Spinner, ThemeToggle } from './ui';
import Checker from './pages/Checker';
import Bulk from './pages/Bulk';
import ExtractPage from './pages/Extract';
import HistoryPage from './pages/History';
import JobPage from './pages/Job';
import Landing from './pages/Landing';
import NotFound from './pages/NotFound';
import SettingsPage from './pages/Settings';

type Session = { authenticated: boolean; needsSetup: boolean };

const SPARKMAILR = 'https://www.sparkmailr.app';
const APP_PATHS = new Set(['/', '/check', '/extract', '/bulk', '/history', '/settings']);

function Login({ setup, onDone }: { setup: boolean; onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await api.post(setup ? '/setup' : '/login', { password: pw }); onDone(); }
    catch (err) { setError(errMsg(err)); setBusy(false); }
  };
  return (
    <main className="login">
      <Ambient />
      <div className="theme-fab"><ThemeToggle compact /></div>
      <div className="stack">
        <div className="login-brand">
          <Logo />
          <p>Email verification for SparkMailer</p>
        </div>
        <form className="card accent stack" onSubmit={submit}>
          <div>
            <h1>{setup ? 'Create a password' : 'Sign in'}</h1>
            <p className="muted small">{setup ? 'Choose a password of at least 10 characters for this local installation.' : 'Enter your password to continue.'}</p>
          </div>
          <label className="field">Password
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={setup ? 'new-password' : 'current-password'} minLength={setup ? 10 : undefined} required autoFocus />
          </label>
          <ErrorNote error={error} />
          <button className="btn primary" disabled={busy}>{busy && <Spinner />}{setup ? 'Create password' : 'Sign in'}</button>
          <p className="muted small" style={{ textAlign: 'center' }}>A <a href={SPARKMAILR} target="_blank" rel="noreferrer">SparkMailer</a> product</p>
        </form>
        {!setup && <p className="muted small" style={{ textAlign: 'center' }}><AppLink href="/">Back to InboxIQ</AppLink></p>}
      </div>
    </main>
  );
}

export default function App() {
  const [session, setSession] = useState<Session>();
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState('');
  const [menu, setMenu] = useState(false);
  const path = usePath();

  const load = useCallback(() => {
    api.get<Session>('/session').then(setSession).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => {
    load();
    onUnauthorized.addEventListener('expired', load);
    return () => onUnauthorized.removeEventListener('expired', load);
  }, [load]);
  useEffect(() => {
    if (session?.authenticated) api.get<Settings>('/settings').then(setSettings).catch((e) => setError(errMsg(e)));
    else setSettings(undefined);
  }, [session?.authenticated]);
  useEffect(() => { setMenu(false); }, [path]);
  useEffect(() => {
    document.body.style.overflow = menu ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [menu]);
  useEffect(() => {
    applySeo(seoFor(path, !!session?.authenticated));
  }, [path, session?.authenticated]);
  useEffect(() => {
    if (!session || session.needsSetup) return;
    if (!session.authenticated && path !== '/' && path !== '/login') {
      navigate(`/login?next=${encodeURIComponent(path)}`, true);
    }
    if (session.authenticated && path === '/login') {
      const next = new URLSearchParams(location.search).get('next');
      navigate(next && next.startsWith('/') ? next : '/', true);
    }
  }, [session, path]);

  if (error) return <main className="login"><Ambient /><div className="theme-fab"><ThemeToggle compact /></div><div className="card stack"><h1>InboxIQ is unavailable</h1><ErrorNote error={error} /><button className="btn" onClick={() => location.reload()}>Retry</button></div></main>;
  if (!session) return <main className="center"><Ambient /><Spinner /></main>;
  if (session.needsSetup) return <Login setup onDone={load} />;
  if (!session.authenticated) {
    if (path === '/') return <Landing />;
    if (path === '/login') return <Login setup={false} onDone={load} />;
    return <Login setup={false} onDone={load} />;
  }

  const jobId = path.startsWith('/jobs/') ? path.slice(6) : '';
  const known = APP_PATHS.has(path) || /^\d+$/.test(jobId);
  const nav = [
    { to: '/', label: 'Email Checker', icon: MailCheck, on: path === '/' || path === '/check' },
    { to: '/extract', label: 'Email Extractor', icon: ScanSearch, on: path === '/extract' },
    { to: '/bulk', label: 'Bulk Verifier', icon: ListChecks, on: path === '/bulk' },
    { to: '/history', label: 'History', icon: History, on: path === '/history' || path.startsWith('/jobs/') },
    { to: '/settings', label: 'Settings', icon: SettingsIcon, on: path === '/settings' },
  ];

  return (
    <div className="app">
      <Ambient />
      <header className="topbar">
        <button className="menu-btn" type="button" aria-label={menu ? 'Close menu' : 'Open menu'} onClick={() => setMenu((v) => !v)}>
          {menu ? <X size={22} /> : <Menu size={22} />}
        </button>
        <AppLink href="/" className="plain"><Logo /></AppLink>
        <ThemeToggle compact />
      </header>
      <div className="shell">
        {menu && <button className="scrim" type="button" aria-label="Close menu" onClick={() => setMenu(false)} />}
        <aside className={`sidebar${menu ? ' open' : ''}`} aria-label="Navigation">
          <AppLink href="/" className="plain sidebar-brand"><Logo /></AppLink>
          <nav>
            {nav.map((n) => (
              <AppLink key={n.to} href={n.to} className={n.on ? 'active' : ''} title={n.label} current={n.on}>
                <n.icon size={20} /><span>{n.label}</span>
              </AppLink>
            ))}
          </nav>
          <div className="sidebar-foot">
            <ThemeToggle />
            <a className="ecosystem" href={SPARKMAILR} target="_blank" rel="noreferrer">Part of SparkMailer</a>
            <button className="signout" onClick={() => api.post('/logout').finally(() => { load(); navigate('/'); })} title="Sign out"><LogOut size={20} /><span>Sign out</span></button>
          </div>
        </aside>
        <main className="content">
          {!known ? <NotFound home="/" />
            : !settings ? <Spinner />
            : <div className="page" key={path}>
              {path === '/extract' ? <ExtractPage settings={settings} />
                : path === '/bulk' ? <Bulk settings={settings} />
                : path === '/history' ? <HistoryPage />
                : jobId ? <JobPage key={jobId} id={jobId} />
                : path === '/settings' ? <SettingsPage settings={settings} onSave={setSettings} />
                : <Checker settings={settings} />}
            </div>}
        </main>
      </div>
    </div>
  );
}

