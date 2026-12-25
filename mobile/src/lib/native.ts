// Everything the app keeps on the phone goes through here.
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths, UploadType } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseSync } from 'expo-sqlite';
import type { LocalItem } from '../../../shared/src/index.ts';

const folder = new Directory(Paths.document, 'photos');
const db = openDatabaseSync('measurements.db');
db.execSync(`
pragma journal_mode = wal;
create table if not exists items (id text primary key not null, json text not null);
create table if not exists photos (id text primary key not null);
create table if not exists meta (key text primary key not null, value text not null);
`);

export const loadItems = (): LocalItem[] => db.getAllSync<{ json: string }>('select json from items').map((r) => JSON.parse(r.json));
export const saveItems = (items: LocalItem[]) => db.withTransactionSync(() => {
  for (const i of items) db.runSync('insert or replace into items (id, json) values (?, ?)', i.id, JSON.stringify(i));
});
export const getMeta = (key: string) => db.getAllSync<{ value: string }>('select value from meta where key = ?', key)[0]?.value ?? null;
export const setMeta = (key: string, value: string) => { db.runSync('insert or replace into meta (key, value) values (?, ?)', key, value); };
/** Removes all projects and the sync position, but keeps the server address. */
export const wipe = () => db.withTransactionSync(() => { if (folder.exists) folder.delete(); const tests = new Directory(Paths.document, 'ai-tests'); if (tests.exists) tests.delete(); db.runSync(`delete from meta where key like 'ai-test:%'`); db.runSync('delete from photos'); db.runSync('delete from items'); db.runSync(`delete from meta where key in ('cursor', 'owner')`); });

/** If the phone can't read its secure storage, the app opens signed out instead of not opening at all. */
export const getToken = (): string | null => { try { return SecureStore.getItem('token'); } catch { return null; } };
export const setToken = async (token: string | null) => { if (token) await SecureStore.setItemAsync('token', token); else await SecureStore.deleteItemAsync('token'); };
export const newId = () => randomUUID();

// ---------- Photos ----------
// Each photo is a file named after its id. The photos table lists the ones the server doesn't have yet.

const photoFile = (id: string) => new File(folder, `${id}.jpg`);

export function keepPhoto(uri: string): string {
  if (!folder.exists) folder.create();
  const id = newId();
  new File(uri).copySync(photoFile(id));
  db.runSync('insert into photos (id) values (?)', id);
  return id;
}
export const localPhoto = (id: string): string | null => { const f = photoFile(id); return f.exists ? f.uri : null; };
export const unsentPhotos = (): string[] => db.getAllSync<{ id: string }>('select id from photos').map((r) => r.id);
export const photoSent = (id: string) => { db.runSync('delete from photos where id = ?', id); };
export async function uploadPhoto(id: string, url: string, headers: Record<string, string>): Promise<{ status: number; body: string }> {
  return photoFile(id).upload(url, { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, headers });
}
