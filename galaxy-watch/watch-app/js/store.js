/* Speicher auf der Uhr (IndexedDB): Touren, Kartenkacheln, Aufzeichnungen, Schlafberichte.
 * Laufende Aufzeichnungen werden in Blöcken ('chunks') gesichert: pro Speichervorgang wird nur
 * der letzte Block geschrieben statt der kompletten Spur – weniger Schreibzugriffe, weniger Akku. */
(function () {
  var dbp = null;
  var STORES = ['tours', 'tiles', 'recs', 'chunks', 'sleep'];

  function open() {
    if (!dbp) {
      dbp = new Promise(function (resolve, reject) {
        var req = indexedDB.open('hoehenflug-watch', 2);
        req.onupgradeneeded = function () {
          var db = req.result;
          STORES.forEach(function (s) { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s); });
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    }
    return dbp;
  }

  function run(store, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(store, mode);
        var req = fn(tx.objectStore(store));
        tx.oncomplete = function () { resolve(req ? req.result : undefined); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('Speicher voll?')); };
      });
    });
  }

  HF.store = {
    get: function (s, k) { return run(s, 'readonly', function (st) { return st.get(k); }); },
    put: function (s, k, v) { return run(s, 'readwrite', function (st) { return st.put(v, k); }); },
    del: function (s, k) { return run(s, 'readwrite', function (st) { return st.delete(k); }); },
    keys: function (s) { return run(s, 'readonly', function (st) { return st.getAllKeys(); }); },
    all: function (s) { return run(s, 'readonly', function (st) { return st.getAll(); }); },
    count: function (s) { return run(s, 'readonly', function (st) { return st.count(); }); },
    // prüft, welche Kacheln einer Liste schon vorhanden sind
    missingTiles: function (list) {
      return HF.store.keys('tiles').then(function (keys) {
        var have = {};
        keys.forEach(function (k) { have[k] = 1; });
        return list.filter(function (k) { return !have[k]; });
      });
    }
  };
})();
