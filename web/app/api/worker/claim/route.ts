import { claim } from '../../../../lib/ai.ts';
import { body, handle } from '../../../../lib/http.ts';

export const POST = (req: Request) => handle(async () => Response.json(await claim(req, await body(req)), { headers: { 'cache-control': 'no-store' } }));
