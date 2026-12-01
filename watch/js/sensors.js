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

  HF.battery = function (cb) {
    if (hasTizen && tizen.systeminfo) {
      try {
        tizen.systeminfo.getPropertyValue('BATTERY', function (b) { cb(Math.round(b.level * 100), b.isCharging); }, function () { cb(null); });
        return;
      } catch (e) { /* weiter */ }
    }
    if (navigator.getBattery) navigator.getBattery().then(function (b) { cb(Math.round(b.level * 100), b.charging); });
    else cb(null);
  };

  // ---------- GPS ----------
  // mode 'precise': kontinuierlich (1 s), CPU bleibt wach → genau, braucht mehr Akku
  // mode 'eco': Tizen-Batching im Sensor-Hub (Punkt alle 5 s, Auslieferung alle 2,5 min),
  //             die Uhr darf schlafen → deutlich sparsamer. Bei eingeschaltetem Display
  //             wird zusätzlich live geortet, damit die Karte mitläuft.
  function Gps(onFix, onStatus) {
    this.onFix = onFix;
    this.onStatus = onStatus || function () {};
    this.mode = 'precise';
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
    try {
      if (on && !this.hamOn) {
        tizen.humanactivitymonitor.start('GPS', function (info) {
          var list = (info && info.gpsInfo) || [];
          list.forEach(function (g) {
            var t = g.timestamp || Date.now();
            if (t < 1e11) t *= 1000; // Sekunden → ms
            self.onFix({ lat: g.latitude, lon: g.longitude, alt: g.altitude, acc: g.errorRange, speed: g.speed, heading: null, time: t, batched: true });
          });
        }, function () { self.onStatus('searching'); }, { callbackInterval: 150000, sampleInterval: 5000 });
        this.hamOn = true;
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
    if (this.mode === 'eco' && this._ham(true)) {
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
  Baro.prototype.start = function () {
    var self = this;
    if (!hasTizen || !tizen.sensorservice) return false;
    try {
      this.sensor = tizen.sensorservice.getDefaultSensor('PRESSURE');
      this.sensor.start(function () {
        self.sensor.setChangeListener(function (d) {
          self.pressure = d.pressure;
          self.onAlt(self.altFor(d.pressure));
        }, 1000);
      });
      return true;
    } catch (e) { this.sensor = null; return false; }
  };
  Baro.prototype.stop = function () {
    try { if (this.sensor) { this.sensor.unsetChangeListener(); this.sensor.stop(); } } catch (e) { /* egal */ }
    this.sensor = null;
  };
  HF.Baro = Baro;
})();
