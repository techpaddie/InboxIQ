import type { ResultFilter } from '../../shared/types';

export const onUnauthorized = new EventTarget();

async function request(method: string, url: string, body?: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the InboxIQ server');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && url !== '/login') onUnauthorized.dispatchEvent(new Event('expired'));
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return res;
}

export const api = {
  get: async <T>(url: string): Promise<T> => (await request('GET', url)).json(),
  post: async <T>(url: string, body: unknown = {}): Promise<T> => (await request('POST', url, body)).json(),
  put: async <T>(url: string, body: unknown): Promise<T> => (await request('PUT', url, body)).json(),
  del: async <T>(url: string): Promise<T> => (await request('DELETE', url)).json(),
};

export async function download(url: string, body: unknown) {
  const res = await request('POST', url, body);
  const name = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'export.txt';
  const href = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
  return name;
}

export function query(f: ResultFilter & { page?: number; pageSize?: number }) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, String(v));
  return p.toString();
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const num = (n: number) => n.toLocaleString();

export function duration(sec: number) {
  if (sec < 60) return 'under a minute';
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
  return `${Math.round(h / 24)} days`;
}

export const dateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
