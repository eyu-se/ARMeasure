import { useLocalSearchParams, useRouter } from 'expo-router';
import { requestCameraPermissionsAsync } from 'expo-image-picker';
import { useState } from 'react';
import { Alert } from 'react-native';
import { areaText, fieldText, fromScan, measurementFields, readScan, rename, show, totals, type Tool } from '../../../../shared/src/index.ts';
import { Conflicts } from '../../components/Conflicts';
import { Photos } from '../../components/Photos';
import { toolNames } from '../../components/MeasureOne';
import { Body, Button, Buttons, Card, Field, H1, H2, Item, Page } from '../../components/ui';
import { newId } from '../../lib/native';
import { canScanRooms, scanRoom } from '../../lib/roomScan';
import { change, create, get, listOf, remove, useStore } from '../../lib/store';
import { units } from '../index';

export default function Project() {
  const { id } = useLocalSearchParams<{ id: string }>(), router = useRouter(), s = useStore(), p = get(s, id, 'project');
  const [name, setName] = useState(p?.doc.name ?? '');
  if (!p) return <Page><H1>Project not found</H1><Body>It may have been deleted.</Body></Page>;
  const { unit } = p.doc, rooms = listOf(s, 'room', id), singles = listOf(s, 'measurement', id);
  const draw = () => router.push(`/room/${create('room', {
    projectId: id, name: `Room ${rooms.length + 1}`, createdAt: new Date().toISOString(), corners: [[0, 0], [4, 0], [4, 3], [0, 3]], bulges: [0, 0, 0, 0], height: 2.8,
    openings: [], niches: [], columns: [], check: null, taped: [], capture: null,
  })}`);
  const auto = canScanRooms();
  const scan = async () => {
    try {
      if (!(await requestCameraPermissionsAsync()).granted) return Alert.alert('The camera is blocked', 'Allow it in Settings, then try again.');
      const json = await scanRoom();
      if (json === null) return;
      const found = readScan(json), r = found && fromScan(found, newId);
      if (!r) return Alert.alert('No room found', 'The scan did not find enough walls. Try again, walking slowly all the way round, or map the room by tapping its corners.');
      const { notes, ...shape } = r;
      router.push(`/room/${create('room', {
        projectId: id, name: `Room ${rooms.length + 1}`, createdAt: new Date().toISOString(), ...shape, niches: [], columns: [], beams: [], check: null, taped: [],
        capture: { corners: shape.corners, closing: null, gap: 0, curves: [], device: 'Automatic scan (LiDAR)' },
      })}`);
      if (notes.length) Alert.alert('Check the scan', notes.join('\n\n'));
    } catch (e) { Alert.alert('The scan stopped', (e as Error).message); }
  };
  return (
    <Page>
      <H1>{p.doc.name}</H1>
      <Conflicts />
      {auto && <Button title="Scan a room automatically" kind="primary" onPress={() => void scan()} />}
      <Button title="Map a room" kind={auto ? 'plain' : 'primary'} onPress={() => router.push(`/measure?project=${id}&tool=room`)} />
      <Buttons>{(Object.keys(toolNames) as Tool[]).map((t) => <Button key={t} title={toolNames[t]} grow onPress={() => router.push(`/measure?project=${id}&tool=${t}`)} />)}</Buttons>
      <H2>Rooms</H2>
      {rooms.length === 0 && <Body muted>No rooms yet.</Body>}
      {rooms.map((r) => { const v = show(r.doc); return <Item key={r.id} title={v.name} detail={`${areaText(totals(v).floor, unit)}, ${v.walls.length} walls${r.doc.capture && !r.doc.check ? ', no tape check yet' : ''}`} onPress={() => router.push(`/room/${r.id}`)} />; })}
      <Button title="Draw a room and type its lengths" onPress={draw} />
      {singles.length > 0 && <H2>Single measurements</H2>}
      {singles.map((m) => (
        <Card key={m.id}>
          <H2>{m.doc.name}</H2>
          <Body>{measurementFields[m.doc.tool].filter((f) => m.doc.values[f.key] !== undefined).map((f) => `${f.label} ${fieldText(m.doc.values[f.key], f.kind, unit)}`).join(', ')}</Body>
          <Photos ids={m.doc.photos} of={m.doc.name} onChange={(photos) => change(m.id, { ...m.doc, photos })} />
          <Button title="Delete" accessibilityLabel={`Delete ${m.doc.name}`} kind="link" onPress={() => Alert.alert(`Delete “${m.doc.name}”?`, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => remove(m.id) }])} />
        </Card>
      ))}
      {singles.length > 0 && <Body muted>Single measurements come from the camera only, with no tape check.</Body>}
      <Card>
        <H2>Project settings</H2>
        <Field label="Project name" value={name} onChangeText={(x) => { setName(x); if (x.trim() && x.trim() !== p.doc.name) change(id, rename(p.doc, x)); }} maxLength={80} />
        <Buttons>{units.map(([u, t]) => <Button key={u} title={t} on={unit === u} grow onPress={() => change(id, { ...p.doc, unit: u })} />)}</Buttons>
        <Button title="Delete project" kind="link" onPress={() => Alert.alert(`Delete “${p.doc.name}”?`, 'Its rooms and measurements are deleted too.', [
          { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { router.back(); remove(id); } }])} />
      </Card>
    </Page>
  );
}
