import type { P2, V3 } from './geometry.ts';
import { planDrawing, wallDrawing, type Drawing, type Layer, type Shape } from './drawing.ts';
import { onWall, solids, type Shown, type Unit } from './model.ts';

// ---------- DXF ----------
// Release 12 text format: the oldest one still in use, and the one every CAD program opens.
// One drawing unit is one millimetre, at real size.

const MM = 1000;
const layerColors: Record<Layer | 'WALL_VIEWS', number> = { WALLS: 7, OPENINGS: 4, FEATURES: 3, CEILING: 6, DIMENSIONS: 1, TEXT: 7, WALL_VIEWS: 8 };
const n6 = (x: number) => (Math.abs(x) < 5e-7 ? '0.0' : x.toFixed(6).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1').replace(/^(-?\d+)$/, '$1.0'));
/** Western symbols such as × keep their own byte. Other letters are written as codes, which AutoCAD turns back. */
const dxfText = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/%%/g, '% %')
  .replace(/[^\x20-\x7e\xa0-\xff]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);

type Vertex = { p: P2; bulge: number };

/** The walls as polylines with true arcs, broken where there are openings. */
export function wallRuns(v: Shown): { points: Vertex[]; closed: boolean }[] {
  const runs: Vertex[][] = [[]];
  const add = (p: P2, bulge = 0) => runs[runs.length - 1].push({ p, bulge });
  for (const w of v.walls) {
    // The bulge of part of an arc depends only on how long that part is.
    const bend = (from: number, to: number) => (w.radius ? Math.sign(w.bulge) * Math.tan((to - from) / w.radius / 4) : 0);
    const at = (x: number, out = 0) => onWall(v, w.index, x, out);
    const marks = [
      ...v.openings.filter((o) => o.wall === w.index && o.sill < 0.01 || o.wall === w.index && o.kind === 'window').map((o) => ({ from: o.offset, to: o.offset + o.width, depth: 0 })),
      ...v.niches.filter((o) => o.wall === w.index && o.sill < 0.01).map((o) => ({ from: o.offset, to: o.offset + o.width, depth: o.depth })),
    ].sort((a, b) => a.from - b.from);
    add(w.a, bend(0, marks[0]?.from ?? w.length));
    marks.forEach((m, i) => {
      const on = bend(m.to, marks[i + 1]?.from ?? w.length);
      add(at(m.from));
      if (m.depth) { add(at(m.from, m.depth), bend(m.from, m.to)); add(at(m.to, m.depth)); add(at(m.to), on); } else { runs.push([]); add(at(m.to), on); }
    });
  }
  if (runs.length === 1) return [{ points: runs[0], closed: true }];
  // The last run carries on into the first.
  const last = runs.pop()!;
  runs[0] = [...last, ...runs[0]];
  return runs.map((points) => ({ points, closed: false }));
}

