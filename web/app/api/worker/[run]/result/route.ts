import { finish } from '../../../../../lib/ai.ts';
import { body, handle } from '../../../../../lib/http.ts';

export const POST = (req: Request, ctx: { params: Promise<{ run: string }> }) => handle(async () => { await finish(req, (await ctx.params).run, await body(req)); return Response.json({ ok: true }); });
