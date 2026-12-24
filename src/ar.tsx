import { useSyncExternalStore } from 'react';
import {
  ViroARScene, ViroARSceneNavigator, ViroBox, ViroMaterials, ViroNode, ViroPolyline, ViroSphere, ViroText,
  ViroTrackingStateConstants, type ViroCameraARHitTest, type ViroCameraTransform,
} from '@reactvision/react-viro';
import { StyleSheet } from 'react-native';
import { dist, floorPoint, median, yOnVertical, type P2, type Sample, type V3 } from './geometry';

export type Phase = 'floor' | 'corners' | 'closing' | 'heightBase' | 'heightTop' | 'done';

export type ArState = {
  phase: Phase;
  tracking: 'starting' | 'ok' | 'lost';
  /** ARCore's reason code when tracking is lost: 2 moving too fast, 3 too little detail, 4 too dark. */
  reason: number;
  losses: number;
  floorY: number | null;
  /** Height of the floor surface currently under the cursor, before it is confirmed. */
  floorSeen: number | null;
  cameraY: number;
  corners: P2[];
  heightBase: P2 | null;
  cursor: V3 | null;
};

const initial: ArState = {
  phase: 'floor', tracking: 'starting', reason: 0, losses: 0, floorY: null, floorSeen: null, cameraY: 0,
  corners: [], heightBase: null, cursor: null,
};

/** Shared between the AR scene, which Viro renders on its own, and the buttons drawn over it. */
class ArSession {
  state = initial;
  samples: Sample[] = [];
  private floorHits: { t: number; y: number }[] = [];
  private listeners = new Set<() => void>();
  private lastDraw = 0;
  private scene: ViroARScene | null = null;

  reset() {
    this.state = initial;
    this.samples = [];
    this.floorHits = [];
    this.emit();
  }
  attach = (scene: ViroARScene | null) => { this.scene = scene; };
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  get = () => this.state;
  set(patch: Partial<ArState>) { this.state = { ...this.state, ...patch }; this.emit(); }
  private emit() { this.listeners.forEach((l) => l()); }

  onTracking = (s: number, reason: number) => {
    const ok = s === ViroTrackingStateConstants.TRACKING_NORMAL;
    const was = this.state.tracking;
    if (!ok) this.samples = [];
    this.set({
      tracking: ok ? 'ok' : was === 'starting' ? 'starting' : 'lost',
      reason,
      losses: this.state.losses + (!ok && was === 'ok' ? 1 : 0),
    });
  };

  onCamera = (c: ViroCameraTransform) => {
    const t = Date.now();
    const pos = c.position as V3;
    const fwd = c.forward as V3;
    this.samples.push({ t, pos, fwd });
    while (this.samples.length && this.samples[0].t < t - 1000) this.samples.shift();
    if (t - this.lastDraw < 40) return; // redraw at most 25 times a second
    this.lastDraw = t;
    const patch: Partial<ArState> = { cameraY: pos[1], cursor: this.cursorFor(pos, fwd) };
    if (this.state.phase === 'floor') {
      this.floorHits = this.floorHits.filter((h) => h.t > t - 700);
      patch.floorSeen = this.floorHits.length >= 5 ? median(this.floorHits.map((h) => h.y)) : null;
    }
    this.set(patch);
  };

  /** Only used while finding the floor. The scene looks for horizontal surfaces only. */
  onHitTest = (e: ViroCameraARHitTest) => {
    if (this.state.phase !== 'floor') return;
    const camY = e.cameraOrientation.position[1];
    const hit = e.hitTestResults.find((r) => {
      const below = camY - r.transform.position[1];
      return r.type.startsWith('ExistingPlane') && below > 0.4 && below < 2.3;
    });
    if (hit) this.floorHits.push({ t: Date.now(), y: hit.transform.position[1] });
  };

  private cursorFor(pos: V3, fwd: V3): V3 | null {
    const { phase, floorY, heightBase } = this.state;
    if (floorY === null) return null;
    if (phase === 'heightTop' && heightBase) {
      const y = yOnVertical(pos, fwd, heightBase);
      return y === null ? null : [heightBase[0], Math.min(Math.max(y, floorY), floorY + 8), heightBase[1]];
    }
    const p = floorPoint(pos, fwd, floorY);
    return p && [p[0], floorY, p[1]];
  }