export function roomDxf(v: Shown, unit: Unit): Uint8Array {
  const out: string[] = [];
  const put = (...pairs: (string | number)[]) => { for (let i = 0; i < pairs.length; i += 2) out.push(String(pairs[i]), typeof pairs[i + 1] === 'number' ? n6(pairs[i + 1] as number) : String(pairs[i + 1])); };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const seen = (x: number, y: number) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };

  const polyline = (pts: Vertex[], closed: boolean, layer: string, dash = false) => {
    if (pts.length === 2 && !closed && !pts[0].bulge) {
      put(0, 'LINE', 8, layer, ...(dash ? [6, 'DASHED'] : []), 10, pts[0].p[0], 20, pts[0].p[1], 30, 0, 11, pts[1].p[0], 21, pts[1].p[1], 31, 0);
      pts.forEach((q) => seen(...q.p));
      return;
    }
    put(0, 'POLYLINE', 8, layer, ...(dash ? [6, 'DASHED'] : []), 66, '1', 10, 0, 20, 0, 30, 0, 70, closed ? '1' : '0');
    for (const { p, bulge } of pts) { put(0, 'VERTEX', 8, layer, 10, p[0], 20, p[1], 30, 0); if (bulge) put(42, bulge); seen(...p); }
    put(0, 'SEQEND', 8, layer);
  };
  /** Page shapes run downwards; CAD drawings run upwards. */
  const shape = (q: Shape, dx: number, dy: number, layer: string) => {
    if (q.k === 'line') polyline(q.pts.map((p) => ({ p: [p[0] + dx, dy - p[1]], bulge: 0 })), !!q.closed, layer, q.dash);
    if (q.k === 'text') {
      const a = -q.angle, down = q.size * 0.35, x = q.x + dx + down * Math.sin(a), y = dy - q.y - down * Math.cos(a), align = { start: 0, middle: 1, end: 2 }[q.anchor];
      // Text height in CAD is the height of a capital letter, about 0.7 of the type size.
      put(0, 'TEXT', 8, layer, 10, x, 20, y, 30, 0, 40, q.size * 0.7, 1, dxfText(q.s), 50, (a * 180) / Math.PI);
      if (align) put(72, String(align), 11, x, 21, y, 31, 0);
      seen(x, y);
    }
  };

  const text = 180, style = { s: MM, text, unit };
  const plan = planDrawing(v, style);
  for (const r of wallRuns(v)) polyline(r.points.map(({ p, bulge }) => ({ p: [p[0] * MM, -p[1] * MM], bulge: -bulge })), r.closed, 'WALLS');
  for (const q of plan.shapes) if (q.layer !== 'WALLS' && !(q.k === 'line' && q.ink === 'paper')) shape(q, 0, 0, q.layer);

  // Wall views go below the plan, side by side in rows about as wide as it.
  const width = Math.max(plan.box.w, 12_000);
  let x = plan.box.x, y = -(plan.box.y + plan.box.h) - 1500, tall = 0;
  v.walls.forEach((w) => {
    const d: Drawing = wallDrawing(v, w.index, style);
    if (x > plan.box.x && x + d.box.w > plan.box.x + width) { x = plan.box.x; y -= tall + 1000; tall = 0; }
    for (const q of d.shapes) shape(q, x - d.box.x, y + d.box.y, q.layer === 'WALLS' ? 'WALL_VIEWS' : q.layer);
    x += d.box.w + 800;
    tall = Math.max(tall, d.box.h);
  });

  const body = out.splice(0);
  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$DWGCODEPAGE', 3, 'ANSI_1252', 9, '$INSBASE', 10, 0, 20, 0, 30, 0,
    9, '$EXTMIN', 10, x0, 20, y0, 30, 0, 9, '$EXTMAX', 10, x1, 20, y1, 30, 0, 9, '$LTSCALE', 40, 1, 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'TABLES');
  put(0, 'TABLE', 2, 'VPORT', 70, '1', 0, 'VPORT', 2, '*ACTIVE', 70, '0', 10, 0, 20, 0, 11, 1, 21, 1, 12, (x0 + x1) / 2, 22, (y0 + y1) / 2, 13, 0, 23, 0, 14, 10, 24, 10, 15, 10, 25, 10,
    16, 0, 26, 0, 36, 1, 17, 0, 27, 0, 37, 0, 40, Math.max(y1 - y0, (x1 - x0) / 1.6) * 1.1, 41, 1.6, 42, 50, 43, 0, 44, 0, 50, 0, 51, 0, 71, '0', 72, '100', 73, '1', 74, '3', 75, '0', 76, '0', 77, '0', 78, '0', 0, 'ENDTAB');
  put(0, 'TABLE', 2, 'LTYPE', 70, '2', 0, 'LTYPE', 2, 'CONTINUOUS', 70, '0', 3, 'Solid line', 72, '65', 73, '0', 40, 0,
    0, 'LTYPE', 2, 'DASHED', 70, '0', 3, 'Dashed __ __ __', 72, '65', 73, '2', 40, 150, 49, 100, 49, -50, 0, 'ENDTAB');
  const layers = Object.entries(layerColors);
  put(0, 'TABLE', 2, 'LAYER', 70, String(layers.length + 1), 0, 'LAYER', 2, '0', 70, '0', 62, '7', 6, 'CONTINUOUS');
  for (const [name, c] of layers) put(0, 'LAYER', 2, name, 70, '0', 62, String(c), 6, 'CONTINUOUS');
  put(0, 'ENDTAB', 0, 'TABLE', 2, 'STYLE', 70, '1', 0, 'STYLE', 2, 'STANDARD', 70, '0', 40, 0, 41, 1, 50, 0, 71, '0', 42, 100, 3, 'arial.ttf', 4, '', 0, 'ENDTAB', 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'BLOCKS', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const head = out.splice(0);
  put(0, 'ENDSEC', 0, 'EOF');
  return Uint8Array.from([...head, ...body, ...out, ''].join('\r\n'), (c) => c.charCodeAt(0));
}

