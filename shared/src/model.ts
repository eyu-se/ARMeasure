import { alongWall, arcOf, crossesItself, dist, dist3, distToSegment, parseNumber, signedArea, stretch, type P2, type V3 } from './geometry.ts';
import { archStops, buildCeiling, heightOn, meshHeight, meshVolume, openingArea, slopeOf, topAt, triangulate, type Ceiling, type Mesh, type Profile } from './ceiling.ts';

// ---------- What is stored ----------

export type Unit = 'm' | 'cm' | 'ft';
/** 'model' is reserved for the later 3D models project type. */
export type Project = { name: string; type: 'measurements' | 'model'; unit: Unit; createdAt: string };

/** An arch is an open passage. Any opening can have a curved top: `height` is then its peak and `rise` the curved part. */
export type Opening = { id: string; kind: 'door' | 'window' | 'arch'; wall: number; offset: number; width: number; height: number; sill: number; rise?: number };
export const openingNames = { door: 'Door', window: 'Window', arch: 'Arch' } as const;
/** A recess going outwards from a wall. */
export type Niche = { id: string; wall: number; offset: number; width: number; height: number; sill: number; depth: number };
/** Free-standing, or against a wall. x and z are its centre; angle is in radians. */
export type Column = { id: string; x: number; z: number; w: number; d: number; angle: number };
/** x and z are its centre, w its length, d its width, and drop how far it hangs below the ceiling. */
export type Beam = Column & { drop: number };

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
  /** Missing in rooms saved before stage 2. */
  beams?: Beam[];
  /** Null or missing when the ceiling is flat at `height`. */
  ceiling?: Ceiling | null;
  check: { wall: number; tape: number; camera: number } | null;
  /** Walls whose length was typed in from a tape. */
  taped: number[];
  /** Ids of pictures. The pictures themselves are stored separately. */
  photos?: string[];
  /** Exactly what was tapped, never edited. */
  capture: { corners: P2[]; closing: P2 | null; gap: number; curves: P2[][]; device: string } | null;
};

export type Tool = 'distance' | 'height' | 'depth' | 'area' | 'curve';
export type Measurement = { projectId: string; name: string; tool: Tool; points: V3[]; values: Record<string, number>; createdAt: string; photos?: string[] };
export const MAX_PHOTOS = 10;

export type Docs = { project: Project; room: Room; measurement: Measurement };
export type Kind = keyof Docs;

// ---------- What is shown ----------

export type Wall = {
  index: number; a: P2; b: P2; bulge: number; length: number; radius: number | null; chord: number; sweep: number;
  points: P2[]; source: 'camera' | 'corrected' | 'tape' | 'drawn';
};
export type Shown = Omit<Room, 'check' | 'capture' | 'taped' | 'beams' | 'ceiling'> & {
  scale: number; walls: Wall[]; outwards: 1 | -1; beams: Beam[]; ceiling: Ceiling | null;
  /** The worked-out ceiling, or null when it is flat. */
  roof: { profiles: Profile[]; mesh: Mesh } | null;
};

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
  const ceiling = r.ceiling ? { heights: r.ceiling.heights.map((h) => h * k), spots: r.ceiling.spots.map((o) => s(o, ['x', 'z', 'h'])) } : null;
  return {
    projectId: r.projectId, name: r.name, createdAt: r.createdAt, corners, bulges: r.bulges, height: r.height * k,
    openings: r.openings.map((o) => ({ ...s(o, ['offset', 'width', 'height', 'sill']), ...(o.rise ? { rise: o.rise * k } : {}) })),
    niches: r.niches.map((o) => s(o, ['offset', 'width', 'height', 'sill', 'depth'])),
    columns: r.columns.map((o) => s(o, ['x', 'z', 'w', 'd'])),
    beams: (r.beams ?? []).map((o) => s(o, ['x', 'z', 'w', 'd', 'drop'])),
    ceiling, roof: ceiling && buildCeiling(walls, ceiling),
    scale: k, walls, outwards: signedArea(corners, r.bulges) >= 0 ? 1 : -1,
  };
}

/** Unit vectors along a wall and out of the room. On a curved wall they depend on the place. */
export function wallAxes(v: Shown, i: number, along?: number): { u: P2; out: P2 } {
  const w = v.walls[i], u = alongWall(w.a, w.b, w.bulge, along ?? w.length / 2).dir;
  return { u, out: [u[1] * v.outwards, -u[0] * v.outwards] };
}

