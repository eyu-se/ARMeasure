'use client';
import { useState, type FormEvent } from 'react';
import { Frame } from '../../components/Frame.tsx';
import { api, clear, useStore } from '../../lib/client.ts';

export default function Page() { return <Frame><Account /></Frame>; }

function Account() {
  const s = useStore();
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get('password');
    if (!confirm('Delete your account and every project in it? This cannot be undone.')) return;
    try { await api('account', 'DELETE', { password }); clear(); } catch (x) { setError((x as Error).message); }
  };
  return (
    <main className="page" style={{ maxWidth: 520 }}>
      <h1>Account</h1>
      <p>Signed in as {s.email}.</p>
      <form className="card" onSubmit={submit}>
        <h2>Delete account</h2>
        <p>This removes your account, projects, rooms and measurements from the server for good. Export anything you want to keep first.</p>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button>Delete my account</button>
      </form>
    </main>
  );
}
