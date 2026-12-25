import { confirm, forgot, reset, signIn, signOut, signUp } from '../../../../lib/auth.ts';
import { body, handle, HttpError } from '../../../../lib/http.ts';

export const POST = (req: Request, ctx: { params: Promise<{ action: string }> }) => handle(async () => {
  const { action } = await ctx.params;
  const b = await body(req);
  if (action === 'signup') return signUp(req, b);
  if (action === 'login') return signIn(req, b);
  if (action === 'forgot') return forgot(req, b);
  if (action === 'confirm') return confirm(req, b);
  if (action === 'reset') return reset(req, b);
  if (action === 'logout') return signOut(req);
  throw new HttpError(404, 'Not found.');
});
