import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/geometry.ts';
import * as M from '../src/model.ts';
import * as D from '../src/drawing.ts';
import * as S from '../src/sync.ts';
import * as C from '../src/ceiling.ts';
import * as X from '../src/exports.ts';
import * as R from '../src/roomplan.ts';
import { writeFileSync } from 'node:fs';
import type { P2, V3 } from '../src/geometry.ts';

const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const aim = (from: V3, to: V3): V3 => { const d = G.sub3(to, from), l = G.len3(d); return [d[0] / l, d[1] / l, d[2] / l]; };

/** The living room from the agreed mockups: 5.20 x 4.00, one rounded corner, a niche, a door and a window. */
export const living = (over: Partial<M.Room> = {}): M.Room => ({
  projectId: 'p', name: 'Living room', createdAt: '2026-12-25T00:00:00Z',
  corners: [[0, 0], [5.2, 0], [5.2, 2.8], [4, 4], [0, 4]], bulges: [0, 0, Math.tan(Math.PI / 8), 0, 0], height: 2.8,
  openings: [
    { id: 'w', kind: 'window', wall: 1, offset: 0.6, width: 1.6, height: 1.2, sill: 0.9 },
    { id: 'd', kind: 'door', wall: 4, offset: 0.4, width: 0.9, height: 2.1, sill: 0 },
  ],
  niches: [{ id: 'n', wall: 0, offset: 1.9, width: 1.4, height: 2.8, sill: 0, depth: 0.4 }],
  columns: [], check: null, taped: [], capture: null, ...over,
});

test('the mockup room gives the numbers on the mockup', () => {
  const v = M.show(living()), t = M.totals(v);
  assert.equal(t.floor.toFixed(2), '21.05');
  assert.equal(t.perimeter.toFixed(2), '18.68');
  assert.equal(t.wallsNet.toFixed(2), '48.51');
  assert.equal(t.volume.toFixed(2), '58.94');
  assert.equal(v.walls[2].length.toFixed(2), '1.88');
  near(v.walls[2].radius!, 1.2);
  near(v.walls[2].sweep, Math.PI / 2);
  assert.deepEqual(M.problems(v), []);
});

test('totals are the same whichever way round the corners were tapped', () => {
  const r = living(), n = 5;
  const back: M.Room = {
    ...r, corners: [...r.corners].reverse(),
    bulges: r.bulges.map((_, i) => -r.bulges[(2 * n - 2 - i) % n]),
    niches: [{ ...r.niches[0], wall: 3 }],
    openings: [{ ...r.openings[0], wall: 2 }, { ...r.openings[1], wall: 4 }],
  };
  const a = M.totals(M.show(r)), b = M.totals(M.show(back));
  for (const k of ['floor', 'perimeter', 'wallsNet', 'volume'] as const) near(a[k], b[k]);
  near(Math.abs(G.signedArea(M.outline(M.show(back)))), a.floor, 0.01);
});

test('arcs: half circle, inward curve and points on the arc', () => {
  const half = G.arcOf([0, 0], [2, 0], 1);
  near(half.radius, 1); near(half.length, Math.PI); near(half.centre[0], 1); near(half.centre[1], 0);
  assert.ok(half.points[half.points.length >> 1][1] < -0.99, 'positive leans towards [dz, -dx]');
  const inward = G.arcOf([0, 0], [2, 0], -0.4);
  inward.points.forEach((p) => near(G.dist(p, inward.centre), inward.radius));
  assert.ok(inward.points[4][1] > 0);
});

test('fitting recovers shallow, quarter and more-than-half arcs on both sides', () => {
  for (const g of [0.05, -0.2, Math.tan(Math.PI / 8), -0.9, 1.6]) {
    const pts = G.arcOf([1, 2], [3, 1], g).points, n = pts.length;
    const f = G.fitArc([1, 2], [3, 1], [pts[n >> 2], pts[n >> 1], pts[(3 * n) >> 2]]);
    near(f.bulge, g, 1e-6); assert.ok(f.miss < 0.002);
  }
  const wavy = G.fitArc([0, 0], [4, 0], [[1, -0.4], [2, 0.3], [3, -0.4]]);
  assert.ok(wavy.miss > 0.2, 'a shape that is not an arc is reported');
});

