// Runs the real handlers against a real database: DATABASE_URL must point at an empty one.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { currentUser, deleteAccount, forgot, reset, signIn, signOut, signUp } from '../lib/auth.ts';
import { query } from '../lib/db.ts';
import { body, handle } from '../lib/http.ts';
import { sync } from '../lib/syncServer.ts';
import type { Item } from '../../shared/src/sync.ts';

const call = async (fn: (r: Request, b: Record<string, unknown>) => Promise<Response>, data: unknown, headers: Record<string, string> = {}) => {
  const req = new Request('http://app.test/api', { method: 'POST', headers: { 'content-type': 'application/json', host: 'app.test', 'x-client': 'mobile', ...headers }, body: JSON.stringify(data) });
  const r = await handle(async () => fn(req, await body(req)));
  return { status: r.status, headers: r.headers, data: await r.json() };
};
const push = (token: string, since: number, changes: unknown[]) => call(async (r, b) => Response.json(await sync((await currentUser(r)).id, b)), { since, changes }, { authorization: `Bearer ${token}` });
const project = (id: string, name: string, rev = 0): Item => ({ id, kind: 'project', rev, deleted: false, doc: { name, type: 'measurements', unit: 'm', createdAt: '2026' } });
const signup = async (email: string) => (await call(signUp, { email, password: 'long enough pass' })).data.token as string;
let a = '', b = '';

before(async () => { await query('delete from users'); await query('delete from attempts'); a = await signup('A@x.com'); b = await signup('b@x.com'); });
after(async () => { setTimeout(() => process.exit(), 50); });

test('accounts: duplicates, weak passwords, wrong passwords, sign out', async () => {
  assert.equal((await call(signUp, { email: 'a@X.com ', password: 'long enough pass' })).status, 409);
  assert.equal((await call(signUp, { email: 'c@x.com', password: 'short' })).status, 400);
  assert.equal((await call(signUp, { email: 'nope', password: 'long enough pass' })).status, 400);
  assert.equal((await call(signIn, { email: 'a@x.com', password: 'wrong wrong wrong' })).status, 401);
  assert.equal((await call(signIn, { email: 'nobody@x.com', password: 'wrong wrong wrong' })).status, 401);
  const t = (await call(signIn, { email: 'a@x.com', password: 'long enough pass' })).data.token;
  assert.equal((await push(t, 0, [])).status, 200);
  await call(signOut, {}, { authorization: `Bearer ${t}` });
  assert.equal((await push(t, 0, [])).status, 401);
  const [{ password }] = await query<{ password: string }>(`select password from users where email = 'a@x.com'`);
  assert.ok(!password.includes('long enough'));
});

test('a browser gets a protected cookie and never the token', async () => {
  const r = await call(signIn, { email: 'a@x.com', password: 'long enough pass' }, { 'x-client': 'web', 'x-forwarded-proto': 'https' });
  assert.deepEqual(Object.keys(r.data), ['email']);
  assert.match(r.headers.get('set-cookie')!, /HttpOnly; SameSite=Lax; .*Secure/);
});

test('other sites cannot post with a visitor\'s cookie', async () => {
  for (const origin of ['https://evil.test', 'null']) assert.equal((await call(signOut, {}, { origin })).status, 403);
  assert.equal((await call(signOut, {}, { origin: 'http://app.test' })).status, 200);
  assert.equal((await call(signOut, {}, { 'content-type': 'text/plain' })).status, 415);
});

test('guessing is slowed down', async () => {
  let last = 0;
  for (let i = 0; i < 11; i++) last = (await call(signIn, { email: 'guess@x.com', password: `guess ${i} guess` })).status;
  assert.equal(last, 429);
});

test('two devices: save, receive, conflict, delete', async () => {
  const id = 'project-0001';
  const first = (await push(a, 0, [project(id, 'one')])).data;
  assert.deepEqual([first.saved.length, first.conflicts.length], [1, 0]);
  const rev1 = first.saved[0].rev;
  const other = (await push(a, 0, [])).data;
  assert.equal(other.changes.find((c: Item) => c.id === id).doc.name, 'one');
  const rev2 = (await push(a, first.cursor, [project(id, 'two', rev1)])).data.saved[0].rev;
  const late = (await push(a, other.cursor, [project(id, 'late', rev1)])).data;
  assert.deepEqual([late.saved.length, late.conflicts[0].doc.name, late.conflicts[0].rev], [0, 'two', rev2]);
  await push(a, 0, [{ ...project(id, 'two', rev2), deleted: true }]);
  const [row] = await query<{ doc: object; deleted: boolean }>('select doc, deleted from items where id = $1', [id]);
  assert.deepEqual([row.doc, row.deleted], [{}, true]);
});

test('accounts cannot see or overwrite each other', async () => {
  await push(a, 0, [project('shared-id-1', 'belongs to a')]);
  assert.equal((await push(b, 0, [])).data.changes.length, 0);
  await push(b, 0, [project('shared-id-1', 'belongs to b')]);
  assert.equal((await push(a, 0, [])).data.changes.find((c: Item) => c.id === 'shared-id-1').doc.name, 'belongs to a');
});

