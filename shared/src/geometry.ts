// All lengths are metres. Plan points are [x, z] on the floor; AR points are [x, y, z] with y up.
export type P2 = [number, number];
export type V3 = [number, number, number];
export type Sample = { t: number; pos: V3; fwd: V3 };

/** Farthest floor point we accept. Beyond this, a tiny tilt of the phone moves the point a lot. */
export const MAX_REACH = 8;
/** A typical aiming error, used only to warn the user when they stand too far away. */
const AIM_ERROR_RAD = (0.5 * Math.PI) / 180;

export const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len3 = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const dist3 = (a: V3, b: V3) => len3(sub3(a, b));

// ---------- Turning a phone pose into points ----------

/** Where the line of sight meets the floor, or null if the phone isn't pointing at reachable floor. */
export function floorPoint(pos: V3, fwd: V3, floorY: number): P2 | null {
  const drop = pos[1] - floorY;
  if (drop <= 0 || fwd[1] >= -1e-6) return null;
  const t = drop / -fwd[1];
  const p: P2 = [pos[0] + fwd[0] * t, pos[2] + fwd[2] * t];
  return dist(p, [pos[0], pos[2]]) > MAX_REACH ? null : p;
}

/** Where the line of sight meets a level plane above the phone, such as the underside of a beam. */
export function overheadPoint(pos: V3, fwd: V3, y: number): P2 | null {
  return floorPoint([pos[0], -pos[1], pos[2]], [fwd[0], -fwd[1], fwd[2]], -y);
}

/** Height (world y) where the line of sight passes a vertical line standing on `base`. */
export function yOnVertical(pos: V3, fwd: V3, base: P2): number | null {
  const h2 = fwd[0] ** 2 + fwd[2] ** 2;
  if (h2 < 1e-6) return null;
  const t = ((base[0] - pos[0]) * fwd[0] + (base[1] - pos[2]) * fwd[2]) / h2;
  return t <= 0 ? null : pos[1] + t * fwd[1];
}

/** Where the line of sight meets the upright plane through floor points a and b. */
export function wallPoint(pos: V3, fwd: V3, floorY: number, a: P2, b: P2): { along: number; up: number; t: number } | null {
  const l = dist(a, b);
  if (l < 1e-6) return null;
  const u: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const n: P2 = [-u[1], u[0]];
  const speed = fwd[0] * n[0] + fwd[2] * n[1];
  if (Math.abs(speed) < 0.05) return null; // looking almost along the wall
  const t = ((a[0] - pos[0]) * n[0] + (a[1] - pos[2]) * n[1]) / speed;
  if (t <= 0 || t > 2 * MAX_REACH) return null;
  const x = pos[0] + fwd[0] * t, z = pos[2] + fwd[2] * t;
  return { along: (x - a[0]) * u[0] + (z - a[1]) * u[1], up: pos[1] + fwd[1] * t - floorY, t };
}

/** How far a floor point moves if the aim is off by half a degree. */
export function floorSensitivity(pos: V3, p: P2, floorY: number): number {
  const h = pos[1] - floorY;
  const d = dist(p, [pos[0], pos[2]]);
  return h <= 0 ? Infinity : ((d * d + h * h) / h) * AIM_ERROR_RAD;
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Average several readings of the same point, and report how much they wandered. */
export function average<T extends number[]>(points: T[]): { point: T; spread: number } | null {
  if (!points.length) return null;
  const point = points[0].map((_, k) => points.reduce((s, p) => s + p[k], 0) / points.length) as T;
  return { point, spread: Math.max(...points.map((p) => Math.hypot(...p.map((v, k) => v - point[k])))) };
}

/** Where wall a1-a2 would meet wall b1-b2. Null when they are nearly parallel. */
export function lineCrossing(a1: P2, a2: P2, b1: P2, b2: P2): P2 | null {
  const r: P2 = [a2[0] - a1[0], a2[1] - a1[1]], s: P2 = [b2[0] - b1[0], b2[1] - b1[1]];
  const d = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(d) < 0.17 * Math.hypot(...r) * Math.hypot(...s)) return null; // under about 10 degrees
  const t = ((b1[0] - a1[0]) * s[1] - (b1[1] - a1[1]) * s[0]) / d;
  return [a1[0] + r[0] * t, a1[1] + r[1] * t];
}

// ---------- Curved walls ----------
// A wall from a to b is straight when its bulge is 0. Otherwise it is a circular arc and
// bulge = tan(sweep / 4), as in DXF. Positive arcs lean towards [dz, -dx], the left of a-to-b on screen.

export type Arc = { radius: number; sweep: number; length: number; chord: number; centre: P2; points: P2[] };

