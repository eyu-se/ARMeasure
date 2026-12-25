import { download } from '../../../../../lib/ai.ts';
import { handle } from '../../../../../lib/http.ts';

export const GET = (req: Request, ctx: { params: Promise<{ run: string }> }) => handle(async () => download(req, (await ctx.params).run));
