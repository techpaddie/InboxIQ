import Ambient from '../Ambient';
import { Logo } from '../Logo';
import { AppLink } from '../route';
import { ThemeToggle } from '../ui';

export default function NotFound({ home = '/' }: { home?: string }) {
  return (
    <main className="login">
      <Ambient />
      <div className="theme-fab"><ThemeToggle compact /></div>
      <div className="card stack" style={{ width: 'min(420px, 100%)', position: 'relative', zIndex: 1 }}>
        <Logo />
        <h1>Page not found</h1>
        <p className="muted">That address is not part of InboxIQ. Return to the home page to continue.</p>
        <AppLink className="btn primary" href={home}>Go to home</AppLink>
      </div>
    </main>
  );
}
