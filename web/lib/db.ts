import pg from 'pg';

const schema = `
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password text not null,
  rev bigint not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists sessions (
  token_hash bytea primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_user on sessions (user_id);
create table if not exists items (
  user_id uuid not null references users on delete cascade,
  id text not null,
  kind text not null,
  doc jsonb not null,
  deleted boolean not null default false,
  rev bigint not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists items_rev on items (user_id, rev);
create table if not exists resets (
  token_hash bytea primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null
);
create table if not exists photos (
  user_id uuid not null references users on delete cascade,
  id text not null,
  jpeg bytea not null,
  -- When nothing pointed at it any more. Kept a week, in case that is undone.
  loose_since timestamptz default now(),
  primary key (user_id, id)
);
-- Accounts from before email confirmation existed count as confirmed.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = current_schema() and table_name = 'users' and column_name = 'confirmed') then
    alter table users add column confirmed boolean not null default true;
  end if;
end $$;
create table if not exists confirms (
  token_hash bytea primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null
);
-- AI room mapping. One row holds the settings; keys are encrypted.
create table if not exists ai_settings (
  one boolean primary key default true check (one),
  service text not null default 'colab',
  method text not null default 'da3',
  config jsonb not null default '{}',
  secrets jsonb not null default '{}',
  agreed jsonb not null default '{}',
  worker_hash bytea,
  workers jsonb not null default '{}'
);
create table if not exists ai_recordings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  name text not null,
  size bigint not null,
  ready boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists ai_parts (
  recording_id uuid not null references ai_recordings on delete cascade,
  n int not null,
  data bytea not null,
  primary key (recording_id, n)
);
create table if not exists ai_runs (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid not null references ai_recordings on delete cascade,
  service text not null,
  method text not null,
  state text not null default 'waiting',
  tries int not null default 0,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  note text,
  result jsonb
);
create index if not exists ai_runs_state on ai_runs (state, service);
create table if not exists attempts (key text not null, at timestamptz not null default now());
create index if not exists attempts_key on attempts (key, at);
`;

let pool: pg.Pool | undefined;
let ready: Promise<void> | undefined;

async function connect(): Promise<pg.Pool> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 5000 })
    // Without a listener, a dropped idle connection would stop the server.
    .on('error', (e) => console.error('database connection lost', e.message));
  ready ??= pool.query(`select pg_advisory_lock(7203); ${schema} select pg_advisory_unlock(7203);`).then(() => {}, (e) => { ready = undefined; throw e; });
  await ready;
  return pool;
}

export async function query<T extends pg.QueryResultRow>(sql: string, args: unknown[] = []): Promise<T[]> {
  return (await (await connect()).query<T>(sql, args)).rows;
}

export async function transaction<T>(work: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await (await connect()).connect();
  try {
    await c.query('begin');
    const out = await work(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
