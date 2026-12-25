import { dist, distToSegment, type P2, type V3 } from './geometry.ts';

// Arched openings and ceilings that aren't flat.

// ---------- Arches ----------

type Top = { offset: number; width: number; height: number; sill: number; rise?: number };

/** Height of an arch above its springing line, x along its width. Taller than a half circle becomes a half ellipse. */
export function archShape(x: number, width: number, rise: number): number {
  const half = width / 2, d = Math.min(Math.abs(x - half), half);
  if (rise <= 0) return 0;
  if (rise > half) return rise * Math.sqrt(1 - (d / half) ** 2);
  const r = (half * half + rise * rise) / (2 * rise);
  return Math.max(0, Math.sqrt(r * r - d * d) - (r - rise));
}
/** Height of the top of an opening above the floor, at a distance along the wall. */
export const topAt = (o: Top, along: number) => o.sill + o.height - (o.rise ?? 0) + archShape(along - o.offset, o.width, o.rise ?? 0);

export function openingArea(o: Top): number {
  const w = o.width, r = o.rise ?? 0, square = w * (o.height - r);
  if (r <= 0) return w * o.height;
  if (r > w / 2) return square + (Math.PI * (w / 2) * r) / 2;
  const R = ((w * w) / 4 + r * r) / (2 * r), sweep = 2 * Math.asin(Math.min(1, w / 2 / R));
  return square + (R * R * (sweep - Math.sin(sweep))) / 2;
}
/** Places along the wall where the top of an opening needs a point to look round. */
export const archStops = (o: Top): number[] =>
  o.rise ? Array.from({ length: 25 }, (_, i) => o.offset + (o.width * (1 - Math.cos((i / 24) * Math.PI))) / 2) : [o.offset, o.offset + o.width];

/**
 * Best arch over a known width through points on its top: [distance from one side, height].
 * Needs points near the middle and near a side, or the shape could be anything.
 */
export function fitArch(width: number, points: P2[]): { spring: number; rise: number; miss: number } | null {
  const off = points.map((p) => Math.abs(p[0] - width / 2) / (width / 2));
  if (points.length < 3 || off.some((x) => x > 1.05) || Math.min(...off) > 0.35 || Math.max(...off) < 0.55) return null;
  const at = (rise: number) => {
    const rest = points.map((p) => p[1] - archShape(p[0], width, rise)), spring = rest.reduce((a, b) => a + b, 0) / rest.length;
    return { spring, rise, miss: Math.max(...rest.map((x) => Math.abs(x - spring))), cost: rest.reduce((s, x) => s + (x - spring) ** 2, 0) };
  };
  let best = at(0), step = width / 50;
  for (let r = step; r <= width * 1.5; r += step) { const c = at(r); if (c.cost < best.cost) best = c; }
  for (; step > 1e-5; step /= 2) for (const r of [best.rise - step, best.rise + step]) if (r >= 0) { const c = at(r); if (c.cost < best.cost) best = c; }
  return { spring: best.spring, rise: best.rise, miss: best.miss };
}

// ---------- Ceilings ----------

/** Heights above the floor at every corner, and at any other places that were measured. */
export type Ceiling = { heights: number[]; spots: { id: string; x: number; z: number; h: number }[] };
export type Mesh = { points: V3[]; triangles: [number, number, number][] };
/** Ceiling height against distance along the wall. */
export type Profile = P2[];
type Edge = { points: P2[]; length: number };

/** A measured place this close to a wall is taken to be on it, so ridges can end at a wall. */
const ON_WALL = 0.08;

export const heightOn = (profile: Profile, along: number): number => {
  if (along <= profile[0][0]) return profile[0][1];
  for (let i = 1; i < profile.length; i++) {
    const [x0, h0] = profile[i - 1], [x1, h1] = profile[i];
    if (along <= x1) return x1 - x0 < 1e-9 ? h1 : h0 + ((h1 - h0) * (along - x0)) / (x1 - x0);
  }
  return profile[profile.length - 1][1];
};

