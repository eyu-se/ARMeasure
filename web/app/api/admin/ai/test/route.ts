import { admin, testService } from '../../../../../lib/ai.ts';
import { body, handle } from '../../../../../lib/http.ts';

export const POST = (req: Request) => handle(async () => { await body(req); await admin(req); return Response.json({ message: await testService() }); });
