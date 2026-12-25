// Recordings for deciding whether AI can map a room. See docs/ai-mapping. Not part of the finished app.
import { Directory, File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { NativeModules } from 'react-native';
import type { Room } from '../../../shared/src/index.ts';
import { getMeta, setMeta } from './native';

/** Tape readings in metres, one per wall, null where not measured. */
export type Truth = { walls: (number | null)[]; height: number | null; notes: string };
export type Take = { id: string; at: string; seconds: number; frames: number; depthFrames: number; around: number; floorY: number | null };
type Saved = { truth: Truth; takes: Take[] };

const root = new Directory(Paths.document, 'ai-tests');
const folder = (take: string) => new Directory(root, take);
const newPath = (take: string) => decodeURI(folder(take).uri).replace(/^file:\/\//, '').replace(/\/$/, '');
const key = (room: string) => `ai-test:${room}`;

export function load(room: string, walls: number): Saved {
  const s: Saved = JSON.parse(getMeta(key(room)) ?? 'null') ?? { truth: { walls: [], height: null, notes: '' }, takes: [] };
  return { ...s, truth: { ...s.truth, walls: Array.from({ length: walls }, (_, i) => s.truth.walls[i] ?? null) } };
}
export const save = (room: string, s: Saved) => setMeta(key(room), JSON.stringify(s));

/** An empty folder for a new recording, as the plain path the recorder expects. */
export function newFolder(take: string): string {
  if (!root.exists) root.create();
  folder(take).create();
  return newPath(take);
}
export const discard = (take: string) => { if (folder(take).exists) folder(take).delete(); };

/** Adds the hand-set room and the tape readings to the recording, zips it and opens the share sheet. */
export async function share(name: string, room: Room, truth: Truth, take: Take): Promise<void> {
  if (!(await isAvailableAsync())) throw new Error('This phone cannot share files.');
  const log = new File(folder(take.id), 'session.jsonl');
  if (!log.exists) throw new Error('The recording is missing.');
  const lines = log.textSync().split('\n').filter((l) => l && !l.startsWith('{"type":"truth"'));
  const { photos: _, ...handSet } = room;
  log.write(`${[...lines, JSON.stringify({ type: 'truth', tape: truth, take, room: handSet })].join('\n')}\n`);
  const reply = JSON.parse(await NativeModules.VRTARSceneNavigatorModule.rvPrepareScanRecording(newPath(take.id))) as { success: boolean; path?: string; error?: string };
  if (!reply.success || !reply.path) throw new Error(reply.error ?? 'The recording could not be packed.');
  const zip = new File(Paths.cache, `${name.replace(/[^\w-]+/g, '-').slice(0, 40) || 'room'}-${take.id.slice(-6)}.zip`);
  if (zip.exists) zip.delete();
  const packed = new File(`file://${reply.path.replace(/^file:\/\//, '')}`);
  packed.copySync(zip);
  packed.delete();
  await shareAsync(zip.uri, { mimeType: 'application/zip', dialogTitle: 'Send the recording' });
}