test('a curve measured in 3D on a tilted surface', () => {
  const pts = G.arcOf([0, 0], [1.7, 0], 0.4142).points.map(([x, y]): V3 => [x, y * 0.6, y * 0.8]);
  const r = G.curveThrough([pts[0], pts[5], pts[11], pts[pts.length - 1]])!;
  near(r.length, G.arcOf([0, 0], [1.7, 0], 0.4142).length, 1e-4);
  assert.equal(G.curveThrough([[0, 0, 0], [1, 0, 0], [2, 0, 0]])!.radius, null);
});

test('area of a tilted rectangle', () => {
  const r = G.surfaceArea([[0, 0, 0], [3, 0, 0], [3, 1.2, 1.6], [0, 1.2, 1.6]]);
  near(r.area, 6); near(r.perimeter, 10); near(r.offPlane, 0);
});

test('aiming at a wall gives the distance along it and the height', () => {
  const pos: V3 = [2, 0.1, 2.5], a: P2 = [0, 0], b: P2 = [5, 0];
  const r = G.wallPoint(pos, aim(pos, [3.3, 0.9 - 1.4, 0]), -1.4, a, b)!;
  near(r.along, 3.3); near(r.up, 0.9);
  assert.equal(G.wallPoint(pos, aim(pos, [2, 0, 5]), -1.4, a, b), null, 'behind');
  assert.equal(G.wallPoint(pos, [1, 0, 0], -1.4, a, b), null, 'along the wall');
});

test('hidden corner is where the two walls meet', () => {
  const p = G.lineCrossing([1, 0], [2, 0], [4, 1], [4, 3])!;
  near(p[0], 4); near(p[1], 0);
  assert.equal(G.lineCrossing([0, 0], [1, 0], [0, 1], [1, 1.02]), null);
});

test('tape check rescales everything and can be undone', () => {
  const big = living({ corners: living().corners.map(([x, z]) => [x * 1.03, z * 1.03] as P2) });
  const fixed = M.setCheck(big, 0, 5.2);
  const v = M.show(fixed);
  near(v.walls[3].length, 4); near(v.walls[2].length, 1.2 * Math.PI / 2);
  assert.deepEqual(v.walls.map((w) => w.source), ['tape', 'corrected', 'corrected', 'corrected', 'corrected']);
  assert.deepEqual(M.setCheck(fixed, null), big);
});

test('typing a wall length keeps square corners and the scale', () => {
  const box = living({ corners: [[0, 0], [5, 0], [5, 4], [0, 4]], bulges: [0, 0, 0, 0], niches: [], openings: [] });
  const v = M.show(M.setWallLength(box, 0, 5.5));
  assert.deepEqual(v.corners, [[0, 0], [5.5, 0], [5.5, 4], [0, 4]]);
  const checked = M.setWallLength(M.setCheck(box, 1, 4.2), 0, 6);
  near(M.scaleOf(checked), 1.05);
  near(M.show(checked).walls[0].length, 6); near(M.show(checked).walls[1].length, 4.2);
  const moved = M.moveCorner(checked, 1, [6.1, 0]);
  near(M.scaleOf(moved), 1.05); near(M.show(moved).corners[1][0], 6.1);
  assert.deepEqual(moved.taped, []);
});

