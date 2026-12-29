export type Theme = 'light' | 'dark';

const KEY = 'inboxiq-theme';
const DEFAULT_THEME: Theme = 'light';

export function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    if (value === 'dark' || value === 'light') return value;
  } catch {
    /* private mode or blocked storage */
  }
  return DEFAULT_THEME;
}

export function readTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    if (value === 'dark' || value === 'light') return value;
  } catch {
    /* private mode or blocked storage */
  }
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : DEFAULT_THEME;
}

export function applyTheme(theme: Theme, persist = true) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  if (persist) {
    try { localStorage.setItem(KEY, theme); } catch { /* ignore quota / private mode */ }
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#000000' : '#f4f7f6');
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
  window.dispatchEvent(new Event('inboxiq-theme'));
}

export function restoreTheme() {
  applyTheme(storedTheme(), false);
}

if (typeof window !== 'undefined') {
  restoreTheme();
  window.addEventListener('storage', (event) => {
    if (event.key === KEY) restoreTheme();
  });
}
