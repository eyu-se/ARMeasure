// Server side of AI room mapping: settings, uploaded test recordings and the queue that workers take from.
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { currentUser } from './auth.ts';
import { query, transaction } from './db.ts';
import { HttpError } from './http.ts';
import { serviceOf, type Admin, type Method, type Recording, type Service } from './aiServices.ts';

// ---------- Who may do what ----------

const admins = () => (process.env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
export const isAdmin = (user: { email: string }) => admins().includes(user.email);
export async function admin(req: Request) {
  const user = await currentUser(req);
  if (!isAdmin(user)) throw new HttpError(403, 'Only administrators can do this.');
  return user;
}

const sha = (s: string) => createHash('sha256').update(s).digest();
const bearer = (req: Request) => /^Bearer (\S{20,200})$/.exec(req.headers.get('authorization') ?? '')?.[1];

/**
 * Who is asking for work. The helper beside this server uses AI_WORKER_KEY, which never leaves it, and is the only
 * one that gets the Gemini key. Everything else uses the key made on the admin page.
 */
async function worker(req: Request): Promise<'helper' | 'outside'> {
  const key = bearer(req), own = process.env.AI_WORKER_KEY;
  if (key && own && own.length >= 20 && timingSafeEqual(sha(key), sha(own))) return 'helper';
  const [s] = key ? await query<{ worker_hash: Buffer | null }>('select worker_hash from ai_settings') : [];
  if (!key || !s?.worker_hash || !timingSafeEqual(sha(key), s.worker_hash)) throw new HttpError(401, 'The worker key is wrong. Create a new one on the admin page.');
  return 'outside';
}

// ---------- Keys for outside services, encrypted in the database ----------

function lock(): Buffer | null {
  const k = process.env.SETTINGS_KEY ?? '';
  return k.length >= 32 ? sha(`settings:${k}`) : null;
}
function encrypt(text: string): string {
  const key = lock();
  if (!key) throw new HttpError(503, 'Set SETTINGS_KEY on the server first, so that keys can be stored encrypted.');
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
}
function decrypt(stored: string): string {
  const key = lock(), b = Buffer.from(stored, 'base64');
  try {
    const d = createDecipheriv('aes-256-gcm', key!, b.subarray(0, 12));
    d.setAuthTag(b.subarray(-16));
    return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8');
  } catch { throw new HttpError(503, 'A saved key could not be read, because SETTINGS_KEY has changed. Enter the key again.'); }
}

type Row = { service: string; method: Method; config: Record<string, string>; secrets: Record<string, string>; agreed: Record<string, string>; worker_hash: Buffer | null; workers: Record<string, string> };
async function settings(): Promise<Row> {
  await query('insert into ai_settings default values on conflict do nothing');
  return (await query<Row>('select * from ai_settings'))[0];
}
/** Every value a service needs, with its keys readable. */
function values(row: Row, s: Service): Record<string, string> {
  return Object.fromEntries(s.fields.map((f) => {
    const v = f.secret ? row.secrets[f.key] && decrypt(row.secrets[f.key]) : row.config[f.key] ?? f.options?.[0][0];
    if (!v) throw new HttpError(409, `${s.name} is not set up yet. Fill in “${f.label}”.`);
    return [f.key, v];
  }));
}
const needsAgreement = (s: Service, row: Row) => !!s.agree && !row.agreed[s.id] && !(s.id === 'gemini' && row.config.geminiPlan === 'paid');

const publicUrl = () => process.env.APP_URL?.replace(/\/+$/, '') || null;

export async function overview(): Promise<Admin> {
  await query(`delete from ai_recordings where created_at < now() - interval '30 days' or (not ready and created_at < now() - interval '1 day')`);
  const s = await settings();
  const recordings = await query<Recording>(`select r.id, r.name, r.size::float8 size, r.created_at created, r.ready, coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'service', x.service, 'method', x.method, 'state', x.state, 'note', x.note, 'created', x.created_at, 'result', x.result) order by x.created_at desc)
      from ai_runs x where x.recording_id = r.id), '[]') runs
    from ai_recordings r where r.ready order by r.created_at desc`);
  return {
    service: serviceOf(s.service)?.id ?? 'colab', method: s.method, config: s.config, saved: Object.keys(s.secrets), agreed: Object.keys(s.agreed),
    canSave: !!lock(), appUrl: publicUrl(), workerKey: !!s.worker_hash, workers: s.workers, recordings,
  };
}

export async function saveSettings(b: Record<string, unknown>) {
  const s = serviceOf(b.service);
  if (!s || !s.methods.includes(b.method as Method)) throw new HttpError(400, 'Choose a service and a method that it can run.');
  const row = await settings(), given = (b.values ?? {}) as Record<string, unknown>;
  const config = { ...row.config }, secrets = { ...row.secrets }, agreed = { ...row.agreed };
  for (const f of s.fields) {
    const v = typeof given[f.key] === 'string' ? (given[f.key] as string).trim() : '';
    if (!v) continue; // an empty key field keeps the saved key
    if (f.options ? !f.options.some(([x]) => x === v) : !f.pattern?.test(v)) throw new HttpError(400, f.wrong ?? `Check “${f.label}”.`);
    if (f.secret) secrets[f.key] = encrypt(v); else config[f.key] = v;
  }
  if (s.agree) { if (b.agreed === true) agreed[s.id] ??= new Date().toISOString(); else delete agreed[s.id]; }
  await query('update ai_settings set service = $1, method = $2, config = $3, secrets = $4, agreed = $5', [s.id, b.method, config, secrets, agreed]);
}

export async function forgetKeys(service: unknown) {
  const s = serviceOf(service);
  if (!s) throw new HttpError(400, 'Unknown service.');
  await query('update ai_settings set secrets = secrets - $1::text[]', [s.fields.filter((f) => f.secret).map((f) => f.key)]);
}

/** Makes a new worker key. The old one stops working at once. */
export async function newWorkerKey(): Promise<string> {
  const key = `wk_${randomBytes(32).toString('base64url')}`;
  await settings();
  await query('update ai_settings set worker_hash = $1, workers = $2', [sha(key), {}]);
  return key;
}

// ---------- Services that we start ourselves ----------

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(60_000) });
  } catch { throw new HttpError(502, 'The service did not answer. Check its address, and try again in a minute.'); }
}
const json = { 'content-type': 'application/json' };
async function refuse(r: Response, name: string): Promise<never> {
  void r.body?.cancel();
  throw new HttpError(502, r.status === 401 || r.status === 403 ? `${name} did not accept the key.` : r.status === 404 ? `${name} does not know this address.` : r.status === 429 ? `${name} says the limit has been reached. Try again later.` : `${name} answered with error ${r.status}.`);
}

