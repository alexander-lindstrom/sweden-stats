/**
 * Persistent IndexedDB cache for DatasetResult values.
 *
 * - 30-day TTL (data is effectively static / updated at most once a year)
 * - The oldest entries go when the store exceeds MAX_ENTRIES. Entries are large, a
 *   DeSO result is several hundred kB, so nothing here reads or rewrites one except
 *   to hand it to the caller: eviction walks an index of keys, and a read does not
 *   stamp the entry with the time.
 * - All errors are caught and ignored — private browsing, quota limits, and
 *   missing IndexedDB support should never surface to the user.
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DatasetResult } from './types';

const DB_NAME     = 'sweden-data-cache';
// 2: results are indexed by timestamp. Entries from before are dropped, since their
// area names predate the 2025.1 boundaries.
const DB_VERSION  = 2;
const STORE_NAME  = 'results' as const;

const TTL_MS      = 30 * 24 * 60 * 60 * 1000; // 30 days
export const MAX_ENTRIES = 200;

interface CacheEntry {
  key:        string;
  data:       DatasetResult;
  timestamp:  number;   // when stored — used for TTL and eviction
}

interface CacheSchema extends DBSchema {
  results: {
    key:     string;
    value:   CacheEntry;
    indexes: { timestamp: number };
  };
}

let dbPromise: Promise<IDBPDatabase<CacheSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<CacheSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<CacheSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (db.objectStoreNames.contains(STORE_NAME)) { db.deleteObjectStore(STORE_NAME); }
        db.createObjectStore(STORE_NAME, { keyPath: 'key' }).createIndex('timestamp', 'timestamp');
      },
      blocked()  { dbPromise = null; },
      terminated() { dbPromise = null; },
    }).catch((err) => { dbPromise = null; throw err; });
  }
  return dbPromise;
}

export async function idbGet(key: string): Promise<DatasetResult | null> {
  try {
    const db    = await getDb();
    const entry = await db.get(STORE_NAME, key);
    if (!entry) { return null; }

    if (Date.now() - entry.timestamp > TTL_MS) {
      db.delete(STORE_NAME, key).catch(() => {});
      return null;
    }
    return entry.data;
  } catch {
    return null;
  }
}

export async function idbSet(key: string, data: DatasetResult): Promise<void> {
  try {
    const db = await getDb();
    await db.put(STORE_NAME, { key, data, timestamp: Date.now() });
    await evictIfNeeded(db);
  } catch {
    // Silently ignore — private mode, quota exceeded, IDB unavailable, etc.
  }
}

export async function getIdbStats(): Promise<{ count: number; usageMb: number }> {
  try {
    const db    = await getDb();
    const count = await db.count(STORE_NAME);
    const est   = await navigator.storage.estimate();
    const usageMb = ((est.usage ?? 0) / 1024 / 1024);
    return { count, usageMb };
  } catch {
    return { count: 0, usageMb: 0 };
  }
}

async function evictIfNeeded(db: IDBPDatabase<CacheSchema>): Promise<void> {
  try {
    let excess = await db.count(STORE_NAME) - MAX_ENTRIES;
    if (excess <= 0) { return; }

    // Oldest first, by key alone: the entries themselves are never loaded.
    const tx = db.transaction(STORE_NAME, 'readwrite');
    let cursor = await tx.store.index('timestamp').openKeyCursor();
    while (cursor && excess > 0) {
      tx.store.delete(cursor.primaryKey).catch(() => {});
      excess--;
      cursor = await cursor.continue();
    }
    await tx.done;
  } catch {
    // Silently ignore.
  }
}
