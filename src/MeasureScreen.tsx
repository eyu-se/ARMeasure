import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArView, session, useAr, type ArState } from './ar';
import {
  average, closeRoom, dist, floorPoint, floorSensitivity, gapIsLarge, median, perimeter, yOnVertical,
  type P2, type Room, type Sample, type V3,
} from './geometry';
import { Button, color } from './ui';

export type Setup = { name: string; poorLight: boolean; plainWalls: boolean };

const device = () => {
  const c = (Platform.constants ?? {}) as { Manufacturer?: string; Model?: string };
  return [c.Manufacturer, c.Model].filter(Boolean).join(' ') || Platform.OS;
};

const lostText: Record<number, string> = {
  2: 'Move the phone more slowly.',
  3: 'Not enough detail to follow. Point at something with texture.',
  4: 'Too dark. Turn on a light.',
};

function instruction(s: ArState): string {
  if (s.tracking === 'starting') return 'Move the phone slowly from side to side while the camera starts.';
  if (s.tracking === 'lost') return lostText[s.reason] ?? 'Camera lost its place. Hold still, then move slowly.';
  switch (s.phase) {
    case 'floor':
      return s.floorSeen === null
        ? 'Point at the bare floor and move slowly until it is found.'
        : `Floor found, ${(s.cameraY - s.floorSeen).toFixed(2)} m below the phone. If that looks right, set it.`;
    case 'corners':
      return s.corners.length === 0
        ? 'Put the cross exactly where two walls meet the floor, then set corner 1.'
        : `Go around the room in order. Set corner ${s.corners.length + 1}.`;
    case 'closing': return 'Set corner 1 again. This shows how far the measurement drifted.';
    case 'heightBase': return 'For the ceiling height, set a point where a wall meets the floor.';
    case 'heightTop': return 'Tilt up along the line and set the point where the wall meets the ceiling.';
    case 'done': return 'Finished.';
  }
}

