import { currentUser } from '../../../lib/auth.ts';
import { handle } from '../../../lib/http.ts';

export const GET = (req: Request) => handle(async () => Response.json({ email: (await currentUser(req)).email }));
