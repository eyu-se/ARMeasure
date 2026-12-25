import { currentUser } from '../../../lib/auth.ts';
import { isAdmin } from '../../../lib/ai.ts';
import { handle } from '../../../lib/http.ts';

export const GET = (req: Request) => handle(async () => {
  const user = await currentUser(req);
  return Response.json({ email: user.email, admin: isAdmin(user) });
});