export function buildCeiling(walls: Edge[], c: Ceiling): { profiles: Profile[]; mesh: Mesh } {
  const n = walls.length;
  const profiles: Profile[] = walls.map((w, i) => [[0, c.heights[i]], [w.length, c.heights[(i + 1) % n]]]);
  const inside: V3[] = [];
  for (const s of c.spots) {
    const p: P2 = [s.x, s.z];
    let near = { d: ON_WALL, wall: -1, along: 0 };
    walls.forEach((w, i) => {
      let run = 0;
      w.points.slice(1).forEach((b, j) => {
        const a = w.points[j], l = dist(a, b), d = distToSegment(p, a, b);
        if (d < near.d) near = { d, wall: i, along: run + (l ? Math.max(0, Math.min(l, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l)) : 0) };
        run += l;
      });
      });
    if (near.wall < 0) inside.push([s.x, s.h, s.z]);
    else {
      const w = walls[near.wall];
      // A spot at a corner adds nothing: the corner has its own height.
      if (near.along > 0.05 && near.along < w.length - 0.05) profiles[near.wall].splice(-1, 0, [near.along, s.h]);
    }
  }
  profiles.forEach((p) => p.sort((a, b) => a[0] - b[0]));

  const rim: V3[] = [];
  walls.forEach((w, i) => {
    const stops: { along: number; p: P2 }[] = [];
    let run = 0;
    w.points.forEach((p, j) => {
      if (j) {
        const a = w.points[j - 1], l = dist(a, p);
        for (const [x] of profiles[i].slice(1, -1)) if (x > run + 1e-6 && x < run + l - 1e-6) { const t = (x - run) / l; stops.push({ along: x, p: [a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t] }); }
        run += l;
      }
      if (j < w.points.length - 1) stops.push({ along: run, p });
    });
    rim.push(...stops.map(({ along, p }): V3 => [p[0], heightOn(profiles[i], along), p[1]]));
  });
  return { profiles, mesh: fill(rim, inside) };
}

const turn = (a: V3, b: V3, c: V3) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);

/** Cuts a floor shape into triangles by clipping corners. Works for any outline that doesn't cross itself. */
export function triangulate(points: V3[]): [number, number, number][] {
  const ring = points.map((_, i) => i), out: [number, number, number][] = [];
  const area = points.reduce((s, p, i) => { const q = points[(i + 1) % points.length]; return s + p[0] * q[2] - q[0] * p[2]; }, 0);
  if (area < 0) ring.reverse();
  while (ring.length > 3) {
    let cut = -1, best = -Infinity;
    for (let k = 0; k < ring.length; k++) {
      const [i, j, l] = [ring[(k + ring.length - 1) % ring.length], ring[k], ring[(k + 1) % ring.length]];
      const [a, b, c] = [points[i], points[j], points[l]], size = turn(a, b, c);
      if (size < 1e-9) continue;
      // Nothing else may be inside, or on the new edge.
      if (ring.some((m) => m !== i && m !== j && m !== l && turn(a, b, points[m]) >= -1e-12 && turn(b, c, points[m]) >= -1e-12 && turn(c, a, points[m]) >= -1e-9)) continue;
      const round = size / (dist([a[0], a[2]], [c[0], c[2]]) ** 2 + 1e-9); // prefer well-shaped triangles
      if (round > best) { best = round; cut = k; }
    }
    if (cut < 0) break; // only for outlines that cross themselves
    out.push([ring[(cut + ring.length - 1) % ring.length], ring[cut], ring[(cut + 1) % ring.length]]);
    ring.splice(cut, 1);
  }
  if (ring.length === 3 && turn(points[ring[0]], points[ring[1]], points[ring[2]]) > 1e-9) out.push([ring[0], ring[1], ring[2]]);
  return out;
}

