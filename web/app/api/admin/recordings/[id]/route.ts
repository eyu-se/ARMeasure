import { admin, finishUpload, overview, removeRecording, start } from '../../../../../lib/ai.ts';
import { body, handle } from '../../../../../lib/http.ts';

type Ctx = { params: Promise<{ id: string }> };
/** With `uploaded`, checks the finished upload first. Then puts the recording in the queue. */
export const POST = (req: Request, ctx: Ctx) => handle(async () => {
  const b = await body(req), { id } = await ctx.params;
  await admin(req);
  if (b.uploaded) await finishUpload(id);
  await start(id, b.method);
  return Response.json(await overview());
});
export const DELETE = (req: Request, ctx: Ctx) => handle(async () => { await body(req); await admin(req); await removeRecording((await ctx.params).id); return Response.json(await overview()); });
