const KEY = 'inboxiq-bulk-handoff';

export type BulkHandoff = { content: string; name: string; autoStart: boolean };

let memory: BulkHandoff | null | undefined;

export function saveHandoff(data: BulkHandoff) {
  memory = data;
  sessionStorage.setItem(KEY, JSON.stringify(data));
}

export function readHandoff(): BulkHandoff | null {
  if (memory !== undefined) return memory;
  try {
    const raw = sessionStorage.getItem(KEY);
    memory = raw ? JSON.parse(raw) as BulkHandoff : null;
  } catch { memory = null; }
  return memory;
}

export function clearHandoff() {
  memory = null;
  sessionStorage.removeItem(KEY);
}
