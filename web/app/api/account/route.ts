import { deleteAccount } from '../../../lib/auth.ts';
import { body, handle } from '../../../lib/http.ts';

export const DELETE = (req: Request) => handle(async () => deleteAccount(req, await body(req)));
