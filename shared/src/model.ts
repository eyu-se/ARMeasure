import { arcOf, crossesItself, dist, parseNumber, signedArea, type P2, type V3 } from './geometry.ts';

// ---------- What is stored ----------

export type Unit = 'm' | 'cm' | 'ft';
/** 'model' is reserved for the later 3D models project type. */
export type Project = { name: string; type: 'measurements' | 'model'; unit: Unit; createdAt: string };

export type Opening = { id: string; kind: 'door' | 'window'; wall: number; offset: number; width: number; height: number; sill: number };
/** A recess going outwards from a wall. */
export type Niche = { id: string; wall: number; offset: number; width: number; height: number; sill: number; depth: number };
/** Free-standing, or against a wall. x and z are its centre; angle is in radians. */
export type Column = { id: string; x: number; z: number; w: number; d: number; angle: number };

/**
 * Lengths are kept as the camera read them. `check` holds the one tape reading, and every
 * length is multiplied by the resulting scale when shown, so removing the check undoes it.
 */
export type Room = {
  projectId: string;
  name: string;
  createdAt: string;
  corners: P2[];
  /** One per wall, 0 when straight. See geometry.ts. */
  bulges: number[];
  height: number;
  openings: Opening[];
  niches: Niche[];
  columns: Column[];
  check: { wall: number; tape: number; camera: number } | null;
  /** Walls whose length was typed in from a tape. */
  taped: number[];
  /** Exactly what was tapped, never edited. */
  capture: { corners: P2[]; closing: P2 | null; gap: number; curves: P2[][]; device: string } | null;
};

export type Tool = 'distance' | 'height' | 'depth' | 'area' | 'curve';
export type Measurement = { projectId: string; name: string; tool: Tool; points: V3[]; values: Record<string, number>; createdAt: string };

export type Docs = { project: Project; room: Room; measurement: Measurement };
export type Kind = keyof Docs;

// ---------- What is shown ----------

export type Wall = {
  index: number; a: P2; b: P2; bulge: number; length: number; radius: number | null; chord: number; sweep: number;
  points: P2[]; source: 'camera' | 'corrected' | 'tape' | 'drawn';
};
export type Shown = Omit<Room, 'check' | 'capture' | 'taped'> & { scale: number; walls: Wall[]; outwards: 1 | -1 };

export const scaleOf = (r: Room) => (r.check ? r.check.tape / r.check.camera : 1);

/** The room at its corrected size, with every wall worked out. */
export function show(r: Room): Shown {
  const k = scaleOf(r);
  const corners = r.corners.map(([x, z]): P2 => [x * k, z * k]);
  const n = corners.length;
  const walls = corners.map((a, i): Wall => {
    const b = corners[(i + 1) % n], bulge = r.bulges[i] ?? 0, arc = arcOf(a, b, bulge);
    const tape = r.taped.includes(i) || r.check?.wall === i;
    return {
      index: i, a, b, bulge, length: arc.length, radius: bulge ? arc.radius : null, chord: arc.chord, sweep: arc.sweep,
      points: arc.points, source: tape ? 'tape' : r.check ? 'corrected' : r.capture ? 'camera' : 'drawn',
    };
  });
  const s = <T extends object>(o: T, keys: (keyof T)[]) => ({ ...o, ...Object.fromEntries(keys.map((q) => [q, (o[q] as number) * k])) }) as T;
  return {
    projectId: r.projectId, name: r.name, createdAt: r.createdAt, corners, bulges: r.bulges, height: r.height * k,
    openings: r.openings.map((o) => s(o, ['offset', 'width', 'height', 'sill'])),
    niches: r.niches.map((o) => s(o, ['offset', 'width', 'height', 'sill', 'depth'])),
    columns: r.columns.map((o) => s(o, ['x', 'z', 'w', 'd'])),
    scale: k, walls, outwards: signedArea(corners, r.bulges) >= 0 ? 1 : -1,
  };
}

/** Unit vectors along a straight wall and out of the room. */
export function wallAxes(v: Shown, i: number): { u: P2; out: P2 } {
  const w = v.walls[i], l = w.chord || 1;
  const u: P2 = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l];
  return { u, out: [u[1] * v.outwards, -u[0] * v.outwards] };
}

export const onWall = (v: Shown, i: number, along: number, out = 0): P2 => {
  const { a } = v.walls[i], x = wallAxes(v, i);
  return [a[0] + x.u[0] * along + x.out[0] * out, a[1] + x.u[1] * along + x.out[1] * out];
};

