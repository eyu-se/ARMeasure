'use client';
import Link from 'next/link';
import type { FormEvent } from 'react';
import type { Unit } from '../../shared/src/model.ts';
import { Frame } from '../components/Frame.tsx';
import { create, listOf, useStore } from '../lib/client.ts';

export default function Page() { return <Frame><Projects /></Frame>; }

function Projects() {
  const s = useStore();
  const projects = listOf(s, 'project');
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), name = String(f.get('name')).trim();
    if (!name) return;
    create('project', { name: name.slice(0, 80), type: 'measurements', unit: f.get('unit') as Unit, createdAt: new Date().toISOString() });
    e.currentTarget.reset();
  };
  return (
    <main className="page">
      <h1>Projects</h1>
      {projects.length === 0 && <p>No projects yet. Create one here or in the phone app.</p>}
      <ul className="list">
        {projects.map((p) => {
          const n = listOf(s, 'room', p.id).length;
          return <li key={p.id}><Link className="item" href={`/p/${p.id}`}><strong>{p.doc.name}</strong><span className="muted">{n} {n === 1 ? 'room' : 'rooms'}</span></Link></li>;
        })}
      </ul>
      <form className="card" onSubmit={add}>
        <h2>New project</h2>
        <div className="pair">
          <label>Name<input name="name" maxLength={80} required /></label>
          <label>Units<select name="unit" defaultValue="m"><option value="m">Metres</option><option value="cm">Centimetres</option><option value="ft">Feet and inches</option></select></label>
        </div>
        <span><button className="primary">Create project</button></span>
      </form>
    </main>
  );
}
