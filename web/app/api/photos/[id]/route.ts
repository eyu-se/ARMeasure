import { currentUser } from '../../../../lib/auth.ts';
import { bytes, handle, HttpError, sameOrigin } from '../../../../lib/http.ts';
import { getPhoto, MAX_JPEG, putPhoto } from '../../../../lib/photos.ts';

type Ctx = { params: Promise<{ id: string }> };

export const GET = (req: Request, ctx: Ctx) => handle(async () => {
  const user = await currentUser(req), jpeg = await getPhoto(user.id, (await ctx.params).id);
  if (!jpeg) throw new HttpError(404, 'This photo has not been uploaded yet.');
  // An id never gets a different picture, so browsers may keep it.
  return new Response(new Uint8Array(jpeg), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable', 'content-security-policy': "default-src 'none'" } });
});

export const PUT = (req: Request, ctx: Ctx) => handle(async () => {
  sameOrigin(req);
  const user = await currentUser(req);
  await putPhoto(user.id, (await ctx.params).id, await bytes(req, MAX_JPEG));
  return Response.json({ ok: true });
});
