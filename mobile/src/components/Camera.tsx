import { isARSupportedOnDevice, requestRequiredPermissions } from '@reactvision/react-viro';
import { useKeepAwake } from 'expo-keep-awake';
import { usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArView, session, trackingText, useAr, type Aim, type Spot } from '../lib/ar';
import { Body, Button, Buttons, color, Page } from './ui';

const service = Platform.OS === 'ios' ? 'ARKit' : 'Google Play Services for AR';

/** Checks AR support and the camera permission before starting the camera. */
export function CameraGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'ok' | 'blocked' | string>('checking');
  const check = async () => {
    try {
      if (!(await isARSupportedOnDevice()).isARSupported) return setState(`This phone doesn't support ${service}, so it can't measure with the camera. You can still draw a room and type its lengths.`);
      setState((await requestRequiredPermissions(['camera'])).camera ? 'ok' : 'blocked');
    } catch (e) { setState(`The camera could not start: ${String(e)}.${Platform.OS === 'ios' ? '' : ` Check that ${service} is installed and up to date.`}`); }
  };
  useEffect(() => { void check(); }, []);
  if (state === 'ok') return <>{children}</>;
  if (state === 'checking') return <View style={{ flex: 1, backgroundColor: color.ink }} />;
  return (
    <Page>
      <Body bad>{state === 'blocked' ? 'The camera is blocked. Allow it in the phone settings, then try again.' : state}</Body>
      {state === 'blocked' && <Button title="Open settings" onPress={() => Linking.openSettings()} />}
      <Button title="Try again" kind="primary" onPress={() => { setState('checking'); void check(); }} />
    </Page>
  );
}

/**
 * The camera view with its instruction, live reading and buttons.
 * `onPoint` may return a message, which is shown to the user.
 */
export function CameraScreen({ start, say, live, action = 'Set point', needsPoint = true, busyWork, onPoint, children, depth }: {
  start: Aim; say: string; live: string; action?: string; needsPoint?: boolean; busyWork: boolean; onPoint: (spot: Spot) => string | void; children?: ReactNode; depth?: boolean;
}) {
  useKeepAwake();
  const s = useAr(), insets = useSafeAreaInsets();
  const [note, setNote] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const pressed = useRef(0);
  useEffect(() => { session.reset(start); }, []);
  useEffect(() => { setNote(null); }, [say]);
  usePreventRemove(busyWork && !leaving, ({ repeat }) => {
    Alert.alert('Stop measuring?', 'The points you set will be lost.', [
      { text: 'Keep measuring', style: 'cancel' }, { text: 'Stop', style: 'destructive', onPress: () => { setLeaving(true); repeat(); } }]);
  });

  const set = () => {
    setNote(null);
    if (!needsPoint) { const m = onPoint({ at: [0, 0, 0] }); if (m) setNote(m); return; }
    const spot = session.take(pressed.current);
    const m = typeof spot === 'string' ? spot : onPoint(spot);
    if (m) setNote(m);
  };
  const ready = s.tracking === 'ok' && (needsPoint ? s.cursor !== null : s.floorSeen !== null);
  return (
    <View style={{ flex: 1, backgroundColor: color.ink }}>
      <ArView depth={depth} onError={(m) => setNote(`The camera session failed: ${m}`)} />
      {s.aim.on === 'surface' && <View pointerEvents="none" style={st.centre}><View style={st.ring} /></View>}
      <View pointerEvents="none" style={[st.top, { top: 12 }]}>
        <Text accessibilityLiveRegion="polite" style={st.say}>{trackingText(s) ?? say}</Text>
        {s.tooFar && s.tracking === 'ok' && <Text style={st.warn}>Step closer for a better reading.</Text>}
        {note && <Text accessibilityLiveRegion="assertive" style={st.warn}>{note}</Text>}
      </View>
      <View style={[st.bottom, { paddingBottom: insets.bottom + 14 }]}>
        <Text style={st.live}>{live}</Text>
        {action !== '' && <Button title={action} kind="primary" disabled={!ready} onPressIn={() => { pressed.current = Date.now(); }} onPress={set} />}
        <Buttons>{children}</Buttons>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  centre: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }, ring: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: '#FFFFFF' },
  top: { position: 'absolute', left: 16, right: 16, backgroundColor: color.ink, borderRadius: 6, padding: 14, gap: 6 }, say: { color: '#FFFFFF', fontSize: 16, lineHeight: 22 },
  warn: { color: '#FFB08F', fontSize: 15, lineHeight: 21, fontWeight: '600' }, bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: color.ink, padding: 14, gap: 10 },
  live: { color: '#FFFFFF', fontSize: 20, fontWeight: '700', textAlign: 'center' },
});