test('simultaneous edits of one item: exactly one is saved', async () => {
  const rev = (await push(a, 0, [project('race-item-1', 'start')])).data.saved[0].rev;
  const all = await Promise.all(Array.from({ length: 8 }, (_, i) => push(a, 0, [project('race-item-1', `v${i}`, rev)])));
  assert.equal(all.reduce((n, r) => n + r.data.saved.length, 0), 1);
  assert.equal(all.reduce((n, r) => n + r.data.conflicts.length, 0), 7);
});

test('bad data is refused without blocking the rest', async () => {
  const r = (await push(a, 0, [{ ...project('bad-item-01', 'x'), doc: { name: '' } }, project('good-item-1', 'fine')])).data;
  assert.deepEqual([r.rejected[0].id, r.saved[0].id], ['bad-item-01', 'good-item-1']);
  assert.equal((await push(a, 0, [{ id: '../x' }])).status, 400);
  assert.equal((await push(a, -1, [])).status, 400);
  assert.equal((await push(a, 0, [null])).status, 400);
});

test('long lists arrive in pages with nothing missing', async () => {
  for (let p = 0; p < 5; p++) await push(b, 0, Array.from({ length: 100 }, (_, i) => project(`many-${p}-${String(i).padStart(4, '0')}`, 'n')));
  const seen = new Set<string>();
  for (let cursor = 0, more = true; more;) {
    const r = (await push(b, cursor, [])).data;
    r.changes.forEach((c: Item) => seen.add(c.id));
    ({ cursor, more } = r);
  }
  assert.equal(seen.size, 501);
});

test('password reset: one link, one use, every device signed out, nothing given away', async () => {
  const off = await call(forgot, { email: 'a@x.com' });
  assert.equal(off.status, 503, 'says so when email is not set up');
  // A tiny mail server that keeps what it is sent.
  const mails: string[] = [];
  const smtp = createServer((s) => {
    let data = false, text = '';
    s.write('220 test\r\n');
    s.on('data', (d) => {
      for (const line of d.toString().split('\r\n').slice(0, -1)) {
        if (data) { if (line === '.') { data = false; mails.push(text); text = ''; s.write('250 ok\r\n'); } else text += `${line}\n`; } else if (line === 'DATA') { data = true; s.write('354 go\r\n'); } else s.write(line.startsWith('QUIT') ? '221 bye\r\n' : '250 ok\r\n');
      }
    });
    s.on('error', () => {});
  });
  await new Promise<void>((ok) => { smtp.listen(0, '127.0.0.1', ok); });
  Object.assign(process.env, { SMTP_URL: `smtp://127.0.0.1:${(smtp.address() as { port: number }).port}`, MAIL_FROM: 'app@x.com', APP_URL: 'https://measure.test/' });
  const known = await call(forgot, { email: 'A@x.com' }, { host: 'app.test' }), unknown = await call(forgot, { email: 'nobody@x.com' });
  assert.deepEqual([known.status, known.data], [unknown.status, unknown.data]);
  for (let i = 0; i < 50 && !mails.length; i++) await new Promise((ok) => { setTimeout(ok, 50); });
  assert.equal(mails.length, 1);
  const token = /https:\/\/measure\.test\/reset#([\w-]{43})/.exec(mails[0].replace(/=\n/g, ''))![1];
  const [stored] = await query<{ h: string }>(`select encode(token_hash, 'escape') h from resets`);
  assert.ok(!stored.h.includes(token));
  assert.equal((await call(reset, { token, password: 'short' })).status, 400);
  assert.equal((await call(reset, { token: 'x'.repeat(43), password: 'a brand new pass' })).status, 400);
  assert.equal((await call(reset, { token, password: 'a brand new pass' })).status, 200);
  assert.equal((await call(reset, { token, password: 'another new pass' })).status, 400, 'used twice');
  assert.equal((await push(a, 0, [])).status, 401, 'old sessions end');
  assert.equal((await call(signIn, { email: 'a@x.com', password: 'long enough pass' })).status, 401);
  a = (await call(signIn, { email: 'a@x.com', password: 'a brand new pass' })).data.token;
  await call(forgot, { email: 'a@x.com' });
  await query(`update resets set expires_at = now() - interval '1 second'`);
  for (let i = 0; i < 50 && mails.length < 2; i++) await new Promise((ok) => { setTimeout(ok, 50); });
  const late = /reset#([\w-]{43})/.exec(mails[1].replace(/=\n/g, ''))![1];
  assert.equal((await call(reset, { token: late, password: 'yet another pass' })).status, 400, 'expired');
  smtp.close();
});

test('deleting an account needs the password and removes everything', async () => {
  const h = { authorization: `Bearer ${b}` };
  assert.equal((await call(deleteAccount, { password: 'wrong wrong wrong' }, h)).status, 401);
  assert.equal((await call(deleteAccount, { password: 'long enough pass' }, h)).status, 200);
  assert.equal((await query(`select 1 from users where email = 'b@x.com'`)).length, 0);
  assert.equal((await push(b, 0, [])).status, 401);
});
