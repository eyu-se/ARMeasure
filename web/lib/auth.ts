import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { query, transaction } from './db.ts';
import { HttpError } from './http.ts';
import { appUrl, sendMail } from './mail.ts';

const COOKIE = 'session';
const DAYS = 60;
const COST: ScryptOptions = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 2 ** 20 };

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((ok, fail) =>
  scrypt(password.normalize('NFKC'), salt, 32, COST, (e, key) => (e ? fail(e) : ok(key))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`;
}
async function matches(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split('.').map((s) => Buffer.from(s, 'base64'));
  return timingSafeEqual(await derive(password, salt), key);
}
let decoy: Promise<string> | undefined;

const sha = (token: string) => createHash('sha256').update(token).digest();

function tokenFrom(req: Request): string | null {
  const bearer = req.headers.get('authorization');
  if (bearer?.startsWith('Bearer ')) return bearer.slice(7);
  return req.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? null;
}

export async function currentUser(req: Request): Promise<{ id: string; email: string }> {
  const token = tokenFrom(req);
  const [user] = token
    ? await query<{ id: string; email: string }>('select u.id, u.email from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()', [sha(token)])
    : [];
  if (!user) throw new HttpError(401, 'Sign in first.');
  return user;
}

const secure = (req: Request) => (req.headers.get('x-forwarded-proto') ?? new URL(req.url).protocol).startsWith('https');
const cookie = (req: Request, value: string, age: number) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure(req) ? '; Secure' : ''}`;

/** The phone app asks for the token itself. A browser only ever gets it in a cookie scripts can't read. */
async function startSession(req: Request, user: { id: string; email: string }): Promise<Response> {
  const token = randomBytes(32).toString('base64url');
  await query('delete from sessions where user_id = $1 and expires_at < now()', [user.id]);
  await query(`insert into sessions values ($1, $2, now() + interval '${DAYS} days')`, [sha(token), user.id]);
  return req.headers.get('x-client') === 'mobile'
    ? Response.json({ email: user.email, token })
    : Response.json({ email: user.email }, { headers: { 'set-cookie': cookie(req, token, DAYS * 86400) } });
}

/** The last address in the list is the one our own proxy added; earlier ones can be made up. */
const address = (req: Request) => req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || 'direct';

async function limit(key: string, max: number) {
  await query(`delete from attempts where at < now() - interval '1 hour'`);
  const [{ n }] = await query<{ n: number }>(`select count(*)::int n from attempts where key = $1 and at > now() - interval '15 minutes'`, [key]);
  if (n >= max) throw new HttpError(429, 'Too many tries. Wait 15 minutes and try again.');
  await query('insert into attempts (key) values ($1)', [key]);
}

function credentials(b: Record<string, unknown>) {
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  if (password.length > 200) throw new HttpError(400, 'Use at most 200 characters for the password.');
  return { email, password };
}

function strong(password: string) {
  if (password.length < 10) throw new HttpError(400, 'Use at least 10 characters for the password.');
}

/** Emails a reset link. The answer is the same whether or not the account exists. */
export async function forgot(req: Request, b: Record<string, unknown>): Promise<Response> {
  const { email } = credentials({ email: b.email, password: '' });
  const site = appUrl();
  await limit(`forgot-ip:${address(req)}`, 20);
  await limit(`forgot:${email}`, 3);
  const [user] = await query<{ id: string }>('select id from users where email = $1', [email]);
  if (user) {
    const token = randomBytes(32).toString('base64url');
    await query('delete from resets where user_id = $1 or expires_at < now()', [user.id]);
    await query(`insert into resets values ($1, $2, now() + interval '1 hour')`, [sha(token), user.id]);
    // Not waited for, so the time taken doesn't show that the account exists. After "#", so it stays out of server logs.
    void sendMail(email, 'Reset your Measurements password', `Open this link to choose a new password. It works once, for one hour.\n\n${site}/reset#${token}\n\nIf you didn't ask for this, you can ignore this email. Your password has not changed.\n`)
      .catch((e: Error) => console.error('reset email failed:', e.message));
  }
  return Response.json({ ok: true });
}

/** Sets the new password and signs out every device. */
export async function reset(req: Request, b: Record<string, unknown>): Promise<Response> {
  const token = typeof b.token === 'string' ? b.token.slice(0, 100) : '', password = typeof b.password === 'string' ? b.password : '';
  if (password.length > 200) throw new HttpError(400, 'Use at most 200 characters for the password.');
  strong(password);
  await limit(`reset:${address(req)}`, 20);
  const hash = await hashPassword(password);
  await transaction(async (c) => {
    const { rows: [r] } = await c.query<{ user_id: string }>('delete from resets where token_hash = $1 and expires_at > now() returning user_id', [sha(token)]);
    if (!r) throw new HttpError(400, 'This link has expired or was already used. Ask for a new one.');
    await c.query('update users set password = $2 where id = $1', [r.user_id, hash]);
    await c.query('delete from sessions where user_id = $1', [r.user_id]);
    await c.query('delete from resets where user_id = $1', [r.user_id]);
  });
  return Response.json({ ok: true });
}

export async function signUp(req: Request, b: Record<string, unknown>): Promise<Response> {
  const { email, password } = credentials(b);
  strong(password);
  await limit(`signup:${address(req)}`, 30);
  const [user] = await query<{ id: string; email: string }>('insert into users (email, password) values ($1, $2) on conflict do nothing returning id, email', [email, await hashPassword(password)]);
  if (!user) throw new HttpError(409, 'There is already an account with this email. Sign in instead.');
  return startSession(req, user);
}

async function checkPassword(req: Request, email: string, password: string) {
  await limit(`ip:${address(req)}`, 60);
  await limit(`login:${email}`, 10);
  const [user] = await query<{ id: string; email: string; password: string }>('select id, email, password from users where email = $1', [email]);
  // Do the same work for unknown emails, so the time taken gives nothing away.
  const ok = await matches(password, user?.password ?? await (decoy ??= hashPassword('decoy')));
  if (!user || !ok) throw new HttpError(401, 'The email or password is wrong.');
  await query('delete from attempts where key = $1', [`login:${email}`]);
  return user;
}

export async function signIn(req: Request, b: Record<string, unknown>): Promise<Response> {
  const { email, password } = credentials(b);
  return startSession(req, await checkPassword(req, email, password));
}

export async function signOut(req: Request): Promise<Response> {
  const token = tokenFrom(req);
  if (token) await query('delete from sessions where token_hash = $1', [sha(token)]);
  return Response.json({ ok: true }, { headers: { 'set-cookie': cookie(req, '', 0) } });
}

/** Removes the account and, through the foreign keys, everything in it. */
export async function deleteAccount(req: Request, b: Record<string, unknown>): Promise<Response> {
  const me = await currentUser(req);
  const user = await checkPassword(req, me.email, typeof b.password === 'string' ? b.password.slice(0, 200) : '');
  await query('delete from users where id = $1', [user.id]);
  return Response.json({ ok: true }, { headers: { 'set-cookie': cookie(req, '', 0) } });
}
