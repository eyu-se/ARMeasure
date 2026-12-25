import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert } from 'react-native';
import {
  areaText, ceilingSlope, fitScale, heightText, openingNames, legend, lengthText, planDrawing, problems, rename, setCheck, setWallLength, show, totals, unscale, volumeText, wallDrawing, wallName,
} from '../../../../shared/src/index.ts';
import { Photos } from '../../components/Photos';
import { Conflicts } from '../../components/Conflicts';
import { Body, Button, Buttons, Card, Field, H1, H2, LengthField, Notice, Page, Row, Sheet } from '../../components/ui';
import { change, get, remove, useStore } from '../../lib/store';

export default function RoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), router = useRouter(), s = useStore(), item = get(s, id, 'room');
  const [picked, setPicked] = useState<number | null>(null), [name, setName] = useState(item?.doc.name ?? '');
  const room = item?.doc, unit = (room && get(s, room.projectId, 'project')?.doc.unit) ?? 'm';
  const v = useMemo(() => (room ? show(room) : null), [room]);
  const plan = useMemo(() => {
    if (!v) return null;
    const draw = (k: number) => planDrawing(v, { s: k, text: 10.5, unit, numbers: true });
    return draw(fitScale(v, 350, 370, 10.5, draw));
  }, [v, unit]);
  if (!room || !v || !plan) return <Page><H1>Room not found</H1><Body>It may have been deleted.</Body></Page>;
  const t = totals(v), n = v.walls.length, w = picked === null ? undefined : v.walls[picked], issues = problems(v);
  const save = (next: typeof room) => change(id, next);
  const features = [
    ...v.openings.map((o) => ({ id: o.id, key: 'openings' as const, title: `${openingNames[o.kind]}, wall ${wallName(o.wall, n)}`, detail: `${lengthText(o.width, unit)} × ${lengthText(o.height, unit)}${o.rise ? `, ${lengthText(o.height - o.rise, unit)} at the sides` : ''}${o.sill > 0.01 ? `, ${lengthText(o.sill, unit)} above the floor` : ''}` })),
    ...v.niches.map((o) => ({ id: o.id, key: 'niches' as const, title: `Niche, wall ${wallName(o.wall, n)}`, detail: `${lengthText(o.width, unit)} × ${lengthText(o.height, unit)}, ${lengthText(o.depth, unit)} deep` })),
    ...v.columns.map((o) => ({ id: o.id, key: 'columns' as const, title: 'Column', detail: `${lengthText(o.w, unit)} × ${lengthText(o.d, unit)}` })),
    ...v.beams.map((o) => ({ id: o.id, key: 'beams' as const, title: 'Beam', detail: `${lengthText(o.d, unit)} wide, hangs down ${lengthText(o.drop, unit)}` })),
  ];
  return (
    <Page>
      <H1>{room.name}</H1>
      <Conflicts />
      <Sheet drawing={plan} height={390} label={`Plan of ${room.name} with all lengths`} />
      <Body muted>{legend}</Body>
      {issues.length > 0 && <Notice><H2>Check these</H2>{issues.map((x) => <Body key={x}>{x}</Body>)}</Notice>}
      {room.capture && !room.check && <Notice><H2>Add a tape check</H2><Body>Measure one long wall with a tape. Pick it below and type its length, and the whole room is corrected to match.</Body></Notice>}
      <Card>
        <Row label="Floor area" value={areaText(t.floor, unit)} /><Row label="Perimeter" value={lengthText(t.perimeter, unit)} /><Row label="Ceiling height" value={heightText(t, unit)} />{!!ceilingSlope(v) && <Row label="Ceiling slope" value={`${((ceilingSlope(v)! * 180) / Math.PI).toFixed(1)}°`} />}
        <Row label="Walls, less openings" value={areaText(t.wallsNet, unit)} /><Row label="Volume" value={volumeText(t.volume, unit)} />
        {room.capture?.closing && <Row label="Closing gap" value={lengthText(room.capture.gap, unit)} />}
      </Card>
      <H2>Walls</H2>
      <Buttons>{v.walls.map((x) => <Button key={x.index} title={wallName(x.index, n)} accessibilityLabel={`Wall ${wallName(x.index, n)}, ${lengthText(x.length, unit)}`} on={picked === x.index} onPress={() => setPicked(picked === x.index ? null : x.index)} />)}</Buttons>
      {w && (
        <Card>
          <Sheet drawing={wallDrawing(v, w.index, { s: Math.min(55, 260 / Math.max(w.length, t.high)), text: 10, unit })} height={210} label={`Wall ${wallName(w.index, n)} seen from inside`} />
          <LengthField key={`t${w.index}`} label="Tape check: correct the whole room to this length" metres={w.length} unit={unit} onSave={(m) => save(setCheck(room, w.index, m))} />
          {!w.bulge && <LengthField key={`l${w.index}`} label="Change only this wall" metres={w.length} unit={unit} onSave={(m) => save(setWallLength(room, w.index, m))} />}
          {w.bulge !== 0 && <Body muted>{`Curved, with a radius of ${lengthText(w.radius!, unit)}. A tape check on a curved wall uses the length along the curve.`}</Body>}
        </Card>
      )}
      {room.check && <Button title={`Remove the tape check (wall ${wallName(room.check.wall, n)})`} onPress={() => save(setCheck(room, null))} />}
      {features.length > 0 && <H2>Doors, windows and features</H2>}
      {features.map((f) => (
        <Card key={f.id}><H2>{f.title}</H2><Body>{f.detail}</Body>
          <Button title="Remove" kind="link" accessibilityLabel={`Remove ${f.title}`} onPress={() => save({ ...room, [f.key]: ((room[f.key] ?? []) as { id: string }[]).filter((o) => o.id !== f.id) })} /></Card>
      ))}
      <Card>
        <H2>Photos</H2>
        <Photos ids={room.photos} of={room.name} onChange={(photos) => save({ ...room, photos })} />
      </Card>
      <Card>
        <H2>AI test</H2>
        <Body>Record this room so we can compare AI with the points you set and with a tape.</Body>
        <Button title="Record and add tape readings" onPress={() => router.push(`/ai-test/${id}`)} />
      </Card>
      <Card>
        <H2>Room settings</H2>
        <Field label="Room name" value={name} onChangeText={(x) => { setName(x); if (x.trim() && x.trim() !== room.name) save(rename(room, x)); }} maxLength={80} />
        {!room.ceiling && <LengthField label="Ceiling height" metres={v.height} unit={unit} onSave={(m) => { if (m >= 0.5) save({ ...room, height: unscale(room, m) }); }} />}
        {!!room.ceiling && <Button title="Make the ceiling flat" onPress={() => save({ ...room, ceiling: null })} />}
        <Body muted>Move corners, change ceiling heights, and export PDF, PNG, DXF or GLB in the web app.</Body>
        <Button title="Delete room" kind="link" onPress={() => Alert.alert(`Delete “${room.name}”?`, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { router.back(); remove(id); } }])} />
      </Card>
    </Page>
  );
}
