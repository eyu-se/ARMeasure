import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert } from 'react-native';
import { fitScale, formatLength, lengthText, parseLength, planDrawing, show, wallName, type Unit } from '../../../../shared/src/index.ts';
import { CameraGate } from '../../components/Camera';
import { RecordRoom } from '../../components/RecordRoom';
import { Body, Button, Card, Field, H1, H2, Page, Sheet } from '../../components/ui';
import { discard, load, save, share, type Take, type Truth } from '../../lib/aiTest';
import { get, useStore } from '../../lib/store';

function Tape({ label, metres, unit, onChange }: { label: string; metres: number | null; unit: Unit; onChange: (m: number | null) => void }) {
  const [text, setText] = useState(metres === null ? '' : formatLength(metres, unit));
  const bad = text.trim() !== '' && parseLength(text, unit) === null;
  return <><Field label={label} value={text} keyboardType={unit === 'ft' ? 'default' : 'decimal-pad'} onChangeText={(x) => { setText(x); const m = parseLength(x, unit); if (m !== null || !x.trim()) onChange(m); }} />{bad && <Body bad>That is not a length.</Body>}</>;
}

/** Collects what is needed to judge AI mapping: a recording, the room as set by hand, and tape readings. */
export default function AiTest() {
  const { id } = useLocalSearchParams<{ id: string }>(), s = useStore(), room = get(s, id, 'room')?.doc;
  const unit = (room && get(s, room.projectId, 'project')?.doc.unit) ?? 'm', walls = room?.corners.length ?? 0;
  const [data, setData] = useState(() => load(id, walls)), [recording, setRecording] = useState(false), [packing, setPacking] = useState<string | null>(null);
  const plan = useMemo(() => {
    if (!room) return null;
    const v = show(room), draw = (k: number) => planDrawing(v, { s: k, text: 10.5, unit, numbers: true });
    return draw(fitScale(v, 350, 330, 10.5, draw));
  }, [room, unit]);
  if (!room || !plan) return <Page><H1>Room not found</H1></Page>;
  const put = (next: typeof data) => { setData(next); save(id, next); };
  const truth = (t: Partial<Truth>) => put({ ...data, truth: { ...data.truth, ...t } });
  if (recording) return <CameraGate><RecordRoom onCancel={() => setRecording(false)} onDone={(take) => { put({ ...data, takes: [...data.takes, take] }); setRecording(false); }} /></CameraGate>;

  const send = async (take: Take) => {
    setPacking(take.id);
    try { await share(room.name, room, data.truth, take); } catch (e) { Alert.alert('Not sent', (e as Error).message); }
    setPacking(null);
  };
  const done = data.truth.walls.filter((x) => x !== null).length;
  return (
    <Page>
      <H1>{`AI test: ${room.name}`}</H1>
      <Body>The recording shows the inside of the room. It stays on this phone until you send it yourself.</Body>
      <Card>
        <H2>1. Record the room</H2>
        <Body>Turn on the lights and cover large mirrors. Walk slowly for 40 to 60 seconds. Two recordings of each room are better than one.</Body>
        <Button title="Record" kind="primary" onPress={() => setRecording(true)} />
      </Card>
      <Card>
        <H2>2. Measure with a tape</H2>
        <Body>{`Measure each wall at floor level, from corner to corner. Leave out any wall you can't reach. ${done} of ${walls} done.`}</Body>
        <Sheet drawing={plan} height={350} label="Plan with numbered corners" />
        {data.truth.walls.map((m, i) => <Tape key={i} label={`Wall ${wallName(i, walls)}`} metres={m} unit={unit} onChange={(x) => truth({ walls: data.truth.walls.map((y, j) => (j === i ? x : y)) })} />)}
        <Tape label="Ceiling height" metres={data.truth.height} unit={unit} onChange={(height) => truth({ height })} />
        <Field label="Notes, such as white walls or a mirror" value={data.truth.notes} onChangeText={(notes) => truth({ notes })} maxLength={300} />
      </Card>
      <H2>3. Send the recordings</H2>
      {data.takes.length === 0 && <Body muted>No recordings yet.</Body>}
      {data.takes.map((t, i) => (
        <Card key={t.id}>
          <H2>{`Recording ${i + 1}`}</H2>
          <Body>{`${t.seconds} s, ${t.around}% of the way round, ${t.depthFrames ? `${t.depthFrames} depth pictures` : 'no depth'}`}</Body>
          {t.around < 100 && <Body bad>Part of the room was not shown. Record it again if you can.</Body>}
          <Button title={packing === t.id ? 'Packing…' : 'Send file'} kind="primary" disabled={packing !== null} onPress={() => void send(t)} />
          <Button title="Delete recording" kind="link" onPress={() => { discard(t.id); put({ ...data, takes: data.takes.filter((x) => x.id !== t.id) }); }} />
        </Card>
      ))}
      <Body muted>{`Walls set by hand: ${show(room).walls.map((w) => lengthText(w.length, unit)).join(', ')}`}</Body>
    </Page>
  );
}
