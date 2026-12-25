// AI settings, uploads and the queue, against a real database.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { signUp } from '../lib/auth.ts';
import { query } from '../lib/db.ts';
import { summary } from '../lib/aiServices.ts';
import * as ai from '../app/api/admin/ai/route.ts';
import * as check from '../app/api/admin/ai/test/route.ts';
import * as key from '../app/api/admin/ai/key/route.ts';
import * as recordings from '../app/api/admin/recordings/route.ts';
import * as one from '../app/api/admin/recordings/[id]/route.ts';
import * as part from '../app/api/admin/recordings/[id]/[part]/route.ts';
import * as claim from '../app/api/worker/claim/route.ts';
import * as fetchIt from '../app/api/worker/[run]/recording/route.ts';
import * as result from '../app/api/worker/[run]/result/route.ts';

process.env.ADMIN_EMAILS = ' Boss@x.com ,other@x.com';
process.env.SETTINGS_KEY = 'a settings key that is long enough 123';
process.env.AI_WORKER_KEY = 'helper-key-helper-key-helper';
type Handler = (req: Request, ctx: never) => Promise<Response>;
const go = async (h: Handler, method: string, token: string, data?: unknown, params: Record<string, string> = {}) => {
  const raw = data instanceof Uint8Array;
  const r = await h(new Request('http://app.test/api', { method, headers: { host: 'app.test', authorization: `Bearer ${token}`, ...(data === undefined || raw ? {} : { 'content-type': 'application/json' }) }, body: data === undefined ? undefined : raw ? data as never : JSON.stringify(data) }), { params: Promise.resolve(params) } as never);
  return { status: r.status, data: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
};
const person = async (email: string) => (await (await signUp(new Request('http://app.test', { method: 'POST', headers: { 'x-client': 'mobile' } }), { email, password: 'long enough pass' })).json()).token as string;
const zip = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(5_000_000, 7)]);
const upload = async (file = zip) => {
  const { data } = await go(recordings.POST, 'POST', boss, { name: 'Living room', size: file.length });
  for (let n = 0; n * data.part < file.length; n++) assert.equal((await go(part.PUT, 'PUT', boss, new Uint8Array(file.subarray(n * data.part, (n + 1) * data.part)), { id: data.id, part: String(n) })).status, 200);
  return { id: data.id as string, reply: await go(one.POST, 'POST', boss, { uploaded: true }, { id: data.id }) };
};
let boss = '', user = '', worker = '';
const real = globalThis.fetch;

before(async () => {
  for (const t of ['users', 'attempts', 'ai_settings']) await query(`delete from ${t}`);
  boss = await person('boss@x.com'); user = await person('user@x.com');
});
after(() => { globalThis.fetch = real; setTimeout(() => process.exit(), 50); });

test('only administrators get in', async () => {
  for (const [h, m, d] of [[ai.GET, 'GET', undefined], [ai.PUT, 'PUT', {}], [ai.DELETE, 'DELETE', {}], [check.POST, 'POST', {}], [key.POST, 'POST', {}], [recordings.POST, 'POST', {}]] as const) assert.equal((await go(h as Handler, m, user, d)).status, 403);
  assert.equal((await go(ai.GET, 'GET', 'x'.repeat(30))).status, 401);
  assert.equal((await go(ai.GET, 'GET', boss)).status, 200);
});

test('the helper can make contact before anyone opened the page', async () => {
  await query('delete from ai_settings');
  assert.deepEqual((await go(claim.POST, 'POST', process.env.AI_WORKER_KEY!, { service: 'server', methods: ['depth'] })).data, { run: null });
  assert.ok((await go(ai.GET, 'GET', boss)).data.workers.server);
});

