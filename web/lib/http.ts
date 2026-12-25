export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Runs a handler and turns errors into JSON. Unexpected errors are logged, not shown. */
export async function handle(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
    console.error(e);
    return Response.json({ error: 'Something went wrong on the server. Try again.' }, { status: 500 });
  }
}

const MAX_BODY = 8_000_000;

/** Reads a JSON body. The content type and origin checks stop other sites from using a visitor's cookie. */
export async function body(req: Request): Promise<Record<string, unknown>> {
  if (!req.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
  const origin = req.headers.get('origin');
  if (origin && origin !== 'null' ? new URL(origin).host !== req.headers.get('host') : origin === 'null') throw new HttpError(403, 'Wrong origin.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const c of (req.body ?? []) as AsyncIterable<Uint8Array>) {
    if ((size += c.length) > MAX_BODY) throw new HttpError(413, 'Too much data in one request.');
    chunks.push(c);
  }
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch { /* falls through */ }
  throw new HttpError(400, 'The request was not valid JSON.');
}
