'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api, clear, open } from '../../lib/client.ts';

export default function Confirm() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!location.hash) return;
    setToken(location.hash.slice(1));
    history.replaceState(null, '', '/confirm'); // don't leave the link in the browser history
  }, []);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get('password');
    setBusy(true); setError(null);
    try { await api('auth/confirm', 'POST', { token: token ?? '', password }); clear(); await open(); router.replace('/'); } catch (x) { setError((x as Error).message); setBusy(false); }
  };
  return (
    <main className="page" style={{ maxWidth: 440 }}>
      <h1>Confirm your account</h1>
      <p>Enter the password you chose when you signed up. After this you can also sign in on your phone.</p>
      <form className="card" method="post" onSubmit={submit}>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="error" role="alert">{error} <Link href="/login">Sign in</Link></p>}
        <button className="primary" disabled={busy}>Confirm account</button>
      </form>
    </main>
  );
}
