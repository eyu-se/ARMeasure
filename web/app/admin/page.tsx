'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Frame } from '../../components/Frame.tsx';
import { api, useStore } from '../../lib/client.ts';
import { methodNames, serviceOf, services, summary, type Admin, type Method, type Recording, type Result, type Run, type ServiceId } from '../../lib/aiServices.ts';

export default function Page() { return <Frame><Gate /></Frame>; }

function Gate() {
  const s = useStore();
  if (!s.admin) return <main className="page"><h1>AI settings</h1><p>Only administrators can open this page. The person who runs the server lists them in ADMIN_EMAILS.</p></main>;
  return <Settings />;
}

const cm = (m: number) => `${(m * 100).toFixed(1)} cm`;
const signed = (m: number | null | undefined) => (m === null || m === undefined ? '–' : `${m >= 0 ? '+' : '−'}${Math.abs(m * 100).toFixed(1)}`);
const when = (t: string) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const stateNames: Record<Run['state'], string> = { waiting: 'Waiting', running: 'Running', done: 'Done', failed: 'Failed' };

function Settings() {
  const [a, setA] = useState<Admin | null>(null), [error, setError] = useState<string | null>(null);
  const load = () => api<Admin>('admin/ai').then(setA, (e: Error) => setError(e.message));
  useEffect(() => { void load(); }, []);
  const busy = a?.recordings.some((r) => r.runs.some((x) => x.state === 'waiting' || x.state === 'running'));
  useEffect(() => { if (!busy) return; const t = setInterval(load, 8000); return () => clearInterval(t); }, [busy]);
  if (!a) return <main className="page"><h1>AI settings</h1><p role={error ? 'alert' : 'status'} className={error ? 'error' : undefined}>{error ?? 'Loading…'}</p></main>;
  return (
    <main className="page">
      <h1>AI settings</h1>
      <p>Choose where the AI for room mapping runs, then try it on recordings from the phone. This is a test: app users don’t see it yet.</p>
      <Choose a={a} onSaved={setA} />
      <WorkerKey a={a} reload={load} />
      <Recordings a={a} set={setA} reload={load} />
      <Totals a={a} />
    </main>
  );
}

