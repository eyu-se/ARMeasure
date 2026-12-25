'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api } from '../../lib/client.ts';

export default function Forgot() {
  const [sent, setSent] = useState(false), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const email = new FormData(e.currentTarget).get('email');
    setBusy(true); setError(null);
    try { await api('auth/forgot', 'POST', { email }); setSent(true); } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <main className="page" style={{ maxWidth: 440 }}>
      <h1>Reset your password</h1>
      {sent ? <p role="status">If there is an account with that email, a link is on its way. It works for one hour. Check your spam folder too.</p> : (
        <form className="card" method="post" onSubmit={submit}>
          <label>Email<input name="email" type="email" autoComplete="email" required /></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>Send reset link</button>
        </form>
      )}
      <Link href="/login">Back to sign in</Link>
    </main>
  );
}
