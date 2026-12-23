/*
 * Tiny promise-based key/value store on IndexedDB.
 * Falls back to an in-memory map when IndexedDB is unavailable (e.g. some
 * private-browsing modes) so the app keeps working for the session.
 */
(function () {
  const DB_NAME = "hex-clock";
  const DB_VERSION = 1;
  const STORE = "kv";
  /* WebKit can leave indexedDB.open() pending forever; never let that block startup. */
  const OPEN_TIMEOUT_MS = 2500;

  let dbPromise = null;
  const memoryFallback = new Map();

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const timer = setTimeout(() => reject(new Error("IndexedDB open timed out")), OPEN_TIMEOUT_MS);
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.addEventListener("success", () => clearTimeout(timer));
      request.addEventListener("error", () => clearTimeout(timer));
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("IndexedDB open blocked"));
    }).catch((error) => {
      console.warn("Hex Clock storage: falling back to memory.", error);
      return null;
    });
    return dbPromise;
  }

  function run(mode, operation) {
    return openDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, mode);
          const request = operation(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(request.result);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        })
    );
  }

  async function get(key) {
    const db = await openDb();
    if (!db) return memoryFallback.get(key);
    try {
      return await run("readonly", (store) => store.get(key));
    } catch (error) {
      console.warn(`Hex Clock storage: read of "${key}" failed.`, error);
      return memoryFallback.get(key);
    }
  }

  async function set(key, value) {
    memoryFallback.set(key, value);
    const db = await openDb();
    if (!db) return;
    try {
      await run("readwrite", (store) => store.put(value, key));
    } catch (error) {
      console.warn(`Hex Clock storage: write of "${key}" failed.`, error);
    }
  }

  window.HexClockStore = { get, set };
})();