/** Triangulates the rim, adds the inside points, then swaps edges so that each height affects its surroundings evenly. */
function fill(rim: V3[], inside: V3[]): Mesh {
  const points = [...rim];
  let triangles = triangulate(rim);
  for (const p of inside) {
    const at = triangles.findIndex(([a, b, c]) => turn(points[a], points[b], p) >= 0 && turn(points[b], points[c], p) >= 0 && turn(points[c], points[a], p) >= 0);
    if (at < 0 || points.some((q) => Math.hypot(q[0] - p[0], q[2] - p[2]) < 0.02)) continue; // outside the room, or a repeat
    const i = points.push(p) - 1, hit = triangles[at];
    // On an edge shared by two triangles, both are split.
    const on = ([[0, 1], [1, 2], [2, 0]] as const).find(([x, y]) => turn(points[hit[x]], points[hit[y]], p) < 1e-9);
    const split = triangles.filter((t) => t === hit || (on && t.includes(hit[on[0]]) && t.includes(hit[on[1]])));
    triangles = triangles.filter((t) => !split.includes(t));
    for (const [a, b, c] of split) for (const [x, y] of [[a, b], [b, c], [c, a]]) if (turn(points[x], points[y], p) > 1e-9) triangles.push([x, y, i]);
  }
  const inCircle = (a: V3, b: V3, c: V3, d: V3) => {
    const m = [a, b, c].map((q) => { const x = q[0] - d[0], z = q[2] - d[2]; return [x, z, x * x + z * z]; });
    return m[0][0] * (m[1][1] * m[2][2] - m[2][1] * m[1][2]) - m[0][1] * (m[1][0] * m[2][2] - m[2][0] * m[1][2]) + m[0][2] * (m[1][0] * m[2][1] - m[2][0] * m[1][1]);
  };
  for (let round = 0, changed = true; changed && round < 60; round++) {
    changed = false;
    const owner = new Map<string, number>();
    triangles.forEach((t, k) => t.forEach((a, e) => owner.set(`${a},${t[(e + 1) % 3]}`, k)));
    const touched = new Set<number>();
    triangles.forEach((t, k) => {
      for (let e = 0; e < 3 && !touched.has(k); e++) {
        const a = t[e], b = t[(e + 1) % 3], c = t[(e + 2) % 3], o = owner.get(`${b},${a}`);
        if (o === undefined || touched.has(o)) continue;
        const d = triangles[o].find((x) => x !== a && x !== b)!, [A, B, C, D] = [points[a], points[b], points[c], points[d]];
        if (inCircle(A, B, C, D) > 1e-7 && turn(A, D, C) > 1e-9 && turn(D, B, C) > 1e-9) {
          triangles[k] = [a, d, c]; triangles[o] = [d, b, c];
          touched.add(k).add(o);
          changed = true;
        }
      }
    });
  }
  return { points, triangles };
}

export function meshVolume(m: Mesh): number {
  return m.triangles.reduce((s, t) => { const [a, b, c] = t.map((i) => m.points[i]); return s + (turn(a, b, c) / 2) * ((a[1] + b[1] + c[1]) / 3); }, 0);
}
/** Ceiling height above a place in the room. */
export function meshHeight(m: Mesh, p: P2): number | null {
  const q: V3 = [p[0], 0, p[1]];
  for (const t of m.triangles) {
    const [a, b, c] = t.map((i) => m.points[i]), all = turn(a, b, c), u = turn(b, c, q) / all, v = turn(c, a, q) / all, w = 1 - u - v;
    if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) return u * a[1] + v * b[1] + w * c[1];
  }
  return null;
}
/** Angle of the ceiling when it is one flat slope, or null when it is not. */
export function slopeOf(m: Mesh): number | null {
  const normals = m.triangles.map((t) => {
    const [a, b, c] = t.map((i) => m.points[i]), k = turn(a, b, c);
    return [((b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2])) / k, ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / k, k];
  });
  const total = normals.reduce((s, x) => s + x[2], 0);
  const gx = normals.reduce((s, x) => s + x[0] * x[2], 0) / total, gz = normals.reduce((s, x) => s + x[1] * x[2], 0) / total;
  const p0 = m.points[0], miss = Math.max(...m.points.map((p) => Math.abs(p[1] - p0[1] - gx * (p[0] - p0[0]) - gz * (p[2] - p0[2]))));
  return miss < 0.06 ? Math.atan(Math.hypot(gx, gz)) : null;
}
