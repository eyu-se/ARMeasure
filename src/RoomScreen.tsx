import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { area, evaluate, isComplete, parseMetres, scaleOf, wallName, type Room } from './geometry';
import { Body, Button, Card, color, H1, H2, Plan, Row } from './ui';

const cm = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)} cm`;

function TapeInput({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  const bad = text.trim() !== '' && parseMetres(text) === null;
  return (
    <TextInput accessibilityLabel={label} value={text} keyboardType="decimal-pad" placeholder="metres" placeholderTextColor={color.muted}
      style={[s.input, bad && { borderColor: color.bad, borderWidth: 2 }]}
      onChangeText={(t) => { setText(t); onChange(parseMetres(t)); }} />
  );
}

export function RoomScreen({ room, onChange, onBack, onDelete }: {
  room: Room; onChange: (r: Room) => void; onBack: () => void; onDelete: () => void;
}) {
  const insets = useSafeAreaInsets();
  const results = evaluate(room);
  const scale = scaleOf(room);
  const n = room.corners.length;
  const setTape = (i: number, v: number | null) => {
    const tape = room.tape.map((t, j) => (j === i ? v : t));
    // The first wall taped becomes the check, unless the user picks another.
    const checkWall = room.checkWall === null && v !== null ? i : room.checkWall;
    onChange({ ...room, tape, checkWall });
  };
  const heightNow = room.height === null ? null : room.height * (scale ?? 1);

  return (
    <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      contentContainerStyle={{ padding: 16, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32, gap: 14 }}>
      <H1>{room.name}</H1>
      <Plan corners={room.corners} lengths={results.map((r) => r.corrected)} />
      <Card>
        <Row label="Floor area" value={`${(area(room.corners) * (scale ?? 1) ** 2).toFixed(2)} m²`} />
        {heightNow !== null && <Row label="Ceiling height" value={`${heightNow.toFixed(2)} m`} />}
        <Row label="Closing gap" value={`${(room.gap * 100).toFixed(1)} cm`} />
        <Body muted>{scale === null ? 'Camera readings only. No tape check yet.' : `Corrected by the tape check (× ${scale.toFixed(4)}).`}</Body>
      </Card>

      <H2>Tape lengths</H2>
      <Body>Measure every wall with a tape along the floor, corner to corner. Type metres, such as 4.25. One wall is the tape check that corrects the others, and the rest are scored against it.</Body>
      {results.map((r) => (
        <Card key={r.index}>
          <View style={s.wall}>
            <View style={{ flex: 1 }}>
              <Text style={s.name}>Wall {wallName(r.index, n)}</Text>
              <Body muted>Camera {r.camera.toFixed(2)} m</Body>
            </View>
            <TapeInput label={`Tape length of wall ${wallName(r.index, n)} in metres`} value={r.tape} onChange={(v) => setTape(r.index, v)} />
          </View>
          {r.tape !== null && (
            <View style={s.wall}>
              <Text style={[s.result, { color: r.ok === false ? color.bad : color.good }]}>
                {r.isCheck ? 'Used as the tape check' : r.error === null ? 'Choose a tape check wall'
                  : `${cm(r.error)}, ${r.ok ? 'within target' : 'outside target'}`}
              </Text>
              {!r.isCheck && (
                <Pressable accessibilityRole="button" hitSlop={8} style={s.link} onPress={() => onChange({ ...room, checkWall: r.index })}>
                  <Text style={s.linkText}>Use as check</Text>
                </Pressable>
              )}
            </View>
          )}
        </Card>
      ))}
      {room.height !== null && (
        <Card>
          <View style={s.wall}>
            <View style={{ flex: 1 }}>
              <Text style={s.name}>Ceiling height</Text>
              <Body muted>Camera {room.height.toFixed(2)} m</Body>
            </View>
            <TapeInput label="Tape ceiling height in metres" value={room.tapeHeight} onChange={(v) => onChange({ ...room, tapeHeight: v })} />
          </View>
          {room.tapeHeight !== null && heightNow !== null && scale !== null && <Body>{cm(heightNow - room.tapeHeight)} after the tape check. Not part of the score.</Body>}
        </Card>
      )}
      <Body muted>{isComplete(room) ? 'This room counts towards the trial.' : 'This room counts once every wall has a tape length.'}</Body>
      <Button title="Back to rooms" kind="primary" onPress={onBack} />
      <Button title="Delete room" onPress={() => Alert.alert('Delete this room?', `"${room.name}" can't be recovered.`, [
        { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: onDelete }])} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wall: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { fontSize: 17, fontWeight: '700', color: color.ink },
  input: { width: 112, height: 50, borderWidth: 1, borderColor: color.edge, borderRadius: 6, paddingHorizontal: 12, fontSize: 18, textAlign: 'right', color: color.ink, backgroundColor: '#FFFFFF' },
  result: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 16, fontWeight: '600', color: color.accent, textDecorationLine: 'underline' },
});
