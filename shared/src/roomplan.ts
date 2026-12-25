import { arcOf, dist, distToSegment, lineCrossing, median, signedArea, type P2, type V3 } from './geometry.ts';
import type { Ceiling } from './ceiling.ts';
import type { Opening } from './model.ts';

// Turns what Apple's RoomPlan finds into one of our rooms, so a scan can be corrected like any other room.

/** `m` is the surface's 4 x 4 transform, column by column. `size` is its width and height. */
type Surface = { id: string; m: number[]; size: [number, number] };
export type Scan = {
  walls: (Surface & {
    /** Set for curved walls: radius in metres and angle in radians. */
    curve: { radius: number; sweep: number } | null;
    /** Outline in the wall's own coordinates, only for walls that aren't plain rectangles. */
    polygon: V3[];
  })[];
  holes: (Surface & { kind: 'door' | 'window' | 'opening'; parent: string | null })[];
};
export type Scanned = { corners: P2[]; bulges: number[]; height: number; ceiling: Ceiling | null; openings: Opening[]; notes: string[] };

const at = (m: number[], p: V3): V3 => [0, 1, 2].map((k) => m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k]) as V3;
type Line = { id: string; ends: [P2, P2]; tops: [number, number]; peaks: V3[]; low: number };
type Curve = { radius: number; sweep: number; p: P2; id: string };
/** `gap` is the curve or straight piece leading on to the next wall. */
type Link = { line: Line; from: 0 | 1 };

const JOIN = 0.5;
const head = (l: Link) => l.line.ends[l.from], tail = (l: Link) => l.line.ends[l.from ? 0 : 1];
const chordOf = (c: Curve) => 2 * c.radius * Math.sin(Math.min(c.sweep, Math.PI * 1.9) / 2);
const curveFor = (curves: Curve[], a: P2, b: P2) => {
  const gap = dist(a, b), mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return gap < 0.2 ? undefined : curves.find((c) => Math.abs(chordOf(c) - gap) < Math.max(0.3, gap * 0.3) && dist(c.p, mid) < c.radius + 0.5);
};

/** Follows walls end to end from a starting wall for as long as they connect. */
function follow(lines: Line[], curves: Curve[], first: Link): { chain: Link[]; closed: boolean } {
  const chain = [first], left = new Set(lines.filter((l) => l !== first.line));
  for (;;) {
    const end = tail(chain[chain.length - 1]);
    let next: Link | null = null, best = JOIN;
    for (const line of left) for (const from of [0, 1] as const) {
      const d = curveFor(curves, end, line.ends[from]) ? JOIN * 0.6 : dist(end, line.ends[from]);
      if (d < best) { best = d; next = { line, from }; }
    }
    const home = curveFor(curves, end, head(first)) ? JOIN * 0.6 : dist(end, head(first));
    if (chain.length > 2 && home <= best) return { chain, closed: true };
    if (!next) return { chain, closed: false };
    chain.push(next);
    left.delete(next.line);
  }
}

