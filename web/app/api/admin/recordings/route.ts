import { addRecording, admin, PART } from '../../../../lib/ai.ts';
import { body, handle } from '../../../../lib/http.ts';

export const POST = (req: Request) => handle(async () => { const b = await body(req), user = await admin(req); return Response.json({ id: await addRecording(user.id, b), part: PART }); });
