'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { api, clear, open, pick, syncNow, useStore } from '../lib/client.ts';

/** Loads the account's data and sends signed-out visitors to the sign-in page. */
export function Frame({ children }: { children: ReactNode }) {
  const s = useStore();
  const router = useRouter();
  useEffect(() => { if (s.status === 'loading') void open(); }, [s.status]);
  useEffect(() => { if (s.status === 'signed-out') router.replace('/login'); }, [s.status, router]);
  const unsaved = [...s.items.values()].some((i) => i.dirty && !i.theirs);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [unsaved]);
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') void syncNow(); };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, []);

  const signOut = async () => {
    await syncNow();
    if (unsaved && !confirm('Some changes are not saved yet. Sign out and lose them?')) return;
    await api('auth/logout', 'POST', {}).catch(() => {});
    clear();
  };
  if (s.status !== 'ready') return <div className="page"><p role="status">Loading…</p></div>;
  const conflicts = [...s.items.values()].filter((i) => i.theirs);
  return (
    <>
      <header className="bar">
        <Link className="home" href="/">Measurements</Link>
        <div className="row small">
          <span role="status" className="muted">{s.saving ? 'Saving…' : unsaved ? 'Not saved yet' : 'All changes saved'}</span>
          {s.admin && <Link href="/admin">AI settings</Link>}
          <Link href="/account">{s.email ?? 'Account'}</Link>
          <button className="quiet" onClick={signOut}>Sign out</button>
        </div>
      </header>
      {s.error && <div className="notice" role="alert" style={{ margin: 16 }}><span>{s.error}</span><span><button onClick={() => void syncNow()}>Try again</button></span></div>}
      {conflicts.map((i) => (
        <div className="notice" key={i.id} style={{ margin: 16 }}>
          <strong>“{(i.doc as { name?: string }).name ?? 'An item'}” was also changed on another device.</strong>
          <span>{i.theirs!.deleted ? 'It was deleted there.' : i.deleted ? 'You deleted it here.' : 'You are looking at this version. Choose which one to keep.'}</span>
          <span className="row">
            <button onClick={() => pick(i.id, 'mine')}>{i.deleted ? 'Delete it' : 'Keep this version'}</button>
            <button onClick={() => pick(i.id, 'theirs')}>{i.theirs!.deleted ? 'Delete it' : 'Use the other version'}</button>
          </span>
        </div>
      ))}
      {children}
    </>
  );
}
