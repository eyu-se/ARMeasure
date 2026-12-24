import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { curveThrough, dist3, fieldText, lengthText, measurementFields, surfaceArea, type Tool, type Unit, type V3 } from '../../../shared/src/index.ts';
import { session, useAr, type Spot } from '../lib/ar';
import { create } from '../lib/store';
import { CameraScreen } from './Camera';
import { Button } from './ui';

export const toolNames: Record<Tool, string> = { distance: 'Distance', height: 'Height', depth: 'Depth', area: 'Area', curve: 'Curve' };
const steps: Record<Tool, string[]> = {
  distance: ['Aim the ring at the start and set it.', 'Aim at the end and set it.'],
  height: ['', 'Set a point on the floor directly below what you are measuring.', 'Tilt up along the line and set the top.'],
  depth: ['Set a point on the front edge.', 'Set a point on the surface behind it.'],
  area: ['Set the corners of the surface in order.'],
  curve: ['Set the start of the curve.', 'Set points along the curve, ending at its other end.'],
};

/** Values for the points so far, or null when there are not enough. */
function work(tool: Tool, p: V3[]): Record<string, number> | null {
  if (tool === 'distance' || tool === 'depth') return p.length === 2 ? { [tool === 'depth' ? 'depth' : 'length']: dist3(p[0], p[1]) } : null;
  if (tool === 'height') return p.length === 2 ? { height: Math.abs(p[1][1] - p[0][1]) } : null;
  if (tool === 'area') { if (p.length < 3) return null; const a = surfaceArea(p); return { area: a.area, perimeter: a.perimeter }; }
  const c = curveThrough(p);
  return c && { length: c.length, chord: c.chord, sweep: c.sweep, ...(c.radius ? { radius: c.radius } : {}) };
}

export function MeasureOne({ tool, projectId, unit, count }: { tool: Tool; projectId: string; unit: Unit; count: number }) {
  const router = useRouter(), ar = useAr();
  const [points, setPoints] = useState<V3[]>([]);
  const [saved, setSaved] = useState(false);
  const values = work(tool, points), open = tool === 'area' || tool === 'curve', full = !open && points.length === 2;
  const findFloor = tool === 'height' && ar.floorY === null;

  useEffect(() => {
    if (tool !== 'height') return;
    session.set({ aim: ar.floorY === null ? { on: 'find-floor' } : points.length === 0 ? { on: 'floor' } : points.length === 1 ? { on: 'vertical', base: [points[0][0], points[0][2]] } : { on: 'none' } });
  }, [ar.floorY === null, points.length]);
  useEffect(() => {
    const ring = tool === 'area' && points.length > 2 ? [...points, points[0]] : points;
    const guide = tool === 'height' && points.length === 1 ? [{ points: [points[0], [points[0][0], points[0][1] + 5, points[0][2]] as V3] }] : [];
    session.set({ dots: points, from: full || tool === 'height' ? null : points[points.length - 1] ?? null,
      marks: [...ring.slice(1).map((b, i) => ({ points: [ring[i], b], label: tool === 'curve' ? undefined : lengthText(dist3(ring[i], b), unit) })), ...guide] });
  }, [points]);
  useEffect(() => { if (saved) router.back(); }, [saved]);

  const onPoint = (s: Spot): string | void => {
    if (findFloor) { session.set({ floorY: ar.floorSeen }); return; }
    const last = points[points.length - 1];
    if (last && dist3(last, s.at) < 0.01) return 'That is on top of the last point.';
    const next = [...points, s.at];
    if (tool === 'area' && next.length > 3) {
      const { offPlane, area } = surfaceArea(next);
      if (offPlane > Math.max(0.05, Math.sqrt(area) * 0.04)) return 'That point is off the flat surface. Aim again.';
    }
    if (tool === 'curve' && next.length > 3 && (curveThrough(next)?.miss ?? 0) > 0.08) return 'Those points are not on one round curve. Undo and try again, or measure it in two parts.';
    setPoints(next);
  };
  const cursor = ar.cursor?.at, last = points[points.length - 1];
  const live = values ? measurementFields[tool].filter((f) => values[f.key] !== undefined).slice(0, 2).map((f) => `${f.label} ${fieldText(values[f.key], f.kind, unit)}`).join('   ')
    : last && cursor ? lengthText(tool === 'height' ? Math.abs(cursor[1] - last[1]) : dist3(last, cursor), unit) : toolNames[tool];
  const text = findFloor ? (ar.floorSeen === null ? 'Point at the bare floor and move slowly until it is found.' : 'Floor found. Set it.')
    : full ? 'Done. Save it, or undo to measure again.' : steps[tool][Math.min(points.length + (tool === 'height' ? 1 : 0), steps[tool].length - 1)];
  const save = () => {
    create('measurement', { projectId, name: `${toolNames[tool]} ${count + 1}`, tool, points, values: values!, createdAt: new Date().toISOString() });
    setSaved(true);
  };
  return (
    <CameraScreen depth start={{ on: tool === 'height' ? 'find-floor' : 'surface' }} say={text} live={live} busyWork={points.length > 0 && !saved} needsPoint={!findFloor}
      action={full ? '' : findFloor ? 'Set floor' : 'Set point'} onPoint={onPoint}>
      {points.length > 0 && <Button title="Undo" grow onPress={() => setPoints(points.slice(0, -1))} />}
      {values && <Button title="Save" kind={full ? 'primary' : 'plain'} grow onPress={save} />}
    </CameraScreen>
  );
}