test('keys are stored encrypted and never sent back', async () => {
  const values = { geminiKey: 'AIzaSecretSecretSecret1234', geminiPlan: 'free', geminiModel: 'gemini-3.5-flash-lite' };
  const r = await go(ai.PUT, 'PUT', boss, { service: 'gemini', method: 'gemini', values, agreed: false });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.saved, ['geminiKey']);
  assert.ok(!JSON.stringify(r.data).includes('AIzaSecret'));
  assert.ok(!JSON.stringify(await query('select * from ai_settings')).includes('AIzaSecret'));
  // An empty key field keeps the saved one. A wrong value changes nothing.
  assert.deepEqual((await go(ai.PUT, 'PUT', boss, { service: 'gemini', method: 'gemini', values: { geminiKey: '' } })).data.saved, ['geminiKey']);
  assert.equal((await go(ai.PUT, 'PUT', boss, { service: 'modal', method: 'da3', values: { modalUrl: 'https://169.254.169.254/x' } })).status, 400);
  assert.equal((await go(ai.PUT, 'PUT', boss, { service: 'gemini', method: 'da3', values: {} })).status, 400);
  const saved = process.env.SETTINGS_KEY; process.env.SETTINGS_KEY = '';
  assert.equal((await go(ai.PUT, 'PUT', boss, { service: 'gemini', method: 'gemini', values })).status, 503);
  process.env.SETTINGS_KEY = saved;
});

test('Gemini free needs agreement, and only the helper gets its key', async () => {
  assert.equal((await upload()).reply.status, 409);
  await go(ai.PUT, 'PUT', boss, { service: 'gemini', method: 'gemini', values: {}, agreed: true });
  const { id, reply } = await upload();
  assert.equal(reply.data.recordings.find((r: { id: string }) => r.id === id).runs[0].state, 'waiting');
  worker = (await go(key.POST, 'POST', boss, {})).data.key;
  assert.equal((await go(claim.POST, 'POST', worker, { service: 'gemini', methods: ['gemini'] })).status, 403);
  const { data } = await go(claim.POST, 'POST', process.env.AI_WORKER_KEY!, { service: 'gemini', methods: ['gemini'] });
  assert.deepEqual(data.run.options, { key: 'AIzaSecretSecretSecret1234', model: 'gemini-3.5-flash-lite' });
  assert.equal((await go(fetchIt.GET, 'GET', worker, undefined, { run: data.run.id })).status, 404);
  assert.equal((await go(result.POST, 'POST', process.env.AI_WORKER_KEY!, { result: { error: 'No floor lines were found.' } }, { run: data.run.id })).status, 200);
  const after = (await go(ai.GET, 'GET', boss)).data.recordings.find((r: { id: string }) => r.id === id).runs[0];
  assert.deepEqual([after.state, after.note], ['failed', 'No floor lines were found.']);
});

test('Colab: upload, queue, download, result', async () => {
  await go(ai.PUT, 'PUT', boss, { service: 'colab', method: 'da3', values: {} });
  assert.equal((await go(check.POST, 'POST', boss, {})).status, 409);
  const { id } = await upload();
  assert.equal((await go(claim.POST, 'POST', 'wrong'.repeat(8), { service: 'colab', methods: ['da3'] })).status, 401);
  assert.equal((await go(claim.POST, 'POST', worker, { service: 'colab', methods: ['depth'] })).data.run, null);
  const [a, b] = await Promise.all([1, 2].map(() => go(claim.POST, 'POST', worker, { service: 'colab', methods: ['da3', 'depth'] })));
  const run = a.data.run ?? b.data.run;
  assert.ok(!(a.data.run && b.data.run), 'the same recording was given out twice');
  assert.equal(run.options, undefined);
  assert.ok(((await go(fetchIt.GET, 'GET', worker, undefined, { run: run.id })).data as Buffer).equals(zip));
  assert.equal((await go(result.POST, 'POST', worker, { result: { walls: [] } }, { run: run.id })).status, 200);
  assert.equal((await go(result.POST, 'POST', worker, { result: { walls: [] } }, { run: run.id })).status, 404);
  assert.equal((await go(check.POST, 'POST', boss, {})).status, 200);
  const old = worker; worker = (await go(key.POST, 'POST', boss, {})).data.key;
  assert.equal((await go(claim.POST, 'POST', old, { service: 'colab', methods: ['da3'] })).status, 401);
  assert.equal((await go(one.DELETE, 'DELETE', boss, {}, { id })).status, 200);
  assert.deepEqual(await query('select 1 from ai_parts where recording_id = $1', [id]), []);
});

