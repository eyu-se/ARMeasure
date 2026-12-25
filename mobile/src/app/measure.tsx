import { useLocalSearchParams } from 'expo-router';
import type { Tool } from '../../../shared/src/index.ts';
import { CameraGate } from '../components/Camera';
import { MeasureOne, toolNames } from '../components/MeasureOne';
import { MeasureRoom } from '../components/MeasureRoom';
import { Body, Page } from '../components/ui';
import { get, listOf, useStore } from '../lib/store';

export default function Measure() {
  const { project, tool } = useLocalSearchParams<{ project: string; tool: string }>(), s = useStore(), p = get(s, project, 'project');
  if (!p || !(tool === 'room' || Object.hasOwn(toolNames, tool))) return <Page><Body>That project no longer exists.</Body></Page>;
  return (
    <CameraGate>
      {tool === 'room' ? <MeasureRoom projectId={project} unit={p.doc.unit} name={`Room ${listOf(s, 'room', project).length + 1}`} />
        : <MeasureOne tool={tool as Tool} projectId={project} unit={p.doc.unit} count={listOf(s, 'measurement', project).filter((m) => m.doc.tool === tool).length} />}
    </CameraGate>
  );
}
