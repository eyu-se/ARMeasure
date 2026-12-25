import { useSyncExternalStore } from 'react';
import {
  ViroARScene, ViroARSceneNavigator, ViroBox, ViroMaterials, ViroNode, ViroPolyline, ViroSphere, ViroText,
  ViroTrackingStateConstants, type ViroCameraARHitTest, type ViroCaptureConditions, type ViroRecordingOptions, type ViroRecordingResult, type ViroCameraTransform,
} from '@reactvision/react-viro';
import { StyleSheet } from 'react-native';
import { alongWall, arcOf, average, curvedWallPoint, dist3, floorPoint, floorSensitivity, median, overheadPoint, wallPoint, yOnVertical, type P2, type V3 } from '../../../shared/src/index.ts';

/** What the cursor should land on. */
export type Aim =
  | { on: 'none' }
  | { on: 'find-floor' }
  /** The floor, or a level surface `up` metres above it. */
  | { on: 'floor'; up?: number }
  | { on: 'vertical'; base: P2 }
  /** A level plane `up` metres above the floor, seen from below. */
  | { on: 'overhead'; up: number }
  | { on: 'walls'; walls: { index: number; a: P2; b: P2; bulge: number }[]; height: number }
  /** Whatever surface ARCore finds under the middle of the screen. */
  | { on: 'surface' };

export type Spot = { at: V3; wall?: { index: number; along: number; up: number } };
export type Mark = { points: V3[]; label?: string; accent?: boolean };

export type ArState = {
  aim: Aim;
  tracking: 'starting' | 'ok' | 'lost';
  reason: number;
  floorY: number | null;
  floorSeen: number | null;
  cameraY: number;
  /** Which way the camera points, in radians, seen from above. */
  heading: number;
  cursor: Spot | null;
  tooFar: boolean;
  /** Lines and dots to draw in the room. */
  marks: Mark[];
  dots: V3[];
  /** The end of the line being drawn, joined to the cursor. */
  from: V3 | null;
};
const initial: ArState = {
  aim: { on: 'none' }, tracking: 'starting', reason: 0, floorY: null, floorSeen: null, cameraY: 0, heading: 0, cursor: null, tooFar: false, marks: [], dots: [], from: null,
};

const lostText: Record<number, string> = {
  2: 'Move the phone more slowly.', 3: 'Not enough detail to follow. Point at something with texture.', 4: 'Too dark. Turn on a light.',
};
export function trackingText(s: ArState): string | null {
  if (s.tracking === 'starting') return 'Move the phone slowly from side to side while the camera starts.';
  if (s.tracking === 'lost') return lostText[s.reason] ?? 'The camera lost its place. Hold still, then move slowly.';
  return null;
}

/** Shared between the AR scene, which Viro renders on its own, and the buttons drawn over it. */
class ArSession {
  state = initial;
  private spots: { t: number; spot: Spot | null }[] = [];
  private floorHits: { t: number; y: number }[] = [];
  private listeners = new Set<() => void>();
  private lastDraw = 0;

  reset(aim: Aim) { this.state = { ...initial, aim }; this.spots = []; this.floorHits = []; this.emit(); }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  get = () => this.state;
  set(patch: Partial<ArState>) {
    if (patch.aim) { this.spots = []; patch = { cursor: null, ...patch }; }
    this.state = { ...this.state, ...patch };
    this.emit();
  }
  private emit() { this.listeners.forEach((l) => l()); }

  onTracking = (s: number, reason: number) => {
    const ok = s === ViroTrackingStateConstants.TRACKING_NORMAL;
    if (!ok) this.spots = [];
    this.set({ tracking: ok ? 'ok' : this.state.tracking === 'starting' ? 'starting' : 'lost', reason });
  };

