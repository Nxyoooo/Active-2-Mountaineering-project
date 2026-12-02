/* Schlaf-Tracking auf der Uhr
 * Nutzt den Recorder der Tizen-HumanActivityMonitor-API: Das System zeichnet Puls (alle 10 min)
 * und Schlafstatus (schläft/wach) stromsparend im Sensor-Hub auf – auch wenn die App geschlossen ist.
 * Morgens liest die App die Daten der Nacht und erstellt mit HFSleep (sleep-core.js) den Bericht. */
(function () {
  var HOUR = 3600000;
  var started = false;

  function ham() { return window.tizen && tizen.humanactivitymonitor; }

  function read(type, from, to) {
    return new Promise(function (resolve) {
      var h = ham();
      if (!h || !h.readRecorderData) return resolve([]);
      try {
        h.readRecorderData(type, { startTime: Math.floor(from / 1000), endTime: Math.floor(to / 1000) },
          function (data) { resolve(data || []); }, function () { resolve([]); });
      } catch (e) { resolve([]); }
    });
  }

  HF.sleepRec = {
    supported: function () {
      var h = ham();
      return !!(h && h.startRecorder && h.readRecorderData);
    },

    /** Aufzeichnung ein-/ausschalten – pro App-Start nur einmal, damit eine laufende Aufzeichnung nicht neu startet */
    ensure: function (on) {
      var h = ham();
      if (!h || !h.startRecorder) return false;
      if (on && started) return true;
      started = on;
      if (on) {
        try { h.startRecorder('HRM', { interval: 10, retentionPeriod: 72 }); } catch (e) { /* läuft evtl. schon */ }
        try { h.startRecorder('SLEEP_MONITOR', { retentionPeriod: 72 }); } catch (e) { /* läuft evtl. schon */ }
      } else {
        try { h.stopRecorder('HRM'); } catch (e) { /* egal */ }
        try { h.stopRecorder('SLEEP_MONITOR'); } catch (e) { /* egal */ }
      }
      return true;
    },

    /** Bericht für die Nacht, die heute Morgen endete (Suchfenster: gestern 16 Uhr bis heute 14 Uhr) */
    analyzeLastNight: function (history) {
      var today = new Date(); today.setHours(0, 0, 0, 0);
      var from = today.getTime() - 8 * HOUR;
      var to = Math.min(Date.now(), today.getTime() + 14 * HOUR);
      return Promise.all([read('SLEEP_MONITOR', from - 3 * HOUR, to), read('HRM', from - 3 * HOUR, to)]).then(function (r) {
        var n = HFSleep.normalize(r[0], r[1]);
        return HFSleep.analyze({ statuses: n.statuses, hr: n.hr, from: from, to: to, history: history || [] });
      });
    }
  };
})();