export function MeasureScreen({ setup, onDone, onCancel }: { setup: Setup; onDone: (r: Room) => void; onCancel: () => void }) {
  useKeepAwake();
  const s = useAr();
  const insets = useSafeAreaInsets();
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pressedAt = useRef(0);
  const hits = useRef<(V3 | null)[]>([]);
  const closed = useRef<{ corners: P2[]; gap: number; closing: P2 } | null>(null);

  useEffect(() => { session.reset(); }, []);

  /** Readings from just before the finger touched the screen, because the touch itself shakes the phone. */
  const steadySamples = (): Sample[] => {
    const t = pressedAt.current || Date.now();
    return session.samples.filter((x) => x.t >= t - 450 && x.t <= t - 50);
  };

  const readFloor = (): P2 | null => {
    const samples = steadySamples();
    const points = samples.map((x) => floorPoint(x.pos, x.fwd, s.floorY!));
    if (samples.length < 4 || points.some((p) => p === null)) {
      setNote('Point at the floor and hold still for a moment.');
      return null;
    }
    const r = average(points as P2[])!;
    if (r.spread > 0.025) {
      setNote('The phone was moving. Hold still, then set the point.');
      return null;
    }
    return r.point;
  };

  const finish = (height: number | null) => {
    const c = closed.current!;
    onDone({
      id: `${Date.now()}`, ...setup, createdAt: new Date().toISOString(), device: device(), floorY: s.floorY!,
      rawCorners: s.corners, closing: c.closing, corners: c.corners, gap: c.gap, height, trackingLosses: s.losses,
      arcoreHits: hits.current, tape: c.corners.map(() => null), tapeHeight: null, checkWall: null,
    });
    session.set({ phase: 'done' });
  };

  const acceptClosing = (closing: P2) => {
    const r = closeRoom(s.corners, closing);
    const accept = () => {
      closed.current = { ...r, closing };
      session.set({ phase: 'heightBase' });
    };
    if (!gapIsLarge(r.gap, perimeter(s.corners))) return accept();
    Alert.alert('The room did not close', `Corner 1 is ${(r.gap * 100).toFixed(0)} cm away from where it started.`, [
      { text: 'Set corner 1 again', style: 'cancel' },
      { text: 'Keep it anyway', onPress: accept },
    ]);
  };

  const setPoint = async () => {
    setNote(null);
    if (s.phase === 'floor') return session.set({ floorY: s.floorSeen, phase: 'corners' });
    if (s.phase === 'heightTop') {
      const ys = steadySamples().map((x) => yOnVertical(x.pos, x.fwd, s.heightBase!)).filter((y): y is number => y !== null);
      if (ys.length < 4) return setNote('Point at the line and hold still for a moment.');
      if (Math.max(...ys) - Math.min(...ys) > 0.05) return setNote('The phone was moving. Hold still, then set the point.');
      const height = median(ys) - s.floorY!;
      if (height < 1.5 || height > 8) return setNote(`That gives a height of ${height.toFixed(2)} m. Aim at the ceiling and try again.`);
      return finish(height);
    }
    const p = readFloor();
    if (!p) return;
    if (s.phase === 'corners') {
      if (s.corners.some((c) => dist(c, p) < 0.05)) return setNote('That is on top of a corner you already set.');
      setBusy(true);
      const hit = await session.arcoreHit();
      setBusy(false);
      hits.current = [...hits.current, hit];
      return session.set({ corners: [...session.get().corners, p] });
    }
    if (s.phase === 'closing') return acceptClosing(p);
    if (s.phase === 'heightBase') return session.set({ heightBase: p, phase: 'heightTop' });
  };

  const undo = () => {
    setNote(null);
    if (s.phase === 'heightTop') return session.set({ phase: 'heightBase', heightBase: null });
    if (s.phase === 'heightBase') { closed.current = null; return session.set({ phase: 'closing' }); }
    if (s.phase === 'closing') return session.set({ phase: 'corners' });
    if (s.corners.length) {
      hits.current = hits.current.slice(0, -1);
      return session.set({ corners: s.corners.slice(0, -1) });
    }
    session.set({ phase: 'floor', floorY: null });
  };

  const cancel = () => {
    if (!s.corners.length) return onCancel();
    Alert.alert('Stop measuring?', 'The corners you set will be lost.', [
      { text: 'Keep measuring', style: 'cancel' },
      { text: 'Stop', style: 'destructive', onPress: onCancel },
    ]);
  };

  const onFloor = s.phase === 'corners' || s.phase === 'closing' || s.phase === 'heightBase';
  const ready = s.tracking === 'ok' && !busy && (s.phase === 'floor' ? s.floorSeen !== null : s.cursor !== null);
  const lastSample = session.samples[session.samples.length - 1];
  const tooFar = onFloor && s.cursor && s.floorY !== null && lastSample
    ? floorSensitivity(lastSample.pos, [s.cursor[0], s.cursor[2]], s.floorY) > 0.05 : false;
  const last = s.corners[s.corners.length - 1];
  const live = s.cursor && s.phase === 'corners' && last ? dist(last, [s.cursor[0], s.cursor[2]]) : null;
  const rise = s.phase === 'heightTop' && s.cursor ? s.cursor[1] - s.floorY! : null;

  return (
    <View style={st.fill}>
      <ArView onError={(m) => setNote(`The camera session failed: ${m}`)} />
      <View pointerEvents="none" style={[st.top, { top: insets.top + 12 }]}>
        <Text accessibilityLiveRegion="polite" style={st.topText}>{instruction(s)}</Text>
        {tooFar && s.tracking === 'ok' && <Text style={st.warn}>Step closer to this corner for a better reading.</Text>}
        {note && <Text accessibilityLiveRegion="assertive" style={st.warn}>{note}</Text>}
      </View>
      <View style={[st.bottom, { paddingBottom: insets.bottom + 16 }]}>
        <Text style={st.live}>
          {live !== null ? `${live.toFixed(2)} m` : rise !== null ? `Height ${rise.toFixed(2)} m` : `${s.corners.length} corners set`}
        </Text>
        <View style={st.buttons}>
          <Button title="Undo" grow onPress={undo} disabled={s.phase === 'floor'} />
          <Button title={s.phase === 'floor' ? 'Set floor' : 'Set point'} kind="primary" grow disabled={!ready}
            onPressIn={() => { pressedAt.current = Date.now(); }} onPress={setPoint} />
        </View>
        <View style={st.buttons}>
          <Button title="Stop" grow onPress={cancel} />
          {s.phase === 'corners' && (
            <Button title="All corners set" grow disabled={s.corners.length < 3} onPress={() => { setNote(null); session.set({ phase: 'closing' }); }} />
          )}
          {(s.phase === 'heightBase' || s.phase === 'heightTop') && <Button title="Skip height" grow onPress={() => finish(null)} />}
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.ink },
  top: { position: 'absolute', left: 16, right: 16, backgroundColor: color.ink, borderRadius: 6, padding: 14, gap: 6 },
  topText: { color: '#FFFFFF', fontSize: 16, lineHeight: 22 },
  warn: { color: '#FFB08F', fontSize: 15, lineHeight: 21, fontWeight: '600' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: color.ink, padding: 16, gap: 10 },
  live: { color: '#FFFFFF', fontSize: 22, fontWeight: '700', textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: 10 },
});