export function arcOf(a: P2, b: P2, bulge: number): Arc {
  const chord = dist(a, b);
  const sweep = 4 * Math.atan(Math.abs(bulge));
  if (Math.abs(bulge) < 1e-6 || chord < 1e-9) {
    return { radius: Infinity, sweep: 0, length: chord, chord, centre: a, points: [a, b] };
  }
  const radius = (chord * (1 + bulge * bulge)) / (4 * Math.abs(bulge));
  const sign = Math.sign(bulge);
  const n: P2 = [(b[1] - a[1]) / chord, -(b[0] - a[0]) / chord];
  const toCentre = (bulge * chord) / 2 - sign * radius;
  const centre: P2 = [(a[0] + b[0]) / 2 + n[0] * toCentre, (a[1] + b[1]) / 2 + n[1] * toCentre];
  const steps = Math.max(8, Math.ceil(sweep / 0.07));
  const start = Math.atan2(a[1] - centre[1], a[0] - centre[0]);
  const points = Array.from({ length: steps + 1 }, (_, i): P2 => {
    const t = start + (sign * sweep * i) / steps;
    return [centre[0] + radius * Math.cos(t), centre[1] + radius * Math.sin(t)];
  });
  points[0] = a;
  points[steps] = b;
  return { radius, sweep, length: radius * sweep, chord, centre, points };
}

/**
 * A place on a wall, `along` metres from a and `off` metres to the side a positive bulge leans to,
 * with the direction the wall runs in there. Works for straight and curved walls.
 */
export function alongWall(a: P2, b: P2, bulge: number, along: number, off = 0): { p: P2; dir: P2 } {
  const arc = arcOf(a, b, bulge);
  if (!arc.sweep) {
    const l = arc.chord || 1, dir: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    return { p: [a[0] + dir[0] * along + dir[1] * off, a[1] + dir[1] * along - dir[0] * off], dir };
  }
  const sign = Math.sign(bulge), { centre: c, radius } = arc, t = Math.atan2(a[1] - c[1], a[0] - c[0]) + (sign * along) / radius, r = radius + sign * off;
  return { p: [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)], dir: [-Math.sin(t) * sign, Math.cos(t) * sign] };
}
/** Points from one place on a wall to another, following its curve. */
export function stretch(a: P2, b: P2, bulge: number, from: number, to: number, off = 0): P2[] {
  const { sweep, radius } = arcOf(a, b, bulge), n = sweep ? Math.max(2, Math.ceil(Math.abs(to - from) / radius / 0.07)) : 1;
  return Array.from({ length: n + 1 }, (_, i) => alongWall(a, b, bulge, from + ((to - from) * i) / n, off).p);
}
/** Where the line of sight meets a curved wall: the nearest place on the arc in front of the phone. */
export function curvedWallPoint(pos: V3, fwd: V3, floorY: number, a: P2, b: P2, bulge: number): { along: number; up: number; t: number } | null {
  const { centre: c, radius, length } = arcOf(a, b, bulge), sign = Math.sign(bulge);
  const h2 = fwd[0] ** 2 + fwd[2] ** 2, ox = pos[0] - c[0], oz = pos[2] - c[1];
  const half = (ox * fwd[0] + oz * fwd[2]) / h2, root = half * half - (ox * ox + oz * oz - radius * radius) / h2;
  if (h2 < 1e-6 || root < 0) return null;
  const start = Math.atan2(a[1] - c[1], a[0] - c[0]);
  for (const t of [-half - Math.sqrt(root), -half + Math.sqrt(root)]) {
    if (t <= 0.05 || t > 2 * MAX_REACH) continue;
    const x = ox + fwd[0] * t, z = oz + fwd[2] * t;
    // Looking almost along the wall there, a tiny tilt moves the point a long way.
    if (Math.abs(x * fwd[0] + z * fwd[2]) / (radius * Math.sqrt(h2)) < 0.05) continue;
    let along = (sign * (Math.atan2(z, x) - start) + 4 * Math.PI) % (2 * Math.PI) * radius;
    if (along > length + 0.1 && along > 2 * Math.PI * radius - 0.1) along -= 2 * Math.PI * radius;
    if (along >= -0.1 && along <= length + 0.1) return { along, up: pos[1] + fwd[1] * t - floorY, t };
  }
  return null;
}

/** Best arc from a to b through the tapped points, and how far the worst point is from it. */
export function fitArc(a: P2, b: P2, through: P2[]): { bulge: number; miss: number } {
  const c = dist(a, b);
  let sum = 0, weights = 0;
  for (const p of through) {
    const pa = dist(p, a), pb = dist(p, b);
    if (pa < 0.02 || pb < 0.02) continue;
    const side = (p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]);
    const angle = Math.acos(Math.max(-1, Math.min(1, (pa * pa + pb * pb - c * c) / (2 * pa * pb))));
    const w = Math.min(pa, pb); // points near the ends say little about the curve
    sum += w * Math.sign(side) * (Math.PI - angle);
    weights += w;
  }
  const bulge = weights ? Math.tan(sum / weights / 2) : 0;
  if (Math.abs(bulge) < 1e-3) return { bulge: 0, miss: maxMiss(through, [a, b]) };
  return { bulge, miss: maxMiss(through, arcOf(a, b, bulge).points) };
}

