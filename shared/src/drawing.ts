import type { P2 } from './geometry.ts';
import { archStops, heightOn, topAt } from './ceiling.ts';
import { alongFace, areaText, columnCorners, formatLength, heightText, lengthText, onWall, openingNames, outline, profileOf, totals, wallAxes, wallName, type Shown, type Unit } from './model.ts';

// One drawing, three outputs: the web page, the phone screen and the PDF all paint these shapes.
// Coordinates are page units with y down. The caller picks `s`, the page units per metre.

export type Ink = 'ink' | 'dim' | 'muted' | 'paper' | 'glass';
/** Used by the DXF export to sort the drawing onto layers. */
export type Layer = 'WALLS' | 'OPENINGS' | 'FEATURES' | 'CEILING' | 'DIMENSIONS' | 'TEXT';
export type Shape = { layer: Layer } & (
  | { k: 'line'; pts: P2[]; w: number; ink: Ink; closed?: boolean; fill?: Ink; dash?: boolean }
  | { k: 'text'; x: number; y: number; s: string; size: number; angle: number; anchor: 'start' | 'middle' | 'end'; ink: Ink; bold?: boolean }
  | { k: 'dot'; x: number; y: number; r: number; s: string }
);
export type Drawing = { shapes: Shape[]; box: { x: number; y: number; w: number; h: number } };
export type Style = { s: number; text: number; unit: Unit; numbers?: boolean };

/** Marks on lengths: T is a tape reading, * is camera only. Corrected lengths carry no mark. */
export const legend = 'T: tape reading.  *: camera only.  No mark: corrected by the tape check, or drawn by hand.';
const mark = { tape: ' T', camera: '*', corrected: '', drawn: '' } as const;

class Sheet {
  shapes: Shape[] = [];
  layer: Layer = 'WALLS';
  private x0 = Infinity; private y0 = Infinity; private x1 = -Infinity; private y1 = -Infinity;
  private grow(x: number, y: number, r = 0) {
    this.x0 = Math.min(this.x0, x - r); this.x1 = Math.max(this.x1, x + r);
    this.y0 = Math.min(this.y0, y - r); this.y1 = Math.max(this.y1, y + r);
  }
  line(pts: P2[], w: number, ink: Ink, more: { closed?: boolean; fill?: Ink; dash?: boolean } = {}) {
    pts.forEach((p) => this.grow(p[0], p[1], w));
    this.shapes.push({ layer: this.layer, k: 'line', pts, w, ink, ...more });
  }
  text(p: P2, s: string, size: number, more: Partial<{ angle: number; anchor: 'start' | 'middle' | 'end'; ink: Ink; bold: boolean }> = {}) {
    const angle = more.angle ?? 0, anchor = more.anchor ?? 'middle', l = s.length * size * 0.56;
    const [from, to] = anchor === 'middle' ? [-l / 2, l / 2] : anchor === 'start' ? [0, l] : [-l, 0];
    for (const d of [from, to]) this.grow(p[0] + d * Math.cos(angle), p[1] + d * Math.sin(angle), size);
    this.shapes.push({ layer: this.layer, k: 'text', x: p[0], y: p[1], s, size, angle, anchor, ink: more.ink ?? 'ink', bold: more.bold });
  }
  dot(p: P2, r: number, s: string) { this.grow(p[0], p[1], r); this.shapes.push({ layer: 'TEXT', k: 'dot', x: p[0], y: p[1], r, s }); }
  /** Dimension line from a to b, with its text on the `out` side. */
  dim(a: P2, b: P2, out: P2, s: string, t: number) {
    const before = this.layer;
    this.layer = 'DIMENSIONS';
    this.line([a, b], t * 0.08, 'dim');
    for (const p of [a, b]) this.line([[p[0] - out[0] * t * 0.4, p[1] - out[1] * t * 0.4], [p[0] + out[0] * t * 0.4, p[1] + out[1] * t * 0.4]], t * 0.08, 'dim');
    let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    // Upright text reads from the bottom up, as on building drawings.
    if (angle > Math.PI / 2 - 0.01) angle -= Math.PI;
    if (angle < -Math.PI / 2 - 0.01) angle += Math.PI;
    const tight = s.length * t * 0.56 > Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.05;
    this.text([(a[0] + b[0]) / 2 + out[0] * t * 0.85, (a[1] + b[1]) / 2 + out[1] * t * 0.85], s, tight ? t * 0.75 : t, { angle });
    this.layer = before;
  }
  done(): Drawing { return { shapes: this.shapes, box: { x: this.x0, y: this.y0, w: this.x1 - this.x0, h: this.y1 - this.y0 } }; }
}