export const onWall = (v: Shown, i: number, along: number, out = 0): P2 => {
  const w = v.walls[i];
  return alongWall(w.a, w.b, w.bulge, along, out * v.outwards).p;
};
/** Points from one place on a wall to another, `out` metres behind its face. */
export const alongFace = (v: Shown, i: number, from: number, to: number, out = 0): P2[] => {
  const w = v.walls[i];
  return stretch(w.a, w.b, w.bulge, from, to, out * v.outwards);
};
/** Floor space of a niche and the length of its back wall. On a curved wall the back is longer or shorter than the front. */
export function nicheSize(v: Shown, n: Niche): { area: number; back: number } {
  const w = v.walls[n.wall], grow = w?.radius ? (Math.sign(w.bulge) * v.outwards * n.depth) / w.radius : 0;
  return { area: n.width * n.depth * (1 + grow / 2), back: n.width * (1 + grow) };
}

export function columnCorners(c: Column): P2[] {
  const cos = Math.cos(c.angle), sin = Math.sin(c.angle);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as P2[]).map(([i, j]) => {
    const x = (i * c.w) / 2, z = (j * c.d) / 2;
    return [c.x + x * cos - z * sin, c.z + x * sin + z * cos];
  });
}

/** Ceiling height along a wall, as [distance, height] points. */
export const profileOf = (v: Shown, i: number): Profile => v.roof?.profiles[i] ?? [[0, v.height], [v.walls[i].length, v.height]];
/** Ceiling height above a place in the room, ignoring beams. */
export const heightAt = (v: Shown, p: P2): number => (v.roof ? meshHeight(v.roof.mesh, p) ?? v.height : v.height);
export function heightRange(v: Shown): [number, number] {
  const all = v.roof ? v.roof.mesh.points.map((p) => p[1]) : [v.height];
  return [Math.min(...all), Math.max(...all)];
}
export const ceilingSlope = (v: Shown): number | null => (v.roof ? slopeOf(v.roof.mesh) : null);

/** The floor outline, going round niches that reach the floor. */
export function outline(v: Shown): P2[] {
  const out: P2[] = [];
  for (const w of v.walls) {
    let at = 0;
    const face = (to: number) => { out.push(...(w.bulge ? alongFace(v, w.index, at, to) : [onWall(v, w.index, at)]).slice(0, w.bulge ? -1 : 1)); };
    for (const c of v.niches.filter((x) => x.wall === w.index && x.sill < 0.01).sort((p, q) => p.offset - q.offset)) {
      const e = c.offset + c.width;
      if (c.offset > at + 1e-6 || !w.bulge) face(c.offset);
      out.push(onWall(v, w.index, c.offset), ...alongFace(v, w.index, c.offset, e, c.depth));
      at = e;
    }
    if (at < w.length - 1e-6) face(w.length);
  }
  return out;
}

export type Totals = { floor: number; perimeter: number; low: number; high: number; wallsNet: number; volume: number };

export function totals(v: Shown): Totals {
  const room = Math.abs(signedArea(v.corners, v.bulges)), [low, high] = heightRange(v);
  let floor = room, volume = v.roof ? meshVolume(v.roof.mesh) : room * v.height;
  let perimeter = 0, wallsNet = 0;
  for (const w of v.walls) {
    perimeter += w.length;
    profileOf(v, w.index).forEach(([x, h], i, all) => { if (i) wallsNet += ((x - all[i - 1][0]) * (h + all[i - 1][1])) / 2; });
  }
  for (const c of v.columns) { floor -= c.w * c.d; volume -= c.w * c.d * heightAt(v, [c.x, c.z]); }
  for (const b of v.beams) volume -= b.w * b.d * b.drop;
  for (const n of v.niches) {
    const { area, back } = nicheSize(v, n), round = 2 * n.depth + back - n.width;
    if (n.sill < 0.01) { floor += area; perimeter += round; }
    wallsNet += round * n.height;
    volume += area * n.height;
  }
  for (const o of v.openings) wallsNet -= openingArea(o);
  return { floor, perimeter, low, high, wallsNet, volume };
}

