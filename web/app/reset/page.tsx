'use client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../lib/client.ts';

export default function Reset() {
  const [token, setToken] = useState<string | null>(null), [done, setDone] = useState(false), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!location.hash) return;
    setToken(location.hash.slice(1));
    history.replaceState(null, '', '/reset'); // don't leave the link in the browser history
  }, []);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get('password');
    setBusy(true); setError(null);
    try { await api('auth/reset', 'POST', { token: token ?? '', password }); setDone(true); } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <main className="page" style={{ maxWidth: 440 }}>
      <h1>Choose a new password</h1>
      {done ? <p role="status">Your password is changed, and every device is signed out. <Link href="/login">Sign in</Link></p> : (
        <form className="card" method="post" onSubmit={submit}>
          <label>New password<input name="password" type="password" minLength={10} autoComplete="new-password" required /></label>
          <p className="small muted">At least 10 characters.</p>
          {error && <p className="error" role="alert">{error} <Link href="/forgot">Get a new link</Link></p>}
          <button className="primary" disabled={busy}>Change password</button>
        </form>
      )}
    </main>
  );
}
