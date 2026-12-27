// Seul endroit du telephone ou l'application ecrit : une base SQLite chiffree (SQLCipher). La cle,
// tiree au hasard, est gardee par le coffre Android (Keystore) et ne quitte pas l'appareil.
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';

const DB_NAME = 'meddata.db';
const KEY_NAME = 'meddata.dbkey';

let opening: Promise<SQLite.SQLiteDatabase> | null = null;

async function open(): Promise<SQLite.SQLiteDatabase> {
  let key = await SecureStore.getItemAsync(KEY_NAME);
  if (!key) {
    // Cle neuve : une base laissee par une ancienne cle serait illisible.
    await SQLite.deleteDatabaseAsync(DB_NAME).catch(() => {});
    const bytes = await Crypto.getRandomBytesAsync(32);
    key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    await SecureStore.setItemAsync(KEY_NAME, key);
  }
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  // Sans SQLCipher, `PRAGMA key` est ignore en silence : on refuse alors d'ecrire quoi que ce soit.
  const cipher = await db.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version');
  if (!cipher?.cipher_version) {
    await db.closeAsync();
    throw new Error('CHIFFREMENT_INDISPONIBLE');
  }
  await db.execAsync(`PRAGMA key = "x'${key}'"`);
  await db.execAsync('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL)');
  return db;
}

function database(): Promise<SQLite.SQLiteDatabase> {
  opening ??= open().catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

export async function getItem(key: string): Promise<string | null> {
  const row = await (await database()).getFirstAsync<{ v: string }>('SELECT v FROM kv WHERE k = ?', key);
  return row?.v ?? null;
}

export async function setItem(key: string, value: string): Promise<void> {
  await (await database()).runAsync('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', key, value);
}

export async function removeItem(key: string): Promise<void> {
  await (await database()).runAsync('DELETE FROM kv WHERE k = ?', key);
}

export async function keysStartingWith(prefix: string): Promise<string[]> {
  const rows = await (await database()).getAllAsync<{ k: string }>(
    'SELECT k FROM kv WHERE substr(k, 1, ?) = ?', prefix.length, prefix,
  );
  return rows.map((row) => row.k);
}

/** Deconnexion : la base ET sa cle disparaissent. */
export async function wipe(): Promise<void> {
  const current = opening;
  opening = null;
  if (current) await current.then((db) => db.closeAsync()).catch(() => {});
  await SecureStore.deleteItemAsync(KEY_NAME);
  await SQLite.deleteDatabaseAsync(DB_NAME).catch(() => {});
}
