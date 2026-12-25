import { useRouter } from 'expo-router';
import { useState } from 'react';
import type { Unit } from '../../../shared/src/index.ts';
import { Conflicts } from '../components/Conflicts';
import { Body, Button, Buttons, Card, Field, H2, Item, Page } from '../components/ui';
import { create, listOf, unsent, useStore } from '../lib/store';

export const units: [Unit, string][] = [['m', 'Metres'], ['cm', 'Centimetres'], ['ft', 'Feet']];

export default function Projects() {
  const s = useStore(), router = useRouter(), projects = listOf(s, 'project'), waiting = unsent(s);
  const [name, setName] = useState(''), [unit, setUnit] = useState<Unit>('m');
  const status = s.status === 'signed-out' ? 'Only on this phone. Sign in to back up and use the web app.'
    : s.status === 'syncing' ? 'Syncing…' : s.status === 'synced' ? 'Synced.' : s.status === 'waiting' ? `Offline. Saved on this phone${waiting ? `, ${waiting} to sync` : ''}.` : `Not synced. ${s.message}`;
  return (
    <Page>
      <Item title={s.email ?? 'Account and sync'} detail={status} onPress={() => router.push('/account')} />
      <Conflicts />
      {projects.length > 0 && <H2>Projects</H2>}
      {projects.map((p) => {
        const n = listOf(s, 'room', p.id).length;
        return <Item key={p.id} title={p.doc.name} detail={`${n} ${n === 1 ? 'room' : 'rooms'}`} onPress={() => router.push(`/project/${p.id}`)} />;
      })}
      <Card>
        <H2>New project</H2>
        <Field label="Project name" value={name} onChangeText={setName} maxLength={80} />
        <Buttons>{units.map(([u, t]) => <Button key={u} title={t} on={unit === u} grow onPress={() => setUnit(u)} />)}</Buttons>
        <Button title="Create project" kind="primary" disabled={!name.trim()} onPress={() => {
          const id = create('project', { name: name.trim(), type: 'measurements', unit, createdAt: new Date().toISOString() });
          setName('');
          router.push(`/project/${id}`);
        }} />
      </Card>
      {projects.length === 0 && <Body muted>A project holds the rooms and measurements of one place, such as a house. Everything works without internet.</Body>}
    </Page>
  );
}
