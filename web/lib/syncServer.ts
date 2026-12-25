import { invalid } from '../../shared/src/model.ts';
import { MAX_CHANGES, type Item, type SyncReply } from '../../shared/src/sync.ts';
import { transaction } from './db.ts';
import { HttpError } from './http.ts';

const PAGE = 200;
const MAX_ITEMS = 10_000;
const MAX_DOC = 300_000;
type Row = { id: string; kind: Item['kind']; doc: Item['doc']; deleted: boolean; rev: string };
const toItem = (r: Row): Item => ({ id: r.id, kind: r.kind, doc: r.doc, deleted: r.deleted, rev: Number(r.rev) });
const columns = 'id, kind, doc, deleted, rev';

export async function sync(userId: string, b: Record<string, unknown>): Promise<SyncReply> {
  const since = b.since, changes = b.changes;
  if (!Number.isSafeInteger(since) || (since as number) < 0 || !Array.isArray(changes) || changes.length > MAX_CHANGES) throw new HttpError(400, 'Bad sync request.');
  return transaction(async (c) => {
    // Locking the user's row puts their syncs in a line, so revision numbers have no gaps to miss.
    const { rows: [user] } = await c.query<{ rev: string }>('select rev from users where id = $1 for update', [userId]);
    if (!user) throw new HttpError(401, 'Sign in first.');
    let rev = Number(user.rev);
    const reply: SyncReply = { cursor: 0, saved: [], conflicts: [], rejected: [], changes: [], more: false };
    const { rows: [{ n }] } = await c.query<{ n: number }>('select count(*)::int n from items where user_id = $1', [userId]);
    let count = n;
    for (const x of changes as (Partial<Item> | null)[]) {
      if (!x || typeof x.id !== 'string' || !/^[\w-]{8,64}$/.test(x.id)) throw new HttpError(400, 'Bad item id.');
      const deleted = x.deleted === true;
      const reason = !['project', 'room', 'measurement'].includes(String(x.kind)) ? 'kind'
        : deleted ? null
          : JSON.stringify(x.doc ?? null).length > MAX_DOC ? 'too large' : invalid(String(x.kind), x.doc);
      if (reason) { reply.rejected.push({ id: x.id, reason }); continue; }
      const { rows: [old] } = await c.query<Row>(`select ${columns} from items where user_id = $1 and id = $2`, [userId, x.id]);
      if (old && Number(old.rev) !== x.rev) { reply.conflicts.push(toItem(old)); continue; }
      if (old && old.kind !== x.kind) { reply.rejected.push({ id: x.id, reason: 'kind' }); continue; }
      if (!old && ++count > MAX_ITEMS) { reply.rejected.push({ id: x.id, reason: 'account is full' }); continue; }
      rev += 1;
      await c.query(
        `insert into items (user_id, id, kind, doc, deleted, rev) values ($1, $2, $3, $4, $5, $6)
         on conflict (user_id, id) do update set doc = $4, deleted = $5, rev = $6, updated_at = now()`,
        [userId, x.id, x.kind, deleted ? '{}' : JSON.stringify(x.doc), deleted, rev]);
      reply.saved.push({ id: x.id, rev });
    }
    if (reply.saved.length) {
      const used = `exists (select 1 from items i where i.user_id = p.user_id and not i.deleted and i.doc->'photos' ? p.id)`;
      await c.query(`update photos p set loose_since = null where user_id = $1 and loose_since is not null and ${used}`, [userId]);
      await c.query(`update photos p set loose_since = now() where user_id = $1 and loose_since is null and not ${used}`, [userId]);
      await c.query(`delete from photos where user_id = $1 and loose_since < now() - interval '7 days'`, [userId]);
    }
    await c.query('update users set rev = $2 where id = $1', [userId, rev]);
    const { rows } = await c.query<Row>(`select ${columns} from items where user_id = $1 and rev > $2 order by rev limit ${PAGE + 1}`, [userId, since]);
    reply.more = rows.length > PAGE;
    reply.changes = rows.slice(0, PAGE).map(toItem);
    reply.cursor = reply.more ? reply.changes[PAGE - 1].rev : rev;
    return reply;
  });
}
