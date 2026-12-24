import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { areaText, fieldText, measurementFields, rename, show, totals, type Tool } from '../../../../shared/src/index.ts';
import { Conflicts } from '../../components/Conflicts';
import { toolNames } from '../../components/MeasureOne';
import { Body, Button, Buttons, Card, Field, H1, H2, Item, Page } from '../../components/ui';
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
  return (
    <Page>
      <H1>{p.doc.name}</H1>
      <Conflicts />
      <Button title="Map a room" kind="primary" onPress={() => router.push(`/measure?project=${id}&tool=room`)} />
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
