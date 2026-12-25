import { useSyncExternalStore } from 'react';
import { applyReply, edited, fresh, outgoing, resolve, type Docs, type Kind, type LocalItem, type SyncReply } from '../../../shared/src/index.ts';
import { getMeta, getToken, keepPhoto, loadItems, localPhoto, newId, photoSent, saveItems, setMeta, setToken, unsentPhotos, uploadPhoto, wipe } from './native';

export type SyncStatus = 'signed-out' | 'syncing' | 'synced' | 'waiting' | 'error';
type State = { items: Map<string, LocalItem>; email: string | null; server: string; status: SyncStatus; message: string | null };

let token = getToken();
let cursor = Number(getMeta('cursor') ?? 0);
let state: State = {
  items: new Map(loadItems().map((i) => [i.id, i])),
  email: token ? getMeta('owner') : null,
  server: getMeta('server') ?? process.env.EXPO_PUBLIC_SERVER_URL ?? '',
  status: token ? 'waiting' : 'signed-out',
  message: null,
};
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };
const read = () => state;
export const useStore = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, read, read);

/** Saved to the phone before the screen updates, so nothing shown is ever lost. */
function put(list: LocalItem[]) {
  saveItems(list);
  const items = new Map(state.items);
  list.forEach((i) => items.set(i.id, i));
  set({ items });
}

class ServerError extends Error { constructor(message: string, readonly status: number) { super(message); } }

async function call<T>(path: string, method: string, data: unknown): Promise<T> {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20_000);
  try {
    const r = await fetch(`${state.server}/api/${path}`, {
      method, signal: stop.signal, credentials: 'omit',
      headers: { 'content-type': 'application/json', 'x-client': 'mobile', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(data),
    });
    const out = await r.json().catch(() => null);
    if (!r.ok || !out) throw new ServerError(out?.error ?? 'That address did not answer like a Measurements server.', r.status);
    return out as T;
  } finally { clearTimeout(timer); }
}

let running: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

async function run() {
  for (;;) {
    const sent = outgoing([...state.items.values()]);
    const reply = await call<SyncReply>('sync', 'POST', { since: cursor, changes: sent.map(({ id, kind, rev, deleted, doc }) => ({ id, kind, rev, deleted, doc })) });
    put(applyReply(state.items, sent, reply));
    // Saved after the items: if the app stops in between, the same changes simply arrive again.
    cursor = reply.cursor;
    setMeta('cursor', String(cursor));
    if (reply.rejected.length) throw new ServerError('The server refused one item. The rest are synced.', 422);
    if (!reply.more && !outgoing([...state.items.values()]).length) break;
  }
  await sendPhotos();
}

async function sendPhotos() {
  let failed: ServerError | null = null; // one bad photo must not hold up the rest
  for (const id of unsentPhotos()) {
    const used = [...state.items.values()].some((i) => !i.deleted && [i.doc, i.theirs?.doc].some((d) => d && 'photos' in d && d.photos?.includes(id)));
    if (!used || !localPhoto(id)) { photoSent(id); continue; } // removed again before it was ever sent
    const r = await uploadPhoto(id, `${state.server}/api/photos/${id}`, { authorization: `Bearer ${token}`, 'x-client': 'mobile', 'content-type': 'image/jpeg' });
    if (r.status >= 200 && r.status < 300) { photoSent(id); set({}); continue; }
    let message = 'A photo could not be uploaded.';
    try { message = JSON.parse(r.body).error ?? message; } catch { /* keep the plain message */ }
    failed = new ServerError(message, r.status);
    if (r.status === 401) break;
  }
  if (failed) throw failed;
}

/** Keeps a picture on the phone and returns its id. It is uploaded with the next sync. */
export const storePhoto = (uri: string) => keepPhoto(uri);
/** The phone's own copy if there is one, otherwise the server's. */
export function photoSource(id: string): { uri: string; headers?: Record<string, string> } | null {
  const uri = localPhoto(id);
  return uri ? { uri } : token ? { uri: `${state.server}/api/photos/${id}`, headers: { authorization: `Bearer ${token}` } } : null;
}

export function syncNow(): Promise<void> {
  clearTimeout(timer);
  if (!token) return Promise.resolve();
  running ??= (async () => {
    set({ status: 'syncing' });
    try { await run(); set({ status: 'synced', message: null }); }
    catch (e) {
      if (e instanceof ServerError && e.status === 401) {
        token = null;
        await setToken(null);
        set({ status: 'signed-out', email: null, message: 'You were signed out. Sign in again to sync.' });
      } else if (e instanceof ServerError) set({ status: 'error', message: e.message });
      else set({ status: 'waiting', message: null }); // no connection: try again later
    } finally { running = null; }
  })();
  return running;
}
const later = () => { clearTimeout(timer); timer = setTimeout(async () => { await running; await syncNow(); }, 1500); };

/** Accepts "example.com" and "https://example.com/". Passwords are only ever sent over https. */
export function cleanServer(text: string): string | null {
  const t = text.trim().replace(/\/+$/, ''), url = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  return /^https:\/\/[^\s/@?#]+(:\d+)?$/i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url) ? url : null;
}

/** Returns false when a new account must first be confirmed by email. */
export async function signIn(action: 'login' | 'signup', server: string, email: string, password: string): Promise<boolean> {
  const url = cleanServer(server);
  if (!url) throw new Error('Enter the server address, such as https://measure.example.com.');
  const owner = getMeta('owner'), wanted = email.trim().toLowerCase();
  if (owner && owner !== wanted) throw new Error(`This phone still holds projects from ${owner}. Sign in with that account, or clear this phone first.`);
  if (owner && url !== state.server) throw new Error(`Projects on this phone belong to ${state.server}. Use that address, or clear this phone first.`);
  set({ server: url });
  let r: { email: string; token?: string; confirm?: boolean };
  try { r = await call(`auth/${action}`, 'POST', { email, password }); }
  catch (e) { throw e instanceof ServerError ? e : new Error('The server could not be reached. Check the address and your connection.'); }
  setMeta('server', url);
  if (r.confirm || !r.token) return false;
  setMeta('owner', r.email);
  token = r.token;
  await setToken(token);
  set({ email: r.email, message: null });
  await syncNow();
  return true;
}

export const unsent = (s: State) => [...s.items.values()].filter((i) => i.dirty).length + unsentPhotos().length;
export const holdsData = () => getMeta('owner') !== null;

/** Ends the session and removes this account's projects from the phone. */
export async function clearPhone() {
  clearTimeout(timer);
  await running;
  if (token) await call('auth/logout', 'POST', {}).catch(() => {});
  token = null;
  await setToken(null);
  cursor = 0;
  wipe();
  set({ items: new Map(), email: null, status: 'signed-out', message: null });
}
export async function deleteAccount(password: string) {
  await call('account', 'DELETE', { password });
  token = null;
  await clearPhone();
}

export function create<K extends Kind>(kind: K, doc: Docs[K]): string { const id = newId(); put([fresh(id, kind, doc)]); later(); return id; }
export function change<K extends Kind>(id: string, doc: Docs[K]) { put([edited(state.items.get(id)!, { doc })]); later(); }
export function remove(id: string) {
  const all = [...state.items.values()].filter((i) => i.id === id || (!i.deleted && 'projectId' in i.doc && i.doc.projectId === id));
  put(all.map((i) => edited(i, { deleted: true })));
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