/** Wakes the service up. It then takes the waiting recordings from the queue, so no recording or key is sent here. */
async function wake(s: Service, v: Record<string, string>, test: boolean) {
  if (s.id === 'modal') {
    const r = await send(v.modalUrl, { method: 'POST', headers: { ...json, 'Modal-Key': v.modalId, 'Modal-Secret': v.modalSecret }, body: JSON.stringify({ test }) });
    if (!r.ok) await refuse(r, s.name);
  } else if (s.id === 'runpod') {
    const base = `https://api.runpod.ai/v2/${v.runpodEndpoint}`, headers = { ...json, authorization: `Bearer ${v.runpodKey}` };
    const r = test ? await send(`${base}/health`, { headers }) : await send(`${base}/run`, { method: 'POST', headers, body: JSON.stringify({ input: { start: true } }) });
    if (!r.ok) await refuse(r, s.name);
  } else if (s.id === 'huggingface') {
    const base = v.hfUrl.replace(/\/$/, ''), headers = { ...json, authorization: `Bearer ${v.hfToken}` };
    const r = test ? await send(`${base}/gradio_api/info`, { headers }) : await send(`${base}/gradio_api/call/start`, { method: 'POST', headers, body: JSON.stringify({ data: [] }) });
    if (!r.ok) await refuse(r, s.name);
  }
}