export function columnCorners(c: Column): P2[] {
  const cos = Math.cos(c.angle), sin = Math.sin(c.angle);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as P2[]).map(([i, j]) => {
    const x = (i * c.w) / 2, z = (j * c.d) / 2;
    return [c.x + x * cos - z * sin, c.z + x * sin + z * cos];
  });
}

/** The floor outline, going round niches that reach the floor. */
export function outline(v: Shown): P2[] {
  const out: P2[] = [];
  for (const w of v.walls) {
    if (w.bulge) { out.push(...w.points.slice(0, -1)); continue; }
    out.push(w.a);
    for (const c of v.niches.filter((x) => x.wall === w.index && x.sill < 0.01).sort((p, q) => p.offset - q.offset)) {
      const e = c.offset + c.width;
      out.push(onWall(v, w.index, c.offset), onWall(v, w.index, c.offset, c.depth), onWall(v, w.index, e, c.depth), onWall(v, w.index, e));
    }
  }
  return out;
}

export type Totals = { floor: number; perimeter: number; height: number; wallsNet: number; volume: number };

export function totals(v: Shown): Totals {
  const room = Math.abs(signedArea(v.corners, v.bulges));
  const columns = v.columns.reduce((s, c) => s + c.w * c.d, 0);
  const round = v.walls.reduce((s, w) => s + w.length, 0);
  let floor = room - columns, perimeter = round, wallsNet = round * v.height, volume = (room - columns) * v.height;
  for (const n of v.niches) {
    if (n.sill < 0.01) { floor += n.width * n.depth; perimeter += 2 * n.depth; }
    wallsNet += 2 * n.depth * n.height;
    volume += n.width * n.depth * n.height;
  }
  for (const o of v.openings) wallsNet -= o.width * o.height;
  return { floor, perimeter, height: v.height, wallsNet, volume };
}

/** Things the user should fix. Nothing here blocks saving. */
export function problems(v: Shown): string[] {
  const out: string[] = [];
  const eps = 0.005;
  if (crossesItself(v.corners)) out.push('Two walls cross each other. Check the order of the corners.');
  const items = [...v.openings.map((o) => ({ ...o, label: o.kind })), ...v.niches.map((o) => ({ ...o, label: 'niche' }))];
  for (const o of items) {
    const w = v.walls[o.wall];
    if (!w || w.bulge) { out.push(`A ${o.label} is on a curved wall, which isn't supported yet.`); continue; }
    if (o.offset < -eps || o.offset + o.width > w.length + eps) out.push(`A ${o.label} runs past the end of wall ${wallName(o.wall, v.walls.length)}.`);
    if (o.sill + o.height > v.height + eps) out.push(`A ${o.label} on wall ${wallName(o.wall, v.walls.length)} is taller than the room.`);
  }
  items.forEach((p, i) => items.slice(i + 1).forEach((q) => {
    if (p.wall === q.wall && p.offset < q.offset + q.width - eps && q.offset < p.offset + p.width - eps
      && p.sill < q.sill + q.height - eps && q.sill < p.sill + p.height - eps) {
      out.push(`A ${p.label} and a ${q.label} overlap on wall ${wallName(p.wall, v.walls.length)}.`);
    }
  }));
  return out;
}

export const wallName = (i: number, n: number) => `${i + 1} to ${((i + 1) % n) + 1}`;

// ---------- Changes ----------

/** Use one taped wall to correct the whole room. Passing null undoes it. */
export function setCheck(r: Room, wall: number | null, tape = 0): Room {
  if (wall === null) return { ...r, check: null };
  const camera = show({ ...r, check: null }).walls[wall].length;
  return camera > 0 && tape > 0 ? { ...r, check: { wall, tape, camera } } : r;
}

/**
 * Give one straight wall an exact length. The corners after it slide along, up to the first wall
 * that runs in a similar direction, which takes up the difference. Square corners stay square.
 */
export function setWallLength(r: Room, wall: number, length: number): Room {
  const n = r.corners.length, k = scaleOf(r), a = r.corners[wall], b = r.corners[(wall + 1) % n], now = dist(a, b);
  if (r.bulges[wall] || now < 1e-6 || length <= 0) return r;
  const u: P2 = [(b[0] - a[0]) / now, (b[1] - a[1]) / now], by = length / k - now;
  const corners = r.corners.map((c): P2 => [...c]);
  for (let step = 1; step < n; step++) {
    const i = (wall + step) % n, c = r.corners[i], d = r.corners[(i + 1) % n], l = dist(c, d) || 1;
    corners[i] = [c[0] + u[0] * by, c[1] + u[1] * by];
    if (Math.abs(((d[0] - c[0]) * u[0] + (d[1] - c[1]) * u[1]) / l) > 0.7) break;
  }
  // The check wall must keep its taped length, so remember what the camera length now is.
  const next: Room = { ...r, corners, taped: [...new Set([...r.taped, wall])] };
  return keepCheck(next);
}

