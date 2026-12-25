'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { areaText, fieldText, measurementFields, rename, show, totals, type Unit } from '../../../../shared/src/model.ts';
import { Frame } from '../../../components/Frame.tsx';
import { Photos } from '../../../components/Photos.tsx';
import { change, create, get, listOf, remove, useStore } from '../../../lib/client.ts';

export default function Page() { return <Frame><ProjectView /></Frame>; }

function ProjectView() {
  const s = useStore();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const p = get(s, id, 'project');
  if (!p) return <main className="page"><h1>Project not found</h1><p>It may have been deleted. <Link href="/">See all projects</Link></p></main>;
  const { unit } = p.doc, rooms = listOf(s, 'room', id), singles = listOf(s, 'measurement', id);
  const addRoom = () => router.push(`/r/${create('room', {
    projectId: id, name: `Room ${rooms.length + 1}`, createdAt: new Date().toISOString(), corners: [[0, 0], [4, 0], [4, 3], [0, 3]], bulges: [0, 0, 0, 0],
    height: 2.8, openings: [], niches: [], columns: [], check: null, taped: [], capture: null,
  })}`);
  return (
    <main className="page">
      <p><Link href="/">All projects</Link></p>
      <h1>{p.doc.name}</h1>
      <div className="card pair">
        <label>Name<input key={p.doc.name} defaultValue={p.doc.name} maxLength={80} onBlur={(e) => { if (e.target.value.trim() !== p.doc.name) change(id, rename(p.doc, e.target.value)); }} /></label>
        <label>Units<select value={unit} onChange={(e) => change(id, { ...p.doc, unit: e.target.value as Unit })}><option value="m">Metres</option><option value="cm">Centimetres</option><option value="ft">Feet and inches</option></select></label>
      </div>
      <h2>Rooms</h2>
      {rooms.length === 0 && <p>No rooms yet. Map one with the phone app, or draw one here and type its lengths.</p>}
      <ul className="list">
        {rooms.map((r) => {
          const v = show(r.doc);
          return <li key={r.id}><Link className="item" href={`/r/${r.id}`}><strong>{v.name}</strong><span className="muted">{areaText(totals(v).floor, unit)}, {v.walls.length} walls</span></Link></li>;
        })}
      </ul>
      <span><button onClick={addRoom}>Draw a room by hand</button></span>
      {singles.length > 0 && <>
        <h2>Single measurements</h2>
        <ul className="list">
          {singles.map((m) => (
            <li key={m.id} className="card">
              <div className="row between">
              <span><strong>{m.doc.name}</strong><span className="muted">{measurementFields[m.doc.tool].filter((f) => m.doc.values[f.key] !== undefined).map((f) => `${f.label} ${fieldText(m.doc.values[f.key], f.kind, unit)}`).join(', ')}. Camera only.</span></span>
              <button className="quiet" aria-label={`Delete ${m.doc.name}`} onClick={() => { if (confirm(`Delete “${m.doc.name}”?`)) remove(m.id); }}>Delete</button>
              </div>
              <Photos ids={m.doc.photos} of={m.doc.name} onChange={(photos) => change(m.id, { ...m.doc, photos })} />
            </li>
          ))}
        </ul>
      </>}
      <span><button className="quiet" onClick={() => { if (confirm(`Delete “${p.doc.name}” with all its rooms and measurements?`)) { remove(id); router.replace('/'); } }}>Delete project</button></span>
    </main>
  );
}
