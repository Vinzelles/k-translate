import type { ImageTranslateResult } from './llm/types';

type CacheKind = 'text' | 'image';

interface CacheRecord {
  key: string;
  kind: CacheKind;
  value: unknown;
  updatedAt: number;
  sizeBytes: number;
}

const DB_NAME = 'k-translate-cache';
const DB_VERSION = 1;
const STORE_NAME = 'entries';
const MAX_TEXT_ENTRIES = 5000;
const MAX_IMAGE_ENTRIES = 200;

const memoryCache = new Map<string, CacheRecord>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

export function hashKey(input: string): string {
  // Dual 32-bit FNV-1a hashes for compact collision-resistant cache keys
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}-${input.length.toString(36)}`;
}

export function buildTextCacheKey(
  text: string,
  targetLang: string,
  modelId: string,
  promptFingerprint = '',
): string {
  return `t2:${hashKey(`${targetLang}\u0000${modelId}\u0000${promptFingerprint}\u0000${text}`)}`;
}

export function buildImageCacheKey(
  imageFingerprint: string,
  targetLang: string,
  modelId: string,
): string {
  return `i2:${hashKey(`${targetLang}\u0000${modelId}\u0000${imageFingerprint}`)}`;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
            store.createIndex('kind_updatedAt', ['kind', 'updatedAt'], { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function getRecord(key: string): Promise<CacheRecord | null> {
  const mem = memoryCache.get(key);
  if (mem) {
    mem.updatedAt = Date.now();
    return mem;
  }

  const db = await openDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        const rec = req.result as CacheRecord | undefined;
        if (rec) {
          rec.updatedAt = Date.now();
          memoryCache.set(key, rec);
          resolve(rec);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putRecord(key: string, kind: CacheKind, value: unknown): Promise<void> {
  const serialized = JSON.stringify(value);
  const rec: CacheRecord = {
    key,
    kind,
    value,
    updatedAt: Date.now(),
    sizeBytes: serialized.length * 2,
  };
  memoryCache.set(key, rec);

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  void trimKind(db, kind);
}

async function trimKind(db: IDBDatabase, kind: CacheKind): Promise<void> {
  const max = kind === 'text' ? MAX_TEXT_ENTRIES : MAX_IMAGE_ENTRIES;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index('kind_updatedAt');
    const range = IDBKeyRange.bound([kind, 0], [kind, Number.MAX_SAFE_INTEGER]);

    const countReq = index.count(range);
    countReq.onsuccess = () => {
      const total = countReq.result;
      if (total <= max) return;
      let toDelete = total - max;
      const cursorReq = index.openCursor(range);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor || toDelete <= 0) return;
        memoryCache.delete(String(cursor.primaryKey));
        cursor.delete();
        toDelete--;
        cursor.continue();
      };
    };
  } catch {
    // non-fatal
  }
}

export async function getCachedText(
  text: string,
  targetLang: string,
  modelId: string,
  promptFingerprint = '',
): Promise<string | null> {
  const key = buildTextCacheKey(text, targetLang, modelId, promptFingerprint);
  const rec = await getRecord(key);
  return typeof rec?.value === 'string' ? rec.value : null;
}

export async function setCachedText(
  text: string,
  targetLang: string,
  modelId: string,
  translated: string,
  promptFingerprint = '',
): Promise<void> {
  const key = buildTextCacheKey(text, targetLang, modelId, promptFingerprint);
  await putRecord(key, 'text', translated);
}

export async function getCachedImage(
  imageFingerprint: string,
  targetLang: string,
  modelId: string,
): Promise<ImageTranslateResult | null> {
  const key = buildImageCacheKey(imageFingerprint, targetLang, modelId);
  const rec = await getRecord(key);
  return rec?.value && typeof rec.value === 'object'
    ? (rec.value as ImageTranslateResult)
    : null;
}

export async function setCachedImage(
  imageFingerprint: string,
  targetLang: string,
  modelId: string,
  result: ImageTranslateResult,
): Promise<void> {
  const key = buildImageCacheKey(imageFingerprint, targetLang, modelId);
  await putRecord(key, 'image', result);
}

export async function getCacheStats(): Promise<{
  textCount: number;
  imageCount: number;
  totalBytes: number;
}> {
  const db = await openDb();
  if (!db) {
    let textCount = 0;
    let imageCount = 0;
    let totalBytes = 0;
    for (const rec of memoryCache.values()) {
      if (rec.kind === 'text') textCount++;
      else imageCount++;
      totalBytes += rec.sizeBytes;
    }
    return { textCount, imageCount, totalBytes };
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as CacheRecord[]) ?? [];
        let textCount = 0;
        let imageCount = 0;
        let totalBytes = 0;
        for (const rec of rows) {
          if (rec.kind === 'text') textCount++;
          else imageCount++;
          totalBytes += rec.sizeBytes || 0;
        }
        resolve({ textCount, imageCount, totalBytes });
      };
      req.onerror = () => resolve({ textCount: 0, imageCount: 0, totalBytes: 0 });
    } catch {
      resolve({ textCount: 0, imageCount: 0, totalBytes: 0 });
    }
  });
}

export async function clearCache(): Promise<void> {
  memoryCache.clear();
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
