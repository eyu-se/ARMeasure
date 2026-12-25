import { query, transaction } from './db.ts';
import { HttpError } from './http.ts';

export const MAX_JPEG = 2_000_000;
/** About 100 MB for one account. */
const MAX_PHOTOS = 300;

export async function getPhoto(userId: string, id: string): Promise<Buffer | null> {
  const [p] = await query<{ jpeg: Buffer }>('select jpeg from photos where user_id = $1 and id = $2', [userId, id]);
  return p?.jpeg ?? null;
}

export async function putPhoto(userId: string, id: string, jpeg: Buffer): Promise<void> {
  if (!/^[\w-]{8,64}$/.test(id)) throw new HttpError(400, 'Bad photo id.');
  if (jpeg.length < 100 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) throw new HttpError(415, 'Only JPEG photos can be stored.');
  await transaction(async (c) => {
    await c.query('select 1 from users where id = $1 for update', [userId]); // one at a time, so the count is right
    await c.query(`delete from photos where user_id = $1 and loose_since < now() - interval '7 days'`, [userId]);
    const { rows: [{ n }] } = await c.query<{ n: number }>('select count(*)::int n from photos where user_id = $1 and id <> $2', [userId, id]);
    if (n >= MAX_PHOTOS) throw new HttpError(409, `This account is full. It can hold ${MAX_PHOTOS} photos.`);
    // The phone may send a photo before or after the room that shows it.
    await c.query(`insert into photos (user_id, id, jpeg, loose_since) values ($1, $2, $3,
        case when exists (select 1 from items where user_id = $1 and not deleted and doc->'photos' ? $2) then null else now() end)
      on conflict do nothing`, [userId, id, jpeg]);
  });
}
