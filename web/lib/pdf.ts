import fontkit from '@pdf-lib/fontkit';
import { degrees, PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { legend, planDrawing, wallDrawing, type Drawing } from '../../shared/src/drawing.ts';
import { areaText, ceilingSlope, heightText, lengthText, openingNames, problems, show, totals, volumeText, wallName, type Room, type Unit } from '../../shared/src/model.ts';

const MM = 72 / 25.4;
const PAPER = { A4: [297 * MM, 210 * MM], A3: [420 * MM, 297 * MM] } as const;
const SCALES = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 500, 1000];
const perMetre = (scale: number) => (1000 * MM) / scale;
const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const inks = { ink: hex('#16202b'), dim: hex('#b93a0a'), muted: hex('#4a5764'), paper: rgb(1, 1, 1), glass: hex('#dce1e4') };
export type Fonts = { normal: ArrayBuffer | Uint8Array; bold: ArrayBuffer | Uint8Array; ethiopic: ArrayBuffer | Uint8Array };
type Face = { normal: PDFFont; bold: PDFFont; ethiopic: PDFFont; sets: Map<PDFFont, Set<number>> };

/** Splits text by the font that can draw it. Letters no font has are shown as "?". */
function runs(f: Face, s: string, bold?: boolean): { font: PDFFont; s: string }[] {
  const main = bold ? f.bold : f.normal, out: { font: PDFFont; s: string }[] = [];
  for (const ch of s.replace(/\s/g, ' ')) {
    const code = ch.codePointAt(0)!;
    const font = f.sets.get(main)!.has(code) ? main : f.sets.get(f.ethiopic)!.has(code) ? f.ethiopic : null;
    const last = out[out.length - 1], use = font ?? main, c = font ? ch : '?';
    if (last?.font === use) last.s += c; else out.push({ font: use, s: c });
  }
  return out;
}
const widthOf = (f: Face, s: string, size: number, bold?: boolean) => runs(f, s, bold).reduce((w, r) => w + r.font.widthOfTextAtSize(r.s, size), 0);

function write(page: PDFPage, f: Face, s: string, x: number, y: number, size: number, o: { bold?: boolean; ink?: keyof typeof inks; angle?: number } = {}) {
  const a = o.angle ?? 0;
  for (const r of runs(f, s, o.bold)) {
    page.drawText(r.s, { x, y, size, font: r.font, color: inks[o.ink ?? 'ink'], rotate: degrees((a * 180) / Math.PI) });
    const w = r.font.widthOfTextAtSize(r.s, size);
    x += w * Math.cos(a); y += w * Math.sin(a);
  }
}

/** Paints a shared drawing with its box's top left corner at (left, top). PDF y runs upwards. */
function paint(page: PDFPage, f: Face, d: Drawing, left: number, top: number) {
  const X = (x: number) => left + x - d.box.x, Y = (y: number) => top - (y - d.box.y);
  for (const s of d.shapes) {
    if (s.k === 'line') {
      // drawSvgPath flips y itself, so give it page positions measured down from the top.
      const path = `M${s.pts.map((p) => `${X(p[0]).toFixed(3)} ${(-Y(p[1])).toFixed(3)}`).join('L')}${s.closed ? 'Z' : ''}`;
      page.drawSvgPath(path, { x: 0, y: 0, borderColor: inks[s.ink], borderWidth: s.w, color: s.fill && inks[s.fill], borderDashArray: s.dash ? [s.w * 5, s.w * 4] : undefined });
    } else if (s.k === 'text') {
      const w = widthOf(f, s.s, s.size, s.bold), back = s.anchor === 'middle' ? w / 2 : s.anchor === 'end' ? w : 0, a = -s.angle, down = s.size * 0.35;
      write(page, f, s.s, X(s.x) - back * Math.cos(a) + down * Math.sin(a), Y(s.y) - back * Math.sin(a) - down * Math.cos(a), s.size, { bold: s.bold, ink: s.ink, angle: a });
    }
  }
}