const maxMiss = (points: P2[], line: P2[]) =>
  Math.max(0, ...points.map((p) => Math.min(...line.slice(1).map((q, i) => distToSegment(p, line[i], q)))));

export function distToSegment(p: P2, a: P2, b: P2): number {
  const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2)) : 0;
  return dist(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
}

// ---------- Areas ----------

/** Positive when [dz, -dx] points out of the room for every wall. */
export function signedArea(corners: P2[], bulges: number[] = []): number {
  let s = 0;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    s += (a[0] * b[1] - b[0] * a[1]) / 2;
    const g = bulges[i] ?? 0;
    if (g) {
      const { radius, sweep } = arcOf(a, b, g);
      s += (Math.sign(g) * radius * radius * (sweep - Math.sin(sweep))) / 2;
    }
  });
  return s;
}

/** Area and outline length of points tapped on any flat surface. `offPlane` shows how flat they really are. */
export function surfaceArea(points: V3[]): { area: number; perimeter: number; offPlane: number } {
  const n: V3 = [0, 0, 0];
  let perimeter = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    const c = cross3(sub3(p, points[0]), sub3(q, points[0]));
    n[0] += c[0]; n[1] += c[1]; n[2] += c[2];
    perimeter += dist3(p, q);
  });
  const l = len3(n);
  if (l < 1e-9) return { area: 0, perimeter, offPlane: 0 };
  const mid = average(points)!.point;
  return { area: l / 2, perimeter, offPlane: Math.max(...points.map((p) => Math.abs(dot3(sub3(p, mid), n)) / l)) };
}

/** Curve through 3 or more points in space, from the first to the last. */
export function curveThrough(points: V3[]): { length: number; radius: number | null; chord: number; sweep: number; miss: number } | null {
  if (points.length < 3) return null;
  const a = points[0], b = points[points.length - 1];
  const chord = dist3(a, b);
  if (chord < 0.02) return null;
  const u = sub3(b, a).map((v) => v / chord) as V3;
  // Flatten onto the plane holding the ends and the point farthest from the straight line between them.
  const offs = points.map((p) => {
    const d = sub3(p, a), k = dot3(d, u);
    return [d[0] - k * u[0], d[1] - k * u[1], d[2] - k * u[2]] as V3;
  });
  const far = offs.reduce((m, o) => (len3(o) > len3(m) ? o : m));
  const h = len3(far);
  if (h < 0.005) return { length: chord, radius: null, chord, sweep: 0, miss: h };
  const v = far.map((x) => x / h) as V3;
  const flat = points.map((p): P2 => [dot3(sub3(p, a), u), dot3(sub3(p, a), v)]);
  const fit = fitArc(flat[0], flat[flat.length - 1], flat.slice(1, -1));
  const arc = arcOf(flat[0], flat[flat.length - 1], fit.bulge);
  return { length: arc.length, radius: fit.bulge ? arc.radius : null, chord, sweep: arc.sweep, miss: fit.miss };
}

// ---------- Closing the room ----------

/**
 * The user taps corner 1 again at the end. The gap between the two taps is drift that built up
 * while walking, so it is shared out in proportion to the distance walked to each corner.
 */
export function closeRoom(corners: P2[], closing: P2): { corners: P2[]; gap: number } {
  const path = [0];
  const all = [...corners, closing];
  for (let i = 1; i < all.length; i++) path.push(path[i - 1] + dist(all[i - 1], all[i]));
  const total = path[path.length - 1] || 1;
  const gx = closing[0] - corners[0][0], gz = closing[1] - corners[0][1];
  return {
    corners: corners.map((c, i) => [c[0] - (gx * path[i]) / total, c[1] - (gz * path[i]) / total]),
    gap: Math.hypot(gx, gz),
  };
}

export const gapIsLarge = (gap: number, perimeter: number) => gap > Math.max(0.1, perimeter * 0.02);

/** True if any two walls cross, which means the corners were set out of order. */
export function crossesItself(corners: P2[]): boolean {
  const n = corners.length;
  const side = (a: P2, b: P2, p: P2) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = corners[i], b = corners[i + 1], c = corners[j], d = corners[(j + 1) % n];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  }
  return false;
}

/** Accepts "4.25" and "4,25". Returns null for anything that can't be a length. */
export function parseNumber(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  return /^\d+(\.\d+)?$|^\.\d+$/.test(clean) ? Number(clean) : null;
}
