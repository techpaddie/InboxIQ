export type SeoPage = {
  title: string;
  description: string;
  robots: string;
  canonicalPath: string;
};

const PUBLIC: SeoPage = {
  title: 'InboxIQ — Email verification, extraction, and list cleaning',
  description: 'InboxIQ verifies email addresses, extracts contacts from messy files, cleans bulk lists, and reports results by provider. A SparkMailer product for modern outreach.',
  robots: 'index,follow',
  canonicalPath: '/',
};

const PRIVATE: Record<string, SeoPage> = {
  '/login': {
    title: 'Sign in — InboxIQ',
    description: 'Sign in to InboxIQ to verify emails, extract addresses, and manage private verification lists.',
    robots: 'noindex,nofollow',
    canonicalPath: '/login',
  },
  '/check': {
    title: 'Email Checker — InboxIQ',
    description: 'Check a single email address with InboxIQ and review syntax, domain, mailbox, and risk signals.',
    robots: 'noindex,nofollow',
    canonicalPath: '/check',
  },
  '/extract': {
    title: 'Email Extractor — InboxIQ',
    description: 'Extract, validate, and deduplicate email addresses from pasted text or uploaded files.',
    robots: 'noindex,nofollow',
    canonicalPath: '/extract',
  },
  '/bulk': {
    title: 'Bulk Verifier — InboxIQ',
    description: 'Upload or paste a list and verify every address with InboxIQ bulk email checks.',
    robots: 'noindex,nofollow',
    canonicalPath: '/bulk',
  },
  '/history': {
    title: 'History — InboxIQ',
    description: 'Reopen past InboxIQ verification lists to review, clean, or export results.',
    robots: 'noindex,nofollow',
    canonicalPath: '/history',
  },
  '/settings': {
    title: 'Settings — InboxIQ',
    description: 'Configure InboxIQ mailbox checks, bulk processing limits, and custom disposable domains.',
    robots: 'noindex,nofollow',
    canonicalPath: '/settings',
  },
  '/profile': {
    title: 'Profile — InboxIQ',
    description: 'Review the SparkMailer account signed in to InboxIQ.',
    robots: 'noindex,nofollow',
    canonicalPath: '/profile',
  },
};

export function seoFor(path: string, authenticated: boolean): SeoPage {
  if (path === '/' && !authenticated) return PUBLIC;
  if (path === '/' && authenticated) return { ...PRIVATE['/check'], canonicalPath: '/' };
  if (path.startsWith('/jobs/')) {
    return {
      title: 'Verification results — InboxIQ',
      description: 'Review InboxIQ list results, cleaning options, and provider reports.',
      robots: 'noindex,nofollow',
      canonicalPath: path,
    };
  }
  return PRIVATE[path] ?? {
    title: 'Page not found — InboxIQ',
    description: 'The requested InboxIQ page could not be found.',
    robots: 'noindex,nofollow',
    canonicalPath: path,
  };
}

function setMeta(selector: string, attr: string, value: string) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement(selector.startsWith('link') ? 'link' : 'meta');
    const parts = selector.match(/\[([^=]+)="([^"]+)"\]/);
    if (parts) el.setAttribute(parts[1], parts[2]);
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

export function applySeo(page: SeoPage) {
  const origin = location.origin;
  const canonical = `${origin}${page.canonicalPath === '/' ? '/' : page.canonicalPath}`;
  document.title = page.title;
  setMeta('meta[name="description"]', 'content', page.description);
  setMeta('meta[name="robots"]', 'content', page.robots);
  setMeta('meta[name="googlebot"]', 'content', page.robots);
  let canonicalEl = document.head.querySelector('link[rel="canonical"]');
  if (!canonicalEl) {
    canonicalEl = document.createElement('link');
    canonicalEl.setAttribute('rel', 'canonical');
    document.head.appendChild(canonicalEl);
  }
  canonicalEl.setAttribute('href', canonical);
  setMeta('meta[property="og:title"]', 'content', page.title);
  setMeta('meta[property="og:description"]', 'content', page.description);
  setMeta('meta[property="og:url"]', 'content', canonical);
  setMeta('meta[property="og:type"]', 'content', 'website');
  setMeta('meta[name="twitter:card"]', 'content', 'summary_large_image');
  setMeta('meta[name="twitter:title"]', 'content', page.title);
  setMeta('meta[name="twitter:description"]', 'content', page.description);
}