export function moveCorner(r: Room, i: number, to: P2): Room {
  const k = scaleOf(r), n = r.corners.length;
  const corners = r.corners.map((c, j): P2 => (j === i ? [to[0] / k, to[1] / k] : c));
  return keepCheck({ ...r, corners, taped: r.taped.filter((w) => w !== i && w !== (i + n - 1) % n) });
}

/** Editing the shape must not silently rescale the room, so the scale stays and the check follows the wall. */
function keepCheck(r: Room): Room {
  if (!r.check) return r;
  const camera = show({ ...r, check: null }).walls[r.check.wall].length;
  return { ...r, check: { wall: r.check.wall, camera, tape: camera * scaleOf(r) } };
}

export const rename = <T extends { name: string }>(d: T, name: string): T => ({ ...d, name: name.trim().slice(0, 80) || d.name });

/** Write a displayed value into the stored room. */
export const unscale = (r: Room, metres: number) => metres / scaleOf(r);

// ---------- Text ----------

export function formatLength(m: number, unit: Unit): string {
  if (unit === 'cm') return `${(m * 100).toFixed(1).replace(/\.0$/, '')}`;
  if (unit === 'm') return m.toFixed(2);
  const inches = Math.round((m / 0.0254) * 2) / 2;
  const ft = Math.floor(inches / 12), rest = inches - ft * 12;
  return `${ft}'${Math.floor(rest)}${rest % 1 ? '½' : ''}"`;
}
/** Reads a typed length in the project's unit and returns metres. Feet may be typed as 9.5, 9' 6 or 9'6.5". */
export function parseLength(text: string, unit: Unit, allowZero = false): number | null {
  let m: number | null;
  const feet = unit === 'ft' ? /^(\d+)\s*'\s*(?:(\d+(?:\.\d+)?)\s*(?:"|'')?)?$/.exec(text.trim().replace('½', '.5')) : null;
  if (feet) m = (Number(feet[1]) * 12 + Number(feet[2] ?? 0)) * 0.0254;
  else {
    const n = parseNumber(text);
    m = n === null ? null : unit === 'cm' ? n / 100 : unit === 'ft' ? n * 0.3048 : n;
  }
  return m !== null && (m > 0.001 || (allowZero && m === 0)) && m <= 100 ? m : null;
}
export const unitLabel = (u: Unit) => (u === 'ft' ? '' : ` ${u}`);
export const lengthText = (m: number, u: Unit) => formatLength(m, u) + unitLabel(u);
export const areaText = (a: number, u: Unit) => (u === 'ft' ? `${(a / 0.09290304).toFixed(1)} sq ft` : `${a.toFixed(2)} m²`);
export const volumeText = (a: number, u: Unit) => (u === 'ft' ? `${(a / 0.028316846592).toFixed(0)} cu ft` : `${a.toFixed(2)} m³`);

export const measurementFields: Record<Tool, { key: string; label: string; kind: 'length' | 'area' | 'angle' }[]> = {
  distance: [{ key: 'length', label: 'Distance', kind: 'length' }],
  height: [{ key: 'height', label: 'Height', kind: 'length' }],
  depth: [{ key: 'depth', label: 'Depth', kind: 'length' }],
  area: [{ key: 'area', label: 'Area', kind: 'area' }, { key: 'perimeter', label: 'Perimeter', kind: 'length' }],
  curve: [
    { key: 'length', label: 'Length along curve', kind: 'length' }, { key: 'radius', label: 'Radius', kind: 'length' },
    { key: 'sweep', label: 'Angle', kind: 'angle' }, { key: 'chord', label: 'Straight across', kind: 'length' },
  ],
};
export const fieldText = (v: number, kind: 'length' | 'area' | 'angle', u: Unit) =>
  kind === 'length' ? lengthText(v, u) : kind === 'area' ? areaText(v, u) : `${((v * 180) / Math.PI).toFixed(0)}°`;

// ---------- Checking documents from outside ----------

const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const str = (v: unknown, max: number, min = 1): v is string => typeof v === 'string' && v.length >= min && v.length <= max;
const pt = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => num(x, -1000, 1000));
const list = (v: unknown, max: number, ok: (x: any) => boolean) => Array.isArray(v) && v.length <= max && v.every((x) => x !== null && ok(x));
const obj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const wall = (v: unknown, n: number) => Number.isInteger(v) && num(v, 0, n - 1);