test('problems are reported', () => {
  const v = (o: Partial<M.Room>) => M.problems(M.show(living(o))).join(' ');
  assert.match(v({ corners: [[0, 0], [5.2, 4], [5.2, 0], [4, 4], [0, 4]], bulges: [0, 0, 0, 0, 0] }), /cross/);
  assert.match(v({ openings: [{ id: 'x', kind: 'door', wall: 1, offset: 2.5, width: 0.9, height: 2.1, sill: 0 }] }), /past the end/);
  assert.match(v({ openings: [{ id: 'x', kind: 'door', wall: 2, offset: 1.2, width: 0.9, height: 2.1, sill: 0 }] }), /past the end/);
  assert.equal(v({ openings: [{ id: 'x', kind: 'door', wall: 2, offset: 0.1, width: 0.9, height: 2.1, sill: 0 }] }), '');
  assert.match(v({ openings: [{ id: 'x', kind: 'door', wall: 0, offset: 1, width: 1, height: 2.1, sill: 0 }] }), /overlap/);
});

test('units', () => {
  assert.equal(M.formatLength(1.8849, 'm'), '1.88');
  assert.equal(M.formatLength(1.205, 'cm'), '120.5');
  assert.equal(M.formatLength(0.3048 * 6 - 0.0001, 'ft'), `6'0"`);
  assert.equal(M.formatLength(2.8, 'ft'), `9'2"`);
});

test('typed lengths', () => {
  assert.equal(M.parseLength(' 4,25 ', 'm'), 4.25);
  assert.equal(M.parseLength('425', 'cm'), 4.25);
  near(M.parseLength(`9' 6"`, 'ft')!, 9.5 * 0.3048); near(M.parseLength('9.5', 'ft')!, 9.5 * 0.3048); near(M.parseLength(`9'2½"`, 'ft')!, 110.5 * 0.0254);
  assert.equal(M.parseLength('0', 'm'), null); assert.equal(M.parseLength('0', 'm', true), 0);
  for (const bad of ['', '-2', '425', '4.2.5', '4m', '1e1']) assert.equal(M.parseLength(bad, 'm'), null, bad);
});

const triArea = (t: M.Triangle) => G.len3(G.cross3(G.sub3(t[1], t[0]), G.sub3(t[2], t[0]))) / 2;
const partArea = (v: M.Shown, name: string) => M.solids(v).find((p) => p.name === name)!.triangles.reduce((s, t) => s + triArea(t), 0);

/** Every stage 2 shape in one room: sloped ceiling with a ridge, an arch, an arched window, a beam. */
export const full = (over: Partial<M.Room> = {}): M.Room => living({
  openings: [...living().openings, { id: 'a', kind: 'arch', wall: 3, offset: 1.2, width: 1.6, height: 2.3, sill: 0, rise: 0.5 }],
  niches: [{ ...living().niches[0], sill: 0.5, height: 1.5 }],
  columns: [{ id: 'c', x: 1.2, z: 3, w: 0.3, d: 0.4, angle: 0.3 }],
  beams: [{ id: 'b', x: 2.6, z: 1.4, w: 5.2, d: 0.25, drop: 0.35, angle: 0 }],
  ceiling: { heights: [2.5, 2.5, 2.7, 2.8, 2.8], spots: [{ id: 's', x: 2.5, z: 2.2, h: 3.1 }, { id: 'e', x: 0.03, z: 2, h: 3 }] }, ...over,
});

test('the 3D shell covers the net wall area and the floor', () => {
  for (const r of [living({ niches: [{ ...living().niches[0], sill: 0.5, height: 1.5 }] }), full()]) {
    const v = M.show(r), t = M.totals(v);
    near(partArea(v, 'Walls'), t.wallsNet, 0.03);
    near(partArea(v, 'Floor'), Math.abs(G.signedArea(v.corners, v.bulges)) + 1.4 * 0.4, 0.01);
  }
});

