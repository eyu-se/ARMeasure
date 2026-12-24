'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { fitScale, planDrawing, wallDrawing } from '../../../../shared/src/drawing.ts';
import type { P2 } from '../../../../shared/src/geometry.ts';
import {
  areaText, formatLength, lengthText, moveCorner, parseLength, problems, rename, setCheck, setWallLength, show, totals, unscale, volumeText, wallName,
  type Column, type Niche, type Opening, type Room, type Unit,
} from '../../../../shared/src/model.ts';
import { Frame } from '../../../components/Frame.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { change, get, remove, useStore } from '../../../lib/client.ts';

const View3D = dynamic(() => import('../../../components/View3D.tsx'), { ssr: false, loading: () => <p>Loading 3D…</p> });
const TEXT = 13;

export default function Page() { return <Frame><RoomView /></Frame>; }

function RoomView() {
  const { id } = useParams<{ id: string }>();
  const s = useStore();
  const item = get(s, id, 'room');
  if (!item) return <main className="page"><h1>Room not found</h1><p>It may have been deleted. <Link href="/">See all projects</Link></p></main>;
  const project = get(s, item.doc.projectId, 'project');
  return <Editor key={id} id={id} room={item.doc} unit={project?.doc.unit ?? 'm'} project={project?.doc.name ?? ''} />;
}

/** A length box that only reports complete, valid values, when the user leaves it or presses Enter. */
function Length({ label, metres, unit, zero, onSave }: { label: string; metres: number; unit: Unit; zero?: boolean; onSave: (m: number) => void }) {
  const shown = formatLength(metres, unit);
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(shown); setBad(false); }, [shown]);
  const save = () => {
    if (text === shown) return setBad(false);
    const m = parseLength(text, unit, zero);
    setBad(m === null);
    if (m !== null) onSave(m);
  };
  return (
    <label>{label}{unit !== 'ft' && ` (${unit})`}
      <input value={text} aria-invalid={bad} inputMode={unit === 'ft' ? 'text' : 'decimal'} onChange={(e) => setText(e.target.value)} onBlur={save}
        onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
      {bad && <span className="error small">Enter a length, such as {unit === 'ft' ? `9' 6"` : unit === 'cm' ? '425' : '4.25'}.</span>}
    </label>
  );
}

