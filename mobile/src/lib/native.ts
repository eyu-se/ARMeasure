// Everything the app keeps on the phone goes through here.
import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseSync } from 'expo-sqlite';
import type { LocalItem } from '../../../shared/src/index.ts';

const db = openDatabaseSync('measurements.db');
db.execSync(`
pragma journal_mode = wal;
create table if not exists items (id text primary key not null, json text not null);
create table if not exists meta (key text primary key not null, value text not null);
`);

export const loadItems = (): LocalItem[] => db.getAllSync<{ json: string }>('select json from items').map((r) => JSON.parse(r.json));
export const saveItems = (items: LocalItem[]) => db.withTransactionSync(() => {
  for (const i of items) db.runSync('insert or replace into items (id, json) values (?, ?)', i.id, JSON.stringify(i));
});
export const getMeta = (key: string) => db.getAllSync<{ value: string }>('select value from meta where key = ?', key)[0]?.value ?? null;
export const setMeta = (key: string, value: string) => { db.runSync('insert or replace into meta (key, value) values (?, ?)', key, value); };
/** Removes all projects and the sync position, but keeps the server address. */
export const wipe = () => db.withTransactionSync(() => { db.runSync('delete from items'); db.runSync(`delete from meta where key in ('cursor', 'owner')`); });

export const getToken = () => SecureStore.getItem('token');
export const setToken = async (token: string | null) => { if (token) await SecureStore.setItemAsync('token', token); else await SecureStore.deleteItemAsync('token'); };
export const newId = () => randomUUID();
