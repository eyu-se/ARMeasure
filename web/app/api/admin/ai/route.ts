import { admin, forgetKeys, overview, saveSettings } from '../../../../lib/ai.ts';
import { body, handle } from '../../../../lib/http.ts';

export const GET = (req: Request) => handle(async () => { await admin(req); return Response.json(await overview()); });
export const PUT = (req: Request) => handle(async () => { const b = await body(req); await admin(req); await saveSettings(b); return Response.json(await overview()); });
export const DELETE = (req: Request) => handle(async () => { const b = await body(req); await admin(req); await forgetKeys(b.service); return Response.json(await overview()); });