/** Checks the chosen service without sending a recording. */
export async function testService(): Promise<string> {
  const row = await settings(), s = serviceOf(row.service)!;
  if (needsAgreement(s, row)) throw new HttpError(409, 'Tick the box about the terms first, and save.');
  const v = values(row, s), seen = row.workers[s.id];
  if (s.start === 'push') { await wake(s, v, true); return `${s.name} answered and accepted the key.`; }
  if (s.id === 'gemini') {
    const r = await send(`https://generativelanguage.googleapis.com/v1beta/models/${v.geminiModel}`, { headers: { 'x-goog-api-key': v.geminiKey } });
    if (!r.ok) throw r.status === 400 ? new HttpError(502, 'Gemini did not accept the key.') : await refuse(r, 'Gemini');
    void r.body?.cancel();
    if (!seen) throw new HttpError(409, 'The key works, but the helper beside this server is not running. Set COMPOSE_PROFILES=ai and AI_WORKER_KEY, then deploy again.');
    return 'The key works and the helper is running.';
  }
  if (!seen) throw new HttpError(409, s.start === 'helper' ? 'The helper beside this server has not made contact. Set COMPOSE_PROFILES=ai and AI_WORKER_KEY, then deploy again.' : `${s.name} has not made contact yet. Follow the steps, then test again.`);
  return `Last contact with ${s.name}: ${new Date(seen).toISOString().slice(0, 16).replace('T', ' ')} UTC.`;
}

// ---------- Recordings ----------

export const PART = 4_000_000;
const MOST = 400_000_000, KEEP = 25;
const uuid = (v: string) => { if (!/^[0-9a-f-]{36}$/.test(v)) throw new HttpError(404, 'Not found.'); return v; };

export async function addRecording(userId: string, b: Record<string, unknown>): Promise<string> {
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : '', size = b.size;
  if (!name || typeof size !== 'number' || !Number.isInteger(size) || size < 1) throw new HttpError(400, 'Choose a recording file.');
  if (size > MOST) throw new HttpError(413, 'The recording is larger than 400 MB. Record for less time.');
  const [{ n }] = await query<{ n: number }>('select count(*)::int n from ai_recordings where ready');
  if (n >= KEEP) throw new HttpError(409, `There are already ${KEEP} recordings here. Delete some first.`);
  return (await query<{ id: string }>('insert into ai_recordings (user_id, name, size) values ($1, $2, $3) returning id', [userId, name, size]))[0].id;
}
export async function addPart(id: string, n: number, data: Buffer) {
  if (!Number.isInteger(n) || n < 0 || n > MOST / PART || !data.length) throw new HttpError(400, 'Bad part.');
  const [ok] = await query('insert into ai_parts select id, $2, $3 from ai_recordings where id = $1 and not ready on conflict (recording_id, n) do update set data = excluded.data returning n', [uuid(id), n, data]);
  if (!ok) throw new HttpError(404, 'This upload no longer exists. Start again.');
}
export async function finishUpload(id: string) {
  const [r] = await query<{ size: number; got: number; head: Buffer | null }>(`select size::float8 size, (select coalesce(sum(length(data)), 0)::float8 from ai_parts where recording_id = r.id) got,
    (select substring(data from 1 for 4) from ai_parts where recording_id = r.id and n = 0) head from ai_recordings r where id = $1`, [uuid(id)]);
  if (!r) throw new HttpError(404, 'Not found.');
  if (r.got !== r.size) throw new HttpError(409, 'Part of the file is missing. Upload it again.');
  if (!r.head?.equals(Buffer.from('PK\x03\x04', 'latin1'))) { await query('delete from ai_recordings where id = $1', [id]); throw new HttpError(415, 'This is not a recording from the app. Choose the .zip file you sent from the phone.'); }
  await query('update ai_recordings set ready = true where id = $1', [id]);
}
export const removeRecording = (id: string) => query('delete from ai_recordings where id = $1', [uuid(id)]);