function Choose({ a, onSaved }: { a: Admin; onSaved: (a: Admin) => void }) {
  const [id, setId] = useState<ServiceId>(a.service), [method, setMethod] = useState<Method>(a.method), [plan, setPlan] = useState(a.config.geminiPlan ?? 'free');
  const [agreed, setAgreed] = useState(a.agreed.includes(a.service)), [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null), [busy, setBusy] = useState(false);
  const s = serviceOf(id)!, asks = !!s.agree && !(id === 'gemini' && plan === 'paid'), hasKeys = s.fields.some((f) => f.secret && a.saved.includes(f.key));
  const pick = (next: ServiceId) => { const n = serviceOf(next)!; setId(next); setAgreed(a.agreed.includes(next)); setMessage(null); if (!n.methods.includes(method)) setMethod(n.methods[0]); };
  const run = async (work: () => Promise<string>) => {
    setBusy(true); setMessage(null);
    try { setMessage({ text: await work(), bad: false }); } catch (e) { setMessage({ text: (e as Error).message, bad: true }); }
    setBusy(false);
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form), values = Object.fromEntries(s.fields.map((f) => [f.key, data.get(f.key)]));
    const test = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'test';
    void run(async () => {
      const next = await api<Admin>('admin/ai', 'PUT', { service: id, method, values, agreed });
      form.querySelectorAll<HTMLInputElement>('input[type=password]').forEach((i) => { i.value = ''; });
      const text = test ? (await api<{ message: string }>('admin/ai/test', 'POST', {}).catch((x: Error) => { onSaved(next); throw x; })).message : 'Saved.';
      onSaved(next);
      return text;
    });
  };
  return (
    <form className="card" onSubmit={submit}>
      <h2>1. Where the AI runs</h2>
      <fieldset className="choices">
        <legend className="hidden">Service</legend>
        {services.map((x) => (
          <label key={x.id} className="choice">
            <input type="radio" name="service" value={x.id} checked={id === x.id} onChange={() => pick(x.id)} />
            <span><strong>{x.name}</strong><span className="small muted">{x.cost}</span>{a.service === x.id && <span className="small tag">In use</span>}</span>
          </label>
        ))}
      </fieldset>
      <h3>{s.name}</h3>
      <p>{s.summary}</p>
      {s.warning && !(id === 'gemini' && plan === 'paid') && <div className="notice"><p>{s.warning}</p></div>}
      <ol className="steps">{s.steps.map((x) => <li key={x}>{x}</li>)}</ol>
      {s.link && <p><a href={s.link.url} target="_blank" rel="noreferrer">{s.link.title}</a></p>}
      {s.fields.map((f) => (
        <label key={`${id}${f.key}`}>{f.label}
          {f.options
            ? <select name={f.key} defaultValue={a.config[f.key] ?? f.options[0][0]} onChange={f.key === 'geminiPlan' ? (e) => setPlan(e.target.value) : undefined}>{f.options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
            : <input name={f.key} type={f.secret ? 'password' : 'text'} autoComplete={f.secret ? 'new-password' : 'off'} spellCheck={false} disabled={f.secret && !a.canSave} defaultValue={f.secret ? undefined : a.config[f.key]} placeholder={f.secret && a.saved.includes(f.key) ? 'Saved. Type a new one to replace it.' : f.placeholder} />}
          <span className="hint">{f.help}</span>
        </label>
      ))}
      {s.fields.some((f) => f.secret) && !a.canSave && <p className="error">Keys can’t be saved yet. Set SETTINGS_KEY on the server to a random text of at least 32 characters.</p>}
      <label>Method
        <select name="method" value={method} onChange={(e) => setMethod(e.target.value as Method)}>{s.methods.map((m) => <option key={m} value={m}>{methodNames[m].name}</option>)}</select>
        <span className="hint">{methodNames[method].about}</span>
      </label>
      {asks && <label className="tick"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>{s.agree}</span></label>}
      <div className="row">
        <button className="primary" disabled={busy}>{a.service === id ? 'Save' : `Use ${s.name}`}</button>
        <button value="test" disabled={busy}>{busy ? 'Checking…' : 'Save and test'}</button>
        {hasKeys && <button type="button" className="quiet" disabled={busy} onClick={() => { if (confirm(`Remove the saved keys for ${s.name}?`)) void run(async () => { onSaved(await api<Admin>('admin/ai', 'DELETE', { service: id })); return 'Keys removed.'; }); }}>Remove saved keys</button>}
      </div>
      {message && <p role={message.bad ? 'alert' : 'status'} className={message.bad ? 'error' : undefined}>{message.text}</p>}
    </form>
  );
}

