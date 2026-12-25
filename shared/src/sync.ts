import type { Docs, Kind } from './model.ts';

/** `rev` is the server's version number. 0 means the server has never seen the item. */
export type Item<K extends Kind = Kind> = {
  id: string;
  kind: K;
  rev: number;
  deleted: boolean;
  doc: Docs[K];
};
export type LocalItem<K extends Kind = Kind> = Item<K> & {
  /** Counts local edits, so an edit made while a sync is running is not mistaken for a synced one. */
  edits: number;
  dirty: boolean;
  /** The other version, when the item was also changed elsewhere. The user picks one. */
  theirs: Item<K> | null;
};

export type SyncRequest = { since: number; changes: Item[] };
export type SyncReply = {
  /** Pass back as `since` next time. */
  cursor: number;
  saved: { id: string; rev: number }[];
  /** Not saved, because the server holds a newer version. */
  conflicts: Item[];
  rejected: { id: string; reason: string }[];
  /** Everything that changed since the cursor sent. */
  changes: Item[];
  more: boolean;
};

export const MAX_CHANGES = 100;
export const fresh = <K extends Kind>(id: string, kind: K, doc: Docs[K]): LocalItem<K> =>
  ({ id, kind, rev: 0, deleted: false, doc, edits: 1, dirty: true, theirs: null });

export const edited = <K extends Kind>(i: LocalItem<K>, patch: Partial<Pick<Item<K>, 'doc' | 'deleted'>>): LocalItem<K> =>
  ({ ...i, ...patch, edits: i.edits + 1, dirty: true });

/** Items to send. Ones waiting for the user to pick a version stay behind. */
export const outgoing = (items: LocalItem[]) => items.filter((i) => i.dirty && !i.theirs).slice(0, MAX_CHANGES);

/** Apply a reply. Only touches items the reply mentions, and never throws away an unsynced local edit. */
export function applyReply(items: Map<string, LocalItem>, sent: LocalItem[], reply: SyncReply): LocalItem[] {
  const out = new Map<string, LocalItem>();
  const now = (id: string) => out.get(id) ?? items.get(id);
  const editsSent = new Map(sent.map((i) => [i.id, i.edits]));
  for (const s of reply.saved) {
    const mine = now(s.id);
    if (mine) out.set(s.id, { ...mine, rev: s.rev, dirty: mine.edits !== editsSent.get(s.id) });
  }
  const saved = new Set(reply.saved.map((s) => `${s.id}:${s.rev}`));
  for (const c of [...reply.conflicts, ...reply.changes]) {
    if (saved.has(`${c.id}:${c.rev}`)) continue;
    const mine = now(c.id);
    if (mine && c.rev <= mine.rev) continue;
    if (!mine || !mine.dirty) out.set(c.id, { ...c, edits: mine?.edits ?? 0, dirty: false, theirs: null });
    else if (same(mine, c)) out.set(c.id, { ...mine, rev: c.rev, dirty: false, theirs: null });
    else out.set(c.id, { ...mine, theirs: c });
  }
  return [...out.values()];
}

const same = (a: Item, b: Item) => a.deleted === b.deleted && (a.deleted || canonical(a.doc) === canonical(b.doc));
/** Postgres does not keep the order of keys, so compare with sorted keys. */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));

/** The user picked a version. Keeping mine re-sends it on top of theirs. */
export function resolve(i: LocalItem, keep: 'mine' | 'theirs'): LocalItem {
  if (!i.theirs) return i;
  return keep === 'theirs'
    ? { ...i.theirs, edits: i.edits + 1, dirty: false, theirs: null }
    : { ...i, rev: i.theirs.rev, edits: i.edits + 1, dirty: true, theirs: null };
}
