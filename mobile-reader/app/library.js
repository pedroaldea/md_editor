// Saved readings in IndexedDB: the processed text and where you stopped.
// Everything stays on the device.

const DB_NAME = "md-reader";
const STORE = "items";
const KEEP = 60;
// Art has no openedAt index entry. Scrolling, saving and listing books
// should not clone megabytes of images for each position update.
const artKey = (id) => "art:" + id;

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
  const existing = await run("readonly", (store) => store.get(item.id));
  const record = { position: { chapter: 0, block: 0, progress: 0 }, addedAt: now, ...existing, ...item, openedAt: now };
  // Older imports skipped every image-only spine item. Reimporting the
  // original file restores its art while keeping the legacy text coordinates.
  if (existing?.kind === "epub" && !existing.hasArt && item.images?.length) {
    const textIndices = item.chapters.flatMap((chapter, i) => chapter.imageOnly ? [] : [i]);
    const chapter = textIndices[existing.position?.chapter || 0];
    if (chapter !== undefined) record.position = { ...existing.position, chapter };
  }
  const { images, ...book } = record;
  await run("readwrite", (store) => {
    store.put({ ...book, hasArt: Boolean(images?.length) });
    if (images?.length) store.put({ id: artKey(item.id), images });
    else if (existing?.hasArt) store.delete(artKey(item.id));
  });
  await trim();
  return record;
}

export async function get(id) {
  let book;
  await run("readonly", (store) => {
    const request = store.get(id);
    request.onsuccess = () => {
      book = request.result;
      if (!book?.hasArt) return;
      const art = store.get(artKey(id));
      art.onsuccess = () => { book.images = art.result?.images; };
    };
  });
  return book;
}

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

function removeBook(store, id) {
  store.delete(id);
  store.delete(artKey(id));
}

export const remove = (id) => run("readwrite", (store) => removeBook(store, id));

async function trim() {
  await run("readwrite", (store) => {
    const keys = store.index("openedAt").getAllKeys();
    keys.onsuccess = () => {
      for (const id of keys.result.slice(0, -KEEP)) removeBook(store, id);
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

// Clips are small independent records. No openedAt index entry, so removing
// books or pruning the 60 recents never deletes the reader's notebook.
// A compound key lets each chapter read its own range without a DB upgrade.
const clipKeys = (...parts) => IDBKeyRange.bound(["clip", ...parts], ["clip", ...parts, []], false, true);
const stored = clip => ({ id: ["clip", clip.book, clip.chapter, clip.id], clip });
export async function clips(...parts) {
  const rows = await run("readonly", store => store.getAll(clipKeys(...parts)));
  return rows.map(row => row.clip);
}
export const addClip = clip => run("readwrite", store => store.add(stored(clip)));
export const removeClip = clip => run("readwrite", store => store.delete(stored(clip).id));

export async function mergeClips(entries) {
  let added = 0;
  await run("readwrite", store => {
    const keys = store.getAllKeys(clipKeys());
    keys.onsuccess = () => {
      const known = new Set(keys.result.map(key => key[3]));
      for (const clip of entries) {
        if (known.has(clip.id)) continue;
        store.add(stored(clip));
        known.add(clip.id);
        added++;
      }
    };
  });
  return added;
}
