import type { IndexMeta, LibraryItem } from "./types";

// Separate schema: the legacy cache has no owner marker, so it cannot safely
// be assigned to the current account. It remains untouched on disk.
const DB_NAME = "gpt-library-manager-scoped-v1";
const ITEM_STORE = "items";
const META_STORE = "meta";
const FOLDER_PREFIX = "folder:";
let opening: Promise<IDBDatabase> | null = null;

function namespace(accountId: string): string {
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(accountId)) {
    throw new Error("ChatGPT account identity is not available; Library cache is not accessible yet.");
  }
  return `${accountId}|`;
}

function openDb(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore(ITEM_STORE, { keyPath: "key" });
      db.createObjectStore(META_STORE, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function complete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Cache write was aborted."));
  });
}

function keys(accountId: string): IDBKeyRange {
  const prefix = namespace(accountId);
  return IDBKeyRange.bound(prefix, `${prefix}\uffff`);
}

function metaKey(accountId: string): string {
  return `${namespace(accountId)}index`;
}

async function removeAccountItems(db: IDBDatabase, accountId: string): Promise<void> {
  const tx = db.transaction(ITEM_STORE, "readwrite");
  const store = tx.objectStore(ITEM_STORE);
  const cursor = store.openCursor(keys(accountId));
  cursor.onsuccess = () => {
    const entry = cursor.result;
    if (!entry) return;
    entry.delete();
    entry.continue();
  };
  await complete(tx);
}

export async function upsertItems(items: LibraryItem[] = [], accountId: string): Promise<number> {
  const prefix = namespace(accountId);
  if (!items.length) return 0;
  const db = await openDb();
  const tx = db.transaction(ITEM_STORE, "readwrite");
  const store = tx.objectStore(ITEM_STORE);
  const now = Date.now();
  let count = 0;
  for (const item of items) {
    if (typeof item?.id !== "string" || !item.id) continue;
    store.put({ ...item, key: `${prefix}${item.id}`, cachedAt: now });
    count++;
  }
  await complete(tx);
  return count;
}

export async function getItems(accountId: string): Promise<LibraryItem[]> {
  const prefix = namespace(accountId);
  const db = await openDb();
  const tx = db.transaction(ITEM_STORE, "readonly");
  const records = await result(tx.objectStore(ITEM_STORE).getAll(keys(accountId))) as Array<LibraryItem & { key: string }>;
  return records.map(({ key, ...item }) => ({ ...item, id: key.slice(prefix.length) }));
}

export async function getIndexMeta(accountId: string): Promise<IndexMeta | null> {
  const db = await openDb();
  const tx = db.transaction(META_STORE, "readonly");
  return await result(tx.objectStore(META_STORE).get(metaKey(accountId))) as IndexMeta | null || null;
}

// A folder is marked complete only after every cursor page has succeeded.
// An empty ids array is positive evidence of emptiness, not an unknown state.
export interface FolderScan {
  folderId: string;
  ids: string[];
  scannedAt: number;
  invalidated?: boolean;
}

export async function getFolderScans(accountId: string): Promise<FolderScan[]> {
  const db = await openDb();
  const prefix = `${namespace(accountId)}${FOLDER_PREFIX}`;
  const tx = db.transaction(META_STORE, "readonly");
  const entries = await result(tx.objectStore(META_STORE).getAll(
    IDBKeyRange.bound(prefix, `${prefix}\uffff`))) as Array<FolderScan & { key: string }>;
  return entries.filter((entry) => Array.isArray(entry.ids) && Number.isFinite(entry.scannedAt))
    .map(({ key, ...entry }) => ({ ...entry, folderId: key.slice(prefix.length) }));
}

export async function saveFolderScan(scan: FolderScan, accountId: string): Promise<void> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,160}$/.test(scan.folderId) || !Array.isArray(scan.ids))
    throw new Error("Invalid completed folder scan.");
  const db = await openDb();
  const tx = db.transaction(META_STORE, "readwrite");
  tx.objectStore(META_STORE).put({
    key: `${namespace(accountId)}${FOLDER_PREFIX}${scan.folderId}`,
    ids: [...new Set(scan.ids.filter((id) => typeof id === "string" && id))],
    scannedAt: Date.now()
  });
  await complete(tx);
}

export async function invalidateFolderScans(folderIds: string[], accountId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META_STORE, "readwrite");
  const prefix = `${namespace(accountId)}${FOLDER_PREFIX}`;
  for (const id of new Set(folderIds)) {
    if (typeof id === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,160}$/.test(id)) {
      const store=tx.objectStore(META_STORE); const request=store.get(`${prefix}${id}`);
      request.onsuccess=()=>{if(request.result)store.put({...request.result,invalidated:true});};
    }
  }
  await complete(tx);
}

// Read and merge in one write transaction so concurrent stats updates cannot
// overwrite completion flags or another operation's metadata.
export async function finalizeIndex(meta: IndexMeta = {}, accountId: string): Promise<void> {
  const key = metaKey(accountId);
  const db = await openDb();
  const tx = db.transaction(META_STORE, "readwrite");
  const done = complete(tx);
  const store = tx.objectStore(META_STORE);
  const request = store.get(key);
  request.onsuccess = () => store.put({ ...(request.result || {}), ...meta, key, updatedAt: Date.now() });
  await done;
}

export async function updateIndexStats(stats: Pick<IndexMeta, "itemCount" | "totalBytes">, accountId: string): Promise<void> {
  await finalizeIndex({
    itemCount: Math.max(0, Math.round(Number(stats.itemCount) || 0)),
    totalBytes: Math.max(0, Number(stats.totalBytes) || 0),
    statsUpdatedAt: Date.now()
  }, accountId);
}

export async function deleteItems(ids: string[] = [], accountId: string): Promise<number> {
  const prefix = namespace(accountId);
  const unique = [...new Set(ids.filter((id) => typeof id === "string" && id))];
  if (!unique.length) return 0;
  const db = await openDb();
  const tx = db.transaction(ITEM_STORE, "readwrite");
  const store = tx.objectStore(ITEM_STORE);
  unique.forEach((id) => store.delete(`${prefix}${id}`));
  await complete(tx);
  return unique.length;
}

export async function clearIndex(accountId: string): Promise<void> {
  const db = await openDb();
  await removeAccountItems(db, accountId);
  const tx = db.transaction(META_STORE, "readwrite");
  const cursor = tx.objectStore(META_STORE).openCursor(keys(accountId));
  cursor.onsuccess = () => {
    const entry = cursor.result;
    if (!entry) return;
    entry.delete();
    entry.continue();
  };
  await complete(tx);
}
