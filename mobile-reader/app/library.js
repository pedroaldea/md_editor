// Saved readings in IndexedDB: the processed text and where you stopped.
// Everything stays on the device.

const DB_NAME = "md-reader";
const STORE = "items";
const KEEP = 60;

let dbPromise = null;

const open = () => {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("openedAt", "openedAt");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return dbPromise;
};

const run = async (mode, action) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(result?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

/** Stable id: the same file or link reopens at the same place. */
export const itemId = (item) => `${item.kind}:${item.source}:${item.title}`;

export async function save(item) {
  const now = Date.now();
  const existing = await get(item.id);
  const record = { position: { chapter: 0, block: 0, progress: 0 }, addedAt: now, ...existing, ...item, openedAt: now };
  await run("readwrite", (store) => store.put(record));
  await trim();
  return record;
}

export const get = (id) => run("readonly", (store) => store.get(id));

/** Recent items without their (large) chapter text. */
export async function list() {
  const items = [];
  await run("readonly", (store) => {
    const request = store.index("openedAt").openCursor(null, "prev");
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const { chapters, ...rest } = cursor.value;
      items.push({ ...rest, chapterCount: chapters?.length || 0 });
      cursor.continue();
    };
  });
  return items;
}

export async function savePosition(id, position) {
  // A single transaction orders a fast close/reopen and prevents a pending
  // save from resurrecting an item removed from Recents.
  await run("readwrite", (store) => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result) store.put({ ...request.result, position, openedAt: Date.now() });
    };
  });
}

export const remove = (id) => run("readwrite", (store) => store.delete(id));

async function trim() {
  await run("readwrite", (store) => {
    const keys = store.index("openedAt").getAllKeys();
    keys.onsuccess = () => {
      for (const id of keys.result.slice(0, -KEEP)) store.delete(id);
    };
  });
}

/** Asks iOS to keep this data; granted more readily to Home Screen apps. */
export async function askToPersist() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // Not available: nothing to do.
  }
}