/** Returns what is wrong, or null when the document is safe to store. */
export function invalid(kind: string, d: unknown): string | null {
  if (!obj(d)) return 'not an object';
  if (!str(d.name, 80) || !str(d.createdAt, 40)) return 'name or date';
  if (kind === 'project') {
    return ['measurements', 'model'].includes(d.type) && ['m', 'cm', 'ft'].includes(d.unit) ? null : 'project fields';
  }
  if (!str(d.projectId, 64)) return 'projectId';
  if (kind === 'measurement') {
    if (!Object.hasOwn(measurementFields, d.tool)) return 'tool';
    if (!list(d.points, 100, (p) => pt(p, 3))) return 'points';
    return obj(d.values) && Object.keys(d.values).length <= 8 && Object.values(d.values).every((v) => num(v, 0, 1e5)) ? null : 'values';
  }
  if (kind !== 'room') return 'kind';
  if (!list(d.corners, 200, (p) => pt(p, 2)) || d.corners.length < 3) return 'corners';
  const n = d.corners.length;
  if (!list(d.bulges, n, (b) => num(b, -10, 10)) || d.bulges.length !== n) return 'bulges';
  if (!num(d.height, 0.5, 50)) return 'height';
  const box = (o: any) => str(o.id, 64) && wall(o.wall, n) && num(o.offset, -50, 500) && num(o.width, 0.01, 100) && num(o.height, 0.01, 50) && num(o.sill, 0, 50);
  if (!list(d.openings, 200, (o) => box(o) && ['door', 'window'].includes(o.kind))) return 'openings';
  if (!list(d.niches, 200, (o) => box(o) && num(o.depth, 0.01, 50))) return 'niches';
  if (!list(d.columns, 200, (o) => str(o.id, 64) && num(o.x, -1000, 1000) && num(o.z, -1000, 1000) && num(o.w, 0.01, 50) && num(o.d, 0.01, 50) && num(o.angle, -10, 10))) return 'columns';
  if (d.check !== null && !(obj(d.check) && wall(d.check.wall, n) && num(d.check.tape, 0.01, 500) && num(d.check.camera, 0.01, 500))) return 'check';
  if (!list(d.taped, n, (w) => wall(w, n))) return 'taped';
  const c = d.capture;
  if (c !== null && !(obj(c) && list(c.corners, 200, (p) => pt(p, 2)) && (c.closing === null || pt(c.closing, 2)) && num(c.gap, 0, 100)
    && list(c.curves, 200, (q) => list(q, 100, (p) => pt(p, 2))) && str(c.device, 100, 0))) return 'capture';
  return null;
}

// ---------- Simple 3D ----------

/** A flat rectangle: corner points in order, [x, y up, z]. */
export type Panel = [V3, V3, V3, V3];

export function panels(v: Shown): Panel[] {
  const out: Panel[] = [];
  const upright = (a: P2, b: P2, y0: number, y1: number) => { if (y1 - y0 > 1e-4 && dist(a, b) > 1e-4) out.push([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]]); };
  for (const w of v.walls) {
    if (w.bulge) { w.points.slice(1).forEach((p, i) => upright(w.points[i], p, 0, v.height)); continue; }
    const holes = [...v.openings, ...v.niches].filter((o) => o.wall === w.index);
    const cuts = [0, w.length, ...holes.flatMap((h) => [h.offset, h.offset + h.width])].filter((x) => x >= 0 && x <= w.length).sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const [p, q] = [cuts[i - 1], cuts[i]], mid = (p + q) / 2;
      let y = 0;
      for (const h of holes.filter((x) => x.offset < mid && x.offset + x.width > mid).sort((a, b) => a.sill - b.sill)) {
        upright(onWall(v, w.index, p), onWall(v, w.index, q), y, h.sill);
        y = Math.max(y, h.sill + h.height);
      }
      upright(onWall(v, w.index, p), onWall(v, w.index, q), y, v.height);
    }
  }
  for (const n of v.niches) {
    if (!v.walls[n.wall] || v.walls[n.wall].bulge) continue;
    const e = n.offset + n.width, y0 = n.sill, y1 = n.sill + n.height;
    const [a, b, c, d] = [onWall(v, n.wall, n.offset), onWall(v, n.wall, n.offset, n.depth), onWall(v, n.wall, e, n.depth), onWall(v, n.wall, e)];
    upright(a, b, y0, y1); upright(b, c, y0, y1); upright(c, d, y0, y1);
    for (const y of [y0, y1]) out.push([[a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], [d[0], y, d[1]]]);
  }
  for (const c of v.columns) {
    const p = columnCorners(c);
    p.forEach((q, i) => upright(q, p[(i + 1) % 4], 0, v.height));
  }
  return out;
}
