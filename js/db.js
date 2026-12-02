// IndexedDB-Speicher – alle Daten bleiben lokal im Browser.
// Version 4: zusätzlicher Store 'gear' (Ausrüstung: Schuhe, Räder, Ski …).
// Version 3: Aktivitäten sind aufgeteilt in schlanke Metadaten ('activities', mit kleiner
// Vorschau-Spur) und die vollständigen GPS-Punkte ('tracks'). Die Übersicht lädt dadurch nur
// wenige Kilobyte statt aller Punkte. Ältere Datenbanken werden beim Öffnen automatisch umgebaut.
const DB_NAME = 'hoehenflug';
const VERSION = 4;
let dbp;

/** Kleine Vorschau-Spur [[lat, lon], …] für Karten in der Übersicht */
export function makePreview(points, max = 80) {
  if (!points?.length) return [];
  const step = Math.max(1, Math.ceil(points.length / max));
  const out = [];
  for (let i = 0; i < points.length; i += step) out.push([+points[i].lat.toFixed(5), +points[i].lon.toFixed(5)]);
  const last = points[points.length - 1];
  out.push([+last.lat.toFixed(5), +last.lon.toFixed(5)]);
  return out;
}

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = (e) => {
        const db = req.result;
        for (const name of ['activities', 'routes', 'tracks', 'sleep', 'gear']) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: name === 'sleep' ? 'date' : 'id' });
        }
        // Migration: GPS-Punkte älterer Aktivitäten in den Store 'tracks' verschieben
        if (e.oldVersion > 0 && e.oldVersion < 3) {
          const t = req.transaction;
          const acts = t.objectStore('activities'), tracks = t.objectStore('tracks');
          acts.openCursor().onsuccess = (ev) => {
            const cur = ev.target.result;
            if (!cur) return;
            const a = cur.value;
            if (a.points) {
              tracks.put({ id: a.id, points: a.points });
              a.preview = makePreview(a.points);
              a.pointCount = a.points.length;
              delete a.points;
              cur.update(a);
            }
            cur.continue();
          };
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

/** Transaktion über einen oder mehrere Stores; fn bekommt die Stores als Argumente */
async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const res = fn(...[].concat(stores).map((s) => t.objectStore(s)));
    t.oncomplete = () => resolve(res && typeof res === 'object' && 'result' in res ? res.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Speichern abgebrochen'));
  });
}

export const db = {
  /** Metadaten aller Aktivitäten (ohne GPS-Punkte, mit Vorschau) */
  all: () => tx('activities', 'readonly', (s) => s.getAll()),
  get: (id) => tx('activities', 'readonly', (s) => s.get(id)),
  /** Aktivität inklusive aller GPS-Punkte */
  async getFull(id) {
    let meta, track;
    await tx(['activities', 'tracks'], 'readonly', (a, t) => {
      a.get(id).onsuccess = (e) => { meta = e.target.result; };
      t.get(id).onsuccess = (e) => { track = e.target.result; };
    });
    if (!meta) return null;
    return { ...meta, points: meta.points || track?.points || [] };
  },
  /** Speichert die Metadaten – und die Spur, falls `points` enthalten ist */
  put(act) {
    const { points, ...meta } = act;
    if (points) { meta.preview = makePreview(points); meta.pointCount = points.length; }
    return tx(['activities', 'tracks'], 'readwrite', (a, t) => {
      a.put(meta);
      if (points) t.put({ id: act.id, points });
    });
  },
  remove: (id) => tx(['activities', 'tracks'], 'readwrite', (a, t) => { a.delete(id); t.delete(id); }),
  allTracks: () => tx('tracks', 'readonly', (s) => s.getAll()),
};

// Ausrüstung (Schuhe, Räder, Ski …) mit Kilometerstand
export const gearDb = {
  all: () => tx('gear', 'readonly', (s) => s.getAll()),
  get: (id) => tx('gear', 'readonly', (s) => s.get(id)),
  put: (g) => tx('gear', 'readwrite', (s) => s.put(g)),
  remove: (id) => tx('gear', 'readwrite', (s) => s.delete(id)),
};

// Daten aus der früheren Uhr-Kopplung (Touren, Schlafberichte). Die Web-App zeigt sie nicht mehr an,
// nimmt sie aber in die Sicherung auf, damit nichts verloren geht. Siehe galaxy-watch/README.md.
export const legacyDb = {
  routes: () => tx('routes', 'readonly', (s) => s.getAll()),
  sleep: () => tx('sleep', 'readonly', (s) => s.getAll()),
  putRoute: (r) => tx('routes', 'readwrite', (s) => s.put(r)),
  putSleep: (r) => tx('sleep', 'readwrite', (s) => s.put(r)),
  clear: () => tx(['routes', 'sleep'], 'readwrite', (r, s) => { r.clear(); s.clear(); }),
};

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
