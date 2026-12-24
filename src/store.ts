import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { toCsv, type Room } from './geometry';

const file = () => new File(Paths.document, 'rooms.json');

export function loadRooms(): Room[] {
  const f = file();
  if (!f.exists) return [];
  return JSON.parse(f.textSync()) as Room[];
}

export function saveRooms(rooms: Room[]) {
  const f = file();
  if (!f.exists) f.create();
  f.write(JSON.stringify(rooms));
}

export async function shareResults(rooms: Room[], kind: 'csv' | 'json') {
  const f = new File(Paths.cache, `measure-trial-results.${kind}`);
  if (f.exists) f.delete();
  f.create();
  f.write(kind === 'csv' ? toCsv(rooms) : JSON.stringify(rooms, null, 2));
  await Sharing.shareAsync(f.uri, {
    mimeType: kind === 'csv' ? 'text/csv' : 'application/json',
    dialogTitle: 'Share trial results',
  });
}
