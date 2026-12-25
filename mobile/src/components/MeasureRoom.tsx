import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform } from 'react-native';
import {
  alongWall, arcOf, archStops, closeRoom, crossesItself, dist, fitArc, fitArch, gapIsLarge, heightAt, lengthText, lineCrossing, show, signedArea, topAt, type Beam, type Ceiling, type Column, type Niche, type Opening, type P2, type Room, type Unit, type V3,
} from '../../../shared/src/index.ts';
import { session, useAr, type Aim, type Mark, type Spot } from '../lib/ar';
import { newId } from '../lib/native';
import { create } from '../lib/store';
import { CameraScreen } from './Camera';
import { Button } from './ui';

type Step =
  | 'floor' | 'corner' | 'curve' | 'hidden' | 'closing' | 'height-base' | 'height-top' | 'features'
  | 'door' | 'window' | 'arch' | 'arch-top' | 'niche' | 'niche-depth' | 'column'
  | 'ceiling' | 'spot' | 'spot-top' | 'beam' | 'beam-end';
type Work = {
  step: Step;
  corners: P2[];
  /** Points tapped along each curved wall, by the index of the wall. */
  curves: P2[][];
  /** Taps so far in a step that needs several. */
  taps: Spot[];
  closed: { corners: P2[]; bulges: number[]; closing: P2; gap: number } | null;
  base: P2 | null;
  height: number | null;
  openings: Opening[];
  niches: Niche[];
  columns: Column[];
  /** How high the underside is. The drop is worked out at the end, when the ceiling is known. */
  beams: (Omit<Beam, 'drop'> & { under: number })[];
  heights: number[] | null;
  spots: Ceiling['spots'];
};
const start: Work = { step: 'floor', corners: [], curves: [], taps: [], closed: null, base: null, height: null, openings: [], niches: [], columns: [], beams: [], heights: null, spots: [] };
const flat = (s: Spot): P2 => [s.at[0], s.at[2]];
const device = () => { const c = (Platform.constants ?? {}) as { Manufacturer?: string; Model?: string }; return [c.Manufacturer, c.Model].filter(Boolean).join(' ').slice(0, 100) || Platform.OS; };

/** Uses the points exactly as tapped, before the closing gap is shared out. */
function bulgeOf(w: Work, i: number, end: P2) {
  const through = w.curves[i];
  return through?.length ? fitArc(w.corners[i], end, through) : { bulge: 0, miss: 0 };
}

