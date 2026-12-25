import { addPart, admin, PART } from '../../../../../../lib/ai.ts';
import { bytes, handle, sameOrigin } from '../../../../../../lib/http.ts';

export const PUT = (req: Request, ctx: { params: Promise<{ id: string; part: string }> }) => handle(async () => {
  sameOrigin(req);
  await admin(req);
  const { id, part } = await ctx.params;
  await addPart(id, Number(part), await bytes(req, PART));
  return Response.json({ ok: true });
});
