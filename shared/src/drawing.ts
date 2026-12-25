import { signedArea, type P2 } from './geometry.ts';
import { areaText, columnCorners, formatLength, lengthText, onWall, outline, wallAxes, wallName, type Shown, type Unit } from './model.ts';

// One drawing, three outputs: the web page, the phone screen and the PDF all paint these shapes.
// Coordinates are page units with y down. The caller picks `s`, the page units per metre.

export type Ink = 'ink' | 'dim' | 'muted' | 'paper' | 'glass';
export type Shape =
  | { k: 'line'; pts: P2[]; w: number; ink: Ink; closed?: boolean; fill?: Ink; dash?: boolean }
  | { k: 'text'; x: number; y: number; s: string; size: number; angle: number; anchor: 'start' | 'middle' | 'end'; ink: Ink; bold?: boolean }
  | { k: 'dot'; x: number; y: number; r: number; s: string };
export type Drawing = { shapes: Shape[]; box: { x: number; y: number; w: number; h: number } };
export type Style = { s: number; text: number; unit: Unit; numbers?: boolean };

/** Marks on lengths: T is a tape reading, * is camera only. Corrected lengths carry no mark. */
export const legend = 'T: tape reading.  *: camera only.  No mark: corrected by the tape check, or drawn by hand.';
const mark = { tape: ' T', camera: '*', corrected: '', drawn: '' } as const;