  onCamera = (c: ViroCameraTransform) => {
    const t = Date.now(), pos = c.position as V3, fwd = c.forward as V3, { aim } = this.state;
    if (aim.on !== 'surface') this.keep(t, this.spotFor(pos, fwd));
    if (t - this.lastDraw < 40) return; // redraw at most 25 times a second
    this.lastDraw = t;
    const patch: Partial<ArState> = { cameraY: pos[1], heading: Math.atan2(fwd[2], fwd[0]), cursor: this.spots[this.spots.length - 1]?.spot ?? null };
    if (aim.on === 'find-floor') {
      this.floorHits = this.floorHits.filter((h) => h.t > t - 700);
      patch.floorSeen = this.floorHits.length >= 5 ? median(this.floorHits.map((h) => h.y)) : null;
    }
    const at = patch.cursor?.at;
    patch.tooFar = !!at && (aim.on === 'floor' ? floorSensitivity(pos, [at[0], at[2]], at[1]) > 0.05 : aim.on === 'surface' && dist3(at, pos) > 3.5);
    this.set(patch);
  };

  onHitTest = (e: ViroCameraARHitTest) => {
    const { aim } = this.state, cam = e.cameraOrientation.position as V3, t = Date.now();
    if (aim.on === 'find-floor') {
      const hit = e.hitTestResults.find((r) => {
        const below = cam[1] - r.transform.position[1];
        return r.type.startsWith('ExistingPlane') && below > 0.4 && below < 2.3;
      });
      if (hit) this.floorHits.push({ t, y: hit.transform.position[1] });
    }
    if (aim.on === 'surface') {
      const near = (types: string[]) => e.hitTestResults.filter((r) => types.includes(r.type)).map((r) => r.transform.position as V3).sort((a, b) => dist3(a, cam) - dist3(b, cam))[0];
      // A known flat surface is steadier than a depth reading, and both beat a single visual feature.
      const at = near(['ExistingPlaneUsingExtent']) ?? near(['DepthPoint']) ?? near(['FeaturePoint']);
      this.keep(t, at ? { at } : null);
    }
  };

  private keep(t: number, spot: Spot | null) {
    this.spots.push({ t, spot });
    while (this.spots.length && this.spots[0].t < t - 1000) this.spots.shift();
  }

  private spotFor(pos: V3, fwd: V3): Spot | null {
    const { aim, floorY } = this.state;
    if (floorY === null) return null;
    if (aim.on === 'floor') {
      const y = floorY + (aim.up ?? 0), p = floorPoint(pos, fwd, y);
      return p && { at: [p[0], y, p[1]] };
    }
    if (aim.on === 'overhead') {
      const y = floorY + aim.up, p = overheadPoint(pos, fwd, y);
      return p && { at: [p[0], y, p[1]] };
    }
    if (aim.on === 'vertical') {
      const y = yOnVertical(pos, fwd, aim.base);
      return y === null ? null : { at: [aim.base[0], Math.min(Math.max(y, floorY), floorY + 8), aim.base[1]] };
    }
    if (aim.on === 'walls') {
      let best: { t: number; spot: Spot } | null = null;
      for (const w of aim.walls) {
        const hit = w.bulge ? curvedWallPoint(pos, fwd, floorY, w.a, w.b, w.bulge) : wallPoint(pos, fwd, floorY, w.a, w.b), l = arcOf(w.a, w.b, w.bulge).length;
        if (!hit || hit.along < -0.1 || hit.along > l + 0.1 || hit.up < -0.1 || hit.up > aim.height + 0.1 || (best && best.t <= hit.t)) continue;
        const along = Math.min(Math.max(hit.along, 0), l), up = Math.min(Math.max(hit.up, 0), aim.height), { p } = alongWall(w.a, w.b, w.bulge, along);
        best = { t: hit.t, spot: { at: [p[0], floorY + up, p[1]], wall: { index: w.index, along, up } } };
      }
      return best?.spot ?? null;
    }
    return null;
  }

  /**
   * The point aimed at just before the finger touched the screen, because the touch itself shakes
   * the phone. Returns a message instead when the phone was moving or pointing nowhere useful.
   */
  take(pressedAt: number): Spot | string {
    const t = pressedAt || Date.now();
    const recent = this.spots.filter((s) => s.t >= t - 450 && s.t <= t - 50);
    const spots = recent.flatMap((s) => (s.spot ? [s.spot] : []));
    const { aim } = this.state;
    if (spots.length < 4 || spots.length < recent.length * 0.8) return 'Aim at the point and hold still for a moment.';
    const wall = spots[0].wall?.index;
    if (spots.some((s) => s.wall?.index !== wall)) return 'Aim at one wall and hold still.';
    const mean = average(spots.map((s) => s.at))!;
    if (mean.spread > (aim.on === 'floor' ? 0.025 : 0.04)) return 'The phone was moving. Hold still, then set the point.';
    if (wall === undefined) return { at: mean.point };
    const m = average(spots.map((s): P2 => [s.wall!.along, s.wall!.up]))!.point;
    return { at: mean.point, wall: { index: wall, along: m[0], up: m[1] } };
  }
}