export async function roomPdf(room: Room, project: string, unit: Unit, paper: 'A4' | 'A3', fonts: Fonts): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const [normal, bold, ethiopic] = await Promise.all([fonts.normal, fonts.bold, fonts.ethiopic].map((b) => pdf.embedFont(b, { subset: true })));
  const f: Face = { normal, bold, ethiopic, sets: new Map([normal, bold, ethiopic].map((x) => [x, new Set(x.getCharacterSet())])) };
  pdf.setTitle(`${room.name}, ${project}`);
  const v = show(room), t = totals(v), [W, H] = PAPER[paper], edge = 12 * MM, text = 8;

  const now = new Date(), today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((x) => String(x).padStart(2, '0')).join('-');

  const newPage = (title: string, scale: number) => {
    const page = pdf.addPage([W, H]);
    write(page, f, title, edge, H - edge - 12, 15, { bold: true });
    write(page, f, `${project}   ${today}   Scale 1:${scale} on ${paper}. Print at 100%.`, edge, H - edge - 27, 9, { ink: 'muted' });
    write(page, f, legend, edge, edge + 11, 7.5, { ink: 'muted' });
    write(page, f, `${room.capture ? 'Measured with a phone camera' : 'Drawn by hand'}. Check with a tape or laser before ordering, cutting or building. Not for structural or legal use.`, edge, edge, 7.5, { ink: 'muted' });
    // Scale bar, so a badly scaled print is easy to spot.
    const unitLen = scale <= 25 ? 0.5 : scale <= 100 ? 1 : 5, l = unitLen * perMetre(scale), x = W - edge - l, y = edge + 4;
    page.drawLine({ start: { x, y }, end: { x: x + l, y }, thickness: 1, color: inks.ink });
    for (const q of [x, x + l]) page.drawLine({ start: { x: q, y: y - 3 }, end: { x: q, y: y + 3 }, thickness: 1, color: inks.ink });
    const label = `${unitLen} m`;
    write(page, f, label, x + l / 2 - widthOf(f, label, 7.5) / 2, y + 5, 7.5);
    return page;
  };
  const top = H - edge - 40, bottom = edge + 26, facts = 165;

  // The largest standard scale that fits.
  const plan = (n: number) => planDrawing(v, { s: perMetre(n), text, unit });
  const fits = (d: Drawing, w: number, h: number) => d.box.w <= w && d.box.h <= h;
  const scale = SCALES.find((n) => fits(plan(n), W - 2 * edge - facts, top - bottom)) ?? SCALES[SCALES.length - 1];
  const page = newPage(room.name, scale), d = plan(scale);
  paint(page, f, d, edge + (W - 2 * edge - facts - d.box.w) / 2, top - (top - bottom - d.box.h) / 2);

  let y = top - 6;
  const x = W - edge - facts + 14;
  const heading = (s: string) => { y -= 8; write(page, f, s, x, y, 10, { bold: true }); y -= 15; };
  const fact = (a: string, b: string) => {
    if (y < bottom) return;
    write(page, f, a, x, y, 8.5);
    write(page, f, b, W - edge - widthOf(f, b, 8.5, true), y, 8.5, { bold: true });
    y -= 13;
  };
  heading('Totals');
  fact('Floor area', areaText(t.floor, unit)); fact('Perimeter', lengthText(t.perimeter, unit)); fact('Ceiling height', heightText(t, unit));
  const slope = ceilingSlope(v);
  if (slope) fact('Ceiling slope', `${((slope * 180) / Math.PI).toFixed(1)}°`);
  fact('Walls, less openings', areaText(t.wallsNet, unit)); fact('Volume', volumeText(t.volume, unit));
  if (v.openings.length + v.niches.length + v.columns.length + v.beams.length) heading('Openings and features');
  for (const o of v.openings) fact(`${openingNames[o.kind]}, wall ${wallName(o.wall, v.walls.length)}`, `${lengthText(o.width, unit)} × ${lengthText(o.height, unit)}`);
  for (const n of v.niches) fact(`Niche, wall ${wallName(n.wall, v.walls.length)}`, `${lengthText(n.width, unit)} × ${lengthText(n.height, unit)}`), fact('   Depth', lengthText(n.depth, unit));
  for (const c of v.columns) fact('Column', `${lengthText(c.w, unit)} × ${lengthText(c.d, unit)}`);
  for (const b of v.beams) fact('Beam, width × depth', `${lengthText(b.d, unit)} × ${lengthText(b.drop, unit)}`);
  heading('How it was measured');
  fact('Tape check', room.check ? `Wall ${wallName(room.check.wall, v.walls.length)}` : 'None');
  if (room.capture?.closing) fact('Closing gap', lengthText(room.capture.gap, unit));
  if (problems(v).length) fact('Unresolved problems', String(problems(v).length));

  // Wall views share one scale and flow across as many pages as they need.
  const wall = (i: number, n: number) => wallDrawing(v, i, { s: perMetre(n), text, unit });
  const all = v.walls.map((w) => w.index);
  const ws = SCALES.find((n) => n >= 25 && all.every((i) => fits(wall(i, n), W - 2 * edge, top - bottom))) ?? SCALES[SCALES.length - 1];
  let sheet: PDFPage | null = null, cx = edge, cy = top, rowH = 0;
  for (const i of all) {
    const w = wall(i, ws);
    if (sheet && cx + w.box.w > W - edge + 0.01) { cx = edge; cy -= rowH + 16; rowH = 0; }
    if (!sheet || cy - w.box.h < bottom - 0.01) { sheet = newPage(`${room.name}: walls seen from inside`, ws); cx = edge; cy = top; rowH = 0; }
    paint(sheet, f, w, cx, cy);
    cx += w.box.w + 22;
    rowH = Math.max(rowH, w.box.h);
  }
  return pdf.save();
}