class Sheet {
  shapes: Shape[] = [];
  private x0 = Infinity; private y0 = Infinity; private x1 = -Infinity; private y1 = -Infinity;
  private grow(x: number, y: number, r = 0) {
    this.x0 = Math.min(this.x0, x - r); this.x1 = Math.max(this.x1, x + r);
    this.y0 = Math.min(this.y0, y - r); this.y1 = Math.max(this.y1, y + r);
  }
  line(pts: P2[], w: number, ink: Ink, more: { closed?: boolean; fill?: Ink; dash?: boolean } = {}) {
    pts.forEach((p) => this.grow(p[0], p[1], w));
    this.shapes.push({ k: 'line', pts, w, ink, ...more });
  }
  text(p: P2, s: string, size: number, more: Partial<{ angle: number; anchor: 'start' | 'middle' | 'end'; ink: Ink; bold: boolean }> = {}) {
    const angle = more.angle ?? 0, anchor = more.anchor ?? 'middle', l = s.length * size * 0.56;
    const [from, to] = anchor === 'middle' ? [-l / 2, l / 2] : anchor === 'start' ? [0, l] : [-l, 0];
    for (const d of [from, to]) this.grow(p[0] + d * Math.cos(angle), p[1] + d * Math.sin(angle), size);
    this.shapes.push({ k: 'text', x: p[0], y: p[1], s, size, angle, anchor, ink: more.ink ?? 'ink', bold: more.bold });
  }
  dot(p: P2, r: number, s: string) { this.grow(p[0], p[1], r); this.shapes.push({ k: 'dot', x: p[0], y: p[1], r, s }); }
  /** Dimension line from a to b, with its text on the `out` side. */
  dim(a: P2, b: P2, out: P2, s: string, t: number) {
    this.line([a, b], t * 0.08, 'dim');
    for (const p of [a, b]) this.line([[p[0] - out[0] * t * 0.4, p[1] - out[1] * t * 0.4], [p[0] + out[0] * t * 0.4, p[1] + out[1] * t * 0.4]], t * 0.08, 'dim');
    let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    // Upright text reads from the bottom up, as on building drawings.
    if (angle > Math.PI / 2 - 0.01) angle -= Math.PI;
    if (angle < -Math.PI / 2 - 0.01) angle += Math.PI;
    const tight = s.length * t * 0.56 > Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.05;
    this.text([(a[0] + b[0]) / 2 + out[0] * t * 0.85, (a[1] + b[1]) / 2 + out[1] * t * 0.85], s, tight ? t * 0.75 : t, { angle });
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

  for (const n of v.niches.filter((x) => x.sill >= 0.01)) { // above the floor, so shown dashed
    const e = n.offset + n.width;
    sheet.line([onWall(v, n.wall, n.offset), onWall(v, n.wall, n.offset, n.depth), onWall(v, n.wall, e, n.depth), onWall(v, n.wall, e)].map(at), t * 0.12, 'ink', { dash: true });
  }
  for (const o of v.openings) {
    if (!v.walls[o.wall] || v.walls[o.wall].bulge) continue;
    const a = onWall(v, o.wall, o.offset), b = onWall(v, o.wall, o.offset + o.width);
    sheet.line([at(a), at(b)], wallW * 1.5, 'paper');
    if (o.kind === 'window') {
      const { out } = wallAxes(v, o.wall), d = wallW * 0.5;
      for (const q of [-d, 0, d]) sheet.line([a, b].map((p): P2 => [p[0] * s + out[0] * q, p[1] * s + out[1] * q]), t * 0.1, 'ink');
    } else {
      const { u, out } = wallAxes(v, o.wall);
      const swing = Array.from({ length: 13 }, (_, i): P2 => {
        const r = (i / 12) * (Math.PI / 2);
        return at([a[0] + o.width * (u[0] * Math.cos(r) - out[0] * Math.sin(r)), a[1] + o.width * (u[1] * Math.cos(r) - out[1] * Math.sin(r))]);
      });
      sheet.line([at(a), swing[12]], t * 0.16, 'ink');
      sheet.line(swing, t * 0.08, 'ink');
    }
  }
  for (const c of v.columns) {
    sheet.line(columnCorners(c).map(at), t * 0.16, 'ink', { closed: true, fill: 'glass' });
    sheet.text([c.x * s, c.z * s + Math.hypot(c.w, c.d) * s * 0.5 + t * 0.8], `${formatLength(c.w, unit)} × ${formatLength(c.d, unit)}`, t * 0.85);
  }

  for (const w of v.walls) {
    const m = mark[w.source];
    if (w.bulge) {
      const mid = w.points[w.points.length >> 1], away = Math.sign(w.bulge);
      const n: P2 = [((w.b[1] - w.a[1]) / w.chord) * away, (-(w.b[0] - w.a[0]) / w.chord) * away];
      // Keep the label outside the room whichever way the wall bends.
      const side = away === v.outwards ? 1 : -1;
      const p: P2 = [mid[0] * s + n[0] * side * t * 2.2, mid[1] * s + n[1] * side * t * 2.2];
      sheet.line([at(mid), p], t * 0.08, 'dim');
      const anchor = n[0] * side > 0.3 ? 'start' : n[0] * side < -0.3 ? 'end' : 'middle';
      const drop = n[1] * side < -0.3 ? -t * 1.3 : t * 0.4;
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
    if (!v.walls[n.wall] || v.walls[n.wall].bulge) continue;
    const { u } = wallAxes(v, n.wall), x = n.offset + n.width, g = t * 0.9 / s;
    sheet.dim(at(onWall(v, n.wall, x + g)), at(onWall(v, n.wall, x + g, n.depth)), u, formatLength(n.depth, unit), t * 0.85);
  }
  if (st.numbers) v.corners.forEach((c, i) => sheet.dot(at(c), t * 0.72, String(i + 1)));

  const mid = middle(outline(v));
  sheet.text([mid[0] * s, mid[1] * s - t * 1.3], v.name, t * 1.25, { bold: true });
  sheet.text([mid[0] * s, mid[1] * s + t * 0.3], areaText(floorArea(v), unit), t * 1.1);
  sheet.text([mid[0] * s, mid[1] * s + t * 1.8], `Ceiling ${lengthText(v.height, unit)}`, t * 0.95);
  return sheet.done();
}

const floorArea = (v: Shown) => {
  const niches = v.niches.filter((n) => n.sill < 0.01).reduce((a, n) => a + n.width * n.depth, 0);
  return Math.abs(signedArea(v.corners, v.bulges)) + niches - v.columns.reduce((a, c) => a + c.w * c.d, 0);
};

/** A point inside the room with space around it, so the label stays clear of the walls. */
function middle(poly: P2[]): P2 {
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
    if (inside && gap > room) { room = gap; best = p; }
  }
  return best;
}

/** One wall seen from inside the room. Curved walls are drawn unrolled. */
export function wallDrawing(v: Shown, i: number, st: Style): Drawing {
  const { s, text: t, unit } = st;
  const sheet = new Sheet(), w = v.walls[i], L = w.length * s, H = v.height * s;
  // Seen from inside, walking the outline clockwise on screen puts the wall's start on the left.
  const flip = v.outwards === -1;
  const X = (along: number) => (flip ? w.length - along : along) * s;
  const box = (o: { offset: number; width: number; height: number; sill: number }): P2[] => {
    const a = X(o.offset), b = X(o.offset + o.width), top = H - (o.sill + o.height) * s, low = H - o.sill * s;
    return [[a, top], [b, top], [b, low], [a, low]];
  };
  sheet.line([[0, 0], [L, 0], [L, H], [0, H]], t * 0.3, 'ink', { closed: true, fill: 'paper' });
  const items = w.bulge ? [] : [...v.openings, ...v.niches].filter((o) => o.wall === i);
  for (const o of items) {
    const p = box(o), x0 = Math.min(p[0][0], p[1][0]), x1 = Math.max(p[0][0], p[1][0]), y0 = p[0][1], y1 = p[2][1];
    sheet.line(p, t * 0.14, 'ink', { closed: true, fill: 'glass', dash: 'depth' in o });
    const label = 'depth' in o ? 'Niche' : o.kind === 'door' ? 'Door' : 'Window';
    sheet.text([(x0 + x1) / 2, (y0 + y1) / 2 - t * 0.6], label, t * 0.85, { ink: 'muted' });
    sheet.text([(x0 + x1) / 2, (y0 + y1) / 2 + t * 0.6], `${formatLength(o.width, unit)} × ${formatLength(o.height, unit)}`, t * 0.85);
    if (o.sill > 0.01) sheet.dim([(x0 + x1) / 2, y1], [(x0 + x1) / 2, H], [1, 0], formatLength(o.sill, unit), t * 0.85);
  }
  const cuts = w.bulge ? [0, w.length] : stops(v, i);
  if (cuts.length > 2) for (let j = 1; j < cuts.length; j++) {
    const [a, b] = [X(cuts[j - 1]), X(cuts[j])].sort((p, q) => p - q);
    sheet.dim([a, H + t * 1.6], [b, H + t * 1.6], [0, 1], formatLength(cuts[j] - cuts[j - 1], unit), t * 0.9);
  }
  const low = H + t * (cuts.length > 2 ? 3.9 : 1.6);
  sheet.dim([0, low], [L, low], [0, 1], formatLength(w.length, unit) + mark[w.source], t);
  sheet.dim([-t * 1.6, 0], [-t * 1.6, H], [-1, 0], formatLength(v.height, unit), t);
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
