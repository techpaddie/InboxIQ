import { ListChecks, MailCheck, ScanSearch, ShieldCheck } from 'lucide-react';
import Ambient from '../Ambient';
import { Logo } from '../Logo';
import { AppLink } from '../route';
import { ThemeToggle } from '../ui';

const SPARKMAILR = 'https://www.sparkmailr.app';

const features = [
  { icon: MailCheck, title: 'Single email checks', text: 'Score one address with syntax, domain, mailbox, disposable, role, and typo signals.' },
  { icon: ScanSearch, title: 'Email extractor', text: 'Pull valid addresses out of messy files, drop duplicates, and send the clean list to bulk verification.' },
  { icon: ListChecks, title: 'Bulk list cleaning', text: 'Verify large CSV or TXT lists, clean risky rows, and export the fields and providers you need.' },
  { icon: ShieldCheck, title: 'Private by design', text: 'InboxIQ runs as your own verification workspace. Results, settings, and history stay behind sign-in.' },
];

export default function Landing() {
  return (
    <div className="landing">
      <Ambient />
      <div className="theme-fab"><ThemeToggle compact /></div>
      <header className="landing-top">
        <Logo />
        <AppLink className="btn primary" href="/login">Sign in</AppLink>
      </header>
      <main className="landing-main">
        <p className="kicker">Email tools for SparkMailer</p>
        <h1>Verify, extract, and clean email lists with InboxIQ</h1>
        <p className="landing-lead">InboxIQ is a modern email verification workspace. Check a single address, extract contacts from unstructured content, and prepare bulk lists for outreach.</p>
        <div className="landing-actions">
          <AppLink className="btn primary big" href="/login">Open InboxIQ</AppLink>
          <a className="btn big" href={SPARKMAILR} target="_blank" rel="noreferrer">Visit SparkMailer</a>
        </div>
        <section className="landing-grid" aria-labelledby="features-heading">
          <h2 id="features-heading">What InboxIQ does</h2>
          {features.map((f) => (
            <article key={f.title} className="card">
              <f.icon size={22} aria-hidden />
              <h3>{f.title}</h3>
              <p className="muted">{f.text}</p>
            </article>
          ))}
        </section>
      </main>
      <footer className="landing-foot">
        <p>A <a href={SPARKMAILR} target="_blank" rel="noreferrer">SparkMailer</a> product</p>
      </footer>
    </div>
  );
}
