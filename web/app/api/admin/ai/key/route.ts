import { admin, newWorkerKey } from '../../../../../lib/ai.ts';
import { body, handle } from '../../../../../lib/http.ts';

export const POST = (req: Request) => handle(async () => { await body(req); await admin(req); return Response.json({ key: await newWorkerKey() }, { headers: { 'cache-control': 'no-store' } }); });
