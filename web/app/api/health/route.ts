import { query } from '../../../lib/db.ts';
import { handle } from '../../../lib/http.ts';

export const dynamic = 'force-dynamic';
export const GET = () => handle(async () => { await query('select 1'); return Response.json({ ok: true }); });
