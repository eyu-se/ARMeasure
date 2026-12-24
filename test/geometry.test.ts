import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  area, average, closeRoom, dist, evaluate, floorPoint, isComplete, parseMetres, perimeter, summarize,
  toCsv, tolerance, wallLengths, yOnVertical, type P2, type Room, type V3,
} from '../src/geometry.ts';

const near = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const aim = (from: V3, to: V3): V3 => {
  const d: V3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const l = Math.hypot(...d);
  return [d[0] / l, d[1] / l, d[2] / l];
};
// L-shaped room, 5.2 x 4.0 with a 2.0 x 1.5 bite out of one corner.
const L: P2[] = [[0, 0], [5.2, 0], [5.2, 2.5], [3.2, 2.5], [3.2, 4], [0, 4]];

const makeRoom = (over: Partial<Room> = {}): Room => ({
  id: '1', name: 'Room', createdAt: '2026-12-24', device: 'Test', poorLight: false, plainWalls: false, floorY: 0,
  rawCorners: L, closing: L[0], corners: L, gap: 0, height: 2.8, trackingLosses: 0, arcoreHits: [],
  tape: wallLengths(L), tapeHeight: 2.8, checkWall: 0, ...over,
});

test('area and perimeter of an L-shaped room', () => {
  near(area(L), 17.8);
  near(perimeter(L), 18.4);
  near(area([...L].reverse()), 17.8);
});

test('aiming at floor corners recovers the room from any standing position', () => {
  const floorY = -1.43;
  const got = L.map((c, i) => {
    const pos: V3 = [c[0] * 0.6 + 0.8, 0.05 * i, c[1] * 0.6 + 0.6];
    return floorPoint(pos, aim(pos, [c[0], floorY, c[1]]), floorY)!;
  });
  got.forEach((p, i) => near(dist(p, L[i]), 0, 1e-9));
});

test('floor point is refused when looking up, level or too far', () => {
  assert.equal(floorPoint([0, 0, 0], [0, 0.2, -1], -1.4), null);
  assert.equal(floorPoint([0, 0, 0], [0, 0, -1], -1.4), null);
  assert.equal(floorPoint([0, 0, 0], aim([0, 0, 0], [0, -1.4, -9]), -1.4), null);
  assert.equal(floorPoint([0, -2, 0], [0, -1, 0], -1.4), null);
});

test('ceiling height is read off the vertical line above a floor point', () => {
  const pos: V3 = [1, 0, 2];
  near(yOnVertical(pos, aim(pos, [3, 1.37, -1]), [3, -1])!, 1.37);
  assert.equal(yOnVertical(pos, aim(pos, [-1, 1, 5]), [3, -1]), null, 'line is behind the phone');
  assert.equal(yOnVertical(pos, [0, 1, 0], [3, -1]), null, 'straight up');
});

test('averaging reports the spread', () => {
  const r = average([[0, 0], [0.02, 0]])!;
  near(r.point[0], 0.01);
  near(r.spread, 0.01);
  assert.equal(average([]), null);
});

test('closing gap from steady drift is removed', () => {
  const path = [0];
  const loop = [...L, L[0]];
  for (let i = 1; i < loop.length; i++) path.push(path[i - 1] + dist(loop[i - 1], loop[i]));
  const drift = (i: number): P2 => [loop[i][0] + (0.12 * path[i]) / path[6], loop[i][1] - (0.05 * path[i]) / path[6]];
  const { corners, gap } = closeRoom(L.map((_, i) => drift(i)), drift(6));
  near(gap, 0.13, 1e-9);
  corners.forEach((c, i) => assert.ok(dist(c, L[i]) < 0.002, `corner ${i + 1} off by ${dist(c, L[i])}`));
});

test('one tape check removes a scale error', () => {
  const k = 1.03;
  const room = makeRoom({ corners: L.map(([x, z]) => [x * k, z * k] as P2), checkWall: 2 });
  for (const w of evaluate(room)) {
    near(w.corrected, w.tape!);
    assert.equal(w.ok, w.isCheck ? null : true);
  }
});

test('the target is 3 cm or 1%, whichever is larger, and includes the limit', () => {
  assert.equal(tolerance(2), 0.03);
  assert.equal(tolerance(5), 0.05);
  const box: P2[] = [[0, 0], [5, 0], [5, 2], [0, 2]];
  const at = (tape2: number) => evaluate(makeRoom({ corners: box, tape: [5, tape2, 5, 2] }))[1].ok;
  assert.equal(at(1.97), true);
  assert.equal(at(1.96), false);
});

test('the check wall never counts towards the score', () => {
  const s = summarize([makeRoom()]);
  assert.equal(s.walls, 5);
  assert.equal(s.within, 5);
});

test('verdict waits for 5 rooms including plain walls and poor light', () => {
  const five = Array.from({ length: 5 }, () => makeRoom());
  assert.equal(summarize(five).verdict, 'more-data');
  five[0] = makeRoom({ plainWalls: true });
  assert.equal(summarize(five).verdict, 'more-data');
  five[1] = makeRoom({ poorLight: true });
  assert.equal(summarize(five).verdict, 'pass');
  // 25 scored walls: 3 bad ones is 88%, below the 90% target.
  const bad = makeRoom({ plainWalls: true, poorLight: true, tape: wallLengths(L).map((w, i) => (i > 0 && i < 4 ? w + 0.2 : w)) });
  const s = summarize([bad, ...five.slice(1)]);
  assert.deepEqual([s.within, s.walls, s.verdict], [22, 25, 'fail']);
});

test('a room without every tape length is left out', () => {
  const tape: (number | null)[] = wallLengths(L);
  tape[3] = null;
  assert.equal(isComplete(makeRoom({ tape })), false);
  assert.equal(isComplete(makeRoom({ checkWall: null })), false);
  assert.equal(summarize([makeRoom({ tape })]).rooms, 0);
});

test('tape input', () => {
  assert.equal(parseMetres(' 4,25 '), 4.25);
  assert.equal(parseMetres('4.25'), 4.25);
  for (const bad of ['', '0', '-2', '425', '4.2.5', '4m', '1e1']) assert.equal(parseMetres(bad), null, bad);
});

test('CSV is quoted, safe for spreadsheets, and has one row per wall plus height', () => {
  const lines = toCsv([makeRoom({ name: '=Kitchen, "big"' })]).trim().split('\n');
  assert.equal(lines.length, 1 + 6 + 1);
  assert.ok(lines[1].startsWith(`"'=Kitchen, ""big""",`));
});