export const session = new ArSession();

/** The parts of the camera view used to record a test for AI mapping. */
export type Recorder = {
  startRecording(dir: string, options?: ViroRecordingOptions): Promise<{ success: boolean; error?: string }>;
  stopRecording(): Promise<ViroRecordingResult>;
  isRecordingSupported(options?: ViroRecordingOptions): Promise<boolean>;
  getCaptureConditions(): Promise<ViroCaptureConditions>;
};
/** Set while a camera view is open. */
export const camera: { recorder: Recorder | null } = { recorder: null };
export const useAr = () => useSyncExternalStore(session.subscribe, session.get, session.get);

ViroMaterials.createMaterials({
  white: { diffuseColor: '#FFFFFF', lightingModel: 'Constant' },
  accent: { diffuseColor: '#FF6A2B', lightingModel: 'Constant' },
});
const text = StyleSheet.create({ label: { fontSize: 14, color: '#FFFFFF', textAlign: 'center', textAlignVertical: 'center' } }).label;
const lift = (p: V3): V3 => [p[0], p[1] + 0.004, p[2]];

function Scene({ arSceneNavigator }: { arSceneNavigator?: Recorder }) {
  camera.recorder = arSceneNavigator ?? null;
  const s = useAr();
  const flat = s.aim.on === 'floor', c = s.cursor?.at;
  const finding = s.aim.on === 'find-floor' || s.aim.on === 'surface';
  return (
    <ViroARScene
      anchorDetectionTypes={s.aim.on === 'surface' ? ['PlanesHorizontal', 'PlanesVertical'] : ['PlanesHorizontal']}
      onTrackingUpdated={session.onTracking} onCameraTransformUpdate={session.onCamera} onCameraARHitTest={finding ? session.onHitTest : undefined}
    >
      {s.dots.map((p, i) => <ViroSphere key={`d${i}`} position={lift(p)} radius={0.016} materials={[i === 0 ? 'accent' : 'white']} />)}
      {s.marks.map((m, i) => {
        const a = m.points[(m.points.length - 1) >> 1], b = m.points[((m.points.length - 1) >> 1) + 1] ?? a;
        return (
          <ViroNode key={`m${i}`}>
            {m.points.length > 1 && <ViroPolyline points={m.points.map(lift)} thickness={0.008} materials={[m.accent ? 'accent' : 'white']} />}
            {m.label && <ViroText text={m.label} position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.12, (a[2] + b[2]) / 2]} style={text} width={1.2} height={0.3} scale={[0.6, 0.6, 0.6]}
              transformBehaviors={['billboard']} outerStroke={{ type: 'Outline', width: 3, color: '#16202B' }} />}
          </ViroNode>
        );
      })}
      {s.from && c && dist3(s.from, c) > 0.02 && <ViroPolyline points={[lift(s.from), lift(c)]} thickness={0.006} materials={['accent']} />}
      {c && flat && (
        <ViroNode position={c}>
          <ViroBox width={0.16} height={0.002} length={0.006} materials={['accent']} />
          <ViroBox width={0.006} height={0.002} length={0.16} materials={['accent']} />
        </ViroNode>
      )}
      {c && !flat && <ViroSphere position={c} radius={0.014} materials={['accent']} />}
    </ViroARScene>
  );
}

export function ArView({ depth, onError }: { depth?: boolean; onError: (message: string) => void }) {
  return (
    <ViroARSceneNavigator style={StyleSheet.absoluteFill} initialScene={{ scene: Scene as never }} autofocus worldAlignment="Gravity" provider="none"
      depthEnabled={depth} depthCaptureEnabled={depth} onARSessionError={(e) => onError(JSON.stringify(e))} />
  );
}
