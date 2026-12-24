import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Alert, BackHandler, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { isARSupportedOnDevice, requestRequiredPermissions } from '@reactvision/react-viro';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { isComplete, ROOMS_NEEDED, summarize, type Room } from './src/geometry';
import { MeasureScreen, type Setup } from './src/MeasureScreen';
import { RoomScreen } from './src/RoomScreen';
import { loadRooms, saveRooms, shareResults } from './src/store';
import { Body, Button, Card, color, H1, H2, Row } from './src/ui';

type Screen = { at: 'home' } | { at: 'new' } | { at: 'measure'; setup: Setup } | { at: 'room'; id: string };

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}

function Main() {
  const [screen, setScreen] = useState<Screen>({ at: 'home' });
  const [loaded] = useState(() => {
    try { return { rooms: loadRooms(), failed: false }; } catch { return { rooms: [] as Room[], failed: true }; }
  });
  const [rooms, setRooms] = useState(loaded.rooms);
  const home = () => setScreen({ at: 'home' });

  const update = (next: Room[]) => {
    setRooms(next);
    try { saveRooms(next); } catch (e) { Alert.alert('Could not save', String(e)); }
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen.at === 'home') return false;
      if (screen.at !== 'measure') home(); // while measuring, only the Stop button leaves
      return true;
    });
    return () => sub.remove();
  }, [screen.at]);

  const room = screen.at === 'room' ? rooms.find((r) => r.id === screen.id) : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: color.ground }}>
      <StatusBar style={screen.at === 'measure' ? 'light' : 'dark'} />
      {screen.at === 'home' && (
        <Home rooms={rooms} failed={loaded.failed} onNew={() => setScreen({ at: 'new' })} onOpen={(id) => setScreen({ at: 'room', id })} />
      )}
      {screen.at === 'new' && <NewRoom count={rooms.length} onStart={(setup) => setScreen({ at: 'measure', setup })} onBack={home} />}
      {screen.at === 'measure' && (
        <MeasureScreen setup={screen.setup} onCancel={home}
          onDone={(r) => { update([r, ...rooms]); setScreen({ at: 'room', id: r.id }); }} />
      )}
      {room && (
        <RoomScreen key={room.id} room={room} onBack={home}
          onChange={(r) => update(rooms.map((x) => (x.id === r.id ? r : x)))}
          onDelete={() => { update(rooms.filter((x) => x.id !== room.id)); home(); }} />
      )}
    </View>
  );
}

function usePagePadding() {
  const i = useSafeAreaInsets();
  return { padding: 16, paddingTop: i.top + 16, paddingBottom: i.bottom + 32, gap: 14 };
}

function Home({ rooms, failed, onNew, onOpen }: { rooms: Room[]; failed: boolean; onNew: () => void; onOpen: (id: string) => void }) {
  const pad = usePagePadding();
  const t = summarize(rooms);
  const share = (kind: 'csv' | 'json') => shareResults(rooms, kind).catch((e) => Alert.alert('Could not share', String(e)));
  return (
    <ScrollView contentContainerStyle={pad}>
      <H1>Measure trial</H1>
      <Body>Finds out whether this phone can measure rooms well enough. Target: 9 out of 10 walls within 3 cm or 1% after one tape check.</Body>
      {failed && <Text style={s.error}>Saved rooms could not be read. Measuring a new room will replace them.</Text>}
      <Card>
        <H2>{t.verdict === 'pass' ? 'Target met' : t.verdict === 'fail' ? 'Target missed' : 'More rooms needed'}</H2>
        <Row label="Rooms finished" value={`${t.rooms} of ${ROOMS_NEEDED}`} />
        <Row label="A room with plain walls" value={t.hasPlain ? 'Done' : 'Needed'} />
        <Row label="A room with poor light" value={t.hasPoorLight ? 'Done' : 'Needed'} />
        <Row label="Walls within target" value={t.walls ? `${t.within} of ${t.walls}` : 'None yet'} />
        {t.worst !== null && <Row label="Largest error" value={`${(t.worst * 100).toFixed(1)} cm`} />}
      </Card>
      <Button title="Measure a room" kind="primary" onPress={onNew} />
      {rooms.length > 0 && <H2>Rooms</H2>}
      {rooms.map((r) => (
        <Pressable key={r.id} accessibilityRole="button" style={s.item} onPress={() => onOpen(r.id)}>
          <Text style={s.itemName}>{r.name}</Text>
          <Body muted>{`${r.corners.length} walls, ${isComplete(r) ? 'finished' : 'tape lengths needed'}`}</Body>
        </Pressable>
      ))}
      {rooms.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Share spreadsheet" grow onPress={() => share('csv')} />
          <Button title="Share raw data" grow onPress={() => share('json')} />
        </View>
      )}
    </ScrollView>
  );
}

function NewRoom({ count, onStart, onBack }: { count: number; onStart: (s: Setup) => void; onBack: () => void }) {
  const pad = usePagePadding();
  const [name, setName] = useState(`Room ${count + 1}`);
  const [poorLight, setPoorLight] = useState(false);
  const [plainWalls, setPlainWalls] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const start = async () => {
    setProblem(null);
    try {
      const { isARSupported } = await isARSupportedOnDevice();
      if (!isARSupported) return setProblem("This phone doesn't support Google Play Services for AR, so it can't measure with the camera.");
      const { camera } = await requestRequiredPermissions(['camera']);
      if (!camera) return setProblem('The camera is blocked. Allow it in the phone settings, then try again.');
      onStart({ name: name.trim() || `Room ${count + 1}`, poorLight, plainWalls });
    } catch (e) {
      setProblem(`The camera could not start: ${String(e)}. Check that Google Play Services for AR is installed and up to date.`);
    }
  };

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={pad}>
      <H1>New room</H1>
      <Text nativeID="room-name" style={s.itemName}>Room name</Text>
      <TextInput accessibilityLabelledBy="room-name" value={name} onChangeText={setName} maxLength={60} style={s.input} />
      <View style={s.toggle}><Body>The light is poor</Body><Switch accessibilityLabel="The light is poor" value={poorLight} onValueChange={setPoorLight} trackColor={{ true: color.accent }} /></View>
      <View style={s.toggle}><Body>The walls are plain</Body><Switch accessibilityLabel="The walls are plain" value={plainWalls} onValueChange={setPlainWalls} trackColor={{ true: color.accent }} /></View>
      <Card>
        <H2>For a good reading</H2>
        <Body>Choose a room with straight walls and clear floor corners.</Body>
        <Body>Stand within about 2 m of each corner and point down at it.</Body>
        <Body>Hold still before each tap, and walk slowly between corners.</Body>
      </Card>
      {problem && <Text accessibilityLiveRegion="assertive" style={s.error}>{problem}</Text>}
      {problem?.startsWith('The camera is blocked') && <Button title="Open settings" onPress={() => Linking.openSettings()} />}
      <Button title="Start measuring" kind="primary" onPress={start} />
      <Button title="Back" onPress={onBack} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  item: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line, borderRadius: 6, padding: 16, gap: 2 },
  itemName: { fontSize: 17, fontWeight: '700', color: color.ink },
  input: { height: 50, borderWidth: 1, borderColor: color.edge, borderRadius: 6, paddingHorizontal: 14, fontSize: 17, color: color.ink, backgroundColor: '#FFFFFF' },
  toggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  error: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: color.bad },
});