/** Points along a wall where something starts or ends, including both ends. */
function stops(v: Shown, i: number): number[] {
  const l = v.walls[i].length;
  const cuts = [...v.openings, ...v.niches].filter((o) => o.wall === i).flatMap((o) => [o.offset, o.offset + o.width]);
  const all = [0, ...cuts.filter((c) => c > 0.01 && c < l - 0.01), l].sort((a, b) => a - b);
  return all.filter((c, j) => j === 0 || c - all[j - 1] > 0.005);
}

export function planDrawing(v: Shown, st: Style): Drawing {
  const { s, text: t, unit } = st;
  const sheet = new Sheet();
  const at = (p: P2): P2 => [p[0] * s, p[1] * s];
  const wallW = t * 0.42;
  sheet.line(outline(v).map(at), wallW, 'ink', { closed: true, fill: 'paper' });

  sheet.layer = 'FEATURES';
  for (const n of v.niches.filter((x) => x.sill >= 0.01)) { // above the floor, so shown dashed
    const e = n.offset + n.width;
    if (!v.walls[n.wall]) continue;
    sheet.line([onWall(v, n.wall, n.offset), ...alongFace(v, n.wall, n.offset, e, n.depth), onWall(v, n.wall, e)].map(at), t * 0.12, 'ink', { dash: true });
  }
  sheet.layer = 'OPENINGS';
  for (const o of v.openings) {
    if (!v.walls[o.wall]) continue;
    const face = (off: number) => alongFace(v, o.wall, o.offset, o.offset + o.width, off / s).map(at);
    const a = onWall(v, o.wall, o.offset), b = onWall(v, o.wall, o.offset + o.width);
    sheet.line(face(0), wallW * 1.5, 'paper');
    if (o.kind === 'window') {
      for (const q of [-0.5, 0, 0.5]) sheet.line(face(q * wallW), t * 0.1, 'ink');
    } else if (o.kind === 'arch') { // open passage: dashed lines show the arch above
      for (const q of [-0.5, 0.5]) sheet.line(face(q * wallW), t * 0.1, 'ink', { dash: true });
    } else {
      // The leaf is flat, so on a curved wall it is as wide as the straight line across the opening.
      const leaf = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u: P2 = [(b[0] - a[0]) / leaf, (b[1] - a[1]) / leaf], out: P2 = [u[1] * v.outwards, -u[0] * v.outwards];
      const swing = Array.from({ length: 13 }, (_, i): P2 => {
        const r = (i / 12) * (Math.PI / 2);
        return at([a[0] + leaf * (u[0] * Math.cos(r) - out[0] * Math.sin(r)), a[1] + leaf * (u[1] * Math.cos(r) - out[1] * Math.sin(r))]);
      });
      sheet.line([at(a), swing[12]], t * 0.16, 'ink');
      sheet.line(swing, t * 0.08, 'ink');
    }
  }
  sheet.layer = 'CEILING';
  for (const b of v.beams) { // overhead, so dashed
    sheet.line(columnCorners(b).map(at), t * 0.12, 'ink', { closed: true, dash: true });
    let angle = Math.atan(Math.tan(b.angle));
    if (angle < -Math.PI / 2 + 0.01) angle = -Math.PI / 2;
    if (angle > Math.PI / 2 - 0.01) angle = -Math.PI / 2;
    const off = (b.d * s) / 2 + t * 0.8;
    sheet.text([b.x * s + Math.sin(angle) * off, b.z * s - Math.cos(angle) * off], `Beam ${formatLength(b.d, unit)} × ${formatLength(b.drop, unit)}`, t * 0.8, { angle });
  }
  if (v.ceiling) {
    // Heights sit just inside each corner, along the line that splits it in half.
    v.corners.forEach((c, i) => {
      const n = v.corners.length, unitTo = (p: P2): P2 => { const l = Math.hypot(p[0] - c[0], p[1] - c[1]) || 1; return [(p[0] - c[0]) / l, (p[1] - c[1]) / l]; };
      const from = v.walls[(i + n - 1) % n].points, to = v.walls[i].points, a = unitTo(from[from.length - 2]), b = unitTo(to[1]);
      let d: P2 = [a[0] + b[0], a[1] + b[1]];
      const l = Math.hypot(...d);
      // Turn sign tells an inward corner from an outward one.
      const bend = (b[0] * a[1] - b[1] * a[0]) * v.outwards;
      d = l < 0.15 ? [-b[1] * v.outwards, b[0] * v.outwards] : [(d[0] / l) * (bend < 0 ? -1 : 1), (d[1] / l) * (bend < 0 ? -1 : 1)];
      const x = c[0] * s + d[0] * t * 2.3, y = c[1] * s + d[1] * t * 1.9;
      sheet.line([[x - t * 1.4, y], [x + t * 1.4, y]], t * 0.9, 'paper'); // hides a beam line behind the number
      sheet.text([x, y], `H ${formatLength(v.ceiling!.heights[i], unit)}`, t * 0.8, { ink: 'dim' });
    });
    for (const p of v.ceiling.spots) {
      const [x, z] = at([p.x, p.z]), q = t * 0.3;
      sheet.line([[x - q, z - q], [x + q, z + q]], t * 0.1, 'dim');
      sheet.line([[x - q, z + q], [x + q, z - q]], t * 0.1, 'dim');
      sheet.text([x, z - t * 0.95], `H ${formatLength(p.h, unit)}`, t * 0.8, { ink: 'dim' });
    }
  }
  sheet.layer = 'FEATURES';
  for (const c of v.columns) {
    sheet.line(columnCorners(c).map(at), t * 0.16, 'ink', { closed: true, fill: 'glass' });
    sheet.text([c.x * s, c.z * s + Math.hypot(c.w, c.d) * s * 0.5 + t * 0.8], `${formatLength(c.w, unit)} × ${formatLength(c.d, unit)}`, t * 0.85);
  }

  sheet.layer = 'DIMENSIONS';
  for (const w of v.walls) {
    const m = mark[w.source];
    if (w.bulge) {
      // Pieces between openings are labelled just outside the wall, and the whole curve further out.
      const cuts = stops(v, w.index), many = cuts.length > 2, recess = Math.max(0, ...v.niches.filter((q) => q.wall === w.index).map((q) => q.depth)) * s;
      const out = (along: number, off: number): P2 => { const q = onWall(v, w.index, along), x = wallAxes(v, w.index, along).out; return [q[0] * s + x[0] * off, q[1] * s + x[1] * off]; };
      if (many) cuts.forEach((c, j) => {
        sheet.line([out(c, recess + t * 0.5), out(c, recess + t * 1.1)], t * 0.08, 'dim');
        if (j) sheet.text(out((c + cuts[j - 1]) / 2, recess + t * 1.5), formatLength(c - cuts[j - 1], unit), t * 0.8);
      });
      const mid = onWall(v, w.index, w.length / 2), n = wallAxes(v, w.index).out;
      const p = out(w.length / 2, recess + t * (many ? 3.4 : 2.2));
      sheet.line([many ? out(w.length / 2, recess + t * 2.2) : at(mid), p], t * 0.08, 'dim');
      const anchor = n[0] > 0.3 ? 'start' : n[0] < -0.3 ? 'end' : 'middle';
      const drop = n[1] < -0.3 ? -t * 1.3 : t * 0.4;
      sheet.text([p[0], p[1] + drop], `Curve ${formatLength(w.length, unit)}${m}`, t, { anchor });
      sheet.text([p[0], p[1] + drop + t * 1.25], `R ${formatLength(w.radius!, unit)}`, t, { anchor });
      continue;
    }
    const { out } = wallAxes(v, w.index);
    const recess = Math.max(0, ...v.niches.filter((n) => n.wall === w.index).map((n) => n.depth)) * s;
    const place = (along: number, off: number): P2 => {
      const p = onWall(v, w.index, along);
      return [p[0] * s + out[0] * off, p[1] * s + out[1] * off];
    };
    const cuts = stops(v, w.index), first = recess + t * 1.6;
    if (cuts.length > 2) for (let j = 1; j < cuts.length; j++) {
      sheet.dim(place(cuts[j - 1], first), place(cuts[j], first), out, formatLength(cuts[j] - cuts[j - 1], unit), t * 0.9);
    }
    const last = cuts.length > 2 ? first + t * 2.3 : first;
    sheet.dim(place(0, last), place(w.length, last), out, formatLength(w.length, unit) + m, t);
  }
  for (const n of v.niches) {
    if (!v.walls[n.wall]) continue;
    const x = n.offset + n.width, { u } = wallAxes(v, n.wall, x), g = t * 0.9 / s;
    sheet.dim(at(onWall(v, n.wall, x + g)), at(onWall(v, n.wall, x + g, n.depth)), u, formatLength(n.depth, unit), t * 0.85);
  }
  if (st.numbers) v.corners.forEach((c, i) => sheet.dot(at(c), t * 0.72, String(i + 1)));

  sheet.layer = 'TEXT';
  const mid = middle(v), sum = totals(v);
  sheet.text([mid[0] * s, mid[1] * s - t * 1.3], v.name, t * 1.25, { bold: true });
  sheet.text([mid[0] * s, mid[1] * s + t * 0.3], areaText(sum.floor, unit), t * 1.1);
  sheet.text([mid[0] * s, mid[1] * s + t * 1.8], `Ceiling ${heightText(sum, unit)}`, t * 0.95);
  return sheet.done();
}

