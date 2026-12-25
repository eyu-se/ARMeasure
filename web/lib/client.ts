'use client';
import { useSyncExternalStore } from 'react';
import { applyReply, edited, fresh, outgoing, resolve, type LocalItem, type SyncReply } from '../../shared/src/sync.ts';
import type { Docs, Kind } from '../../shared/src/model.ts';

export async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const r = await fetch(`/api/${path}`, { method, headers: data === undefined ? {} : { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(out.error ?? 'The server could not be reached.'), { status: r.status });
  return out as T;
}

type State = { items: Map<string, LocalItem>; email: string | null; admin: boolean; status: 'loading' | 'signed-out' | 'ready'; saving: boolean; error: string | null };
let state: State = { items: new Map(), email: null, admin: false, status: 'loading', saving: false, error: null };
const start = state;
let cursor = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };
const put = (list: LocalItem[]) => { const items = new Map(state.items); list.forEach((i) => items.set(i.id, i)); set({ items }); };

export const useStore = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state, () => start);

async function run() {
  for (;;) {
    const sent = outgoing([...state.items.values()]);
    set({ saving: true });
    const reply = await api<SyncReply>('sync', 'POST', { since: cursor, changes: sent.map(({ id, kind, rev, deleted, doc }) => ({ id, kind, rev, deleted, doc })) });
    put(applyReply(state.items, sent, reply));
    cursor = reply.cursor;
    if (reply.rejected.length) throw new Error('One change could not be saved because its values are not allowed. Undo it and try again.');
    if (!reply.more && !outgoing([...state.items.values()]).length) return;
  }
}

export function syncNow(): Promise<void> {
  clearTimeout(timer);
  running ??= run().then(() => set({ error: null, status: 'ready' }), (e: Error & { status?: number }) => {
    if (e.status === 401) set({ status: 'signed-out', email: null });
    else set({ error: e.message, status: 'ready' });
  }).finally(() => { running = null; set({ saving: false }); });
  return running;
}
const later = () => { clearTimeout(timer); timer = setTimeout(async () => { await running; await syncNow(); }, 500); };

export async function open() {
  try {
    const { email, admin } = await api<{ email: string; admin: boolean }>('me');
    set({ email, admin });
    await syncNow();
  } catch (e) {
    if ((e as { status?: number }).status === 401) set({ status: 'signed-out' });
    else set({ status: 'ready', error: (e as Error).message });
  }
}
/** Forget everything held in the page, so the next person to sign in never sees it. */
export function clear() { clearTimeout(timer); cursor = 0; set({ items: new Map(), email: null, admin: false, status: 'signed-out', error: null }); }

export function create<K extends Kind>(kind: K, doc: Docs[K]): string {
  const id = crypto.randomUUID();
  put([fresh(id, kind, doc)]);
  later();
  return id;
}
export function change<K extends Kind>(id: string, doc: Docs[K]) { put([edited(state.items.get(id)!, { doc })]); later(); }
export function remove(id: string) {
  const gone = [...state.items.values()].filter((i) => i.id === id || (!i.deleted && 'projectId' in i.doc && i.doc.projectId === id));
  put(gone.map((i) => edited(i, { deleted: true })));
  later();
}
export function pick(id: string, keep: 'mine' | 'theirs') { put([resolve(state.items.get(id)!, keep)]); later(); }

export function get<K extends Kind>(s: State, id: string, kind: K): LocalItem<K> | null {
  const i = s.items.get(id);
  return i && i.kind === kind && !i.deleted ? (i as LocalItem<K>) : null;
}
export const listOf = <K extends Kind>(s: State, kind: K, projectId?: string): LocalItem<K>[] =>
  ([...s.items.values()].filter((i) => i.kind === kind && !i.deleted && (!projectId || (i.doc as { projectId?: string }).projectId === projectId)) as LocalItem<K>[])
    .sort((a, b) => (a.doc.createdAt < b.doc.createdAt ? 1 : -1));
