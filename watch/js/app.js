/* Höhenflug Watch – Wander- & Bergsteiger-App für die Galaxy Watch Active2 (Tizen) */
(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var app = $('#app');

  // ---------- Einstellungen ----------
  var DEFAULTS = { gps: 'precise', hr: 'eco', alarm: 60, bright: 0.8 };
  var settings = Object.assign({}, DEFAULTS, HF.storageGet('hf-settings', {}));
  var pair = HF.storageGet('hf-pair', null);
  if (!pair) { pair = HF.newPairCode(); HF.storageSet('hf-pair', pair); }
  var qs = location.search.match(/relay=([^&]+)/);
  if (qs) HF.storageSet('hf-relay', decodeURIComponent(qs[1]));
  var RELAY = (HF.storageGet('hf-relay', null) || HF_CONFIG.relayUrl).replace(/\/+$/, '');
  function saveSettings() { HF.storageSet('hf-settings', settings); }

  var OPTIONS = {
    gps: [['precise', 'Genau (1 s)'], ['eco', 'Sparsam (5 s)']],
    hr: [['on', 'Dauernd'], ['eco', 'Sparsam'], ['off', 'Aus']],
    alarm: [[40, '40 m'], [60, '60 m'], [100, '100 m'], [0, 'Aus']],
    bright: [[1, '100 %'], [0.8, '80 %'], [0.55, '55 %'], [0.35, '35 %']]
  };
  function optLabel(key) {
    var o = OPTIONS[key].filter(function (x) { return x[0] === settings[key]; })[0];
    return o ? o[1] : '';
  }

  // ---------- Navigation zwischen Menü-Bildschirmen ----------
  var stack = [];
  var current = null;
  function go(name, arg, replace) {
    if (current && !replace) stack.push(current);
    current = { name: name, arg: arg };
    render();
  }
  function back() {
    if (act) { // während einer Tour: App in den Hintergrund, Aufzeichnung läuft weiter
      if (act.page !== 0) { showPage(0); return; }
      try { tizen.application.getCurrentApplication().hide(); } catch (e) { /* Browser */ }
      return;
    }
    if (stack.length) { current = stack.pop(); render(); return; }
    try { tizen.application.getCurrentApplication().exit(); } catch (e) { /* Browser */ }
  }
  function render() {
    var fn = SCREENS[current.name];
    app.className = 'screen-' + current.name;
    fn(current.arg);
  }

  function list(title, items) {
    // items: [{label, sub, action, cls}]
    app.innerHTML = '<div class="list"><h1>' + HF.esc(title) + '</h1>' + items.map(function (it, i) {
      return '<button class="item ' + (it.cls || '') + '" data-i="' + i + '"><span>' + it.label + '</span>' +
        (it.sub ? '<small>' + it.sub + '</small>' : '') + '</button>';
    }).join('') + '</div>';
    app.querySelectorAll('[data-i]').forEach(function (b) {
      b.onclick = function () { var it = items[+b.dataset.i]; if (it.action) it.action.call(b); };
    });
  }

  function toast(msg, ms) {
    var t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.parentNode && t.parentNode.removeChild(t); }, ms || 2500);
  }

  // ---------- Bildschirme ----------
  var SCREENS = {
    home: function () {
      Promise.all([HF.store.all('tours'), HF.store.all('recs')]).then(function (r) {
        var tours = r[0], recs = r[1].filter(function (x) { return x.status === 'done'; });
        var pending = recs.filter(function (x) { return !x.uploaded; }).length;
        var active = r[1].filter(function (x) { return x.status === 'active'; })[0];
        var items = [];
        if (active) items.push({ label: '▶ Tour fortsetzen', sub: HF.esc(active.name), cls: 'accent', action: function () { resume(active); } });
        items.push(
          { label: '🗺 Touren', sub: tours.length ? tours.length + ' auf der Uhr' : 'Vom Handy senden', action: function () { go('tours'); } },
          { label: '● Freie Aufzeichnung', sub: 'ohne Route', action: function () { startActivity(null); } },
          { label: '⇅ Synchronisieren', sub: pending ? pending + ' Aufzeichnung(en) ausstehend' : 'Code ' + fmtPair(), action: function () { go('sync'); } },
          { label: '🗂 Aufzeichnungen', sub: recs.length + ' gespeichert', action: function () { go('recs'); } },
          { label: '⚙ Einstellungen', action: function () { go('settings'); } }
        );
        list('Höhenflug', items);
      });
    },

    tours: function () {
      HF.store.all('tours').then(function (tours) {
        tours.sort(function (a, b) { return (b.receivedAt || 0) - (a.receivedAt || 0); });
        if (!tours.length) {
          list('Touren', [{ label: 'Noch keine Touren', sub: 'Auf dem Handy in Höhenflug unter „Uhr“ eine Tour senden, dann hier synchronisieren.', cls: 'info' },
            { label: '⇅ Synchronisieren', action: function () { go('sync'); } }]);
          return;
        }
        list('Touren', tours.map(function (t) {
          return { label: HF.esc(t.name), sub: HF.fmtDist(t.dist) + ' · ' + HF.fmtNum(t.gain) + ' Hm ↑', action: function () { go('tour', t.id); } };
        }));
      });
    },

    tour: function (id) {
      HF.store.get('tours', id).then(function (t) {
        if (!t) return back();
        HF.store.missingTiles(t.tiles.list).then(function (missing) {
          var est = HF.hikeTime(t.dist, t.gain, t.loss);
          var items = [
            { label: '▶ Navigation starten', cls: 'accent', action: function () { startActivity(t); } },
            { label: HF.fmtDist(t.dist) + ' · ' + HF.fmtNum(t.gain) + ' Hm ↑ · ' + HF.fmtNum(t.loss) + ' Hm ↓', sub: 'Gehzeit ca. ' + HF.fmtHM(est), cls: 'info' },
            missing.length
              ? { label: '⬇ Karte laden', sub: (t.tiles.list.length - missing.length) + '/' + t.tiles.list.length + ' Kacheln offline', action: function () { downloadTiles(missing, function () { go('tour', id, true); }); } }
              : { label: '✓ Karte offline', sub: t.tiles.list.length + ' Kacheln gespeichert', cls: 'info' },
            { label: '🗑 Tour löschen', cls: 'danger', action: function () {
              if (!confirmTap(this)) return;
              HF.store.del('tours', id).then(back);
            } }
          ];
          list(t.name, items);
        });
      });
    },

    sync: function () {
      app.innerHTML = '<div class="center-screen"><h1>Kopplung</h1><div class="code">' + fmtPair() + '</div>' +
        '<p class="muted">Diesen Code einmalig in der Handy-App unter „Uhr“ eintragen.</p>' +
        '<button class="btn accent" id="b-sync">Jetzt synchronisieren</button><p id="sync-msg" class="muted"></p></div>';
      $('#b-sync').onclick = function () {
        var btn = this; btn.disabled = true;
        sync(function (msg) { $('#sync-msg').textContent = msg; }).then(function (res) {
          $('#sync-msg').textContent = res; btn.disabled = false;
        });
      };
    },

    recs: function () {
      HF.store.all('recs').then(function (recs) {
        recs = recs.filter(function (r) { return r.status === 'done'; }).sort(function (a, b) { return b.startTime - a.startTime; });
        if (!recs.length) return list('Aufzeichnungen', [{ label: 'Noch keine Aufzeichnungen', cls: 'info' }]);
        list('Aufzeichnungen', recs.map(function (r) {
          return {
            label: HF.esc(r.name),
            sub: new Date(r.startTime).toLocaleDateString('de-DE') + ' · ' + HF.fmtDist(r.stats.dist) + ' · ' + (r.uploaded ? '✓ übertragen' : '⏳ ausstehend'),
            action: function () {
              if (!confirmTap(this, 'Nochmal tippen zum Löschen')) return;
              HF.store.del('recs', r.id).then(function () { go('recs', null, true); });
            }
          };
        }));
      });
    },

    settings: function () {
      var keys = [['gps', 'GPS'], ['hr', 'Puls'], ['alarm', 'Abweichungsalarm'], ['bright', 'Kartenhelligkeit']];
      var items = keys.map(function (k) {
        return { label: k[1], sub: optLabel(k[0]), action: function () {
          var opts = OPTIONS[k[0]];
          var i = opts.map(function (o) { return o[0]; }).indexOf(settings[k[0]]);
          settings[k[0]] = opts[(i + 1) % opts.length][0];
          saveSettings();
          go('settings', null, true);
        } };
      });
      items.push({ label: 'Höhe kalibrieren', sub: 'aktuelle GPS-Höhe übernehmen', action: function () { calibrateFromGps(); } });
      items.push({ label: 'Neuer Kopplungscode', sub: fmtPair(), action: function () {
        if (!confirmTap(this, 'Nochmal tippen: neuer Code')) return;
        pair = HF.newPairCode(); HF.storageSet('hf-pair', pair); go('settings', null, true);
      } });
      items.push({ label: 'Speicher leeren', sub: 'alle Kartenkacheln löschen', cls: 'danger', action: function () {
        if (!confirmTap(this)) return;
        HF.store.keys('tiles').then(function (keys) {
          return keys.reduce(function (p, k) { return p.then(function () { return HF.store.del('tiles', k); }); }, Promise.resolve());
        }).then(function () { toast('Kacheln gelöscht'); });
      } });
      list('Einstellungen', items);
    },

    summary: function (rec) {
      var s = rec.stats;
      app.innerHTML = '<div class="center-screen"><h1>Gespeichert ✓</h1><div class="sum">' +
        '<div><b>' + HF.fmtDist(s.dist) + '</b><small>Distanz</small></div>' +
        '<div><b>' + HF.fmtDur(s.time) + '</b><small>Zeit</small></div>' +
        '<div><b>' + HF.fmtNum(s.up) + ' m</b><small>Aufstieg</small></div>' +
        '<div><b>' + (s.maxAlt != null ? HF.fmtNum(s.maxAlt) + ' m' : '–') + '</b><small>Höchster Punkt</small></div>' +
        '</div><p class="muted" id="sum-msg">Übertrage ans Handy…</p><button class="btn" id="b-ok">Fertig</button></div>';
      $('#b-ok').onclick = function () { stack = []; go('home', null, true); };
      sync(function () {}, true).then(function (msg) { var m = $('#sum-msg'); if (m) m.textContent = msg; });
    }
  };

  function fmtPair() { return pair.slice(0, 4) + ' ' + pair.slice(4); }

  // zweistufiges Tippen statt Dialog (spart Bildschirme)
  function confirmTap(btn, text) {
    if (btn.dataset && btn.dataset.armed) return true;
    var el = btn.tagName ? btn : document.activeElement;
    if (el && el.querySelector) {
      el.dataset.armed = '1';
      var small = el.querySelector('small') || el;
      small.textContent = text || 'Nochmal tippen zum Bestätigen';
      setTimeout(function () { if (el) delete el.dataset.armed; }, 4000);
    }
    return false;
  }

  // ---------- Synchronisierung über das Relay ----------
  function api(path, opts) {
    return fetch(RELAY + '/v1/' + path, opts).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function sync(progress, uploadOnly) {
    var got = 0, sent = 0;
    progress('Verbinde…');
    return api('ping').then(function () {
      if (uploadOnly) return [];
      return api(pair + '/tours');
    }).then(function (remote) {
      return remote.reduce(function (p, item) {
        return p.then(function () {
          progress('Lade Tour: ' + (item.name || item.id));
          return api(pair + '/tours/' + item.id).then(function (t) {
            if (!t || !t.route || !t.route.length) return;
            t.receivedAt = Date.now();
            return HF.store.put('tours', t.id, t).then(function () {
              got++;
              return fetch(RELAY + '/v1/' + pair + '/tours/' + item.id, { method: 'DELETE' });
            });
          });
        });
      }, Promise.resolve());
    }).then(function () {
      return HF.store.all('tours');
    }).then(function (tours) {
      var all = [];
      tours.forEach(function (t) { all = all.concat(t.tiles.list); });
      return HF.store.missingTiles(all);
    }).then(function (missing) {
      if (!missing.length) return;
      return new Promise(function (resolve) { downloadTiles(missing, resolve, progress); });
    }).then(function () {
      return HF.store.all('recs');
    }).then(function (recs) {
      var todo = recs.filter(function (r) { return r.status === 'done' && !r.uploaded; });
      return todo.reduce(function (p, r) {
        return p.then(function () {
          progress('Sende ' + r.name + '…');
          var body = JSON.stringify({ v: 1, id: r.id, name: r.name, sport: r.sport, tourId: r.tourId, startTime: r.startTime, points: r.points });
          return fetch(RELAY + '/v1/' + pair + '/recs/' + r.id, {
            method: 'PUT', body: body, headers: { 'Content-Type': 'application/json', 'X-Name': encodeURIComponent(r.name) }
          }).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            r.uploaded = true; sent++;
            return HF.store.put('recs', r.id, r);
          });
        });
      }, Promise.resolve());
    }).then(function () {
      var parts = [];
      if (!uploadOnly) parts.push(got ? got + ' neue Tour(en)' : 'Keine neuen Touren');
      parts.push(sent ? sent + ' Aufzeichnung(en) gesendet' : (uploadOnly ? 'Nichts zu senden' : ''));
      return parts.filter(Boolean).join(' · ') + ' ✓';
    }).catch(function (e) {
      return uploadOnly ? 'Wird beim nächsten Synchronisieren gesendet.' : 'Keine Verbindung zum Relay (' + e.message + '). Ist das Handy verbunden?';
    });
  }

  // Kartenkacheln laden (über die Verbindung des Handys oder WLAN)
  var downloading = false;
  function downloadTiles(keys, done, progress) {
    if (downloading) return;
    downloading = true;
    var i = 0, ok = 0, failed = 0, active = 0, total = keys.length;
    progress = progress || function (m) { var s = app.querySelector('h1'); if (s) s.textContent = m; };
    function blobToData(b) {
      return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = rej; fr.readAsDataURL(b); });
    }
    function next() {
      if (i >= total && active === 0) {
        downloading = false;
        progress('Karte: ' + ok + '/' + total + (failed ? ' (' + failed + ' fehlgeschlagen)' : ' ✓'));
        return done && done();
      }
      while (active < HF_CONFIG.tileConcurrency && i < total) {
        var key = keys[i++], p = key.split('/');
        var sub = HF_CONFIG.tileSubdomains[(+p[1] + +p[2]) % HF_CONFIG.tileSubdomains.length];
        var url = HF_CONFIG.tileUrl.replace('{s}', sub).replace('{z}', p[0]).replace('{x}', p[1]).replace('{y}', p[2]);
        active++;
        (function (k) {
          fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); })
            .then(blobToData).then(function (d) { return HF.store.put('tiles', k, d); })
            .then(function () { ok++; }, function () { failed++; })
            .then(function () { active--; if ((ok + failed) % 5 === 0) progress('Karte ' + (ok + failed) + '/' + total); next(); });
        })(key);
      }
    }
    progress('Karte 0/' + total);
    next();
  }

  // ---------- Aktivität / Navigation ----------
  var act = null, gps = null, hrm = null, baro = null, mapView = null, route = null;
  var PAGES = ['map', 'althr', 'data', 'profile', 'ctrl'];
  var uiTimer = null, visible = true, lastSave = 0;

  function newAct(tour) {
    return {
      id: HF.uid(), tourId: tour ? tour.id : null, name: tour ? tour.name : 'Tour ' + new Date().toLocaleDateString('de-DE'),
      sport: tour && tour.sport ? tour.sport : 'hike',
      startTime: Date.now(), status: 'running', points: [],
      stats: { dist: 0, time: 0, up: 0, down: 0, maxAlt: null },
      segStart: Date.now(), altRef: null, page: 0
    };
  }

  function startActivity(tour, existing) {
    route = tour ? new HF.Route(tour) : null;
    act = existing || newAct(tour);
    act.page = 0;
    act.hr = null; act.alt = null; act.fix = null; act.hint = -1; act.offCount = 0; act.offAlarmAt = 0; act.isOff = false;
    act.gpsStatus = 'searching'; act.gpsAlts = [];
    if (!existing) act.segStart = Date.now();
    buildActivityDom();
    HF.requestPermissions().then(function () {
      gps = new HF.Gps(onFix, function (s) { act && (act.gpsStatus = s); });
      gps.start(settings.gps);
      hrm = new HF.Hrm(function (bpm) { if (act) { act.hr = bpm; if (visible) updateUI(); } });
      hrm.start(settings.hr);
      baro = new HF.Baro(function (alt) { if (act) { act.baroAlt = alt; } });
      act.hasBaro = baro.start();
    });
    if (act.status === 'paused') act.segStart = null;
    persist();
  }

  function resume(rec) {
    HF.store.get('tours', rec.tourId).then(function (tour) {
      rec.status = 'paused';
      startActivity(tour || null, rec);
      if (tour === undefined && rec.tourId) toast('Route nicht mehr vorhanden – freie Aufzeichnung');
    });
  }

  function elapsed() {
    return act.stats.time + (act.status === 'running' && act.segStart ? (Date.now() - act.segStart) / 1000 : 0);
  }

  function currentAlt(fix) {
    if (act.baroAlt != null && baro && baro.calibrated) return act.baroAlt;
    if (act.baroAlt != null && baro && !baro.calibrated && HF.storageGet('hf-p0', null)) return act.baroAlt;
    return fix && fix.alt != null ? fix.alt : null;
  }

  function onFix(fix) {
    if (!act || !isFinite(fix.lat)) return;
    act.gpsStatus = 'ok';
    // Heading aus Bewegung, falls der Sensor keins liefert
    if ((fix.heading == null || isNaN(fix.heading)) && act.fix && HF.dist(act.fix.lat, act.fix.lon, fix.lat, fix.lon) > 4) {
      fix.heading = HF.bearing(act.fix.lat, act.fix.lon, fix.lat, fix.lon);
    } else if (fix.heading == null && act.fix) fix.heading = act.fix.heading;
    act.fix = fix;

    // Barometer kalibrieren: am Routenstart (bekannte Höhe) oder per GPS-Mittel
    if (baro && act.hasBaro && !baro.calibrated && fix.acc && fix.acc < 25) {
      if (route) {
        var nn0 = route.nearest(fix.lat, fix.lon, act.hint);
        if (nn0.off < 40 && !isNaN(nn0.ele)) baro.calibrate(nn0.ele);
      }
      if (!baro.calibrated && fix.alt != null) {
        act.gpsAlts.push(fix.alt);
        if (act.gpsAlts.length >= 15) {
          var s = act.gpsAlts.slice().sort(function (a, b) { return a - b; });
          baro.calibrate(s[s.length >> 1]);
        }
      }
    }
    var alt = currentAlt(fix);
    act.alt = alt;

    // Route: Abstand und Fortschritt
    if (route) {
      var nn = route.nearest(fix.lat, fix.lon, act.hint);
      act.hint = nn.idx; act.nav = nn;
      var limit = settings.alarm;
      if (limit && fix.acc < 50) {
        if (nn.off > limit) act.offCount++; else act.offCount = 0;
        var off = act.offCount >= 2;
        if (off && (!act.isOff || Date.now() - act.offAlarmAt > 120000)) {
          HF.vibrate([500, 200, 500, 200, 500]); act.offAlarmAt = Date.now();
        }
        if (!off && act.isOff) HF.vibrate(150);
        act.isOff = off;
      }
      // Ziel erreicht?
      if (!act.arrived && route.total - nn.along < 40 && nn.off < 60) { act.arrived = true; HF.vibrate([200, 100, 200, 100, 600]); toast('Ziel erreicht! 🏁', 4000); }
    }

    // Aufzeichnen
    if (act.status === 'running' && (!fix.acc || fix.acc <= 40)) {
      var pts = act.points, last = pts[pts.length - 1];
      var d = last ? HF.dist(last[0], last[1], fix.lat, fix.lon) : 0;
      if (!last || d >= 5 || fix.time - last[3] >= 30000) {
        if (last && !act.afterPause) act.stats.dist += d;
        act.afterPause = false;
        pts.push([+fix.lat.toFixed(6), +fix.lon.toFixed(6), alt == null ? null : Math.round(alt * 10) / 10, fix.time, act.hr || null]);
        if (mapView) mapView.addTrackPoint(fix.lat, fix.lon);
        if (alt != null) {
          if (act.altRef == null) act.altRef = alt;
          if (alt - act.altRef > 3) { act.stats.up += alt - act.altRef; act.altRef = alt; }
          else if (act.altRef - alt > 3) { act.stats.down += act.altRef - alt; act.altRef = alt; }
          if (act.stats.maxAlt == null || alt > act.stats.maxAlt) act.stats.maxAlt = alt;
        }
        if (pts.length - lastSave >= 20) persist();
      }
    }
    if (visible) { updateUI(); drawMap(); }
  }

  function persist() {
    if (!act) return Promise.resolve();
    lastSave = act.points.length;
    var rec = {
      id: act.id, tourId: act.tourId, name: act.name, sport: act.sport, startTime: act.startTime,
      status: 'active', points: act.points, stats: Object.assign({}, act.stats, { time: elapsed() }), uploaded: false
    };
    return HF.store.put('recs', act.id, rec);
  }

  function setPaused(p) {
    if (p && act.status === 'running') {
      act.stats.time = elapsed(); act.segStart = null; act.status = 'paused';
      persist();
    } else if (!p && act.status === 'paused') {
      act.status = 'running'; act.segStart = Date.now(); act.afterPause = true;
    }
    updateUI();
  }

  function finish(save) {
    act.stats.time = elapsed();
    gps && gps.stop(); hrm && hrm.stop(); baro && baro.stop();
    clearInterval(uiTimer);
    var a = act;
    act = null; mapView = null;
    if (!save) {
      return HF.store.del('recs', a.id).then(function () { stack = []; go('home', null, true); });
    }
    var rec = { id: a.id, tourId: a.tourId, name: a.name, sport: a.sport, startTime: a.startTime, status: 'done', points: a.points, stats: a.stats, uploaded: false };
    HF.store.put('recs', a.id, rec).then(function () { stack = []; go('summary', rec, true); });
  }

  function calibrateFromGps() {
    var b = new HF.Baro(function () {});
    if (!b.start()) { toast('Kein Barometer verfügbar'); return; }
    toast('Warte auf GPS…', 4000);
    var id = navigator.geolocation.watchPosition(function (p) {
      if (p.coords.accuracy < 20 && p.coords.altitude != null && b.pressure) {
        b.calibrate(p.coords.altitude); navigator.geolocation.clearWatch(id); b.stop();
        toast('Höhe: ' + Math.round(p.coords.altitude) + ' m ✓');
      }
    }, function () { toast('Kein GPS'); }, { enableHighAccuracy: true });
  }

  // ---------- Aktivitäts-Oberfläche ----------
  function buildActivityDom() {
    app.className = 'screen-act';
    app.innerHTML =
      '<div class="page" data-p="map"><canvas id="mapc" width="360" height="360"></canvas>' +
        '<div class="m-top" id="m-top"></div><div class="m-bot" id="m-bot"></div><div class="banner" id="banner"></div></div>' +
      '<div class="page" data-p="althr"><div class="big2">' +
        '<div><small>Höhe</small><b id="h-alt">–</b><i id="h-up"></i></div>' +
        '<div class="hr"><small>Puls</small><b id="h-hr">–</b><i id="h-zone"></i></div></div></div>' +
      '<div class="page" data-p="data"><div class="grid">' +
        '<div><small>Zeit</small><b id="d-time">0:00</b></div><div><small>Distanz</small><b id="d-dist">0 m</b></div>' +
        '<div><small>Aufstieg</small><b id="d-up">0 m</b></div><div><small>Abstieg</small><b id="d-down">0 m</b></div>' +
        '<div><small id="d-l5">Tempo</small><b id="d-5">–</b></div><div><small id="d-l6">Uhrzeit</small><b id="d-6">–</b></div>' +
      '</div></div>' +
      '<div class="page" data-p="profile"><h2 id="p-title">Höhenprofil</h2><canvas id="profc" width="270" height="130"></canvas><div class="p-info" id="p-info"></div></div>' +
      '<div class="page" data-p="ctrl"><div class="clock" id="c-clock"></div><div class="status" id="c-status"></div>' +
        '<button class="btn accent" id="b-pause">❚❚ Pause</button><button class="btn danger" id="b-stop">■ Beenden</button></div>' +
      '<div class="dots">' + PAGES.map(function () { return '<i></i>'; }).join('') + '</div>';

    mapView = new HF.MapView($('#mapc'), function () { if (visible && act && act.page === 0) scheduleDraw(); });
    mapView.route = route;
    mapView.brightness = settings.bright;
    mapView.zoom = HF.storageGet('hf-zoom', 15);
    if (route) mapView.fitRoute();
    mapView.setTrack(act.points);
    $('#mapc').onclick = function () { mapView.overview = !mapView.overview && !!route; drawMap(); };
    $('#b-pause').onclick = function () { setPaused(act.status === 'running'); };
    $('#b-stop').onclick = function () {
      var c = $('#b-stop');
      if (c.dataset.armed) {
        app.querySelector('[data-p=ctrl]').innerHTML = '<h2>Tour beenden?</h2><button class="btn accent" id="b-save">✓ Speichern</button>' +
          '<button class="btn" id="b-cont">Weiter</button><button class="btn danger" id="b-discard">Verwerfen</button>';
        $('#b-save').onclick = function () { finish(true); };
        $('#b-cont').onclick = function () { buildActivityDom(); showPage(4); };
        $('#b-discard').onclick = function () { var d = $('#b-discard'); if (d.dataset.armed) finish(false); else { d.dataset.armed = 1; d.textContent = 'Wirklich verwerfen?'; } };
        return;
      }
      c.dataset.armed = 1; c.textContent = 'Nochmal tippen';
      setTimeout(function () { if (c) { delete c.dataset.armed; c.textContent = '■ Beenden'; } }, 3000);
    };
    showPage(act.page || 0);
    clearInterval(uiTimer);
    uiTimer = setInterval(function () { if (visible && act) updateUI(); }, 1000);
  }

  function showPage(i) {
    if (!act) return;
    act.page = (i + PAGES.length) % PAGES.length;
    app.querySelectorAll('.page').forEach(function (p, k) { p.style.display = k === act.page ? '' : 'none'; });
    app.querySelectorAll('.dots i').forEach(function (d, k) { d.className = k === act.page ? 'on' : ''; });
    updateUI();
    if (act.page === 0) drawMap();
  }

  var drawPending = false;
  function scheduleDraw() {
    if (drawPending) return;
    drawPending = true;
    setTimeout(function () { drawPending = false; drawMap(); }, 60);
  }
  function drawMap() {
    if (!mapView || !act || act.page !== 0 || !visible) return;
    mapView.pos = act.fix ? { lat: act.fix.lat, lon: act.fix.lon, heading: act.fix.heading, acc: act.fix.acc } : null;
    mapView.draw();
  }

  function hrZone(bpm) {
    var max = 220 - (HF.storageGet('hf-age', 40));
    var p = bpm / max;
    return p < 0.6 ? ['Locker', '#7cc4ff'] : p < 0.7 ? ['Grundlage', '#3fd07a'] : p < 0.8 ? ['Aerob', '#ffd23f'] : p < 0.9 ? ['Schwelle', '#ff9a2e'] : ['Maximal', '#ff4d5e'];
  }

  function updateUI() {
    if (!act) return;
    var st = act.stats, t = elapsed(), page = PAGES[act.page];
    var nav = route && act.nav;
    if (page === 'map') {
      var top = $('#m-top'), bot = $('#m-bot'), ban = $('#banner');
      if (nav) top.innerHTML = '<b>' + HF.fmtDist(Math.max(0, route.total - nav.along)) + '</b> bis Ziel';
      else top.innerHTML = act.fix ? '<b>' + HF.fmtDist(st.dist) + '</b>' : '<span class="blink">GPS wird gesucht…</span>';
      bot.textContent = HF.fmtDur(t) + (act.alt != null ? ' · ' + HF.fmtNum(act.alt) + ' m' : '') + (act.status === 'paused' ? ' · PAUSE' : '');
      if (nav && act.isOff) {
        var target = route.pointAt(nav.along);
        var brg = HF.bearing(act.fix.lat, act.fix.lon, target.lat, target.lon);
        ban.innerHTML = '<span class="arrow" style="transform:rotate(' + Math.round(brg) + 'deg)">↑</span> Abseits · ' + HF.fmtDist(nav.off);
        ban.style.display = '';
      } else ban.style.display = 'none';
    } else if (page === 'althr') {
      $('#h-alt').textContent = act.alt != null ? HF.fmtNum(act.alt) : '–';
      $('#h-up').textContent = '↑ ' + HF.fmtNum(st.up) + ' m   ↓ ' + HF.fmtNum(st.down) + ' m';
      $('#h-hr').textContent = act.hr ? Math.round(act.hr) : '–';
      if (act.hr) { var z = hrZone(act.hr); $('#h-zone').textContent = z[0]; $('#h-zone').style.color = z[1]; $('#h-hr').style.color = z[1]; }
      else $('#h-zone').textContent = settings.hr === 'off' ? 'aus' : 'misst…';
    } else if (page === 'data') {
      $('#d-time').textContent = HF.fmtDur(t);
      $('#d-dist').textContent = HF.fmtDist(st.dist);
      $('#d-up').textContent = HF.fmtNum(st.up) + ' m';
      $('#d-down').textContent = HF.fmtNum(st.down) + ' m';
      if (nav) {
        var left = route.total - nav.along;
        var rest = HF.hikeTime(left, nav.upLeft, nav.downLeft);
        $('#d-l5').textContent = 'Verbleibend'; $('#d-5').textContent = HF.fmtDist(left);
        $('#d-l6').textContent = 'Ankunft ca.'; $('#d-6').textContent = HF.fmtClock(Date.now() + rest * 1000);
      } else {
        $('#d-l5').textContent = 'Ø Tempo'; $('#d-5').textContent = t > 0 ? (st.dist / t * 3.6).toFixed(1).replace('.', ',') + ' km/h' : '–';
        $('#d-l6').textContent = 'Uhrzeit'; $('#d-6').textContent = HF.fmtClock(Date.now());
      }
    } else if (page === 'profile') {
      var info = $('#p-info');
      if (route) {
        HF.drawProfile($('#profc'), route.cum, route.ele, nav ? nav.along : null, '#ff3fd2');
        var next = nav && route.waypoints.filter(function (w) { return w.along > nav.along + 30; })[0];
        info.innerHTML = nav
          ? '↑ ' + HF.fmtNum(nav.upLeft) + ' m · ↓ ' + HF.fmtNum(nav.downLeft) + ' m noch' + (next ? '<br>' + HF.esc(next.name) + ' in ' + HF.fmtDist(next.along - nav.along) : '')
          : 'Gesamt ↑ ' + HF.fmtNum(route.gain) + ' m';
      } else {
        var d = [0], e = [];
        act.points.forEach(function (p, i) {
          if (i) d.push(d[i - 1] + HF.dist(act.points[i - 1][0], act.points[i - 1][1], p[0], p[1]));
          e.push(p[2] == null ? NaN : p[2]);
        });
        HF.drawProfile($('#profc'), d, e, d[d.length - 1], '#2fb7ff');
        info.textContent = st.maxAlt != null ? 'Höchster Punkt ' + HF.fmtNum(st.maxAlt) + ' m' : 'Noch keine Höhendaten';
      }
    } else if (page === 'ctrl') {
      $('#c-clock').textContent = HF.fmtClock(Date.now());
      var b = $('#b-pause');
      if (b) b.textContent = act.status === 'running' ? '❚❚ Pause' : '▶ Weiter';
      HF.battery(function (lvl) {
        var gpsTxt = { ok: 'GPS ✓' + (act.fix && act.fix.acc ? ' ±' + Math.round(act.fix.acc) + ' m' : ''), searching: 'GPS sucht…', denied: 'GPS verweigert' }[act.gpsStatus] || '';
        var el = $('#c-status'); if (el) el.textContent = gpsTxt + (lvl != null ? ' · Akku ' + lvl + ' %' : '') + ' · ' + (settings.gps === 'eco' ? 'Sparmodus' : 'Genau');
      });
    }
  }

  // ---------- Eingaben: Wischen, Lünette, Zurück-Taste ----------
  var tx0 = null, ty0 = null;
  document.addEventListener('touchstart', function (e) { tx0 = e.touches[0].clientX; ty0 = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (tx0 == null || !act) return;
    var dx = e.changedTouches[0].clientX - tx0, dy = e.changedTouches[0].clientY - ty0;
    tx0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) showPage(act.page + (dx < 0 ? 1 : -1));
    else if (dy > 70 && Math.abs(dy) > Math.abs(dx) * 1.3 && act.page !== 0) showPage(0);
  });

  function rotary(cw) {
    if (act) {
      if (act.page === 0 && mapView && !mapView.overview) {
        mapView.zoom = Math.max(12, Math.min(17, mapView.zoom + (cw ? 1 : -1)));
        HF.storageSet('hf-zoom', mapView.zoom);
        drawMap();
      } else if (act.page === 0 && mapView) { mapView.overview = false; drawMap(); }
      else showPage(act.page + (cw ? 1 : -1));
      return;
    }
    var l = app.querySelector('.list');
    if (l) l.scrollTop += cw ? 70 : -70;
  }
  document.addEventListener('rotarydetent', function (e) { rotary(e.detail.direction === 'CW'); });
  document.addEventListener('tizenhwkey', function (e) { if (e.keyName === 'back') back(); });
  // PC-Test: Pfeiltasten = Lünette, Esc = Zurück, ←/→ = Wischen
  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') rotary(true);
    if (e.key === 'ArrowUp') rotary(false);
    if (e.key === 'Escape' || e.key === 'Backspace') back();
    if (act && e.key === 'ArrowRight') showPage(act.page + 1);
    if (act && e.key === 'ArrowLeft') showPage(act.page - 1);
  });

  // Display aus → nichts zeichnen (spart Akku); GPS-Sparmodus ortet dann nur gebündelt
  document.addEventListener('visibilitychange', function () {
    visible = document.visibilityState !== 'hidden';
    if (gps) gps.setLive(visible);
    if (visible && act) { updateUI(); drawMap(); }
    if (!visible && act) persist();
  });

  go('home');
})();
