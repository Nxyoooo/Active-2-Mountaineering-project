/* Sensoren: GPS, Puls, Barometer, Vibration, Akku, Energieverwaltung.
 * Nutzt die Tizen-APIs, wenn vorhanden, sonst Browser-Ersatz (zum Testen am PC). */
(function () {
  var hasTizen = typeof window.tizen !== 'undefined';
  HF.hasTizen = hasTizen;

  // ---------- Berechtigungen (Tizen 4+: Laufzeit-Abfrage) ----------
  HF.requestPermissions = function () {
    if (!hasTizen || !tizen.ppm) return Promise.resolve();
    var privs = ['http://tizen.org/privilege/location', 'http://tizen.org/privilege/healthinfo'];
    return privs.reduce(function (p, priv) {
      return p.then(function () {
        return new Promise(function (resolve) {
          try {
            if (tizen.ppm.checkPermission(priv) === 'PPM_ALLOW') return resolve();
            tizen.ppm.requestPermission(priv, function () { resolve(); }, function () { resolve(); });
          } catch (e) { resolve(); }
        });
      });
    }, Promise.resolve());
  };

  // ---------- Energie ----------
  var cpuLocked = false;
  HF.cpuLock = function (on) {
    if (!hasTizen || on === cpuLocked) return;
    try {
      if (on) tizen.power.request('CPU', 'CPU_AWAKE'); else tizen.power.release('CPU');
      cpuLocked = on;
    } catch (e) { /* ignorieren */ }
  };

  HF.vibrate = function (pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* ignorieren */ }
  };

  // Akkustand – höchstens einmal pro Minute wirklich abfragen
  var batt = null;
  HF.battery = function (cb) {
    if (batt && Date.now() - batt.t < 60000) return cb(batt.level, batt.charging);
    function done(level, charging) { batt = { t: Date.now(), level: level, charging: charging }; cb(level, charging); }
    if (hasTizen && tizen.systeminfo) {
      try {
        tizen.systeminfo.getPropertyValue('BATTERY', function (b) { done(Math.round(b.level * 100), b.isCharging); }, function () { cb(null); });
        return;
      } catch (e) { /* weiter */ }
    }
    if (navigator.getBattery) navigator.getBattery().then(function (b) { done(Math.round(b.level * 100), b.charging); }, function () { cb(null); });
    else cb(null);
  };

  // ---------- GPS ----------
  // 'precise': kontinuierlich (1 s), CPU bleibt wach → am genauesten, braucht am meisten Akku
  // 'eco' (Smart, Standard): Tizen-Batching im Sensor-Hub – ein Punkt alle 5 s, Auslieferung alle
  //        2,5 min, dazwischen schläft die Uhr. Bei eingeschaltetem Display wird live geortet.
  // 'ultra': wie Smart, aber nur ein Punkt alle 15 s und Auslieferung alle 5 min.
  var GPS_BATCH = { eco: [5000, 150000], ultra: [15000, 300000] };

  function Gps(onFix, onStatus, onBatch) {
    this.onFix = onFix;
    this.onBatch = onBatch || null;
    this.onStatus = onStatus || function () {};
    this.mode = 'eco';
    this.watchId = null;
    this.hamOn = false;
    this.running = false;
    this.live = true;
  }

  Gps.prototype._watch = function (on) {
    var self = this;
    if (on && this.watchId == null && navigator.geolocation) {
      this.watchId = navigator.geolocation.watchPosition(function (p) {
        var c = p.coords;
        self.onStatus('ok');
        self.onFix({
          lat: c.latitude, lon: c.longitude, alt: c.altitude, acc: c.accuracy,
          speed: c.speed, heading: c.heading, time: p.timestamp || Date.now()
        });
      }, function (err) {
        self.onStatus(err.code === 1 ? 'denied' : 'searching');
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 60000 });
    } else if (!on && this.watchId != null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  };

  Gps.prototype._ham = function (on) {
    var self = this;
    if (!hasTizen || !tizen.humanactivitymonitor) return false;
    var cfg = GPS_BATCH[this.mode] || GPS_BATCH.eco;
    try {
      if (on && this.hamOn && this.hamCfg !== cfg) { tizen.humanactivitymonitor.stop('GPS'); this.hamOn = false; }
      if (on && !this.hamOn) {
        tizen.humanactivitymonitor.start('GPS', function (info) {
          var list = ((info && info.gpsInfo) || []).map(function (g) {
            var t = g.timestamp || Date.now();
            if (t < 1e11) t *= 1000; // Sekunden → ms
            return { lat: g.latitude, lon: g.longitude, alt: g.altitude, acc: g.errorRange, speed: g.speed, heading: null, time: t, batched: true };
          });
          if (!list.length) return;
          if (self.onBatch) self.onBatch(list); else list.forEach(self.onFix);
        }, function () { self.onStatus('searching'); }, { callbackInterval: cfg[1], sampleInterval: cfg[0] });
        this.hamOn = true;
        this.hamCfg = cfg;
      } else if (!on && this.hamOn) {
        tizen.humanactivitymonitor.stop('GPS');
        this.hamOn = false;
      }
      return true;
    } catch (e) { return false; }
  };

  Gps.prototype.start = function (mode) {
    this.mode = mode;
    this.running = true;
    this._apply();
  };

  Gps.prototype.setLive = function (live) {
    this.live = live;
    if (this.running) this._apply();
  };

  Gps.prototype._apply = function () {
    if (this.mode !== 'precise' && this._ham(true)) {
      HF.cpuLock(false);
      this._watch(this.live); // nur bei sichtbarem Display live orten
    } else {
      this._ham(false);
      this._watch(true);
      HF.cpuLock(true);
    }
  };

  Gps.prototype.stop = function () {
    this.running = false;
    this._watch(false);
    this._ham(false);
    HF.cpuLock(false);
  };
  HF.Gps = Gps;

  // ---------- Puls ----------
  // mode 'on': dauerhaft; 'eco': 20 s messen, 100 s Pause; 'off'
  function Hrm(onHr) {
    this.onHr = onHr;
    this.mode = 'off';
    this.on = false;
    this.timer = null;
  }
  Hrm.prototype._set = function (on) {
    var self = this;
    if (!hasTizen || !tizen.humanactivitymonitor || on === this.on) return;
    try {
      if (on) tizen.humanactivitymonitor.start('HRM', function (info) {
        if (info && info.heartRate > 0) self.onHr(info.heartRate);
      });
      else tizen.humanactivitymonitor.stop('HRM');
      this.on = on;
    } catch (e) { /* Sensor nicht verfügbar */ }
  };
  Hrm.prototype.start = function (mode) {
    var self = this;
    this.stop();
    this.mode = mode;
    if (mode === 'on') this._set(true);
    if (mode === 'eco') {
      var cycle = function () {
        self._set(true);
        self.timer = setTimeout(function () {
          self._set(false);
          self.timer = setTimeout(cycle, 100000);
        }, 20000);
      };
      cycle();
    }
  };
  Hrm.prototype.stop = function () {
    clearTimeout(this.timer);
    this._set(false);
    this.mode = 'off';
  };
  HF.Hrm = Hrm;

  // ---------- Barometer → Höhe ----------
  // Höhe = 44330 * (1 - (p/p0)^0.1903). p0 wird kalibriert (Tourstart, GPS-Mittelwert).
  function Baro(onAlt) {
    this.onAlt = onAlt;
    this.p0 = HF.storageGet('hf-p0', 1013.25);
    this.pressure = null;
    this.sensor = null;
    this.calibrated = false;
    this.live = true;
    this.listening = false;
  }
  Baro.prototype.altFor = function (p) {
    return 44330 * (1 - Math.pow(p / this.p0, 0.1903));
  };
  Baro.prototype.calibrate = function (altitude) {
    if (!this.pressure) return false;
    this.p0 = this.pressure / Math.pow(1 - altitude / 44330, 5.255);
    this.calibrated = true;
    HF.storageSet('hf-p0', this.p0);
    return true;
  };
  Baro.prototype._listen = function (on) {
    var self = this;
    if (!this.sensor || on === this.listening) return;
    try {
      if (on) {
        this.sensor.setChangeListener(function (d) {
          self.pressure = d.pressure;
          self.onAlt(self.altFor(d.pressure));
        }, 1000);
      } else this.sensor.unsetChangeListener();
      this.listening = on;
    } catch (e) { /* egal */ }
  };
  Baro.prototype.start = function () {
    var self = this;
    if (!hasTizen || !tizen.sensorservice) return false;
    try {
      this.sensor = tizen.sensorservice.getDefaultSensor('PRESSURE');
      this.sensor.start(function () { self._listen(self.live); });
      return true;
    } catch (e) { this.sensor = null; return false; }
  };
  // Display aus: keine laufenden Messwerte (die CPU darf schlafen); Höhe wird dann pro GPS-Paket abgefragt
  Baro.prototype.setLive = function (live) {
    this.live = live;
    this._listen(live);
  };
  // einmalige Abfrage → Höhe in Metern (oder null)
  Baro.prototype.read = function (cb) {
    var self = this;
    if (!this.sensor) return cb(null);
    try {
      this.sensor.getPressureSensorData(function (d) { self.pressure = d.pressure; cb(self.altFor(d.pressure)); }, function () { cb(null); });
    } catch (e) { cb(null); }
  };
  Baro.prototype.stop = function () {
    this._listen(false);
    try { if (this.sensor) this.sensor.stop(); } catch (e) { /* egal */ }
    this.sensor = null;
  };
  HF.Baro = Baro;

  // ---------- Kompass (Magnetometer) ----------
  // Bevorzugt das Orientierungs-Ereignis des Systems (neigungskompensiert). Ersatz: Magnetfeldsensor
  // von Tizen bei waagrecht gehaltener Uhr. Läuft nur, solange die Kartenseite sichtbar ist.
  function Compass(onHeading) {
    this.onHeading = onHeading;
    this.on = false;
    this.heading = null;
    this.sensor = null;
    var self = this;
    this._orient = function (e) {
      var h = null;
      if (e.webkitCompassHeading != null) h = e.webkitCompassHeading;
      else if ((e.absolute || e.type === 'deviceorientationabsolute') && e.alpha != null) h = 360 - e.alpha;
      if (h != null) {
        if (!self.gotOrient && e.type === 'deviceorientationabsolute') window.removeEventListener('deviceorientation', self._orient);
        self.gotOrient = true; self._set(h);
      }
    };
  }
  Compass.prototype._set = function (h) {
    h = (h + 360) % 360;
    if (this.heading == null) this.heading = h;
    else { // weich nachführen, kürzester Weg über 0°/360°
      var d = ((h - this.heading + 540) % 360) - 180;
      this.heading = (this.heading + d * 0.35 + 360) % 360;
    }
    this.onHeading(this.heading);
  };
  Compass.prototype.start = function () {
    var self = this;
    if (this.on) return;
    this.on = true; this.gotOrient = false;
    window.addEventListener('deviceorientationabsolute', this._orient);
    window.addEventListener('deviceorientation', this._orient);
    // Ersatz, falls nach 1,5 s kein absolutes Orientierungs-Ereignis kam
    setTimeout(function () {
      if (!self.on || self.gotOrient || !hasTizen || !tizen.sensorservice) return;
      try {
        self.sensor = tizen.sensorservice.getDefaultSensor('MAGNETIC');
        self.sensor.start(function () {
          self.sensor.setChangeListener(function (d) {
            self._set(Math.atan2(-d.x, d.y) * 180 / Math.PI);
          }, 200);
        });
      } catch (e) { self.sensor = null; }
    }, 1500);
  };
  Compass.prototype.stop = function () {
    this.on = false;
    window.removeEventListener('deviceorientationabsolute', this._orient);
    window.removeEventListener('deviceorientation', this._orient);
    try { if (this.sensor) { this.sensor.unsetChangeListener(); this.sensor.stop(); } } catch (e) { /* egal */ }
    this.sensor = null;
  };
  Compass.prototype.available = function () {
    return 'ondeviceorientationabsolute' in window || 'ondeviceorientation' in window || (hasTizen && !!tizen.sensorservice);
  };
  HF.Compass = Compass;
})();