/** A point inside the room with space around it, so the label stays clear of the walls. */
function middle(v: Shown): P2 {
  const poly = outline(v);
  const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  let best: P2 = [(x0 + x1) / 2, (z0 + z1) / 2], room = -Infinity;
  for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) {
    const p: P2 = [x0 + ((x1 - x0) * i) / 24, z0 + ((z1 - z0) * j) / 24];
    let inside = false, gap = Infinity;
    poly.forEach((a, k) => {
      const b = poly[(k + 1) % poly.length];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1;
      const q = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2));
      // Text is wide, so space to the sides counts for less than space above and below.
      gap = Math.min(gap, Math.hypot((p[0] - a[0] - q * (b[0] - a[0])) * 0.6, p[1] - a[1] - q * (b[1] - a[1])));
    });
    // Columns, beams and ceiling heights have labels of their own to stay clear of.
    const busy: { x: number; z: number; r: number }[] = [...[...v.columns, ...v.beams].flatMap((c) => [-0.4, -0.2, 0, 0.2, 0.4].map((k) => ({ x: c.x + Math.cos(c.angle) * c.w * k, z: c.z + Math.sin(c.angle) * c.w * k, r: Math.max(c.d / 2, c.w / 10) }))), ...(v.ceiling?.spots ?? []).map((q) => ({ ...q, r: 0.1 }))];
    for (const c of busy) gap = Math.min(gap, Math.hypot((p[0] - c.x) * 0.6, p[1] - c.z) - c.r);
    if (inside && gap > room) { room = gap; best = p; }
  }
  return best;
}