test('arches: areas, shape and fitting', () => {
  const half = { offset: 0, width: 2, height: 3, sill: 0, rise: 1 };
  near(C.openingArea(half), 4 + Math.PI / 2);
  near(C.openingArea({ ...half, rise: 1.5 }), 3 + (Math.PI * 1.5) / 2);
  near(C.openingArea({ ...half, rise: 0 }), 6);
  near(C.topAt(half, 0), 2); near(C.topAt(half, 1), 3);
  for (const rise of [0.2, 0.7, 0.9, 1.3]) {
    const f = C.fitArch(1.6, [0.1, 0.5, 0.8, 1.3].map((x): P2 => [x, 2 + C.archShape(x, 1.6, rise)]))!;
    near(f.rise, rise, 1e-3); near(f.spring, 2, 1e-3); assert.ok(f.miss < 1e-3);
  }
  assert.equal(C.fitArch(1.6, [[0.7, 2], [0.8, 2.1], [0.9, 2]]), null, 'only middle points');
  assert.ok(C.fitArch(1.6, [[0.1, 2.6], [0.8, 2], [1.5, 2.6]])!.miss > 0.2, 'upside down is reported');
});

test('a single slope: volume, wall areas and angle', () => {
  const box = living({ corners: [[0, 0], [6, 0], [6, 4], [0, 4]], bulges: [0, 0, 0, 0], openings: [], niches: [], ceiling: { heights: [2, 2, 3, 3], spots: [] } });
  const v = M.show(box), t = M.totals(v);
  near(t.volume, 60); near(t.wallsNet, 12 + 18 + 2 * 10); near(t.low, 2); near(t.high, 3);
  near(M.ceilingSlope(v)!, Math.atan(0.25)); near(M.heightAt(v, [1, 1]), 2.25);
  near(partArea(v, 'Ceiling'), 24 / Math.cos(Math.atan(0.25)));
});

test('a gable: the ridge ends on two walls', () => {
  const v = M.show(living({ corners: [[0, 0], [6, 0], [6, 4], [0, 4]], bulges: [0, 0, 0, 0], openings: [], niches: [],
    ceiling: { heights: [2, 2, 2, 2], spots: [{ id: 'a', x: 5.98, z: 2, h: 3 }, { id: 'b', x: 0.01, z: 2, h: 3 }] } }));
  const t = M.totals(v);
  near(t.volume, 60, 1e-6); near(t.wallsNet, 2 * 12 + 2 * 10); near(M.heightAt(v, [3, 2]), 3); near(M.heightAt(v, [3, 1]), 2.5);
  assert.equal(M.ceilingSlope(v), null);
});