function Editor({ id, room, unit, project }: { id: string; room: Room; unit: Unit; project: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<'plan' | 'walls' | '3d'>('plan');
  const [wall, setWall] = useState<number | null>(null);
  const [past, setPast] = useState<Room[]>([]);
  const [drag, setDrag] = useState<{ i: number; to: P2 } | null>(null);
  const [paper, setPaper] = useState<'A4' | 'A3'>('A4');
  const [note, setNote] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const v = useMemo(() => show(drag ? moveCorner(room, drag.i, drag.to) : room), [room, drag]);
  const still = useMemo(() => show(room), [room]);
  // The scale is worked out from the saved room, so the page doesn't jump around during a drag.
  const s = useMemo(() => fitScale(still, 880, 640, TEXT, (k) => planDrawing(still, { s: k, text: TEXT, unit })), [still, unit]);
  const frame = useMemo(() => planDrawing(still, { s, text: TEXT, unit }).box, [still, s, unit]);
  const plan = useMemo(() => ({ ...planDrawing(v, { s, text: TEXT, unit }), box: frame }), [v, s, unit, frame]);
  const t = totals(v), issues = problems(v), n = v.walls.length;
  const w = wall !== null ? v.walls[wall] : undefined;

  const save = (next: Room) => { if (next === room) return; setPast([...past.slice(-49), room]); change(id, next); };
  const undo = () => { const last = past[past.length - 1]; if (last) { change(id, last); setPast(past.slice(0, -1)); } };
  const patch = <K extends 'openings' | 'niches' | 'columns'>(key: K, item: string, to: Partial<Opening & Niche & Column>) =>
    save({ ...room, [key]: room[key].map((o) => (o.id === item ? { ...o, ...to } : o)) });
  const drop = (key: 'openings' | 'niches' | 'columns', item: string) => save({ ...room, [key]: (room[key] as { id: string }[]).filter((o) => o.id !== item) });

  const toRoom = (e: PointerEvent): P2 => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [p.x / s, p.y / s];
  };
  const endDrag = () => { if (drag) save(moveCorner(room, drag.i, drag.to)); setDrag(null); };

  const add = (kind: 'door' | 'window' | 'niche') => {
    if (!w || w.bulge) return;
    const u = (m: number) => unscale(room, m), size = { door: [0.9, Math.min(2.1, v.height), 0], window: [1.2, 1.2, 0.9], niche: [1, v.height, 0] }[kind];
    const width = Math.min(size[0], w.length * 0.8), base = { id: crypto.randomUUID(), wall: w.index, offset: u((w.length - width) / 2), width: u(width), height: u(size[1]), sill: u(size[2]) };
    save(kind === 'niche' ? { ...room, niches: [...room.niches, { ...base, depth: u(0.3) }] } : { ...room, openings: [...room.openings, { ...base, kind }] });
  };
  const addColumn = () => {
    const u = (m: number) => unscale(room, m), xs = v.corners.map((c) => c[0]), zs = v.corners.map((c) => c[1]);
    save({ ...room, columns: [...room.columns, { id: crypto.randomUUID(), x: u((Math.min(...xs) + Math.max(...xs)) / 2), z: u((Math.min(...zs) + Math.max(...zs)) / 2 + 0.6), w: u(0.3), d: u(0.3), angle: 0 }] });
  };

  const download = (data: Blob, ext: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data);
    a.download = `${room.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'room'}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  const exportAs = async (kind: 'pdf' | 'png') => {
    setNote('Preparing the file…');
    try {
      if (kind === 'pdf') {
        const load = async (f: string) => { const r = await fetch(`/fonts/${f}`); if (!r.ok) throw new Error('A font could not be loaded.'); return r.arrayBuffer(); };
        const [{ roomPdf }, normal, bold, ethiopic] = await Promise.all([import('../../../lib/pdf.ts'), load('noto-sans-latin-400-normal.woff'), load('noto-sans-latin-700-normal.woff'), load('noto-sans-ethiopic-ethiopic-400-normal.woff')]);
        download(new Blob([(await roomPdf(room, project, unit, paper, { normal, bold, ethiopic })) as BlobPart], { type: 'application/pdf' }), 'pdf');
      } else {
        const { renderToStaticMarkup } = await import('react-dom/server');
        const pad = 24, k = 3, d = planDrawing(still, { s, text: TEXT, unit }), W = d.box.w + 2 * pad, H = d.box.h + 2 * pad;
        const markup = renderToStaticMarkup(<Sheet drawing={d} label={room.name} pad={pad} />).replace('<svg ', `<svg width="${W * k}" height="${H * k}" `);
        const img = new Image();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
        await img.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(W * k), height: Math.round(H * k) }), c = canvas.getContext('2d')!;
        c.fillStyle = '#fff';
        c.fillRect(0, 0, canvas.width, canvas.height);
        c.drawImage(img, 0, 0);
        download(await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('The image could not be made.'))), 'image/png')), 'png');
      }
      setNote(null);
    } catch (e) { setNote(`The export failed. ${(e as Error).message}`); }
  };

  const box = (o: Opening | Niche, key: 'openings' | 'niches', name: string) => (
    <section key={o.id} className="card">
      <div className="row between"><strong>{name}</strong><button className="quiet" aria-label={`Remove ${name.toLowerCase()}`} onClick={() => drop(key, o.id)}>Remove</button></div>
      <div className="pair">
        <Length label={`From corner ${o.wall + 1}`} metres={o.offset} unit={unit} zero onSave={(m) => patch(key, o.id, { offset: unscale(room, m) })} />
        <Length label="Width" metres={o.width} unit={unit} onSave={(m) => patch(key, o.id, { width: unscale(room, m) })} />
        <Length label="Height" metres={o.height} unit={unit} onSave={(m) => patch(key, o.id, { height: unscale(room, m) })} />
        <Length label="Above floor" metres={o.sill} unit={unit} zero onSave={(m) => patch(key, o.id, { sill: unscale(room, m) })} />
        {'depth' in o && <Length label="Depth" metres={o.depth} unit={unit} onSave={(m) => patch(key, o.id, { depth: unscale(room, m) })} />}
      </div>
    </section>
  );

  return (
    <main className="editor">
      <div className="stage">
        <div className="row between">
          <div><p className="small"><Link href={`/p/${room.projectId}`}>{project || 'Project'}</Link></p><h1>{room.name}</h1></div>
          <div className="row">
            <button onClick={undo} disabled={!past.length}>Undo</button>
            {(['plan', 'walls', '3d'] as const).map((x) => <button key={x} aria-pressed={tab === x} onClick={() => setTab(x)}>{x === 'plan' ? 'Plan' : x === 'walls' ? 'Walls' : '3D'}</button>)}
          </div>
        </div>
        {tab === 'plan' && (
          <Sheet svgRef={svg} className="sheet" drawing={plan} label={`Plan of ${room.name}`} pad={14}>
            {v.walls.map((x) => (
              <path key={`w${x.index}`} className={`wallhit${wall === x.index ? ' on' : ''}`} d={`M${x.points.map((p) => `${p[0] * s} ${p[1] * s}`).join('L')}`} role="button" tabIndex={0}
                aria-label={`Wall ${wallName(x.index, n)}, ${lengthText(x.length, unit)}`} onClick={() => setWall(x.index)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setWall(x.index); } }} />
            ))}
            {v.corners.map((c, i) => (
              <circle key={`c${i}`} className="handle" cx={c[0] * s} cy={c[1] * s} r={8} role="button" tabIndex={0} aria-label={`Corner ${i + 1}. Drag it, or use the arrow keys to move it 1 cm.`}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag({ i, to: v.corners[i] }); }}
                onPointerMove={(e) => { if (drag?.i === i) setDrag({ i, to: toRoom(e) }); }} onPointerUp={endDrag} onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => {
                  const d = ({ ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] } as Record<string, P2>)[e.key];
                  if (d) { e.preventDefault(); save(moveCorner(room, i, [c[0] + d[0], c[1] + d[1]])); }
                }} />
            ))}
          </Sheet>
        )}
        {tab === 'walls' && (
          <div className="walls">
            {v.walls.map((x) => <div className="card" key={x.index}><Sheet drawing={wallDrawing(v, x.index, { s: Math.min(70, 300 / Math.max(x.length, v.height)), text: 11, unit })} label={`Wall ${wallName(x.index, n)}`} /></div>)}
          </div>
        )}
        {tab === '3d' && <View3D room={still} />}
      </div>

      <aside className="side">
        {issues.length > 0 && <div className="notice" role="status"><strong>Check these</strong>{issues.map((x) => <span key={x} className="small">{x}</span>)}</div>}
        <section>
          <h2>Totals</h2>
          <dl className="facts">
            <dt>Floor area</dt><dd>{areaText(t.floor, unit)}</dd><dt>Perimeter</dt><dd>{lengthText(t.perimeter, unit)}</dd>
            <dt>Walls, less openings</dt><dd>{areaText(t.wallsNet, unit)}</dd><dt>Volume</dt><dd>{volumeText(t.volume, unit)}</dd>
          </dl>
          <p className="small muted">{room.check ? `Corrected by the tape reading of wall ${wallName(room.check.wall, n)}.` : room.capture ? 'Camera readings only. Pick a wall and add a tape reading to correct the room.' : 'Drawn by hand.'}</p>
        </section>
        <section>
          <h2>{w ? `Wall ${wallName(w.index, n)}` : 'Walls'}</h2>
          {!w && <p className="small">Pick a wall on the plan to change its length or add a door, window or niche. Drag a corner to move it.</p>}
          <label>Wall<select value={wall ?? ''} onChange={(e) => setWall(e.target.value === '' ? null : Number(e.target.value))}>
            <option value="">Choose a wall</option>
            {v.walls.map((x) => <option key={x.index} value={x.index}>{wallName(x.index, n)}, {lengthText(x.length, unit)}{x.bulge ? ', curved' : ''}</option>)}
          </select></label>
          {w && <>
            <Length key={`tape${w.index}`} label="Tape check: correct the whole room to this length" metres={w.length} unit={unit} onSave={(m) => save(setCheck(room, w.index, m))} />
            {room.check && <button onClick={() => save(setCheck(room, null))}>Remove the tape check</button>}
            {w.bulge ? <p className="small">Curved, with a radius of {lengthText(w.radius!, unit)}. To change the curve, map it again on the phone.</p> : <>
              <Length key={`len${w.index}`} label="Change only this wall" metres={w.length} unit={unit} onSave={(m) => save(setWallLength(room, w.index, m))} />
              <div className="row"><button onClick={() => add('door')}>Add door</button><button onClick={() => add('window')}>Add window</button><button onClick={() => add('niche')}>Add niche</button></div>
              {v.openings.filter((o) => o.wall === w.index).map((o) => box(o, 'openings', o.kind === 'door' ? 'Door' : 'Window'))}
              {v.niches.filter((o) => o.wall === w.index).map((o) => box(o, 'niches', 'Niche'))}
            </>}
          </>}
        </section>
        <section>
          <h2>Room</h2>
          <label>Name<input key={room.name} defaultValue={room.name} maxLength={80} onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== room.name) save(rename(room, e.target.value)); }} /></label>
          <Length label="Ceiling height" metres={v.height} unit={unit} onSave={(m) => { if (m >= 0.5) save({ ...room, height: unscale(room, m) }); }} />
          {v.columns.map((c, i) => (
            <div className="card" key={c.id}>
              <div className="row between"><strong>Column {i + 1}</strong><button className="quiet" aria-label={`Remove column ${i + 1}`} onClick={() => drop('columns', c.id)}>Remove</button></div>
              <div className="pair">
                <Length label="Width" metres={c.w} unit={unit} onSave={(m) => patch('columns', c.id, { w: unscale(room, m) })} />
                <Length label="Depth" metres={c.d} unit={unit} onSave={(m) => patch('columns', c.id, { d: unscale(room, m) })} />
                <Length label="Across from corner 1" metres={Math.abs(c.x - v.corners[0][0])} unit={unit} zero onSave={(m) => patch('columns', c.id, { x: unscale(room, v.corners[0][0] + (c.x < v.corners[0][0] ? -m : m)) })} />
                <Length label="Down from corner 1" metres={Math.abs(c.z - v.corners[0][1])} unit={unit} zero onSave={(m) => patch('columns', c.id, { z: unscale(room, v.corners[0][1] + (c.z < v.corners[0][1] ? -m : m)) })} />
              </div>
            </div>
          ))}
          <button onClick={addColumn}>Add column</button>
        </section>
        <section>
          <h2>Export</h2>
          <label>PDF paper size<select value={paper} onChange={(e) => setPaper(e.target.value as 'A4' | 'A3')}><option>A4</option><option>A3</option></select></label>
          <div className="row"><button className="primary" onClick={() => void exportAs('pdf')}>Download PDF</button><button onClick={() => void exportAs('png')}>Download PNG</button></div>
          {note && <p role="status" className="small">{note}</p>}
        </section>
        <button className="quiet" onClick={() => { if (confirm(`Delete “${room.name}”?`)) { remove(id); router.replace(`/p/${room.projectId}`); } }}>Delete room</button>
      </aside>
    </main>
  );
}
