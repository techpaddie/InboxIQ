import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';

export function currentPath() {
  const path = location.pathname.replace(/\/+$/, '');
  return path || '/';
}

export function navigate(to: string, replace = false) {
  const url = to.startsWith('/') ? to : `/${to}`;
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  dispatchEvent(new Event('inboxiq-nav'));
  scrollTo(0, 0);
}

export function migrateHashRoute() {
  if (!location.hash.startsWith('#/')) return;
  const next = location.hash.slice(1) || '/';
  history.replaceState(null, '', `${next}${location.search}`);
}

export function usePath() {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const sync = () => setPath(currentPath());
    addEventListener('popstate', sync);
    addEventListener('inboxiq-nav', sync);
    return () => {
      removeEventListener('popstate', sync);
      removeEventListener('inboxiq-nav', sync);
    };
  }, []);
  return path;
}

export function AppLink({ href, className, children, title, current, onClick }: {
  href: string;
  className?: string;
  children: ReactNode;
  title?: string;
  current?: boolean;
  onClick?: () => void;
}) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.();
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(href);
  };
  return <a href={href} className={className} title={title} aria-current={current ? 'page' : undefined} onClick={click}>{children}</a>;
}