export function fromScan(scan: Scan, newId: () => string): Scanned | null {
  const notes: string[] = [], lines: Line[] = [], curves: Curve[] = [];
  for (const w of scan.walls) {
    const [W, H] = w.size, middle = at(w.m, [0, 0, 0]);
    if (w.curve && w.curve.sweep > 0.05) { curves.push({ ...w.curve, p: [middle[0], middle[2]], id: w.id }); continue; }
    const a = at(w.m, [-W / 2, 0, 0]), b = at(w.m, [W / 2, 0, 0]);
    if (W < 0.05) continue;
    const top = middle[1] + H / 2, tops: [number, number] = [top, top];
    let peaks: V3[] = [];
    if (w.polygon.length > 2) {
      const high = w.polygon.filter((p) => p[1] > -H / 2 + 0.3), near = (x: number) => high.filter((p) => Math.abs(p[0] - x) < 0.15).map((p) => at(w.m, p)[1]);
      [-W / 2, W / 2].forEach((x, i) => { const n = near(x); if (n.length) tops[i] = Math.max(...n); });
      peaks = high.filter((p) => Math.abs(p[0]) < W / 2 - 0.15).map((p) => at(w.m, p));
    }
    lines.push({ id: w.id, ends: [[a[0], a[2]], [b[0], b[2]]], tops, peaks, low: middle[1] - H / 2 });
  }
  if (lines.length < 2) return null;

  // Try every wall as the start, and keep the largest closed loop, or failing that the longest run.
  let best: { chain: Link[]; closed: boolean; score: number } | null = null;
  for (const line of lines) {
    const f = follow(lines, curves, { line, from: 0 }), length = f.chain.reduce((s, l) => s + dist(...l.line.ends), 0);
    const score = (f.closed ? 1e6 : 0) + (f.closed ? Math.abs(signedArea(f.chain.map(head))) : length);
    if (!best || score > best.score) best = { ...f, score };
  }
  const { chain, closed } = best!, used = new Set(chain.map((l) => l.line)), floor = median(chain.map((l) => l.line.low));
  if (used.size < lines.length) notes.push(`${lines.length - used.size} ${lines.length - used.size === 1 ? 'wall was' : 'walls were'} left out because they don't join the outline of this room.`);
  if (!closed) notes.push('The scan did not go all the way round, so the last side was filled in with a straight wall. Check it.');

  const corners: P2[] = [], bulges: number[] = [], heights: number[] = [], edge = new Map<string, number>();
  const n = chain.length, free = [...curves];
  let bent = false;
  const joint: { end: P2; start: P2; curve?: Curve }[] = chain.map((l, i) => {
    const m = chain[(i + 1) % n], end = tail(l), start = head(m), gap = dist(end, start), curve = curveFor(free, end, start);
    if (curve) { free.splice(free.indexOf(curve), 1); return { end, start, curve }; }
    if (gap > JOIN || (!closed && i === n - 1 && gap > 0.05)) return { end, start };
    const x = lineCrossing(head(l), end, start, tail(m)), p: P2 = x && dist(x, end) < 0.6 && dist(x, start) < 0.6 ? x : [(end[0] + start[0]) / 2, (end[1] + start[1]) / 2];
    return { end: p, start: p };
  });
  const top = (l: Link, end: boolean) => l.line.tops[(l.from === 1) === end ? 0 : 1] - floor;
  chain.forEach((l, i) => {
    const before = joint[(i + n - 1) % n], after = joint[i], prev = chain[(i + n - 1) % n];
    corners.push(before.start);
    heights.push(dist(before.end, before.start) < 1e-9 ? (top(l, false) + top(prev, true)) / 2 : top(l, false));
    edge.set(l.line.id, bulges.push(0) - 1);
    if (dist(after.end, after.start) < 1e-9) return;
    corners.push(after.end);
    heights.push(top(l, true));
    const c = after.curve;
    if (!c) { bulges.push(0); return; }
    // The scan gives a point for the curve: either the middle of the wall or the centre of its circle.
    const chord = dist(after.end, after.start), left = ((c.p[0] - after.end[0]) * (after.start[1] - after.end[1]) - (c.p[1] - after.end[1]) * (after.start[0] - after.end[0])) / chord;
    const rise = (chord / 2) * Math.tan(c.sweep / 4), centre = Math.abs(c.radius * Math.cos(c.sweep / 2));
    const onWall = Math.abs(Math.abs(left) - rise) <= Math.abs(Math.abs(left) - centre), side = (Math.sign(left) || 1) * (onWall || c.sweep > Math.PI ? 1 : -1);
    edge.set(c.id, bulges.push(side * Math.tan(c.sweep / 4)) - 1);
    bent = true;
  });
  if (bent) notes.push('Check the curved walls. Scans can get their shape wrong.');
  if (free.length) notes.push('A curved wall could not be placed. Add it by mapping the room by hand.');
  if (corners.length < 3 || Math.abs(signedArea(corners, bulges)) < 0.5) return null;

  const height = median(heights), spots = chain.flatMap((l) => l.line.peaks).map((p) => ({ id: newId(), x: p[0], z: p[2], h: p[1] - floor }));
  const level = heights.every((h) => Math.abs(h - height) < 0.04) && spots.every((s) => Math.abs(s.h - height) < 0.04);

  const openings: Opening[] = [];
  let lost = 0;
  const count = corners.length, end = (i: number) => corners[(i + 1) % count];
  for (const h of scan.holes) {
    const c = at(h.m, [0, 0, 0]), p: P2 = [c[0], c[2]];
    const away = (i: number) => Math.min(...arcOf(corners[i], end(i), bulges[i]).points.map((q, k, all) => (k ? distToSegment(p, all[k - 1], q) : Infinity)));
    let wall = h.parent !== null ? edge.get(h.parent) ?? -1 : -1;
    if (wall < 0 || away(wall) > 0.5) wall = corners.map((_, i) => i).reduce((x, y) => (away(y) < away(x) ? y : x));
    if (away(wall) > 0.5) { lost++; continue; }
    const arc = arcOf(corners[wall], end(wall), bulges[wall]);
    let run = 0, along = 0, near = Infinity;
    arc.points.slice(1).forEach((b, k) => {
      const a = arc.points[k], l = dist(a, b), t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (l * l || 1))), d = dist(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      if (d < near) { near = d; along = run + l * t; }
      run += l;
    });
    const width = Math.min(h.size[0], run), offset = Math.max(0, Math.min(run - width, along - width / 2));
    const low = c[1] - h.size[1] / 2 - floor, sill = h.kind === 'window' && low > 0.08 ? low : 0;
    openings.push({ id: newId(), kind: h.kind === 'opening' ? 'arch' : h.kind, wall, offset, width, sill, height: Math.min(low + h.size[1], height) - sill });
  }
  if (lost) notes.push(`${lost} ${lost === 1 ? 'opening' : 'openings'} could not be matched to a wall.`);
  return { corners, bulges, height, ceiling: level ? null : { heights, spots }, openings: openings.filter((o) => o.width > 0.1 && o.height > 0.1), notes };
}

/** Checks what the native code sent before using it. */
export function readScan(json: string): Scan | null {
  try {
    const s = JSON.parse(json) as Scan, nums = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
    const ok = (x: Surface) => typeof x.id === 'string' && nums(x.m, 16) && nums(x.size, 2);
    return s.walls.every((w) => ok(w) && Array.isArray(w.polygon) && w.polygon.every((p) => nums(p, 3))) && s.holes.every(ok) ? s : null;
  } catch { return null; }
}