test('uneven ceilings: every measured height is kept, in any shape of room', () => {
  const L: P2[] = [[0, 0], [5.2, 0], [5.2, 2.5], [3.2, 2.5], [3.2, 4], [0, 4]];
  for (const corners of [L, [...L].reverse()]) {
    const spots = [[1, 1, 3.2], [2.5, 1.2, 2.9], [4, 1, 3.05], [1.5, 3, 2.6], [2.6, 2, 3]].map(([x, z, h], i) => ({ id: `${i}`, x, z, h }));
    const v = M.show(living({ corners, bulges: L.map(() => 0), openings: [], niches: [], ceiling: { heights: L.map(() => 2.8), spots } }));
    for (const s of spots) near(M.heightAt(v, [s.x, s.z]), s.h);
    const plan = v.roof!.mesh.triangles.reduce((s, t) => { const [a, b, c] = t.map((i) => v.roof!.mesh.points[i]); return s + ((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2; }, 0);
    near(plan, 17.8, 1e-9);
    assert.deepEqual(M.problems(v), []);
  }
});

test('the tape check scales the new shapes too', () => {
  const v = M.show(M.setCheck(full(), 0, 5.2 * 1.02)), b = M.show(full());
  near(v.openings[2].rise!, 0.51); near(v.beams[0].drop, 0.357); near(M.heightAt(v, [2.5 * 1.02, 2.2 * 1.02]), 3.1 * 1.02);
  near(M.totals(v).volume, M.totals(b).volume * 1.02 ** 3, 0.001);
});

test('too-tall openings are found under a slope, and old rooms still load', () => {
  const door = { id: 'x', kind: 'door' as const, wall: 0, offset: 4, width: 1, height: 2.6, sill: 0 };
  assert.match(M.problems(M.show(full({ openings: [door], niches: [] }))).join(), /taller/);
  const { beams, ceiling, ...old } = full();
  assert.equal(M.invalid('room', old), null);
  assert.deepEqual(M.show(old as M.Room).beams, []);
  assert.equal(M.invalid('room', full()), null);
  for (const bad of [{ beams: [{ id: 'b' }] }, { ceiling: { heights: [1], spots: [] } }, { ceiling: { heights: [2, 2, 2, 2, NaN], spots: [] } }, { openings: [{ ...full().openings[2], rise: 9 }] }, { openings: [{ ...door, kind: 'toString' }] }]) assert.ok(M.invalid('room', full(bad as Partial<M.Room>)));
});

/** Openings and a niche on curved walls: one bending outwards, one bending into the room. */
const round = (): M.Room => living({
  corners: [[0, 0], [5.2, 0], [5.2, 2.8], [4, 4], [0, 4]], bulges: [-0.15, 0, Math.tan(Math.PI / 8), 0, 0],
  openings: [{ id: 'd', kind: 'door', wall: 2, offset: 0.1, width: 0.8, height: 2.1, sill: 0 }, { id: 'w', kind: 'window', wall: 0, offset: 0.5, width: 1.5, height: 1.2, sill: 0.9 }],
  niches: [{ id: 'n', wall: 2, offset: 1.1, width: 0.6, height: 2.8, sill: 0, depth: 0.3 }, { id: 'm', wall: 0, offset: 3, width: 1, height: 1, sill: 0, depth: 0.25 }],
});

test('openings and niches follow curved walls', () => {
  const v = M.show(round()), t = M.totals(v);
  assert.deepEqual(M.problems(v), []);
  // An outward curve makes the back of a niche longer, an inward one shorter.
  near(M.nicheSize(v, v.niches[0]).back, 0.6 * 1.5 / 1.2); assert.ok(M.nicheSize(v, v.niches[1]).back < 1);
  near(Math.abs(G.signedArea(M.outline(v))), t.floor, 0.03);
  near(partArea(v, 'Walls'), t.wallsNet, 0.05);
  const loop = M.outline(v), around = loop.reduce((s, p, i) => s + G.dist(p, loop[(i + 1) % loop.length]), 0);
  near(around, t.perimeter, 0.01);
  for (const r of X.wallRuns(v)) assert.ok(r.points.length > 1);
});

test('aiming at a curved wall, from inside and outside the curve', () => {
  for (const [a, b, g] of [[[5.2, 2.8], [4, 4], Math.tan(Math.PI / 8)], [[0, 0], [5.2, 0], -0.15], [[0, 0], [2, 0], 1.4]] as [P2, P2, number][]) {
    const l = G.arcOf(a, b, g).length;
    for (const f of [0.02, 0.3, 0.7, 0.98]) {
      const { p, dir } = G.alongWall(a, b, g, l * f), n: P2 = [dir[1], -dir[0]];
      near(G.distToSegment(p, p, p), 0);
      const pos: V3 = [p[0] + n[0] * -Math.sign(g) * 0.7 + dir[0] * 0.2, 0.1, p[1] + n[1] * -Math.sign(g) * 0.7 + dir[1] * 0.2];
      const hit = G.curvedWallPoint(pos, aim(pos, [p[0], 1.2 - 1.4, p[1]]), -1.4, a, b, g)!;
      near(hit.along, l * f, 1e-6); near(hit.up, 1.2, 1e-6);
    }
  }
  assert.equal(G.curvedWallPoint([4, 0, 2.8], [-1, 0, 0], -1.4, [5.2, 2.8], [4, 4], Math.tan(Math.PI / 8)), null, 'facing away');
});

// ---------- iPhone Pro scans ----------
let ids = 0;
const nextId = () => `id-${++ids}`;
/** Describes a room the way RoomPlan does: loose walls in any order and direction, slightly off. */
function pretendScan(v: M.Shown, o: { noise?: number; skip?: number[]; curveAt?: 'wall' | 'centre'; floorY?: number } = {}): R.Scan {
  let seed = 7;
  const wobble = () => { seed = (seed * 16807) % 2147483647; return ((seed / 2147483647) - 0.5) * 2 * (o.noise ?? 0); }, y = o.floorY ?? -1.4;
  const place = (p: P2, up: number, d: P2) => [d[0], 0, d[1], 0, 0, 1, 0, 0, -d[1], 0, d[0], 0, p[0] + wobble(), y + up, p[1] + wobble(), 1];
  const walls = v.walls.filter((w) => !o.skip?.includes(w.index)).map((w) => {
    const back = w.index % 2 ? -1 : 1, dir = M.wallAxes(v, w.index).u.map((x) => x * back) as P2, mid = M.onWall(v, w.index, w.length / 2), arc = G.arcOf(w.a, w.b, w.bulge);
    const prof = M.profileOf(v, w.index), H = Math.max(...prof.map((p) => p[1])), sloped = prof.some((p) => Math.abs(p[1] - H) > 0.001);
    return { id: `w${w.index}`, m: place(w.bulge && o.curveAt === 'centre' ? arc.centre : mid, H / 2, dir), size: [w.length, H] as [number, number], curve: w.bulge ? { radius: w.radius!, sweep: w.sweep } : null,
      polygon: sloped ? [[-w.length / 2, -H / 2, 0], ...(back > 0 ? prof : [...prof].reverse()).map(([x, h]): V3 => [(x - w.length / 2) * back, h - H / 2, 0]), [w.length / 2, -H / 2, 0]] as V3[] : [] };
  });
  const holes = v.openings.filter((h) => !o.skip?.includes(h.wall)).map((h, i) => ({ id: `h${i}`, kind: h.kind === 'arch' ? 'opening' as const : h.kind, parent: i % 2 ? null : `w${h.wall}`, size: [h.width, h.height] as [number, number],
    m: place(M.onWall(v, h.wall, h.offset + h.width / 2), h.sill + h.height / 2, M.wallAxes(v, h.wall, h.offset + h.width / 2).u) }));
  return { walls: walls.sort((a, b) => (a.id < b.id ? 1 : -1)).sort((a, b) => a.size[0] - b.size[0]), holes };
}
const asRoom = (s: R.Scanned) => M.show(living({ ...s, niches: [], columns: [] }));

test('a scan becomes the same room, wherever the curve is reported from', () => {
  const real = M.show(living({ niches: [] })), t = M.totals(real);
  for (const curveAt of ['wall', 'centre'] as const) {
    const s = R.fromScan(pretendScan(real, { curveAt }), nextId)!, v = asRoom(s), got = M.totals(v);
    for (const k of ['floor', 'perimeter', 'wallsNet', 'volume', 'high'] as const) near(got[k], t[k], 1e-6);
    assert.equal(s.ceiling, null);
    assert.deepEqual(M.problems(v), []);
    const win = v.openings.find((o) => o.kind === 'window')!;
    near(win.sill, 0.9); near(win.width, 1.6); near(v.walls[win.wall].length, 2.8);
    assert.equal(M.invalid('room', living({ ...s, niches: [] })), null);
  }
});

test('a wobbly scan still closes, in awkward shapes too', () => {
  const L: P2[] = [[0, 0], [5.2, 0], [5.2, 2.5], [3.2, 2.5], [3.2, 4], [0, 4]];
  const real = M.show(living({ corners: L, bulges: L.map(() => 0), niches: [], openings: [{ id: 'd', kind: 'arch', wall: 3, offset: 0.3, width: 0.9, height: 2.1, sill: 0 }] }));
  const s = R.fromScan(pretendScan(real, { noise: 0.03 }), nextId)!, v = asRoom(s);
  assert.deepEqual([v.corners.length, s.notes], [6, []]);
  near(M.totals(v).floor, 17.8, 0.5);
  assert.equal(v.openings[0].kind, 'arch'); near(v.walls[v.openings[0].wall].length, 1.5, 0.1);
});

test('sloped walls in a scan become a sloped ceiling with its ridge', () => {
  const real = M.show(living({ corners: [[0, 0], [6, 0], [6, 4], [0, 4]], bulges: [0, 0, 0, 0], openings: [], niches: [], ceiling: { heights: [2, 2, 2, 2], spots: [{ id: 'a', x: 6, z: 2, h: 3 }, { id: 'b', x: 0, z: 2, h: 3 }] } }));
  const v = asRoom(R.fromScan(pretendScan(real), nextId)!);
  near(M.totals(v).volume, 60, 1e-6); near(M.heightAt(v, [3, 2]), 3);
});

test('a scan with a wall missing is closed and says so, and rubbish is refused', () => {
  const box = M.show(living({ corners: [[0, 0], [5, 0], [5, 4], [0, 4]], bulges: [0, 0, 0, 0], niches: [], openings: [] }));
  const s = R.fromScan(pretendScan(box, { skip: [2] }), nextId)!;
  near(M.totals(asRoom(s)).floor, 20, 1e-6); assert.match(s.notes.join(), /did not go all the way round/);
  const extra = pretendScan(box);
  extra.walls.push({ ...extra.walls[0], id: 'far', m: extra.walls[0].m.map((x, i) => (i === 12 ? 30 : x)) });
  assert.match(R.fromScan(extra, nextId)!.notes.join(), /1 wall was left out/);
  assert.equal(R.fromScan({ walls: [], holes: [] }, nextId), null);
  for (const bad of ['', '{}', 'null', '{"walls":[{"id":"a","m":[1],"size":[1,2],"polygon":[]}],"holes":[]}']) assert.equal(R.readScan(bad), null);
  assert.ok(R.readScan(JSON.stringify(extra)));
});

test('DXF and GLB are written for checking by other tools', () => {
  const dir = process.env.EXPORT_DIR;
  for (const [name, r] of [['living', living()], ['full', full({ name: 'ቦሌ %%c "room"' })], ['round', round()]] as const) {
    const v = M.show(r), file = X.roomDxf(v, 'm'), dxf = Buffer.from(file).toString('latin1'), glb = X.roomGlb(v);
    assert.match(dxf, /^0\r\nSECTION/); assert.ok(!/[\x80-\x9f]|NaN|undefined|Infinity/.test(dxf));
    assert.equal(new DataView(glb.buffer).getUint32(8, true), glb.length);
    if (dir) { writeFileSync(`${dir}/${name}.dxf`, file); writeFileSync(`${dir}/${name}.glb`, glb); }
  }
});

test('drawings stay inside their reported box and carry every length', () => {
  const v = M.show(M.setCheck(living(), 0, 5.2));
  const d = D.planDrawing(v, { s: 60, text: 9, unit: 'm', numbers: true });
  const words = d.shapes.flatMap((s) => (s.k === 'text' ? [s.s] : []));
  for (const w of ['5.20 T', '1.90', '1.40', '0.40', '2.80', '0.60', '1.60', 'Curve 1.88', 'R 1.20', '4.00', '0.90', '2.70', '21.05 m²']) assert.ok(words.includes(w), `${w} is missing`);
  for (const s of d.shapes) if (s.k === 'line') for (const [x, y] of s.pts) {
    assert.ok(x >= d.box.x - 1e-6 && x <= d.box.x + d.box.w + 1e-6 && y >= d.box.y - 1e-6 && y <= d.box.y + d.box.h + 1e-6);
  }
  const s = D.fitScale(v, 500, 400, 9, (k) => D.planDrawing(v, { s: k, text: 9, unit: 'm' }));
  const { box } = D.planDrawing(v, { s, text: 9, unit: 'm' });
  assert.ok(box.w <= 500.01 && box.h <= 400.01 && (box.w > 450 || box.h > 360), JSON.stringify(box));
  v.walls.forEach((_, i) => assert.ok(D.wallDrawing(v, i, { s: 60, text: 9, unit: 'cm' }).shapes.length > 3));
});

test('documents from outside are checked', () => {
  assert.equal(M.invalid('room', living()), null);
  assert.equal(M.invalid('project', { name: 'A', type: 'measurements', unit: 'm', createdAt: 'x' }), null);
  assert.equal(M.invalid('measurement', { projectId: 'p', name: 'A', createdAt: 'x', tool: 'curve', points: [[0, 0, 0]], values: { length: 1 } }), null);
  const bad: unknown[] = [null, [], {}, living({ height: NaN }), living({ corners: [[0, 0]] }), living({ bulges: [0] }), living({ taped: [9] }),
    { ...living(), openings: [null] }, { ...living(), openings: [{ ...living().openings[0], wall: 7 }] }, living({ name: 'x'.repeat(81) })];
  for (const b of bad) assert.ok(M.invalid('room', b), JSON.stringify(b)?.slice(0, 80));
  assert.ok(M.invalid('measurement', { projectId: 'p', name: 'A', createdAt: 'x', tool: 'constructor', points: [], values: {} }));
  assert.ok(M.invalid('constructor', living()));
  assert.equal(M.invalid('room', living({ photos: ['photo-0001'] })), null);
  for (const photos of [['../../x'], [1], Array(11).fill('photo-0001')]) assert.ok(M.invalid('room', living({ photos } as Partial<M.Room>)));
});

// ---------- Sync ----------
const item = (rev: number, name: string, over: Partial<S.LocalItem> = {}): S.LocalItem =>
  ({ id: 'a', kind: 'room', rev, deleted: false, doc: living({ name }), edits: 1, dirty: true, theirs: null, ...over });
const reply = (over: Partial<S.SyncReply>): S.SyncReply => ({ cursor: 1, saved: [], conflicts: [], rejected: [], changes: [], more: false, ...over });
const wire = (rev: number, name: string): S.Item => ({ id: 'a', kind: 'room', rev, deleted: false, doc: living({ name }) });
const apply = (now: S.LocalItem, sent: S.LocalItem[], r: Partial<S.SyncReply>) => S.applyReply(new Map([['a', now]]), sent, reply(r))[0];

test('an edit made while syncing is still sent next time', () => {
  const sent = item(1, 'one');
  assert.equal(apply(sent, [sent], { saved: [{ id: 'a', rev: 2 }] }).dirty, false);
  const later = apply(S.edited(sent, { doc: living({ name: 'two' }) }), [sent], { saved: [{ id: 'a', rev: 2 }], changes: [wire(2, 'one')] });
  assert.deepEqual([later.dirty, later.rev, later.doc.name, later.theirs], [true, 2, 'two', null]);
});

test('a conflict keeps both versions until the user picks', () => {
  const mine = item(1, 'mine');
  const c = apply(mine, [mine], { conflicts: [wire(3, 'theirs')], changes: [wire(3, 'theirs')] });
  assert.equal(c.doc.name, 'mine'); assert.equal(c.theirs!.doc.name, 'theirs');
  assert.deepEqual(S.outgoing([c]), []);
  const keep = S.resolve(c, 'mine');
  assert.deepEqual([keep.rev, keep.dirty, keep.theirs, keep.doc.name], [3, true, null, 'mine']);
  const take = S.resolve(c, 'theirs');
  assert.deepEqual([take.rev, take.dirty, take.doc.name], [3, false, 'theirs']);
});

test('the same change on both sides is not a conflict, whatever the key order', () => {
  const mine = item(1, 'same'), w = wire(2, 'same');
  w.doc = Object.fromEntries(Object.entries(w.doc).reverse()) as unknown as M.Room;
  const r = apply(mine, [mine], { conflicts: [w] });
  assert.deepEqual([r.theirs, r.dirty, r.rev], [null, false, 2]);
});
