'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, clear, open } from '../../lib/client.ts';

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ email: string; confirm?: boolean }>(`auth/${mode}`, 'POST', { email: f.get('email'), password: f.get('password') });
      if (r.confirm) { setSentTo(r.email); return; }
      clear();
      await open();
      router.replace('/');
    } catch (x) { setError((x as Error).message); setBusy(false); }
  };
  if (sentTo) return (
    <main className="page" style={{ maxWidth: 440 }}>
      <h1>Check your email</h1>
      <p role="status">We sent a link to {sentTo}. Open it and enter your password to finish. Check your spam folder too.</p>
      <button onClick={() => { setSentTo(null); setMode('login'); setBusy(false); }}>Back to sign in</button>
    </main>
  );
  return (
    <main className="page" style={{ maxWidth: 440 }}>
      <h1>{mode === 'login' ? 'Sign in' : 'Create an account'}</h1>
      <p>Measure rooms with the phone app, then view, edit and export the plans here.</p>
      <form className="card" method="post" onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" minLength={mode === 'signup' ? 10 : 1} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required /></label>
        {mode === 'signup' && <p className="small muted">At least 10 characters.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{mode === 'login' ? 'Sign in' : 'Create account'}</button>
      </form>
      {mode === 'login' && <Link href="/forgot">Forgot your password?</Link>}
      <button className="quiet" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(null); }}>
        {mode === 'login' ? 'Create a new account' : 'I already have an account'}
      </button>
    </main>
  );
}