/** Puts a recording in the queue of the chosen service, and wakes it if it can be woken. */
export async function start(id: string, method?: unknown) {
  const row = await settings(), s = serviceOf(row.service)!, m = (method ?? row.method) as Method;
  if (!s.methods.includes(m)) throw new HttpError(400, `${s.name} cannot run this method.`);
  if (needsAgreement(s, row)) throw new HttpError(409, 'Tick the box about the terms first, and save.');
  const v = values(row, s);
  await query(`delete from ai_runs where recording_id = $1 and service = $2 and method = $3 and state in ('waiting', 'failed')`, [uuid(id), s.id, m]);
  const [run] = await query<{ id: string }>('insert into ai_runs (recording_id, service, method) select id, $2, $3 from ai_recordings where id = $1 and ready returning id', [id, s.id, m]);
  if (!run) throw new HttpError(404, 'Not found.');
  if (s.start === 'push') try { await wake(s, v, false); } catch (e) {
    await query(`update ai_runs set state = 'failed', note = $2, finished_at = now() where id = $1 and state = 'waiting'`, [run.id, e instanceof HttpError ? e.message : 'The service could not be started.']);
  }
}

// ---------- For workers ----------

export async function claim(req: Request, b: Record<string, unknown>) {
  const who = await worker(req), s = serviceOf(b.service);
  if (!s || (s.start === 'helper') !== (who === 'helper')) throw new HttpError(403, 'This key cannot be used for that service.');
  const methods = Array.isArray(b.methods) ? b.methods.filter((m) => typeof m === 'string') : [];
  await settings(); // the helper may be here before anyone opened the admin page
  await query('update ai_settings set workers = workers || jsonb_build_object($1::text, now())', [s.id]);
  await query(`update ai_runs set state = case when tries < 2 then 'waiting' else 'failed' end, note = 'It stopped before it was finished.' where state = 'running' and claimed_at < now() - interval '45 minutes'`);
  const [run] = await query<{ id: string; method: Method; name: string; size: number }>(`with next as (
      select x.id from ai_runs x where x.state = 'waiting' and x.service = $1 and x.method = any($2) order by x.created_at limit 1 for update skip locked)
    update ai_runs x set state = 'running', tries = x.tries + 1, claimed_at = now(), note = null from next, ai_recordings r
    where x.id = next.id and r.id = x.recording_id returning x.id, x.method, r.name, r.size::float8 size`, [s.id, methods]);
  if (!run) return { run: null };
  if (s.id !== 'gemini') return { run };
  const v = values(await settings(), s);
  return { run: { ...run, options: { key: v.geminiKey, model: v.geminiModel } } };
}

async function claimed(req: Request, id: string) {
  const who = await worker(req);
  const [x] = await query<{ recording_id: string; service: string }>(`select recording_id, service from ai_runs where id = $1 and state = 'running'`, [uuid(id)]);
  if (!x || (serviceOf(x.service)?.start === 'helper') !== (who === 'helper')) throw new HttpError(404, 'This run is not waiting for a result.');
  return x;
}

/** The recording, sent part by part so that it never has to fit in memory. */
export async function download(req: Request, id: string): Promise<Response> {
  const { recording_id } = await claimed(req, id);
  const [{ size }] = await query<{ size: string }>('select size from ai_recordings where id = $1', [recording_id]);
  let n = -1;
  return new Response(new ReadableStream<Uint8Array>({
    async pull(c) {
      const [p] = await query<{ n: number; data: Buffer }>('select n, data from ai_parts where recording_id = $1 and n > $2 order by n limit 1', [recording_id, n]);
      if (!p) return c.close();
      n = p.n;
      c.enqueue(new Uint8Array(p.data));
    },
  }), { headers: { 'content-type': 'application/zip', 'content-length': size } });
}

export async function finish(req: Request, id: string, b: Record<string, unknown>) {
  await claimed(req, id);
  const result = b.result && typeof b.result === 'object' && !Array.isArray(b.result) ? b.result as Record<string, unknown> : null;
  const text = JSON.stringify(result);
  if (!result || text.length > 100_000) throw new HttpError(400, 'Bad result.');
  const error = typeof result.error === 'string' ? result.error.slice(0, 500) : null;
  await transaction(async (c) => { await c.query(`update ai_runs set state = $2, note = $3, result = $4, finished_at = now() where id = $1 and state = 'running'`, [id, error ? 'failed' : 'done', error, text]); });
}