function WorkerKey({ a, reload }: { a: Admin; reload: () => void }) {
  const [key, setKey] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const address = a.appUrl ?? (typeof location === 'undefined' ? '' : location.origin), local = /\/\/(localhost|127\.|192\.168\.|10\.)/.test(address);
  const make = async () => {
    if (a.workerKey && !confirm('Create a new key? The old one stops working, so you will have to replace it everywhere.')) return;
    try { setKey((await api<{ key: string }>('admin/ai/key', 'POST', {})).key); setError(null); reload(); } catch (e) { setError((e as Error).message); }
  };
  return (
    <section className="card">
      <h2>2. Worker key</h2>
      <p>Colab, Kaggle, your PC, Modal, Runpod and Hugging Face use this key to fetch recordings from this server. Gemini and “This server” don’t need it.</p>
      <p><strong>SERVER_URL</strong><br /><code>{address}</code></p>
      {local && <p className="error">Outside services can’t reach this address. Put the server online first, or use the notebook with files from Google Drive.</p>}
      {key && <p><strong>WORKER_KEY</strong><br /><code>{key}</code><br /><span className="small muted">Copy it now. It is shown only once. Paste it only into the service’s own secrets.</span></p>}
      <div className="row"><button onClick={() => void make()}>{a.workerKey ? 'Create a new key' : 'Create a worker key'}</button>{!key && <span className="small muted">{a.workerKey ? 'A key exists.' : 'No key yet.'}</span>}</div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function Recordings({ a, set, reload }: { a: Admin; set: (a: Admin) => void; reload: () => void }) {
  const [progress, setProgress] = useState<string | null>(null), [error, setError] = useState<string | null>(null), file = useRef<HTMLInputElement>(null);
  const s = serviceOf(a.service)!;
  const act = async (work: () => Promise<Admin>) => { setError(null); try { set(await work()); } catch (e) { setError((e as Error).message); reload(); } };
  const upload = async (list: FileList | null) => {
    for (const f of list ?? []) {
      await act(async () => {
        const { id, part } = await api<{ id: string; part: number }>('admin/recordings', 'POST', { name: f.name.replace(/\.zip$/i, ''), size: f.size });
        const parts = Math.ceil(f.size / part);
        for (let n = 0; n < parts; n++) {
          setProgress(`${f.name}: ${Math.round((n / parts) * 100)}%`);
          for (let tries = 0; ; tries++) {
            const r = await fetch(`/api/admin/recordings/${id}/${n}`, { method: 'PUT', body: f.slice(n * part, (n + 1) * part) }).catch(() => null);
            if (r?.ok) break;
            if (tries === 3 || (r && r.status < 500)) throw new Error((await r?.json().catch(() => null))?.error ?? 'The upload stopped. Check the connection and try again.');
            await new Promise((ok) => setTimeout(ok, 2000 * (tries + 1)));
          }
        }
        return api<Admin>(`admin/recordings/${id}`, 'POST', { uploaded: true });
      });
    }
    setProgress(null);
    if (file.current) file.current.value = '';
  };
  return (
    <section className="card">
      <h2>3. Test recordings</h2>
      <p>In the phone app, open a room, choose <strong>Record and add tape readings</strong>, then <strong>Send file</strong>. Upload that file here. Recordings are deleted after 30 days.</p>
      <label>Recording files (.zip)<input ref={file} type="file" accept=".zip,application/zip" multiple disabled={progress !== null} onChange={(e) => void upload(e.target.files)} /></label>
      {progress && <p role="status">{progress}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {a.recordings.length === 0 && !progress && <p className="muted">No recordings yet.</p>}
      <ul className="list">{a.recordings.map((r) => <Item key={r.id} r={r} a={a} onRun={(method) => void act(() => api(`admin/recordings/${r.id}`, 'POST', { method }))} onDelete={() => { if (confirm(`Delete “${r.name}” and its results?`)) void act(() => api(`admin/recordings/${r.id}`, 'DELETE', {})); }} />)}</ul>
      {s.start === 'press' && a.recordings.some((r) => r.runs.some((x) => x.state === 'waiting' && x.service === s.id)) && <div className="notice"><p>Recordings are waiting. Open the {s.name} notebook and press Run.</p>{s.link && <p><a href={s.link.url} target="_blank" rel="noreferrer">{s.link.title}</a></p>}</div>}
    </section>
  );
}

function Item({ r, a, onRun, onDelete }: { r: Recording; a: Admin; onRun: (m: Method) => void; onDelete: () => void }) {
  const s = serviceOf(a.service)!, [method, setMethod] = useState<Method>(a.method);
  const m = s.methods.includes(method) ? method : s.methods[0];
  return (
    <li className="item">
      <div className="row between"><strong>{r.name}</strong><span className="small muted">{`${(r.size / 1e6).toFixed(0)} MB, ${when(r.created)}`}</span></div>
      {r.runs.map((x) => (
        <details key={x.id} open={x.state === 'done' && x === r.runs[0]}>
          <summary>{`${stateNames[x.state]}: ${methodNames[x.method]?.name ?? x.method}, ${serviceOf(x.service)?.name ?? x.service}`}</summary>
          {x.note && <p className={x.state === 'failed' ? 'error' : 'muted'}>{x.note}</p>}
          {x.result && !x.result.error && <Outcome r={x.result} />}
          {!x.note && !x.result && <p className="muted small">{`Since ${when(x.created)}`}</p>}
        </details>
      ))}
      <div className="row">
        <label className="inline">Method<select value={m} onChange={(e) => setMethod(e.target.value as Method)}>{s.methods.map((k) => <option key={k} value={k}>{methodNames[k].name}</option>)}</select></label>
        <button onClick={() => onRun(m)}>{`Run on ${s.name}`}</button>
        <button className="quiet" onClick={onDelete}>Delete</button>
      </div>
    </li>
  );
}

const sureNames = { good: 'Good', check: 'Check', guess: 'Guess' };

function Outcome({ r }: { r: Result }) {
  const walls = r.walls ?? [], n = r.tape?.length ?? walls.length;
  const rows = r.order ? r.order.map((w, i) => ({ name: `${i + 1} to ${((i + 1) % n) + 1}`, w: walls[w], i })) : walls.map((w, i) => ({ name: `${i + 1}`, w, i }));
  return (
    <div className="outcome">
      <Shape r={r} />
      <div className="scroll">
        <table>
          <thead><tr><th scope="col">Wall</th><th scope="col">Found</th>{r.errors && <><th scope="col">Tape</th><th scope="col">Method error, cm</th><th scope="col">Error by hand, cm</th></>}<th scope="col">Sure</th></tr></thead>
          <tbody>{rows.map((x) => (
            <tr key={x.name}><th scope="row">{x.name}</th><td>{`${x.w.length.toFixed(2)} m`}</td>
              {r.errors && <><td>{r.tape?.[x.i] ? `${r.tape[x.i]!.toFixed(3)} m` : '–'}</td><td>{x.i === r.errors.checked ? 'tape check' : signed(r.errors.corrected[x.i])}</td><td>{x.i === r.handErrors?.checked ? 'tape check' : signed(r.handErrors?.corrected[x.i])}</td></>}
              <td>{sureNames[x.w.sure] ?? x.w.sure}</td></tr>
          ))}</tbody>
        </table>
        {r.errors && <p className="small muted">Errors are what is left after correcting the room with one tape reading, on the longest wall.</p>}
        {r.note && <p className="error">{r.note}</p>}
        {!!r.height && <p className="small">{`Ceiling ${r.height.toFixed(2)} m${r.tapeHeight ? `, tape ${r.tapeHeight.toFixed(2)} m` : ''}`}</p>}
      </div>
    </div>
  );
}

function Shape({ r }: { r: Result }) {
  const c = r.corners ?? [];
  if (c.length < 3) return null;
  const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), size = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0), k = 160 / size;
  const at = (p: [number, number]) => [(p[0] - x0) * k + 10, (p[1] - y0) * k + 10];
  return (
    <svg viewBox="0 0 180 180" width="180" height="180" role="img" aria-label={`Room with ${c.length} walls`}>
      {c.map((p, i) => { const [x1, y1] = at(p), [x2, y2] = at(c[(i + 1) % c.length]), sure = r.walls?.[i]?.sure; return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={sure === 'good' ? '#16202b' : '#b93a0a'} strokeWidth="4" strokeLinecap="round" strokeDasharray={sure === 'guess' ? '2 8' : undefined} />; })}
    </svg>
  );
}

function Totals({ a }: { a: Admin }) {
  const by = (Object.keys(methodNames) as Method[]).map((m) => ({ m, t: summary(a.recordings.flatMap((r) => r.runs.filter((x) => x.method === m && (x.state === 'done' || x.result)).slice(0, 1).map((x) => x.result!))) })).filter((x) => x.t.recordings);
  if (!by.length) return null;
  const hand = by.find((x) => x.t.hand)?.t.hand;
  return (
    <section className="card">
      <h2>Results so far</h2>
      <p>After one tape reading. The goal is 90% of walls within 3 cm or 1%, and better than setting points by hand.</p>
      <div className="scroll"><table>
        <thead><tr><th scope="col">Method</th><th scope="col">Right number of walls</th><th scope="col">9 of 10 walls within</th><th scope="col">Worst</th><th scope="col">Within the goal</th></tr></thead>
        <tbody>
          {by.map(({ m, t }) => <tr key={m}><th scope="row">{methodNames[m].name}</th><td>{`${t.right} of ${t.recordings}`}</td><td>{t.ai ? cm(t.ai.nineOfTen) : '–'}</td><td>{t.ai ? cm(t.ai.worst) : '–'}</td><td>{t.ai ? `${Math.round(t.ai.target * 100)}% of ${t.ai.walls}` : '–'}</td></tr>)}
          {hand && <tr><th scope="row">Points set by hand</th><td>–</td><td>{cm(hand.nineOfTen)}</td><td>{cm(hand.worst)}</td><td>{`${Math.round(hand.target * 100)}% of ${hand.walls}`}</td></tr>}
        </tbody>
      </table></div>
    </section>
  );
}