test('a run that stopped is tried once more, then fails', async () => {
  const { id } = await upload(), take = async () => (await go(claim.POST, 'POST', worker, { service: 'colab', methods: ['da3'] })).data.run;
  for (const again of [true, false]) {
    assert.ok(await take());
    await query(`update ai_runs set claimed_at = now() - interval '1 hour' where recording_id = $1`, [id]);
    if (!again) assert.equal(await take(), null);
  }
  assert.equal((await query<{ state: string }>('select state from ai_runs where recording_id = $1', [id]))[0].state, 'failed');
});

test('services that we start: only a wake-up is sent, and refusals are shown', async () => {
  const sent: [string, RequestInit][] = []; let status = 200;
  globalThis.fetch = (async (u: string, i: RequestInit) => { sent.push([u, i]); return new Response('{}', { status }); }) as never;
  const all = {
    modal: { modalUrl: 'https://me--room-mapping-start.modal.run', modalId: 'wk-abcd1234', modalSecret: 'ws-abcd1234' },
    runpod: { runpodEndpoint: 'abc123def', runpodKey: 'rpa_ABCDEFGHIJKLMNOPQRST' },
    huggingface: { hfUrl: 'https://me-room-mapping.hf.space', hfToken: 'hf_abcdefghijklmnop' },
  };
  const { id } = await upload();
  for (const [service, values] of Object.entries(all)) {
    assert.equal((await go(ai.PUT, 'PUT', boss, { service, method: 'da3', values })).status, 200);
    assert.equal((await go(check.POST, 'POST', boss, {})).status, 200);
    assert.equal((await go(one.POST, 'POST', boss, {}, { id })).status, 200);
  }
  assert.deepEqual(sent.map(([u, i]) => `${i.method ?? 'GET'} ${u}`), [
    'POST https://me--room-mapping-start.modal.run', 'POST https://me--room-mapping-start.modal.run', 'GET https://api.runpod.ai/v2/abc123def/health', 'POST https://api.runpod.ai/v2/abc123def/run',
    'GET https://me-room-mapping.hf.space/gradio_api/info', 'POST https://me-room-mapping.hf.space/gradio_api/call/start']);
  assert.ok(sent.every(([, i]) => !String(i.body ?? '').includes(id)));
  status = 401;
  assert.match((await go(check.POST, 'POST', boss, {})).data.error, /did not accept the key/);
  const r = await go(one.POST, 'POST', boss, {}, { id });
  assert.deepEqual(r.data.recordings.find((x: { id: string }) => x.id === id).runs[0].state, 'failed');
  globalThis.fetch = real;
});

test('bad uploads are refused', async () => {
  assert.equal((await go(recordings.POST, 'POST', boss, { name: 'big', size: 500_000_000 })).status, 413);
  await go(ai.PUT, 'PUT', boss, { service: 'colab', method: 'da3', values: {} });
  assert.equal((await upload(Buffer.from('not a zip file'))).reply.status, 415);
  const { data } = await go(recordings.POST, 'POST', boss, { name: 'half', size: 100 });
  await go(part.PUT, 'PUT', boss, new Uint8Array(50), { id: data.id, part: '0' });
  assert.equal((await go(one.POST, 'POST', boss, { uploaded: true }, { id: data.id })).status, 409);
});

test('summary figures', () => {
  const s = summary([{ tape: [5, 4], errors: { raw: [0.1, 0.02], corrected: [null, 0.02], checked: 0 } }, { error: 'x' }]);
  assert.deepEqual([s.recordings, s.right, s.ai!.walls, s.ai!.target, s.aiRaw!.target], [2, 1, 1, 1, 0.5]);
});