/** Things the user should fix. Nothing here blocks saving. */
export function problems(v: Shown): string[] {
  const out: string[] = [];
  const eps = 0.005;
  if (crossesItself(v.corners)) out.push('Two walls cross each other. Check the order of the corners.');
  const items = [...v.openings.map((o) => ({ ...o, label: o.kind })), ...v.niches.map((o) => ({ ...o, label: 'niche' }))];
  for (const o of items) {
    const w = v.walls[o.wall];
    if (!w) continue;
    if ('depth' in o && w.radius && Math.sign(w.bulge) !== v.outwards && o.depth > w.radius * 0.95) out.push('A niche is too deep for the curve of its wall.');
    if (o.offset < -eps || o.offset + o.width > w.length + eps) out.push(`A ${o.label} runs past the end of wall ${wallName(o.wall, v.walls.length)}.`);
    if (archStops(o).some((x) => topAt(o, x) > heightOn(profileOf(v, o.wall), x) + eps)) out.push(`A ${o.label} on wall ${wallName(o.wall, v.walls.length)} is taller than the wall there.`);
  }
  for (const b of v.beams) if (b.drop > heightAt(v, [b.x, b.z]) - 1) out.push('A beam hangs lower than 1 m above the floor. Check its depth.');
  if (v.roof && v.ceiling!.spots.some((p) => meshHeight(v.roof!.mesh, [p.x, p.z]) === null && !v.walls.some((w) => w.points.slice(1).some((q, i) => distToSegment([p.x, p.z], w.points[i], q) < 0.08)))) out.push('A ceiling height is outside the room.');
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
/** "2.80 m", or "2.40 to 3.10 m" for a ceiling that isn't flat. */
export const heightText = (t: { low: number; high: number }, u: Unit) =>
  (t.high - t.low < 0.005 ? lengthText(t.high, u) : `${formatLength(t.low, u)} to ${lengthText(t.high, u)}`);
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
  if (d.photos !== undefined && !list(d.photos, MAX_PHOTOS, (p) => str(p, 64) && /^[\w-]{8,64}$/.test(p))) return 'photos';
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
  if (!list(d.openings, 200, (o) => box(o) && Object.hasOwn(openingNames, o.kind) && (o.rise === undefined || num(o.rise, 0, o.height)))) return 'openings';
  if (!list(d.niches, 200, (o) => box(o) && num(o.depth, 0.01, 50))) return 'niches';
  const post = (o: any) => str(o.id, 64) && num(o.x, -1000, 1000) && num(o.z, -1000, 1000) && num(o.w, 0.01, 100) && num(o.d, 0.01, 50) && num(o.angle, -10, 10);
  if (!list(d.columns, 200, post)) return 'columns';
  if (d.beams !== undefined && !list(d.beams, 200, (o) => post(o) && num(o.drop, 0.01, 50))) return 'beams';
  if (d.ceiling !== undefined && d.ceiling !== null && !(obj(d.ceiling) && list(d.ceiling.heights, n, (h) => num(h, 0.3, 50)) && d.ceiling.heights.length === n
    && list(d.ceiling.spots, 200, (o) => str(o.id, 64) && num(o.x, -1000, 1000) && num(o.z, -1000, 1000) && num(o.h, 0.3, 50)))) return 'ceiling';
  if (d.check !== null && !(obj(d.check) && wall(d.check.wall, n) && num(d.check.tape, 0.01, 500) && num(d.check.camera, 0.01, 500))) return 'check';
  if (!list(d.taped, n, (w) => wall(w, n))) return 'taped';
  const c = d.capture;
  if (c !== null && !(obj(c) && list(c.corners, 200, (p) => pt(p, 2)) && (c.closing === null || pt(c.closing, 2)) && num(c.gap, 0, 100)
    && list(c.curves, 200, (q) => list(q, 100, (p) => pt(p, 2))) && str(c.device, 100, 0))) return 'capture';
  return null;
}

// ---------- Simple 3D ----------

export type Triangle = [V3, V3, V3];
export type Part = { name: 'Walls' | 'Floor' | 'Ceiling' | 'Columns' | 'Beams'; triangles: Triangle[]; /** Outlines worth drawing. */ edges: [V3, V3][] };