// ---------- GLB ----------

const partColors: Record<string, [number, number, number]> = { Walls: [0.88, 0.88, 0.86], Floor: [0.58, 0.47, 0.35], Ceiling: [0.95, 0.95, 0.95], Columns: [0.7, 0.72, 0.74], Beams: [0.62, 0.5, 0.38] };

/** A plain 3D shell of the room: metres, y up, one named mesh for each kind of surface. */
export function roomGlb(v: Shown): Uint8Array {
  const parts = solids(v), chunks: Uint8Array[] = [];
  let offset = 0;
  const g = {
    asset: { version: '2.0', generator: 'Measurements' }, scene: 0,
    scenes: [{ name: v.name, nodes: parts.map((_, i) => i) }],
    nodes: parts.map((p, i) => ({ name: p.name, mesh: i })),
    meshes: [] as object[], materials: [] as object[], accessors: [] as object[], bufferViews: [] as object[], buffers: [{ byteLength: 0 }],
  };
  const store = (data: Float32Array, range: boolean) => {
    const bytes = new Uint8Array(data.buffer);
    g.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target: 34962 });
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    if (range) data.forEach((x, i) => { min[i % 3] = Math.min(min[i % 3], x); max[i % 3] = Math.max(max[i % 3], x); });
    g.accessors.push({ bufferView: g.bufferViews.length - 1, componentType: 5126, count: data.length / 3, type: 'VEC3', ...(range ? { min, max } : {}) });
    chunks.push(bytes);
    offset += bytes.length;
    return g.accessors.length - 1;
  };
  parts.forEach((p, i) => {
    const pos: number[] = [], nor: number[] = [];
    for (const t of p.triangles) {
      const [a, b, c] = t, u = b.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
      if (l < 1e-10) continue;
      // Floors should face up and ceilings down, whichever way round the triangle runs.
      const back = (p.name === 'Floor' && n[1] < 0) || (p.name === 'Ceiling' && n[1] > 0);
      for (const q of back ? [a, c, b] : [a, b, c]) { pos.push(...(q as V3)); nor.push(...n.map((x) => ((back ? -x : x) / l) || 0)); }
    }
    g.materials.push({ name: p.name, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...partColors[p.name], 1], metallicFactor: 0, roughnessFactor: 0.9 } });
    g.meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: store(new Float32Array(pos), true), NORMAL: store(new Float32Array(nor), false) }, material: i }] });
  });
  g.buffers[0].byteLength = offset;

  const encoded = new TextEncoder().encode(JSON.stringify(g)), json = new Uint8Array(Math.ceil(encoded.length / 4) * 4).fill(0x20);
  json.set(encoded);
  const file = new Uint8Array(12 + 8 + json.length + 8 + offset), view = new DataView(file.buffer);
  const u32 = (at: number, x: number) => view.setUint32(at, x, true);
  u32(0, 0x46546c67); u32(4, 2); u32(8, file.length);
  u32(12, json.length); u32(16, 0x4e4f534a); file.set(json, 20);
  let at = 20 + json.length;
  u32(at, offset); u32(at + 4, 0x004e4942); at += 8;
  for (const c of chunks) { file.set(c, at); at += c.length; }
  return file;
}
