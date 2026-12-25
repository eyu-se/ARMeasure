import { useKeepAwake } from 'expo-keep-awake';
import { usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { discard, newFolder, type Take } from '../lib/aiTest';
import { ArView, camera, session, trackingText, useAr } from '../lib/ar';
import { newId } from '../lib/native';
import { Button, Buttons, color } from './ui';

const PARTS = 12, LONGEST = 120;

/** Records video, the phone's position and depth while the user walks round the room. */
export function RecordRoom({ onDone, onCancel }: { onDone: (take: Take) => void; onCancel: () => void }) {
  useKeepAwake();
  const s = useAr(), insets = useSafeAreaInsets();
  const [on, setOn] = useState<{ id: string; since: number } | null>(null), [seconds, setSeconds] = useState(0), [busy, setBusy] = useState(false), [warning, setWarning] = useState<string | null>(null);
  const seen = useRef(new Set<number>()), depth = useRef(false);
  useEffect(() => { session.reset({ on: 'find-floor' }); }, []);
  usePreventRemove(on !== null, () => Alert.alert('Still recording', 'Stop the recording first.'));
  if (on) seen.current.add(Math.floor(((s.heading + Math.PI) / (2 * Math.PI)) * PARTS) % PARTS);

  useEffect(() => {
    if (!on) return;
    const tick = setInterval(async () => {
      setSeconds(Math.floor((Date.now() - on.since) / 1000));
      const c = await camera.recorder?.getCaptureConditions().catch(() => null);
      setWarning(!c?.valid ? null : c.dark ? 'Too dark. Turn on more lights.' : (c.predictedBlurPx ?? 0) > 3 || (c.angularSpeedDegPerSec ?? 0) > 45 ? 'Turn more slowly.' : null);
    }, 500);
    return () => clearInterval(tick);
  }, [on]);
  useEffect(() => { if (on && seconds >= LONGEST) void stop(); }, [seconds]);

  const start = async () => {
    const r = camera.recorder;
    if (!r) return;
    setBusy(true);
    const id = newId();
    try {
      if (!(await r.isRecordingSupported())) throw new Error('This phone cannot record the camera and its position.');
      depth.current = await r.isRecordingSupported({ depth: true });
      const reply = await r.startRecording(newFolder(id), { depth: depth.current });
      if (!reply.success) throw new Error(reply.error ?? 'The recording did not start.');
      seen.current.clear();
      setSeconds(0);
      setOn({ id, since: Date.now() });
    } catch (e) { discard(id); Alert.alert('The recording did not start', (e as Error).message); }
    setBusy(false);
  };
  const stop = async () => {
    if (!on || busy) return;
    setBusy(true);
    try {
      const r = await camera.recorder!.stopRecording();
      if (!r.success) throw new Error(r.error ?? 'The recording could not be saved.');
      const take = { id: on.id, at: new Date().toISOString(), seconds: Math.round(r.durationSec), frames: r.frames, depthFrames: r.depthFrames, around: Math.round((seen.current.size / PARTS) * 100), floorY: s.floorY };
      setOn(null);
      setTimeout(() => onDone(take), 0); // after the guard above has let go
    } catch (e) { discard(on.id); setOn(null); Alert.alert('The recording was lost', (e as Error).message); }
    setBusy(false);
  };

  const around = Math.round((seen.current.size / PARTS) * 100), floor = s.floorY !== null;
  const say = !floor ? (s.floorSeen === null ? 'Point at the bare floor and move slowly until it is found.' : 'Floor found. Set it.')
    : !on ? 'Stand near the middle. Hold the phone at chest height, tilted so that both the wall and the floor show.'
      : around < 100 ? 'Walk slowly round the middle, facing the walls. Show every corner and where the walls meet the floor.'
        : seconds < 40 ? 'Good. Go round once more from slightly different places.' : 'You have enough. Return to where you started, then stop.';
  return (
    <View style={{ flex: 1, backgroundColor: color.ink }}>
      <ArView depth onError={(m) => setWarning(`The camera failed: ${m}`)} />
      <View pointerEvents="none" style={st.top}>
        <Text accessibilityLiveRegion="polite" style={st.say}>{trackingText(s) ?? say}</Text>
        {on && warning && <Text accessibilityLiveRegion="assertive" style={st.warn}>{warning}</Text>}
      </View>
      <View style={[st.bottom, { paddingBottom: insets.bottom + 14 }]}>
        <Text style={st.live}>{on ? `${seconds} s   ${around}% of the way round` : 'Not recording'}</Text>
        {!floor ? <Button title="Set floor" kind="primary" disabled={s.floorSeen === null || s.tracking !== 'ok'} onPress={() => session.set({ floorY: s.floorSeen, aim: { on: 'none' } })} />
          : on ? <Button title="Stop and save" kind="primary" disabled={busy || seconds < 5} onPress={() => void stop()} />
            : <Button title="Start recording" kind="primary" disabled={busy || s.tracking !== 'ok'} onPress={() => void start()} />}
        {!on && <Buttons><Button title="Cancel" grow onPress={onCancel} /></Buttons>}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  top: { position: 'absolute', top: 12, left: 16, right: 16, backgroundColor: color.ink, borderRadius: 6, padding: 14, gap: 6 }, say: { color: '#FFFFFF', fontSize: 16, lineHeight: 22 },
  warn: { color: '#FFB08F', fontSize: 15, lineHeight: 21, fontWeight: '600' }, bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: color.ink, padding: 14, gap: 10 },
  live: { color: '#FFFFFF', fontSize: 20, fontWeight: '700', textAlign: 'center' },
});
