// Minimaler IndexedDB-Speicher – alle Aktivitäten bleiben lokal im Browser
const DB_NAME = 'hoehenflug';
const STORE = 'activities';
let dbp;

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of [STORE, 'routes']) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx(mode, fn, storeName = STORE) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const store = t.objectStore(storeName);
    const req = fn(store);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
}

export const db = {
  all: () => tx('readonly', (s) => s.getAll()),
  get: (id) => tx('readonly', (s) => s.get(id)),
  put: (a) => tx('readwrite', (s) => s.put(a)),
  remove: (id) => tx('readwrite', (s) => s.delete(id)),
};

// Geplante Touren für die Uhr
export const routesDb = {
  all: () => tx('readonly', (s) => s.getAll(), 'routes'),
  get: (id) => tx('readonly', (s) => s.get(id), 'routes'),
  put: (r) => tx('readwrite', (s) => s.put(r), 'routes'),
  remove: (id) => tx('readwrite', (s) => s.delete(id), 'routes'),
};

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