export function MeasureRoom({ projectId, unit, name }: { projectId: string; unit: Unit; name: string }) {
  const router = useRouter();
  const [past, setPast] = useState<Work[]>([]);
  const [w, setW] = useState<Work>(start);
  const [saved, setSaved] = useState<string | null>(null);
  const ar = useAr(), floorY = ar.floorY ?? 0, n = w.corners.length;
  const go = (patch: Partial<Work>) => { setPast([...past, w]); setW({ ...w, ...patch }); };
  const undo = () => {
    const last = past[past.length - 1];
    if (!last) return;
    if (last.step === 'floor') session.set({ floorY: null });
    setW(last);
    setPast(past.slice(0, -1));
  };
  const tallest = Math.max(w.height ?? 0, ...(w.heights ?? []), ...w.spots.map((p) => p.h));
  const text = (m: number) => lengthText(m, unit);
  const up = (p: P2, y = 0): V3 => [p[0], floorY + y, p[1]];

  // Point the cursor at the right thing for this step.
  const pendingSill = w.taps.length ? Math.min(...w.taps.map((t) => t.wall?.up ?? 0)) : 0;
  useEffect(() => {
    const walls = w.closed ? w.closed.corners.flatMap((a, i) => (w.closed!.bulges[i] && w.step === 'beam' ? [] : [{ index: i, a, b: w.closed!.corners[(i + 1) % n], bulge: w.closed!.bulges[i] }])) : [];
    const one = w.taps[0]?.wall?.index;
    const aim: Aim = w.step === 'floor' ? { on: 'find-floor' }
      : w.step === 'height-top' || w.step === 'spot-top' ? { on: 'vertical', base: w.base! }
        : w.step === 'ceiling' ? { on: 'vertical', base: w.closed!.corners[w.taps.length] }
          : w.step === 'beam-end' ? { on: 'overhead', up: w.taps.reduce((q, t) => q + t.wall!.up, 0) / 2 }
        : w.step === 'features' ? { on: 'none' }
          : ['door', 'window', 'niche', 'arch', 'arch-top', 'beam'].includes(w.step) ? { on: 'walls', walls: one === undefined ? walls : walls.filter((x) => x.index === one), height: tallest }
            : { on: 'floor', up: w.step === 'niche-depth' && pendingSill > 0.08 ? pendingSill : 0 };
    session.set({ aim });
  }, [w.step, w.step === 'ceiling' ? w.taps.length : w.taps.length > 0, w.base]);

  // Draw what has been measured so far.
  useEffect(() => {
    const marks: Mark[] = [], y = floorY, c = w.closed;
    const wall = (a: P2, b: P2, bulge: number) => { const arc = arcOf(a, b, bulge); marks.push({ points: arc.points.map((p) => up(p)), label: text(arc.length) }); };
    if (c) c.corners.forEach((a, i) => wall(a, c.corners[(i + 1) % n], c.bulges[i]));
    else w.corners.slice(1).forEach((b, i) => wall(w.corners[i], b, bulgeOf(w, i, b).bulge));
    const onWall = (i: number, along: number, h: number): V3 => {
      const { p } = alongWall(c!.corners[i], c!.corners[(i + 1) % n], c!.bulges[i], along);
      return [p[0], y + h, p[1]];
    };
    for (const o of [...w.openings, ...w.niches]) {
      const l = o.offset, r = o.offset + o.width;
      // On a curved wall the bottom edge has to follow the wall as well.
      const base = c!.bulges[o.wall] ? [0.75, 0.5, 0.25].map((k) => l + (r - l) * k) : [], top = c!.bulges[o.wall] && !('rise' in o && o.rise) ? [l, ...[...base].reverse(), r] : archStops(o);
      marks.push({ points: [onWall(o.wall, l, o.sill), ...top.map((x) => onWall(o.wall, x, topAt(o, x))), onWall(o.wall, r, o.sill), ...base.map((x) => onWall(o.wall, x, o.sill)), onWall(o.wall, l, o.sill)], accent: true, label: `${text(o.width)} × ${text(o.height)}` });
    }
    for (const b of w.beams) {
      const e: P2 = [(Math.cos(b.angle) * b.w) / 2, (Math.sin(b.angle) * b.w) / 2], q: P2 = [(-Math.sin(b.angle) * b.d) / 2, (Math.cos(b.angle) * b.d) / 2];
      const ring = [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 1]].map(([i, j]) => up([b.x + e[0] * i + q[0] * j, b.z + e[1] * i + q[1] * j], b.under));
      marks.push({ points: ring, accent: true, label: 'Beam' });
    }
    if (c && w.heights) c.corners.forEach((p, i) => marks.push({ points: [up(p, w.heights![i]), up(c.corners[(i + 1) % n], w.heights![(i + 1) % n])] }));
    for (const p of w.spots) marks.push({ points: [up([p.x, p.z], p.h - 0.06), up([p.x, p.z], p.h)], accent: true, label: text(p.h) });
    if (w.step === 'ceiling' && c) marks.push({ points: [up(c.corners[w.taps.length]), up(c.corners[w.taps.length], 5)] });
    if ((w.step === 'height-top' || w.step === 'spot-top') && w.base) marks.push({ points: [up(w.base), up(w.base, 5)] });
    const taps = w.taps.map((t) => t.at), curve = w.step === 'curve' ? (w.curves[n - 1] ?? []).map((p) => up(p)) : [];
    const line = w.step === 'curve' ? [up(w.corners[n - 1]), ...curve] : w.step === 'column' ? taps : w.step === 'arch-top' ? taps.slice(2) : [];
    if (line.length > 1) marks.push({ points: line, accent: true });
    const drawing = ['corner', 'curve', 'closing'].includes(w.step) && n > 0;
    session.set({
      marks, dots: [...(c?.corners ?? w.corners).map((p) => up(p)), ...curve, ...taps],
      from: drawing ? (curve[curve.length - 1] ?? up(w.corners[n - 1])) : w.step === 'column' && taps.length === 1 ? taps[0] : null,
    });
  }, [w, floorY, unit]);

  const addCorner = (p: P2): string | void => {
    if (w.corners.some((c) => dist(c, p) < 0.05)) return 'That is on top of a corner you already set.';
    if (w.curves[n - 1]?.length) {
      const { miss } = bulgeOf(w, n - 1, p);
      if (miss > 0.08) return `The points are up to ${text(miss)} off a round curve. Undo and tap them again, or split the wall into two curves.`;
    }
    go({ corners: [...w.corners, p], step: 'corner', taps: [] });
  };

  const close = (closing: P2): string | void => {
    const last = bulgeOf(w, n - 1, closing);
    if (last.miss > 0.08) return 'The points on the last wall are not on a round curve. Undo and tap them again.';
    const r = closeRoom(w.corners, closing);
    const bulges = w.corners.map((_, i) => (i === n - 1 ? last.bulge : bulgeOf(w, i, w.corners[i + 1]).bulge));
    if (crossesItself(r.corners) || Math.abs(signedArea(r.corners, bulges)) < 0.2) return 'Two walls cross each other, so a corner was set out of order. Undo back to it.';
    const accept = () => go({ closed: { corners: r.corners, bulges, closing, gap: r.gap }, step: 'height-base' });
    const round = r.corners.reduce((s, a, i) => s + arcOf(a, r.corners[(i + 1) % n], bulges[i]).length, 0);
    if (!gapIsLarge(r.gap, round)) return accept();
    Alert.alert('The room did not close', `Corner 1 is ${text(r.gap)} away from where it started.`, [{ text: 'Set corner 1 again', style: 'cancel' }, { text: 'Keep it anyway', onPress: accept }]);
  };

  /** Two opposite corners on one wall become a rectangle. */
  const rect = (a: Spot, b: Spot) => {
    const p = a.wall!, q = b.wall!, sill = Math.min(p.up, q.up);
    const floor = w.step === 'door' || sill < 0.08, roof = w.heights || w.spots.length ? Infinity : w.height!;
    const top = Math.max(p.up, q.up), low = floor ? 0 : sill;
    return { id: newId(), wall: p.index, offset: Math.min(p.along, q.along), width: Math.abs(p.along - q.along), height: (top > roof - 0.06 ? roof : top) - low, sill: low };
  };

  const onPoint = (spot: Spot): string | void => {
    const p = flat(spot), taps = [...w.taps, spot];
    switch (w.step) {
      case 'floor': session.set({ floorY: ar.floorSeen }); return go({ step: 'corner' });
      case 'corner': return addCorner(p);
      case 'curve': {
        const curves = [...w.curves];
        curves[n - 1] = [...(curves[n - 1] ?? []), p];
        return go({ curves });
      }
      case 'hidden': {
        if (taps.length < 4) return go({ taps });
        const [a, b, c, d] = taps.map(flat);
        if (dist(a, b) < 0.2 || dist(c, d) < 0.2) { setW({ ...w, taps: [] }); return 'The two points on each wall must be at least 20 cm apart. Start this corner again.'; }
        const x = lineCrossing(a, b, c, d);
        if (!x || dist(x, a) > 8) { setW({ ...w, taps: [] }); return 'Those walls run in almost the same direction. Start this corner again.'; }
        return addCorner(x);
      }
      case 'closing': return close(p);
      case 'height-base': return go({ base: p, step: 'height-top' });
      case 'height-top': {
        const height = spot.at[1] - floorY;
        if (height < 1.5 || height > 7.9) return `That gives a height of ${text(height)}. Aim where the wall meets the ceiling and try again.`;
        return go({ height, step: 'features' });
      }
      case 'door': case 'window': case 'niche': {
        if (taps.length < 2) return go({ taps });
        const r = rect(taps[0], taps[1]);
        if (r.width < 0.1 || r.height < 0.1) return 'That is too small. Aim at the opposite corner.';
        if (w.step === 'niche') {
          // The depth is read off the niche's base, so the phone has to be above it.
          if (r.sill > ar.cameraY - floorY - 0.25) return go({ niches: [...w.niches, { ...r, depth: 0.3 }], taps: [], step: 'features' });
          return go({ taps, step: 'niche-depth' });
        }
        return go({ openings: [...w.openings, { ...r, kind: w.step }], taps: [], step: 'features' });
      }
      case 'arch': {
        if (taps.length < 2) return go({ taps });
        if (Math.abs(taps[0].wall!.along - taps[1].wall!.along) < 0.2) return 'Aim at the other side of the arch.';
        return go({ taps, step: 'arch-top' });
      }
      case 'arch-top': return go({ taps });
      case 'ceiling': {
        const h = spot.at[1] - floorY;
        if (h < 0.5 || h > 7.9) return `That gives a height of ${text(h)}. Aim where the walls meet the ceiling.`;
        return taps.length < n ? go({ taps }) : go({ heights: taps.map((t) => t.at[1] - floorY), taps: [], step: 'features' });
      }
      case 'spot': return go({ base: p, step: 'spot-top' });
      case 'spot-top': {
        const h = spot.at[1] - floorY;
        if (h < 0.5 || h > 7.9) return `That gives a height of ${text(h)}. Aim at the ceiling along the line.`;
        return go({ spots: [...w.spots, { id: newId(), x: w.base![0], z: w.base![1], h }], step: 'features' });
      }
      case 'beam': {
        if (spot.wall!.up < 1) return 'Aim at the underside of the beam, where it meets the wall.';
        if (taps.length < 2) return go({ taps });
        if (Math.abs(taps[0].wall!.along - taps[1].wall!.along) < 0.05) return 'Aim at the other lower edge of the beam.';
        if (Math.abs(taps[0].wall!.up - taps[1].wall!.up) > 0.15) return 'Those two points are not level. Undo and set them again.';
        return go({ taps, step: 'beam-end' });
      }
      case 'beam-end': {
        const [a, b] = [flat(w.taps[0]), flat(w.taps[1])], l = dist(a, b), m: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], long = dist(m, p);
        if (long < 0.3) return 'Aim at the far end of the beam.';
        // Most beams leave the wall squarely, so small differences are taken as aiming error.
        const square: P2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], along = (p[0] - m[0]) * square[0] + (p[1] - m[1]) * square[1];
        const straight = Math.abs(along) / long > Math.cos((8 * Math.PI) / 180);
        const end: P2 = straight ? [m[0] + square[0] * along, m[1] + square[1] * along] : p;
        const width = straight ? l : (l * Math.abs(along)) / long;
        const beam = { id: newId(), x: (m[0] + end[0]) / 2, z: (m[1] + end[1]) / 2, w: dist(m, end), d: width, angle: Math.atan2(end[1] - m[1], end[0] - m[0]), under: (w.taps[0].wall!.up + w.taps[1].wall!.up) / 2 };
        return go({ beams: [...w.beams, beam], taps: [], step: 'features' });
      }
      case 'niche-depth': {
        const r = rect(w.taps[0], w.taps[1]), a = w.closed!.corners[r.wall], b = w.closed!.corners[(r.wall + 1) % n], l = dist(a, b);
        const outwards = signedArea(w.closed!.corners, w.closed!.bulges) >= 0 ? 1 : -1;
        const bulge = w.closed!.bulges[r.wall], arc = arcOf(a, b, bulge);
        const left = bulge ? (dist(p, arc.centre) - arc.radius) * Math.sign(bulge) : ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l;
        const depth = left * outwards;
        if (depth < 0.03) return 'That point is not behind the wall. Aim at the back of the niche.';
        return go({ niches: [...w.niches, { ...r, depth }], taps: [], step: 'features' });
      }
      case 'column': {
        if (taps.length < 3) return taps.length === 2 && dist(flat(taps[0]), p) < 0.05 ? 'Aim at the other corner of the same side.' : go({ taps });
        const [a, b] = taps.map(flat), l = dist(a, b), u: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        const off = (p[0] - a[0]) * -u[1] + (p[1] - a[1]) * u[0];
        if (Math.abs(off) < 0.05) return 'Aim at a corner on the far side of the column.';
        const column = { id: newId(), x: (a[0] + b[0]) / 2 - (u[1] * off) / 2, z: (a[1] + b[1]) / 2 + (u[0] * off) / 2, w: l, d: Math.abs(off), angle: Math.atan2(u[1], u[0]) };
        return go({ columns: [...w.columns, column], taps: [], step: 'features' });
      }
    }
  };

  const endArch = () => {
    const [a, b, ...top] = w.taps, left = Math.min(a.wall!.along, b.wall!.along), width = Math.abs(a.wall!.along - b.wall!.along), low = Math.min(a.wall!.up, b.wall!.up), sill = low < 0.08 ? 0 : low;
    const fit = fitArch(width, top.map((t): P2 => [t.wall!.along - left, t.wall!.up]));
    if (!fit) return Alert.alert('More points needed', 'Set at least 3 points along the curved top, with one near a side and one near the middle.');
    if (fit.miss > 0.08 || fit.spring - sill < 0.05) return Alert.alert('Not a clear arch', 'The points do not follow one arch between the two sides. Undo and set them again.');
    const arch: Opening = { id: newId(), kind: sill ? 'window' : 'arch', wall: a.wall!.index, offset: left, width, sill, height: fit.spring + fit.rise - sill, rise: fit.rise };
    go({ openings: [...w.openings, arch], taps: [], step: 'features' });
  };

  // Leave only after the unsaved-work guard has seen that there is nothing left to lose.
  useEffect(() => { if (saved) router.replace(`/room/${saved}`); }, [saved]);
  const finish = () => {
    const c = w.closed!;
    const spots = w.spots.length > 0, ceiling = w.heights || spots ? { heights: w.heights ?? c.corners.map(() => w.height!), spots: w.spots } : null;
    const room: Room = {
      projectId, name, createdAt: new Date().toISOString(), corners: c.corners, bulges: c.bulges, height: w.height!, openings: w.openings, niches: w.niches, columns: w.columns, beams: [], ceiling, check: null, taped: [],
      capture: { corners: w.corners, closing: c.closing, gap: c.gap, curves: w.corners.map((_, i) => w.curves[i] ?? []), device: device() },
    };
    const seen = show(room);
    room.beams = w.beams.map(({ under, ...b }) => ({ ...b, drop: Math.max(0.02, heightAt(seen, [b.x, b.z]) - under) }));
    setSaved(create('room', room));
  };

  const k = w.taps.length;
  const say: Record<Step, string> = {
    floor: ar.floorSeen === null ? 'Point at the bare floor and move slowly until it is found.' : `Floor found, ${text(ar.cameraY - ar.floorSeen)} below the phone. If that looks right, set it.`,
    corner: n === 0 ? 'Put the cross exactly where two walls meet the floor, then set corner 1.' : `Go around the room in order. Set corner ${n + 1}.`,
    curve: `Tap points along the foot of the curved wall (${w.curves[n - 1]?.length ?? 0} set). Then aim at its end and choose End of curve.`,
    hidden: k < 2 ? `Set 2 points along the wall before the hidden corner (${k} of 2).` : `Now set 2 points along the wall after it (${k - 2} of 2).`,
    closing: 'Set corner 1 again. This shows how far the measurement drifted.',
    'height-base': 'For the ceiling height, set a point where a wall meets the floor.',
    'height-top': 'Tilt up along the line and set the point where the wall meets the ceiling.',
    features: 'Add what the room has, or save it. Choose Slope if the ceiling is not level.',
    arch: k === 0 ? 'Set the bottom of one side of the arch.' : 'Set the bottom of the other side.',
    'arch-top': `Set at least 3 points along the curved top, from side to side (${Math.max(0, k - 2)} set). Then choose End of arch.`,
    ceiling: `Tilt up along the line at corner ${k + 1} of ${n} and set where the walls meet the ceiling.`,
    spot: 'Set a point on the floor below a place where the ceiling height changes, such as the end of a ridge.',
    'spot-top': 'Tilt up along the line and set the ceiling.',
    beam: k === 0 ? 'Where the beam meets a wall, set one lower edge of the beam.' : 'Set the other lower edge of the beam, on the same wall.',
    'beam-end': 'Set the middle of the far end of the beam, on its underside.',
    door: k === 0 ? 'Set one bottom corner of the door opening.' : 'Set the opposite top corner of the door opening.',
    window: k === 0 ? 'Set one bottom corner of the window.' : 'Set the opposite top corner of the window.',
    niche: k === 0 ? 'Set one bottom corner of the niche, at the front.' : 'Set the opposite top corner of the niche, at the front.',
    'niche-depth': 'Set a point at the back of the niche, where its base meets the back wall.',
    column: k < 2 ? `Set the two floor corners on one side of the column (${k} of 2).` : 'Set a floor corner on the far side of the column.',
  };
  const c = ar.cursor?.at, from = ar.from;
  const live = (w.step === 'height-top' || w.step === 'spot-top' || w.step === 'ceiling') && c ? `Height ${text(c[1] - floorY)}`
    : from && c && w.step === 'corner' ? text(Math.hypot(c[0] - from[0], c[2] - from[2]))
      : w.closed ? `${n} walls, ${w.openings.length + w.niches.length + w.columns.length + w.beams.length} features` : `${n} ${n === 1 ? 'corner' : 'corners'} set`;

  const pressed = () => { pressTime = Date.now(); };
  const endCurve = () => { const spot = session.take(pressTime); const m = typeof spot === 'string' ? spot : addCorner(flat(spot)); if (m) Alert.alert('Not set', m); };
  const menu = (step: Step) => () => go({ step, taps: [] });
  return (
    <CameraScreen start={{ on: 'find-floor' }} say={say[w.step]} live={live} busyWork={n > 0 && !saved} needsPoint={w.step !== 'floor'}
      action={w.step === 'floor' ? 'Set floor' : w.step === 'features' ? '' : 'Set point'} onPoint={onPoint}>
      {w.step === 'features' && <>
        <Button title="Door" grow onPress={menu('door')} /><Button title="Window" grow onPress={menu('window')} />
        <Button title="Niche" grow onPress={menu('niche')} /><Button title="Column" grow onPress={menu('column')} />
        <Button title="Arch" grow onPress={menu('arch')} /><Button title="Beam" grow onPress={menu('beam')} />
        <Button title="Slope" accessibilityLabel="Sloped ceiling, height at every corner" grow onPress={menu('ceiling')} /><Button title="Ceiling point" grow onPress={menu('spot')} />
        <Button title="Save room" kind="primary" grow onPress={finish} />
      </>}
      {past.length > 0 && <Button title="Undo" grow onPress={undo} />}
      {w.step === 'corner' && n > 0 && <Button title="Curve" grow onPress={menu('curve')} />}
      {w.step === 'corner' && n > 0 && <Button title="Hidden corner" grow onPress={menu('hidden')} />}
      {w.step === 'arch-top' && k >= 5 && <Button title="End of arch" kind="primary" grow onPress={endArch} />}
      {w.step === 'curve' && (w.curves[n - 1]?.length ?? 0) > 0 && <Button title="End of curve" grow onPressIn={pressed} onPress={endCurve} />}
      {(w.step === 'corner' || (w.step === 'curve' && (w.curves[n - 1]?.length ?? 0) > 0)) && n >= (w.step === 'curve' ? 2 : 3) && <Button title="All corners set" grow onPress={menu('closing')} />}
    </CameraScreen>
  );
}
let pressTime = 0;
