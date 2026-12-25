import { currentUser } from '../../../lib/auth.ts';
import { body, handle } from '../../../lib/http.ts';
import { sync } from '../../../lib/syncServer.ts';

export const POST = (req: Request) => handle(async () => {
  const user = await currentUser(req);
  return Response.json(await sync(user.id, await body(req)));
});