  /** ARCore's own answer for the same aim. Saved for comparison only, so a failure is not an error. */
  async arcoreHit(): Promise<V3 | null> {
    const last = this.samples[this.samples.length - 1];
    if (!this.scene || !last) return null;
    try {
      const hits = await this.scene.performARHitTestWithRay(last.fwd);
      return (hits?.[0]?.transform?.position as V3) ?? null;
    } catch {
      return null;
    }
  }
}

export const session = new ArSession();
export const useAr = () => useSyncExternalStore(session.subscribe, session.get, session.get);

ViroMaterials.createMaterials({
  white: { diffuseColor: '#FFFFFF', lightingModel: 'Constant' },
  accent: { diffuseColor: '#FF6A2B', lightingModel: 'Constant' },
});

const label = StyleSheet.create({
  text: { fontSize: 14, color: '#FFFFFF', textAlign: 'center', textAlignVertical: 'center' },
}).text;

function Label({ at, text }: { at: V3; text: string }) {
  return (
    <ViroText text={text} position={at} style={label} width={1} height={0.3} scale={[0.6, 0.6, 0.6]}
      transformBehaviors={['billboard']} outerStroke={{ type: 'Outline', width: 3, color: '#16202B' }} />
  );
}

const lift = (p: P2, y: number): V3 => [p[0], y + 0.004, p[1]];

function Scene() {
  const s = useAr();
  const y = s.floorY ?? 0;
  const tapping = s.phase === 'corners' || s.phase === 'closing' || s.phase === 'heightBase';
  const last = s.corners[s.corners.length - 1];
  const live: P2 | null = s.cursor && [s.cursor[0], s.cursor[2]];
  const drawing = s.phase === 'corners' || s.phase === 'closing';
  return (
    <ViroARScene
      ref={session.attach}
      anchorDetectionTypes={['PlanesHorizontal']}
      onTrackingUpdated={session.onTracking}
      onCameraTransformUpdate={session.onCamera}
      onCameraARHitTest={s.phase === 'floor' ? session.onHitTest : undefined}
    >
      {s.corners.map((c, i) => (
        <ViroSphere key={`c${i}`} position={lift(c, y)} radius={0.018} materials={[i === 0 ? 'accent' : 'white']} />
      ))}
      {s.corners.slice(1).map((c, i) => {
        const a = s.corners[i];
        const mid: P2 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        return (
          <ViroNode key={`w${i}`}>
            <ViroPolyline points={[lift(a, y), lift(c, y)]} thickness={0.008} materials={['white']} />
            <Label at={[mid[0], y + 0.12, mid[1]]} text={`${dist(a, c).toFixed(2)} m`} />
          </ViroNode>
        );
      })}
      {drawing && last && live && dist(last, live) > 0.02 && (
        <ViroPolyline points={[lift(last, y), lift(live, y)]} thickness={0.006} materials={['accent']} />
      )}
      {s.phase === 'heightTop' && s.heightBase && (
        <ViroPolyline points={[lift(s.heightBase, y), [s.heightBase[0], y + 5, s.heightBase[1]]]} thickness={0.006} materials={['white']} />
      )}
      {s.cursor && tapping && (
        <ViroNode position={s.cursor}>
          <ViroBox width={0.16} height={0.002} length={0.006} materials={['accent']} />
          <ViroBox width={0.006} height={0.002} length={0.16} materials={['accent']} />
        </ViroNode>
      )}
      {s.cursor && s.phase === 'heightTop' && <ViroSphere position={s.cursor} radius={0.022} materials={['accent']} />}
    </ViroARScene>
  );
}

export function ArView({ onError }: { onError: (message: string) => void }) {
  return (
    <ViroARSceneNavigator
      style={StyleSheet.absoluteFill}
      initialScene={{ scene: Scene }}
      autofocus
      worldAlignment="Gravity"
      provider="none"
      onARSessionError={(e) => onError(JSON.stringify(e))}
    />
  );
}