/** One wall seen from inside the room. Curved walls are drawn unrolled. */
export function wallDrawing(v: Shown, i: number, st: Style): Drawing {
  const { s, text: t, unit } = st;
  const sheet = new Sheet(), w = v.walls[i], L = w.length * s, profile = profileOf(v, i), H = Math.max(...profile.map((p) => p[1])) * s;
  // Seen from inside, walking the outline clockwise on screen puts the wall's start on the left.
  const flip = v.outwards === -1;
  const X = (along: number) => (flip ? w.length - along : along) * s, Y = (up: number) => H - up * s;
  sheet.line([[X(0), H], ...profile.map(([x, h]): P2 => [X(x), Y(h)]), [X(w.length), H]], t * 0.3, 'ink', { closed: true, fill: 'paper' });
  const items = [...v.openings, ...v.niches].filter((o) => o.wall === i);
  for (const o of items) {
    const niche = 'depth' in o, rise = niche ? 0 : o.rise ?? 0, x = X(o.offset + o.width / 2), y0 = Y(o.sill + o.height), y1 = Y(o.sill);
    sheet.layer = niche ? 'FEATURES' : 'OPENINGS';
    sheet.line([[X(o.offset), y1], ...archStops(o).map((q): P2 => [X(q), Y(topAt(o, q))]), [X(o.offset + o.width), y1]], t * 0.14, 'ink', { closed: true, fill: 'glass', dash: niche });
    sheet.layer = 'TEXT';
    sheet.text([x, (y0 + y1) / 2 - t * 0.6], niche ? 'Niche' : openingNames[o.kind], t * 0.85, { ink: 'muted' });
    sheet.text([x, (y0 + y1) / 2 + t * 0.6], `${formatLength(o.width, unit)} × ${formatLength(o.height, unit)}`, t * 0.85);
    if (rise) sheet.dim([X(o.offset + o.width * 0.04), y1], [X(o.offset + o.width * 0.04), Y(topAt(o, o.offset))], [flip ? -1 : 1, 0], formatLength(o.height - rise, unit), t * 0.8);
    if (o.sill > 0.01) sheet.dim([x, y1], [x, H], [1, 0], formatLength(o.sill, unit), t * 0.85);
  }
  const cuts = stops(v, i);
  if (cuts.length > 2) for (let j = 1; j < cuts.length; j++) {
    const [a, b] = [X(cuts[j - 1]), X(cuts[j])].sort((p, q) => p - q);
    sheet.dim([a, H + t * 1.6], [b, H + t * 1.6], [0, 1], formatLength(cuts[j] - cuts[j - 1], unit), t * 0.9);
  }
  const low = H + t * (cuts.length > 2 ? 3.9 : 1.6);
  sheet.dim([0, low], [L, low], [0, 1], formatLength(w.length, unit) + mark[w.source], t);
  const left = heightOn(profile, flip ? w.length : 0), right = heightOn(profile, flip ? 0 : w.length);
  sheet.dim([-t * 1.6, Y(left)], [-t * 1.6, H], [-1, 0], formatLength(left, unit), t);
  if (v.roof) sheet.dim([L + t * 1.6, Y(right)], [L + t * 1.6, H], [1, 0], formatLength(right, unit), t);
  for (const [x, h] of profile.slice(1, -1)) sheet.dim([X(x), Y(h)], [X(x), H], [1, 0], formatLength(h, unit), t * 0.85);
  sheet.layer = 'TEXT';
  sheet.text([0, -t * 1.2], `Wall ${wallName(i, v.walls.length)}${w.bulge ? ', curved, shown flat' : ''}`, t * 1.05, { anchor: 'start', bold: true });
  return sheet.done();
}

/** Page units per metre so the drawing fits a box. Text does not shrink with the room, hence the margin. */
export function fitScale(v: Shown, width: number, height: number, text: number, draw: (s: number) => Drawing): number {
  const xs = v.walls.flatMap((w) => w.points.map((p) => p[0])), zs = v.walls.flatMap((w) => w.points.map((p) => p[1]));
  let s = Math.min(width / (Math.max(...xs) - Math.min(...xs) || 1), height / (Math.max(...zs) - Math.min(...zs) || 1));
  for (let i = 0; i < 12; i++) {
    const { box } = draw(s);
    const k = Math.min(width / box.w, height / box.h);
    if (k >= 1 && k < 1.02) break;
    s *= k > 1 ? Math.min(k, 1.3) : Math.max(k * 0.99, 0.5);
  }
  return s;
}