/** The whole room as flat pieces, in metres with y up. */
export function solids(v: Shown): Part[] {
  const part = (name: Part['name']): Part => ({ name, triangles: [], edges: [] });
  const walls = part('Walls'), floor = part('Floor'), ceiling = part('Ceiling'), columns = part('Columns'), beams = part('Beams');
  const quad = (to: Part, a: V3, b: V3, c: V3, d: V3) => {
    for (const t of [[a, b, c], [a, c, d]] as Triangle[]) if (dist3(t[0], t[1]) > 1e-5 && dist3(t[1], t[2]) > 1e-5 && dist3(t[2], t[0]) > 1e-5) to.triangles.push(t);
  };
  const flat = (p: P2, y: number): V3 => [p[0], y, p[1]];

  for (const w of v.walls) {
    const profile = profileOf(v, w.index), ceil = (x: number) => heightOn(profile, x);
    const holes = [...v.openings, ...v.niches].filter((o) => o.wall === w.index);
    // Cut the wall into upright strips, so that every edge inside a strip is straight.
    let run = 0;
    const bends = w.points.map((p, i) => { run += i ? dist(w.points[i - 1], p) : 0; return run; });
    const place = (x: number): P2 => {
      if (!w.bulge) return onWall(v, w.index, x);
      const i = Math.max(1, bends.findIndex((q) => q >= x - 1e-9)), t = (x - bends[i - 1]) / (bends[i] - bends[i - 1] || 1);
      return [w.points[i - 1][0] + (w.points[i][0] - w.points[i - 1][0]) * t, w.points[i - 1][1] + (w.points[i][1] - w.points[i - 1][1]) * t];
    };
    const cuts = [...bends, ...profile.map((p) => p[0]), ...holes.flatMap(archStops)].filter((x) => x >= 0 && x <= run).sort((a, b) => a - b).filter((x, i, all) => i === 0 || x - all[i - 1] > 1e-6);
    for (let i = 1; i < cuts.length; i++) {
      const p = cuts[i - 1], q = cuts[i], mid = (p + q) / 2, P = place(p), Q = place(q);
      let y0 = 0, y1 = 0;
      for (const h of holes.filter((x) => x.offset < mid && x.offset + x.width > mid).sort((a, b) => a.sill - b.sill)) {
        if (h.sill > Math.max(y0, y1) + 1e-6) quad(walls, flat(P, y0), flat(Q, y1), flat(Q, h.sill), flat(P, h.sill));
        y0 = Math.max(y0, topAt(h, p)); y1 = Math.max(y1, topAt(h, q));
      }
      if (ceil(p) > y0 + 1e-6 || ceil(q) > y1 + 1e-6) quad(walls, flat(P, y0), flat(Q, y1), flat(Q, Math.max(y1, ceil(q))), flat(P, Math.max(y0, ceil(p))));
      walls.edges.push([flat(P, 0), flat(Q, 0)], [flat(P, ceil(p)), flat(Q, ceil(q))]);
    }
    walls.edges.push([flat(w.a, 0), flat(w.a, ceil(0))]);
    for (const h of holes) {
      const top = archStops(h).map((x) => flat(place(x), topAt(h, x)));
      const ring = [flat(place(h.offset), h.sill), ...top, flat(place(h.offset + h.width), h.sill)];
      ring.forEach((p, i) => walls.edges.push([p, ring[(i + 1) % ring.length]]));
    }
  }
  for (const n of v.niches) {
    if (!v.walls[n.wall]) continue;
    const e = n.offset + n.width, y0 = n.sill, y1 = n.sill + n.height;
    const front = alongFace(v, n.wall, n.offset, e), rear = alongFace(v, n.wall, n.offset, e, n.depth), sides: [P2, P2][] = [[front[0], rear[0]], [rear[rear.length - 1], front[front.length - 1]]];
    rear.slice(1).forEach((q, i) => sides.push([rear[i], q]));
    for (const [p, q] of sides) { quad(walls, flat(p, y0), flat(q, y0), flat(q, y1), flat(p, y1)); walls.edges.push([flat(p, y0), flat(q, y0)], [flat(p, y1), flat(q, y1)], [flat(q, y0), flat(q, y1)]); }
    rear.slice(1).forEach((q, i) => {
      quad(ceiling, flat(front[i], y1), flat(rear[i], y1), flat(q, y1), flat(front[i + 1], y1));
      quad(floor, flat(front[i], y0), flat(rear[i], y0), flat(q, y0), flat(front[i + 1], y0));
    });
  }
  const base = v.walls.flatMap((w) => w.points.slice(0, -1)).map((p) => flat(p, 0)), pick = (pts: V3[]) => (t: [number, number, number]): Triangle => [pts[t[0]], pts[t[1]], pts[t[2]]];
  const cut = triangulate(base);
  floor.triangles.push(...cut.map(pick(base)));
  ceiling.triangles.push(...(v.roof ? v.roof.mesh.triangles.map(pick(v.roof.mesh.points)) : cut.map(pick(base.map((p): V3 => [p[0], v.height, p[2]])))));

  const block = (to: Part, c: Column, low: (p: P2) => number, high: (p: P2) => number, under: boolean) => {
    const p = columnCorners(c), lo = p.map((q) => flat(q, low(q))), hi = p.map((q) => flat(q, high(q)));
    p.forEach((_, i) => { const j = (i + 1) % 4; quad(to, lo[i], lo[j], hi[j], hi[i]); to.edges.push([lo[i], lo[j]], [hi[i], hi[j]], [lo[i], hi[i]]); });
    if (under) quad(to, lo[0], lo[1], lo[2], lo[3]);
  };
  for (const c of v.columns) block(columns, c, () => 0, (q) => heightAt(v, q), false);
  for (const b of v.beams) block(beams, b, (q) => heightAt(v, q) - b.drop, (q) => heightAt(v, q), true);
  return [walls, floor, ceiling, columns, beams].filter((x) => x.triangles.length);
}
