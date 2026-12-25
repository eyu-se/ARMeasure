import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { query, transaction } from './db.ts';
import { HttpError } from './http.ts';
import { appUrl, mailReady, sendMail } from './mail.ts';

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
    // Opening the link also proves that the address is theirs.
    await c.query('update users set password = $2, confirmed = true where id = $1', [r.user_id, hash]);
    await c.query('delete from confirms where user_id = $1', [r.user_id]);
    await c.query('delete from sessions where user_id = $1', [r.user_id]);
    await c.query('delete from resets where user_id = $1', [r.user_id]);
  });
  return Response.json({ ok: true });
}

async function sendConfirmation(user: { id: string; email: string }) {
  await limit(`confirm:${user.email}`, 3);
  const token = randomBytes(32).toString('base64url');
  await query('delete from confirms where user_id = $1', [user.id]);
  await query(`insert into confirms values ($1, $2, now() + interval '3 days')`, [sha(token), user.id]);
  void sendMail(user.email, 'Confirm your Measurements account', `Open this link and enter your password to start using your account. It works for 3 days.\n\n${appUrl()}/confirm#${token}\n\nIf you didn't create an account, ignore this email.\n`)
    .catch((e: Error) => console.error('confirmation email failed:', e.message));
}

/**
 * Needs the password as well as the link. Otherwise someone could sign up with another person's
 * address, and that person's click would switch on an account whose password they don't know.
 */
export async function confirm(req: Request, b: Record<string, unknown>): Promise<Response> {
  const token = typeof b.token === 'string' ? b.token.slice(0, 100) : '', password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
  await limit(`confirm-ip:${address(req)}`, 20);
  const [user] = await query<{ id: string; email: string; password: string }>('select u.id, u.email, u.password from confirms c join users u on u.id = c.user_id where c.token_hash = $1 and c.expires_at > now()', [sha(token)]);
  if (!user) throw new HttpError(400, 'This link has expired or was already used. Sign in to get a new one.');
  await limit(`login:${user.email}`, 10);
  if (!(await matches(password, user.password))) throw new HttpError(401, 'The password is wrong.');
  // Only if the password is still the one just checked, in case someone signed up again meanwhile.
  const [ok] = await query('update users set confirmed = true where id = $1 and password = $2 returning id', [user.id, user.password]);
  if (!ok) throw new HttpError(400, 'This link has expired or was already used. Sign in to get a new one.');
  await query('delete from confirms where user_id = $1', [user.id]);
  return startSession(req, user);
}

export async function signUp(req: Request, b: Record<string, unknown>): Promise<Response> {
  const { email, password } = credentials(b);
  strong(password);
  await limit(`signup:${address(req)}`, 30);
  await query(`delete from users where not confirmed and created_at < now() - interval '7 days'`);
  const ask = mailReady();
  // An address nobody has confirmed can be signed up again, so a stranger can't block it.
  const [user] = await query<{ id: string; email: string }>(
    `insert into users (email, password, confirmed) values ($1, $2, $3)
     on conflict (email) do update set password = excluded.password, confirmed = excluded.confirmed, created_at = now() where not users.confirmed returning id, email`,
    [email, await hashPassword(password), !ask]);
  if (!user) throw new HttpError(409, 'There is already an account with this email. Sign in instead.');
  if (!ask) return startSession(req, user);
  await sendConfirmation(user);
  return Response.json({ email: user.email, confirm: true });
}

async function checkPassword(req: Request, email: string, password: string) {
  await limit(`ip:${address(req)}`, 60);
  await limit(`login:${email}`, 10);
  const [user] = await query<{ id: string; email: string; password: string; confirmed: boolean }>('select id, email, password, confirmed from users where email = $1', [email]);
  // Do the same work for unknown emails, so the time taken gives nothing away.
  const ok = await matches(password, user?.password ?? await (decoy ??= hashPassword('decoy')));
  if (!user || !ok) throw new HttpError(401, 'The email or password is wrong.');
  await query('delete from attempts where key = $1', [`login:${email}`]);
  return user;
}

export async function signIn(req: Request, b: Record<string, unknown>): Promise<Response> {
  const { email, password } = credentials(b);
  const user = await checkPassword(req, email, password);
  if (!user.confirmed && mailReady()) {
    await sendConfirmation(user);
    throw new HttpError(403, 'Confirm your email first. We just sent you a new link.');
  }
  return startSession(req, user);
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
