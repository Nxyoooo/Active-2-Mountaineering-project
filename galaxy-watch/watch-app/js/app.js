/* Matterwatch Watch – Wander- & Bergsteiger-App für die Galaxy Watch Active2 (Tizen) */
(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var app = $('#app');

  // ---------- Einstellungen ----------
  var DEFAULTS = { v: 2, gps: 'eco', hr: 'eco', sleep: true, alarm: 60, bright: 0.8, accent: '#1a8fe3', routeColor: '#ff3fd2' };
  var settings = Object.assign({}, DEFAULTS, HF.storageGet('hf-settings', {}));
  if (!settings.v || settings.v < 2) { settings.gps = 'eco'; settings.sleep = true; settings.v = 2; HF.storageSet('hf-settings', settings); } // neuer Standard: Smart-GPS
  var pair = HF.storageGet('hf-pair', null);
  if (!pair) { pair = HF.newPairCode(); HF.storageSet('hf-pair', pair); }
  var qs = location.search.match(/relay=([^&]+)/);
  if (qs) HF.storageSet('hf-relay', decodeURIComponent(qs[1]));
  var RELAY = (HF.storageGet('hf-relay', null) || HF_CONFIG.relayUrl).replace(/\/+$/, '');
  function saveSettings() { HF.storageSet('hf-settings', settings); applyAccent(); }

  var OPTIONS = {
    gps: [['eco', 'Smart (empfohlen)'], ['precise', 'Genau (1 s)'], ['ultra', 'Ultra-Sparen']],
    sleep: [[true, 'An'], [false, 'Aus']],
    mapRotate: [[false, 'Nord oben'], [true, 'Blickrichtung (Kompass)']],
    hr: [['on', 'Dauernd'], ['eco', 'Sparsam'], ['off', 'Aus']],
    alarm: [[40, '40 m'], [60, '60 m'], [100, '100 m'], [0, 'Aus']],
    bright: [[1, '100 %'], [0.8, '80 %'], [0.55, '55 %'], [0.35, '35 %']],
    accent: [['#1a8fe3', 'Gletscher'], ['#f2622e', 'Alpenglühen'], ['#23a35b', 'Lärche'], ['#d93a3a', 'Gipfelrot'], ['#dca11d', 'Gold'], ['#e8ecf1', 'Weiß']],
    routeColor: [['#ff3fd2', 'Magenta'], ['#22d3ee', 'Cyan'], ['#facc15', 'Gelb'], ['#ff4d4d', 'Rot']]
  };
  function applyAccent() {
    var c = settings.accent;
    document.documentElement.style.setProperty('--accent', c);
    document.documentElement.style.setProperty('--accent-ink', (c === '#dca11d' || c === '#e8ecf1') ? '#0b0d10' : '#ffffff');
  }
  applyAccent();
  function optLabel(key) {
    var o = OPTIONS[key].filter(function (x) { return x[0] === settings[key]; })[0];
    return o ? o[1] : '';
  }

  // ---------- Navigation zwischen Menü-Bildschirmen ----------
  var stack = [];
  var current = null;
  var pager = null; // {n, i, go(d)} für wischbare Seiten außerhalb einer Tour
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
    pager = null;
    var fn = SCREENS[current.name];
    app.className = 'screen-' + current.name;
    fn(current.arg);
  }

  function list(title, items, header) {
    // items: [{label, sub, action, cls}]
    app.innerHTML = '<div class="list">' + (header || '<h1>' + HF.esc(title) + '</h1>') + items.map(function (it, i) {
      return '<button class="item ' + (it.cls || '') + (it.ic ? ' has-ic' : '') + '" data-i="' + i + '">' + (it.ic ? '<i class="item-ic">' + HF.icon(it.ic, 22) + '</i>' : '') +
        '<span class="item-t"><span>' + it.label + '</span>' + (it.sub ? '<small>' + it.sub + '</small>' : '') + '</span></button>';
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
      Promise.all([HF.store.all('tours'), HF.store.all('recs'), HF.store.all('sleep')]).then(function (r) {
        var tours = r[0], recs = r[1].filter(function (x) { return x.status === 'done'; });
        var night = latestNight(r[2]);
        var pending = recs.filter(function (x) { return !x.uploaded; }).length;
        var active = r[1].filter(function (x) { return x.status === 'active'; })[0];
        var items = [];
        if (active) items.push({ label: 'Tour fortsetzen', sub: HF.esc(active.name), cls: 'accent', ic: 'player-play', action: function () { resume(active); } });
        items.push(
          { label: 'Touren', ic: 'route', sub: tours.length ? tours.length + ' auf der Uhr' : 'Vom Handy senden', action: function () { go('tours'); } },
          { label: 'Freie Aufzeichnung', ic: 'player-record', sub: 'ohne Route', action: function () { startActivity(null); } },
          weatherItem(),
          { label: 'Musik', ic: 'music', sub: 'Player auf der Uhr steuern', action: function () { go('music'); } },
          { label: 'Schlaf', ic: 'zzz', sub: night ? '<i class="sw" style="background:' + HFSleep.quality(night.score).color + '"></i>' + night.score + ' · ' + night.rating : (settings.sleep ? 'Nachts tragen' : 'Tracking aus'), action: function () { go('sleep'); } },
          { label: 'Synchronisieren', ic: 'refresh', sub: pending ? pending + ' ausstehend' : 'Code ' + fmtPair(), action: function () { go('sync'); } },
          { label: 'Aufzeichnungen', ic: 'list-details', sub: recs.length + ' gespeichert', action: function () { go('recs'); } },
          { label: 'Einstellungen', ic: 'settings', action: function () { go('settings'); } }
        );
        list('Matterwatch', items, '<div class="home-head"><img src="img/splash.jpg" alt=""><div class="hh-brand">' + HF.logoMark(46) + '<span>Matterwatch</span></div></div>');
      });
    },

    tours: function () {
      HF.store.all('tours').then(function (tours) {
        tours.sort(function (a, b) { return (b.receivedAt || 0) - (a.receivedAt || 0); });
        if (!tours.length) {
          list('Touren', [{ label: 'Noch keine Touren', sub: 'Auf dem Handy in Matterwatch unter „Uhr“ eine Tour senden, dann hier synchronisieren.', cls: 'info' },
            { label: 'Synchronisieren', ic: 'refresh', action: function () { go('sync'); } }]);
          return;
        }
        list('Touren', tours.map(function (t) {
          return { label: HF.esc(t.name), ic: 'mountain', sub: HF.fmtDist(t.dist) + ' · ' + HF.fmtNum(t.gain) + ' Hm', action: function () { go('tour', t.id); } };
        }));
      });
    },

    tour: function (id) {
      HF.store.get('tours', id).then(function (t) {
        if (!t) return back();
        HF.store.missingTiles(t.tiles.list).then(function (missing) {
          var est = HF.hikeTime(t.dist, t.gain, t.loss);
          var items = [
            { label: 'Navigation starten', ic: 'navigation', cls: 'accent', action: function () { startActivity(t); } },
            { label: '<span class="stat3"><b>' + HF.fmtDist(t.dist) + '</b><b>' + HF.fmtNum(t.gain) + ' m</b><b>' + HF.fmtHM(est) + '</b></span>', sub: '<span class="stat3"><i>Strecke</i><i>Aufstieg</i><i>Gehzeit</i></span>', cls: 'info' },
            missing.length
              ? { label: 'Karte laden', ic: 'download', sub: (t.tiles.list.length - missing.length) + '/' + t.tiles.list.length + ' Kacheln offline', action: function () { downloadTiles(missing, function () { go('tour', id, true); }); } }
              : { label: 'Karte offline', ic: 'check', sub: t.tiles.list.length + ' Kacheln gespeichert', cls: 'ok' },
            { label: 'Tour löschen', ic: 'trash', cls: 'danger', action: function () {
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
        '<button class="btn accent" id="b-sync">' + HF.icon('refresh', 20) + 'Synchronisieren</button><p id="sync-msg" class="muted"></p></div>';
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
            label: HF.esc(r.name), ic: r.uploaded ? 'check' : 'clock',
            sub: new Date(r.startTime).toLocaleDateString('de-DE') + ' · ' + HF.fmtDist(r.stats.dist) + ' · ' + (r.uploaded ? 'übertragen' : 'ausstehend'),
            action: function () {
              if (!confirmTap(this, 'Nochmal tippen zum Löschen')) return;
              HF.store.del('recs', r.id).then(function () { go('recs', null, true); });
            }
          };
        }));
      });
    },

    settings: function () {
      var keys = [['gps', 'GPS'], ['hr', 'Puls'], ['sleep', 'Schlaf-Tracking'], ['alarm', 'Abweichungsalarm'], ['mapRotate', 'Kartenausrichtung'], ['accent', 'Akzentfarbe'], ['routeColor', 'Routenfarbe'], ['bright', 'Kartenhelligkeit']];
      var items = keys.map(function (k) {
        var sw = (k[0] === 'accent' || k[0] === 'routeColor') ? '<i class="sw" style="background:' + settings[k[0]] + '"></i>' : '';
        return { label: k[1], sub: sw + optLabel(k[0]), action: function () {
          var opts = OPTIONS[k[0]];
          var i = opts.map(function (o) { return o[0]; }).indexOf(settings[k[0]]);
          settings[k[0]] = opts[(i + 1) % opts.length][0];
          saveSettings();
          if (k[0] === 'sleep') HF.sleepRec.ensure(settings.sleep);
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

    weather: function () {
      var draw = function () { if (current.name === 'weather') weatherPages(); };
      draw();
      var here = HF.weather.cached('here');
      if (!here || Date.now() - here.t > 60 * 60000) {
        latestTour().then(function (t) { return HF.weather.refresh(t); }).then(function (n) {
          if (n) draw(); else if (current.name === 'weather' && !HF.weather.cached('here')) toast('Keine Verbindung – Wetter beim nächsten Sync');
        });
      }
    },

    music: function () {
      app.innerHTML = '<div class="music-screen">' + musicHTML() + '</div>';
      var root = app.querySelector('.music-screen');
      bindMusic(root);
      refreshMusic(root);
      musicTimer = setInterval(function () { if (current.name === 'music' && visible) refreshMusic(root); else { clearInterval(musicTimer); musicTimer = null; } }, 2000);
    },

    sleep: function () {
      app.innerHTML = '<div class="center-screen"><h1>Schlaf</h1><p class="muted">Werte die Nacht aus …</p></div>';
      refreshSleep().then(function () { return HF.store.all('sleep'); }).then(function (nights) {
        if (current.name !== 'sleep') return;
        nights.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
        var r = nights[nights.length - 1];
        if (!r) {
          var why = !settings.sleep ? 'Schlaf-Tracking ist in den Einstellungen ausgeschaltet.'
            : !HF.sleepRec.supported() ? 'Diese Uhr unterstützt die Schlafaufzeichnung nicht.'
              : 'Trage die Uhr heute Nacht. Morgens erscheint hier dein Schlafbericht.';
          list('Schlaf', [{ label: 'Noch kein Bericht', sub: why, cls: 'info' }]);
          return;
        }
        if (!r.seen) { r.seen = true; HF.store.put('sleep', r.date, r); }
        sleepPages(r, nights);
      });
    },

    summary: function (rec) {
      var s = rec.stats;
      app.innerHTML = '<div class="center-screen"><div class="done-ic">' + HF.icon('check', 26, 2.5) + '</div><h1>Gespeichert</h1><div class="sum">' +
        '<div><small>Distanz</small><b>' + HF.fmtDist(s.dist) + '</b></div>' +
        '<div><small>Zeit</small><b>' + HF.fmtDur(s.time) + '</b></div>' +
        '<div><small>Aufstieg</small><b>' + HF.fmtNum(s.up) + ' m</b></div>' +
        '<div><small>Höchster Pkt.</small><b>' + (s.maxAlt != null ? HF.fmtNum(s.maxAlt) + ' m' : '–') + '</b></div>' +
        '</div><p class="muted" id="sum-msg">Übertrage ans Handy…</p><button class="btn" id="b-ok">Fertig</button></div>';
      $('#b-ok').onclick = function () { stack = []; go('home', null, true); };
      sync(function () {}, true).then(function (msg) { var m = $('#sum-msg'); if (m) m.textContent = msg; });
    }
  };

  // ---------- Wetter ----------
  function latestTour() {
    return HF.store.all('tours').then(function (tours) {
      var t = null;
      tours.forEach(function (x) { if (!t || (x.receivedAt || 0) > (t.receivedAt || 0)) t = x; });
      return t;
    });
  }
  function deg(v) { return v == null ? '–' : Math.round(v) + '°'; }
  function weatherItem() {
    var v = HF.weather.view(HF.weather.cached('here'));
    return { label: 'Wetter', ic: v ? v.now.w.ic : 'sun-low', sub: v ? deg(v.now.temp) + ' · ' + v.now.w.text + (v.storm ? ' · Gewitter!' : '') : 'Vorhersage laden', action: function () { go('weather'); } };
  }
  function ageText(v) {
    var m = Math.round(v.age / 60000);
    return m < 2 ? 'gerade aktualisiert' : m < 90 ? 'Stand vor ' + m + ' min' : 'Stand ' + new Date(v.fetched).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function stormBox(v) {
    return v && v.storm ? '<div class="wx-storm">' + HF.icon('cloud-storm', 18) + 'Gewitter möglich ab ' + HF.fmtClock(v.storm) + '</div>' : '';
  }
  function weatherPages() {
    var here = HF.weather.view(HF.weather.cached('here')), tour = HF.weather.view(HF.weather.cached('tour'));
    if (!here && !tour) {
      app.innerHTML = '<div class="center-screen"><h1>Wetter</h1><div class="wx-ic">' + HF.icon('sun-low', 46) + '</div><p class="muted">Lade Vorhersage …<br>Die Uhr braucht dafür Internet über das Handy oder WLAN.</p></div>';
      return;
    }
    var v = here || tour;
    var hours = v.hours.map(function (h) {
      return '<div class="wx-row"><span>' + new Date(h.t).getHours() + ' Uhr</span>' + HF.icon(h.w.ic, 22) + '<b>' + deg(h.temp) + '</b><em>' + (h.rain != null ? h.rain + ' %' : '') + '</em></div>';
    }).join('');
    var days = v.days.map(function (d, k) {
      var name = k === 0 ? 'Heute' : new Date(d.t).toLocaleDateString('de-DE', { weekday: 'short' });
      return '<div class="wx-row"><span>' + name + '</span>' + HF.icon(d.w.ic, 22) + '<b>' + deg(d.max) + '<small> / ' + deg(d.min) + '</small></b><em>' + (d.rain != null ? d.rain + ' %' : '') + '</em></div>';
    }).join('');
    var m = tour || here, today = m.days[0] || {};
    var mountain = '<div class="page wx-mtn"><h2>' + (tour ? HF.esc(m.label) : 'Bergwetter') + '</h2>' +
      (tour ? '<small class="wx-sub">' + HF.icon('map-pin', 14) + 'Gipfel ' + HF.fmtNum(m.ele) + ' m</small>' : '') +
      '<div class="wx-grid">' +
      '<div><small>Temperatur</small><b>' + deg(m.now.temp) + '</b></div>' +
      '<div><small>Böen</small><b>' + (m.now.gust != null ? Math.round(m.now.gust) : '–') + '<i>km/h</i></b></div>' +
      '<div><small>Nullgradgrenze</small><b>' + (m.zeroMax != null ? HF.fmtNum(Math.round(m.zeroMax / 50) * 50) : '–') + '<i>m</i></b></div>' +
      '<div><small>Sonne</small><b class="sm">' + (today.sunrise ? HF.fmtClock(today.sunrise) + '–' + HF.fmtClock(today.sunset) : '–') + '</b></div>' +
      '</div>' + (m.storm ? stormBox(m) : '<div class="wx-ok">' + HF.icon('check', 16) + 'Kein Gewitter in den nächsten 12 h</div>') + '</div>';
    var pages = [
      '<div class="page wx-now"><small class="wx-place">' + HF.icon('map-pin', 13) + HF.esc(v.label) + '</small><div class="wx-ic">' + HF.icon(v.now.w.ic, 52) + '</div>' +
        '<b class="wx-temp">' + deg(v.now.temp) + '</b><div class="wx-text">' + v.now.w.text + '</div>' +
        '<small>Gefühlt ' + deg(v.now.feel) + ' · Wind ' + (v.now.wind != null ? Math.round(v.now.wind) : '–') + ' km/h</small>' +
        stormBox(v) + '<small class="wx-age">' + ageText(v) + '</small></div>',
      '<div class="page wx-list"><h2>Nächste Stunden</h2>' + hours + '</div>',
      '<div class="page wx-list"><h2>3 Tage</h2>' + days + '</div>',
      mountain
    ];
    app.className = 'screen-weather';
    app.innerHTML = pages.join('') + '<div class="dots">' + pages.map(function () { return '<i></i>'; }).join('') + '</div>';
    var show = function (i) {
      pager.i = (i + pages.length) % pages.length;
      app.querySelectorAll('.page').forEach(function (p, k) { p.style.display = k === pager.i ? '' : 'none'; });
      app.querySelectorAll('.dots i').forEach(function (d, k) { d.className = k === pager.i ? 'on' : ''; });
    };
    var keep = pager && current.name === 'weather' ? pager.i : 0;
    pager = { n: pages.length, i: 0, go: function (d) { show(this.i + d); } };
    show(keep);
  }

  // ---------- Musik ----------
  var musicTimer = null;
  function musicHTML() {
    return '<div class="mu"><small class="mu-app" data-m="app">Musik</small><div class="mu-title" data-m="title">–</div><div class="mu-artist" data-m="artist"></div>' +
      '<div class="mu-ctrl"><button class="mu-btn" data-m="prev" aria-label="Zurück">' + HF.icon('player-skip-back', 28) + '</button>' +
      '<button class="mu-btn play" data-m="toggle" aria-label="Abspielen">' + HF.icon('player-play', 34) + '</button>' +
      '<button class="mu-btn" data-m="next" aria-label="Weiter">' + HF.icon('player-skip-forward', 28) + '</button></div>' +
      '<div class="mu-vol">' + HF.icon('volume', 16) + '<i><b data-m="vol"></b></i></div><small class="mu-hint">Lünette: Lautstärke</small></div>';
  }
  function bindMusic(root) {
    root.querySelector('[data-m=prev]').onclick = function () { HF.music.prev(); setTimeout(function () { refreshMusic(root); }, 400); };
    root.querySelector('[data-m=next]').onclick = function () { HF.music.next(); setTimeout(function () { refreshMusic(root); }, 400); };
    root.querySelector('[data-m=toggle]').onclick = function () { HF.music.toggle(); setTimeout(function () { refreshMusic(root); }, 400); };
  }
  function refreshMusic(root) {
    if (!root) return;
    var q = function (k) { return root.querySelector('[data-m=' + k + ']'); };
    if (!HF.music.available()) {
      q('title').textContent = 'Nicht verfügbar';
      q('artist').textContent = 'Musiksteuerung braucht die Uhr (Tizen).';
      return;
    }
    HF.music.state(function (st) {
      q('app').textContent = st ? st.app : 'Musik';
      q('title').textContent = st && st.title ? st.title : 'Keine Wiedergabe';
      q('artist').textContent = st ? st.artist : 'Starte Musik auf der Uhr, z. B. in Samsung Music.';
      q('toggle').innerHTML = HF.icon(st && st.playing ? 'player-pause' : 'player-play', 34);
    });
    var v = HF.music.getVolume();
    q('vol').style.width = v == null ? '0' : Math.round(v * 100) + '%';
  }
  function musicVolume(root, up) {
    var v = up ? HF.music.volumeUp() : HF.music.volumeDown();
    var b = root.querySelector('[data-m=vol]');
    if (b && v != null) b.style.width = Math.round(v * 100) + '%';
  }

  function fmtPair() { return pair.slice(0, 4) + ' ' + pair.slice(4); }

  // ---------- Schlafbericht ----------
  function latestNight(nights) {
    var n = null;
    (nights || []).forEach(function (x) { if (!n || x.date > n.date) n = x; });
    return n && Date.now() - n.wake < 36 * 3600000 ? n : null;
  }

  /** Recorder-Daten der letzten Nacht auswerten und speichern (falls neu oder geändert) */
  function refreshSleep() {
    if (!settings.sleep || !HF.sleepRec.supported()) return Promise.resolve(null);
    HF.sleepRec.ensure(true);
    var todayKey = HFSleep.dateKey(Date.now());
    return HF.store.all('sleep').then(function (nights) {
      nights.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var history = nights.filter(function (n) { return n.date < todayKey; }).slice(-7);
      return HF.sleepRec.analyzeLastNight(history).then(function (rep) {
        if (!rep) return null;
        var old = nights.filter(function (n) { return n.date === rep.date; })[0];
        if (old && old.wake === rep.wake && old.asleep === rep.asleep) return old;
        rep.uploaded = false; rep.seen = old ? old.seen : false; rep.source = 'watch';
        return HF.store.put('sleep', rep.date, rep).then(function () { return rep; });
      });
    }).catch(function () { return null; });
  }

  function nightLabel(date) {
    var d = new Date(date + 'T12:00:00');
    return 'Nacht zum ' + d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  function ring(r, size) {
    var q = HFSleep.quality(r.score), sw = 16, rad = (size - sw) / 2, c = 2 * Math.PI * rad, m = size / 2;
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
      '<circle cx="' + m + '" cy="' + m + '" r="' + rad + '" fill="none" stroke="#23282f" stroke-width="' + sw + '"/>' +
      '<circle cx="' + m + '" cy="' + m + '" r="' + rad + '" fill="none" stroke="' + q.color + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + (c * (1 - r.score / 100)).toFixed(1) + '" transform="rotate(-90 ' + m + ' ' + m + ')"/>' +
      '<text x="' + m + '" y="' + (m + 4) + '" text-anchor="middle" dominant-baseline="middle" class="ring-num">' + r.score + '</text></svg>';
  }

  function drawHyp(canvas, r) {
    var ctx = canvas.getContext('2d'), W = canvas.width, Hh = canvas.height, order = ['W', 'R', 'L', 'D'];
    var lane = Hh / 4, n = r.epochs.length, i = 0;
    ctx.clearRect(0, 0, W, Hh);
    ctx.strokeStyle = '#2a2f37'; ctx.lineWidth = 1;
    for (var k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(0, k * lane + 0.5); ctx.lineTo(W, k * lane + 0.5); ctx.stroke(); }
    while (i < n) {
      var j = i;
      while (j + 1 < n && r.epochs[j + 1] === r.epochs[i]) j++;
      var st = r.epochs[i], y = order.indexOf(st) * lane + 3;
      ctx.fillStyle = HFSleep.STAGES[st].color;
      ctx.fillRect(i / n * W, y, Math.max(2, (j + 1 - i) / n * W), lane - 6);
      i = j + 1;
    }
  }

  // 7 Tage bis zur angezeigten Nacht; Tage ohne Bericht bleiben als flache Markierung stehen
  function drawWeek(canvas, nights, endDate) {
    var ctx = canvas.getContext('2d'), W = canvas.width, Hh = canvas.height, bw = W / 7, byDate = {};
    nights.forEach(function (n) { byDate[n.date] = n; });
    ctx.clearRect(0, 0, W, Hh);
    ctx.textAlign = 'center';
    for (var k = 0; k < 7; k++) {
      var d = new Date(endDate + 'T12:00:00'); d.setDate(d.getDate() - (6 - k));
      var n = byDate[HFSleep.dateKey(d.getTime())], x = k * bw + bw * 0.18, w = bw * 0.64;
      if (n) {
        var h = Math.max(4, n.score / 100 * (Hh - 40));
        ctx.fillStyle = HFSleep.quality(n.score).color;
        ctx.fillRect(x, Hh - 20 - h, w, h);
        ctx.fillStyle = '#fff'; ctx.font = '600 15px Barlow, sans-serif';
        ctx.fillText(n.score, x + w / 2, Hh - 26 - h);
      } else {
        ctx.fillStyle = '#2a2f37'; ctx.fillRect(x, Hh - 24, w, 4);
      }
      ctx.fillStyle = '#8b93a1'; ctx.font = '12px sans-serif';
      ctx.fillText(d.toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2), x + w / 2, Hh - 4);
    }
  }

  function sleepPages(r, nights) {
    var q = HFSleep.quality(r.score), S = HFSleep.STAGES, st = r.stages;
    var clock = function (t) { return HF.fmtClock(t); };
    var rows = [['D', st.deep], ['L', st.light], ['R', st.rem], ['W', st.awake]].map(function (x) {
      var pct = x[0] === 'W' ? x[1] / r.inBed : x[1] / Math.max(1, r.asleep);
      var dur = x[1] < 60 ? x[1] + ' min' : HF.fmtHM(x[1] * 60).replace(' min', '');
      return '<div class="sp-row"><i style="background:' + S[x[0]].color + '"></i><span>' + S[x[0]].label + '</span><b>' + dur + '</b><em>' + Math.round(pct * 100) + ' %</em></div>';
    }).join('');
    var week = nights.slice(-7), avg = Math.round(week.reduce(function (a, n) { return a + n.score; }, 0) / week.length);
    var pages = [
      '<div class="page sp-score"><small class="sp-date">' + nightLabel(r.date) + '</small>' + ring(r, 206) +
        '<div class="sp-q" style="color:' + q.color + '">' + q.label + '</div><div class="sp-sub">' + HFSleep.fmtDur(r.asleep) + ' Schlaf</div></div>',
      '<div class="page sp-hyp"><h2>Schlafphasen</h2><canvas id="sp-hyp" width="272" height="112"></canvas>' +
        '<div class="sp-times"><span>' + clock(r.bed) + '</span><span>' + clock(r.wake) + '</span></div>' +
        '<div class="sp-legend">' + ['D', 'L', 'R', 'W'].map(function (k) { return '<span><i style="background:' + S[k].color + '"></i>' + S[k].label + '</span>'; }).join('') + '</div></div>',
      '<div class="page sp-stages"><h2>Dauer je Phase</h2>' + rows + '</div>',
      '<div class="page sp-rec"><div class="fld"><small>' + HF.icon('heart', 16) + 'Ruhepuls</small><b>' + (r.hr && r.hr.resting ? r.hr.resting : '–') + '</b><i>Absenkung ' + (r.hr && r.hr.dip != null ? Math.round(r.hr.dip) + ' %' : '–') + '</i></div>' +
        '<p class="sp-fb">' + HF.esc(r.feedback) + '</p></div>',
      '<div class="page sp-week"><h2>7 Nächte</h2><canvas id="sp-week" width="270" height="130"></canvas><div class="sp-avg">Ø Schlafwert <b>' + avg + '</b></div></div>'
    ];
    app.className = 'screen-sleep';
    app.innerHTML = pages.join('') + '<div class="dots">' + pages.map(function () { return '<i></i>'; }).join('') + '</div>';
    var show = function (i) {
      pager.i = (i + pages.length) % pages.length;
      app.querySelectorAll('.page').forEach(function (p, k) { p.style.display = k === pager.i ? '' : 'none'; });
      app.querySelectorAll('.dots i').forEach(function (d, k) { d.className = k === pager.i ? 'on' : ''; });
      if (pager.i === 1) drawHyp($('#sp-hyp'), r);
      if (pager.i === 4) drawWeek($('#sp-week'), nights, r.date);
    };
    pager = { n: pages.length, i: 0, go: function (d) { show(this.i + d); } };
    show(0);
  }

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
    var got = 0, sent = 0, sentSleep = 0;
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
      if (uploadOnly) return;
      progress('Lade Wetter …');
      return latestTour().then(function (t) { return HF.weather.refresh(t); });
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
      return HF.store.all('sleep');
    }).then(function (nights) {
      return nights.filter(function (n) { return !n.uploaded; }).reduce(function (p, n) {
        return p.then(function () {
          progress('Sende Schlafbericht …');
          var body = Object.assign({}, n); delete body.uploaded; delete body.seen;
          return fetch(RELAY + '/v1/' + pair + '/sleep/' + n.date, {
            method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Name': encodeURIComponent('Schlaf ' + n.date) }
          }).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            n.uploaded = true; sentSleep++;
            return HF.store.put('sleep', n.date, n);
          });
        });
      }, Promise.resolve());
    }).then(function () {
      var parts = [];
      if (!uploadOnly) parts.push(got ? got + (got === 1 ? ' neue Tour' : ' neue Touren') : 'Keine neuen Touren');
      parts.push(sent ? sent + (sent === 1 ? ' Aufzeichnung gesendet' : ' Aufzeichnungen gesendet') : (uploadOnly && !sentSleep ? 'Nichts zu senden' : ''));
      if (sentSleep) parts.push(sentSleep === 1 ? 'Schlafbericht gesendet' : sentSleep + ' Schlafberichte gesendet');
      return parts.filter(Boolean).join(' · ') + '.';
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
    function next() {
      if (i >= total && active === 0) {
        downloading = false;
        progress('Karte: ' + ok + '/' + total + (failed ? ' (' + failed + ' fehlgeschlagen)' : ' geladen'));
        return done && done();
      }
      while (active < HF_CONFIG.tileConcurrency && i < total) {
        var key = keys[i++], p = key.split('/');
        var sub = HF_CONFIG.tileSubdomains[(+p[1] + +p[2]) % HF_CONFIG.tileSubdomains.length];
        var url = HF_CONFIG.tileUrl.replace('{s}', sub).replace('{z}', p[0]).replace('{x}', p[1]).replace('{y}', p[2]);
        active++;
        (function (k) {
          fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); })
            .then(function (blob) { return HF.store.put('tiles', k, blob); }) // als Blob: kleiner und schneller als Data-URL
            .then(function () { ok++; }, function () { failed++; })
            .then(function () { active--; if ((ok + failed) % 5 === 0) progress('Karte ' + (ok + failed) + '/' + total); next(); });
        })(key);
      }
    }
    progress('Karte 0/' + total);
    next();
  }

  // ---------- Aktivität / Navigation ----------
  var act = null, gps = null, hrm = null, baro = null, mapView = null, route = null, compass = null;

  // Kompass nur bei sichtbarer Kartenseite und gewählter Option „Blickrichtung“ (spart Akku)
  function updateCompass() {
    var want = !!(settings.mapRotate && act && visible && act.page === 0 && mapView && !mapView.overview);
    // höchstens ~6 Bilder pro Sekunde und erst ab 3° Änderung neu zeichnen
    if (!compass) compass = new HF.Compass(function (h) {
      if (!mapView) return;
      if (Math.abs(((h - (mapView.rotation || 0) + 540) % 360) - 180) < 3) return;
      var now = Date.now();
      if (now - (compass.lastDraw || 0) < 160) { compass.pending = h; if (!compass.timer) compass.timer = setTimeout(function () { compass.timer = null; if (mapView && compass.pending != null) { mapView.rotation = compass.pending; compass.pending = null; compass.lastDraw = Date.now(); drawMap(); } }, 170); return; }
      compass.lastDraw = now;
      mapView.rotation = h;
      drawMap();
    });
    if (want) compass.start();
    else { compass.stop(); if (mapView && mapView.rotation) { mapView.rotation = 0; if (act && act.page === 0) drawMap(); } }
  }
  var PAGES = ['map', 'althr', 'data', 'profile', 'ctrl', 'music'];
  var uiTimer = null, visible = true, lastSave = 0;
  var CHUNK = 250; // Punkte pro gespeichertem Block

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
      gps = new HF.Gps(onFix, function (s) { act && (act.gpsStatus = s); }, onBatch);
      gps.start(settings.gps);
      hrm = new HF.Hrm(function (bpm) { if (act) { act.hr = bpm; if (visible) updateUI(); } });
      hrm.start(settings.hr);
      baro = new HF.Baro(function (alt) { if (act) { act.baroAlt = alt; act.lastBaro = { t: Date.now(), alt: alt }; } });
      baro.live = visible;
      act.hasBaro = baro.start();
    });
    if (!act.batt0) HF.battery(function (lvl) { if (act && lvl != null) act.batt0 = { t: Date.now(), level: lvl }; });
    if (act.status === 'paused') act.segStart = null;
    persist();
  }

  function loadChunks(rec) {
    if (!rec.chunks) return Promise.resolve(rec.points || []);
    var jobs = [];
    for (var k = 0; k < rec.chunks; k++) jobs.push(HF.store.get('chunks', rec.id + ':' + k));
    return Promise.all(jobs).then(function (parts) {
      return parts.reduce(function (all, p) { return all.concat(p || []); }, []);
    });
  }

  function dropChunks(id, n) {
    var jobs = [];
    for (var k = 0; k < (n || 0); k++) jobs.push(HF.store.del('chunks', id + ':' + k));
    return Promise.all(jobs);
  }

  function resume(rec) {
    Promise.all([HF.store.get('tours', rec.tourId), loadChunks(rec)]).then(function (r) {
      var tour = r[0];
      rec.points = r[1];
      rec.savedChunk = rec.chunks ? rec.chunks - 1 : 0;
      rec.status = 'paused';
      startActivity(tour || null, rec);
      if (tour === undefined && rec.tourId) toast('Route nicht mehr vorhanden – freie Aufzeichnung');
    });
  }

  function elapsed() {
    return act.stats.time + (act.status === 'running' && act.segStart ? (Date.now() - act.segStart) / 1000 : 0);
  }

  function currentAlt(fix) {
    var trusted = baro && (baro.calibrated || HF.storageGet('hf-p0', null));
    if (trusted && fix && fix.baroAlt != null) return fix.baroAlt;
    if (trusted && act.baroAlt != null) return act.baroAlt;
    return fix && fix.alt != null ? fix.alt : null;
  }

  // GPS-Paket aus dem Sensor-Hub (Display aus): einmal Luftdruck lesen und die Höhe zwischen
  // der letzten und der aktuellen Messung zeitlich interpolieren
  function onBatch(list) {
    if (!act) return;
    if (!baro || !act.hasBaro) { list.forEach(onFix); persist(); return; }
    baro.read(function (alt) {
      var prev = act.lastBaro, now = { t: Date.now(), alt: alt };
      list.forEach(function (f) {
        if (alt != null) {
          var k = prev && now.t > prev.t ? Math.max(0, Math.min(1, (f.time - prev.t) / (now.t - prev.t))) : 1;
          f.baroAlt = prev ? prev.alt + (alt - prev.alt) * k : alt;
        }
        onFix(f);
      });
      if (alt != null) { act.lastBaro = now; act.baroAlt = alt; }
      persist();
    });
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
        if (pts.length - lastSave >= 30) persist();
      }
    }
    if (visible) { updateUI(); drawMap(); }
  }

  // Zwischenstand sichern: nur die geänderten Blöcke (meist nur der letzte) werden geschrieben
  function persist() {
    if (!act) return Promise.resolve();
    var pts = act.points, n = pts.length;
    var last = Math.max(0, Math.ceil(n / CHUNK) - 1), from = act.savedChunk || 0, jobs = [];
    for (var k = from; k <= last; k++) jobs.push(HF.store.put('chunks', act.id + ':' + k, pts.slice(k * CHUNK, (k + 1) * CHUNK)));
    act.savedChunk = last;
    lastSave = n;
    jobs.push(HF.store.put('recs', act.id, {
      id: act.id, tourId: act.tourId, name: act.name, sport: act.sport, startTime: act.startTime, batt0: act.batt0,
      status: 'active', chunks: last + 1, pointCount: n, stats: Object.assign({}, act.stats, { time: elapsed() }), uploaded: false
    }));
    return Promise.all(jobs);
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
    gps && gps.stop(); hrm && hrm.stop(); baro && baro.stop(); compass && compass.stop();
    clearInterval(uiTimer);
    var a = act, chunks = Math.ceil(a.points.length / CHUNK) + 1;
    act = null; mapView = null;
    if (!save) {
      return Promise.all([HF.store.del('recs', a.id), dropChunks(a.id, chunks)]).then(function () { stack = []; go('home', null, true); });
    }
    var rec = { id: a.id, tourId: a.tourId, name: a.name, sport: a.sport, startTime: a.startTime, status: 'done', points: a.points, stats: a.stats, uploaded: false };
    HF.store.put('recs', a.id, rec).then(function () { return dropChunks(a.id, chunks); }).then(function () { stack = []; go('summary', rec, true); });
  }

  function calibrateFromGps() {
    var b = new HF.Baro(function () {});
    if (!b.start()) { toast('Kein Barometer verfügbar'); return; }
    toast('Warte auf GPS…', 4000);
    var id = navigator.geolocation.watchPosition(function (p) {
      if (p.coords.accuracy < 20 && p.coords.altitude != null && b.pressure) {
        b.calibrate(p.coords.altitude); navigator.geolocation.clearWatch(id); b.stop();
        toast('Höhe: ' + Math.round(p.coords.altitude) + ' m übernommen');
      }
    }, function () { toast('Kein GPS'); }, { enableHighAccuracy: true });
  }

  // ---------- Aktivitäts-Oberfläche ----------
  function buildActivityDom() {
    app.className = 'screen-act';
    app.innerHTML =
      '<div class="page" data-p="map"><canvas id="mapc" width="360" height="360"></canvas>' +
        '<div class="m-top" id="m-top"></div><div class="m-bot" id="m-bot"></div><div class="banner" id="banner"></div></div>' +
      '<div class="page" data-p="althr"><div class="f2">' +
        '<div class="fld"><small>' + HF.icon('mountain', 16) + 'Höhe</small><b id="h-alt">–</b><i id="h-up"></i></div>' +
        '<div class="fld hr"><small>' + HF.icon('heart', 16) + 'Puls</small><b id="h-hr">–</b><i id="h-zone"></i></div></div></div>' +
      '<div class="page" data-p="data"><div class="f6">' +
        '<div class="fld top"><small>Zeit</small><b id="d-time">0:00</b></div>' +
        '<div class="fld"><small>Distanz</small><b id="d-dist">0 m</b></div><div class="fld"><small>Aufstieg</small><b id="d-up">0 m</b></div>' +
        '<div class="fld"><small id="d-l5">Tempo</small><b id="d-5">–</b></div><div class="fld"><small id="d-l6">Uhrzeit</small><b id="d-6">–</b></div>' +
        '<div class="fld bot"><small>Abstieg</small><b id="d-down">0 m</b></div>' +
      '</div></div>' +
      '<div class="page" data-p="profile"><h2 id="p-title">Höhenprofil</h2><canvas id="profc" width="270" height="120"></canvas><div class="p-info" id="p-info"></div></div>' +
      '<div class="page" data-p="ctrl"><div class="clock" id="c-clock"></div><div class="status" id="c-status"></div>' +
        '<button class="btn accent" id="b-pause">' + HF.icon('player-pause', 20) + 'Pause</button><button class="btn danger" id="b-stop">' + HF.icon('player-stop', 20) + 'Beenden</button></div>' +
      '<div class="page" data-p="music">' + musicHTML() + '</div>' +
      '<div class="dots">' + PAGES.map(function () { return '<i></i>'; }).join('') + '</div>';

    bindMusic(app.querySelector('[data-p=music]'));
    mapView = new HF.MapView($('#mapc'), function () { if (visible && act && act.page === 0) scheduleDraw(); });
    mapView.route = route;
    mapView.brightness = settings.bright;
    mapView.routeColor = settings.routeColor;
    mapView.trackColor = settings.accent === '#e8ecf1' ? '#2fb7ff' : settings.accent;
    mapView.zoom = HF.storageGet('hf-zoom', 15);
    if (route) mapView.fitRoute();
    mapView.setTrack(act.points);
    $('#mapc').onclick = function () { mapView.overview = !mapView.overview && !!route; drawMap(); updateCompass(); };
    $('#b-pause').onclick = function () { setPaused(act.status === 'running'); };
    $('#b-stop').onclick = function () {
      var c = $('#b-stop');
      if (c.dataset.armed) {
        app.querySelector('[data-p=ctrl]').innerHTML = '<h2>Tour beenden?</h2><button class="btn accent" id="b-save">' + HF.icon('check', 20) + 'Speichern</button>' +
          '<button class="btn" id="b-cont">Weiter</button><button class="btn danger" id="b-discard">Verwerfen</button>';
        $('#b-save').onclick = function () { finish(true); };
        $('#b-cont').onclick = function () { buildActivityDom(); showPage(4); };
        $('#b-discard').onclick = function () { var d = $('#b-discard'); if (d.dataset.armed) finish(false); else { d.dataset.armed = 1; d.textContent = 'Wirklich verwerfen?'; } };
        return;
      }
      c.dataset.armed = 1; c.textContent = 'Nochmal tippen';
      setTimeout(function () { if (c) { delete c.dataset.armed; c.innerHTML = HF.icon('player-stop', 20) + 'Beenden'; } }, 3000);
    };
    showPage(act.page || 0);
    startUiTimer();
  }

  // Sekundentakt nur bei eingeschaltetem Display – sonst darf die CPU schlafen
  function startUiTimer() {
    clearInterval(uiTimer); uiTimer = null;
    if (visible && act) uiTimer = setInterval(function () { if (visible && act) updateUI(); }, 1000);
  }

  function showPage(i) {
    if (!act) return;
    act.page = (i + PAGES.length) % PAGES.length;
    app.querySelectorAll('.page').forEach(function (p, k) { p.style.display = k === act.page ? '' : 'none'; });
    app.querySelectorAll('.dots i').forEach(function (d, k) { d.className = k === act.page ? 'on' : ''; });
    act.profDrawn = null; // Höhenprofil beim Anzeigen neu zeichnen
    updateUI();
    if (act.page === 0) drawMap();
    updateCompass();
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

  // Restlaufzeit aus dem bisherigen Verbrauch dieser Tour schätzen
  function batteryForecast(lvl) {
    var b = act && act.batt0;
    if (!b || lvl == null) return '';
    var hours = (Date.now() - b.t) / 3600000, used = b.level - lvl;
    if (hours < 0.25 || used < 2) return ' · Prognose folgt';
    var left = lvl / (used / hours);
    return ' · noch ca. ' + (left >= 10 ? Math.round(left) : left.toFixed(1).replace('.', ',')) + ' h';
  }

  function hrZone(bpm) {
    var max = 220 - (HF.storageGet('hf-age', 40));
    var p = bpm / max;
    return p < 0.6 ? ['Locker', '#7cc4ff'] : p < 0.7 ? ['Grundlage', '#3fd07a'] : p < 0.8 ? ['Aerob', '#ffd23f'] : p < 0.9 ? ['Schwelle', '#ff9a2e'] : ['Maximal', '#ff4d5e'];
  }

  // Nur schreiben, wenn sich der Wert ändert – vermeidet unnötiges Neuzeichnen im Sekundentakt
  function setText(sel, v) {
    var el = typeof sel === 'string' ? $(sel) : sel;
    v = String(v);
    if (el && el._t !== v) { el._t = v; el.textContent = v; }
  }
  function setHtml(el, v) {
    if (el && el._h !== v) { el._h = v; el.innerHTML = v; }
  }

  function updateUI() {
    if (!act) return;
    var st = act.stats, t = elapsed(), page = PAGES[act.page];
    var nav = route && act.nav;
    if (page === 'map') {
      var top = $('#m-top'), bot = $('#m-bot'), ban = $('#banner');
      if (nav) setHtml(top, '<small>Bis Ziel</small><b>' + HF.fmtDist(Math.max(0, route.total - nav.along)) + '</b>');
      else setHtml(top, act.fix ? '<small>Distanz</small><b>' + HF.fmtDist(st.dist) + '</b>' : '<span class="blink">GPS wird gesucht …</span>');
      setHtml(bot, '<span>' + HF.fmtDur(t) + '</span>' + (act.alt != null ? '<span>' + HF.fmtNum(act.alt) + ' m</span>' : '') + (act.status === 'paused' ? '<em>Pause</em>' : ''));
      if (nav && act.isOff) {
        var target = route.pointAt(nav.along);
        var brg = HF.bearing(act.fix.lat, act.fix.lon, target.lat, target.lon);
        setHtml(ban, HF.icon('alert-triangle', 18) + 'Abseits ' + HF.fmtDist(nav.off) + '<span class="arrow" style="transform:rotate(' + Math.round(brg) + 'deg)">' + HF.icon('navigation', 18) + '</span>');
        ban.style.display = '';
      } else ban.style.display = 'none';
    } else if (page === 'althr') {
      setText('#h-alt', act.alt != null ? HF.fmtNum(act.alt) : '–');
      setHtml($('#h-up'), HF.icon('trending-up', 15) + HF.fmtNum(st.up) + ' m' + HF.icon('trending-down', 15) + HF.fmtNum(st.down) + ' m');
      setText('#h-hr', act.hr ? Math.round(act.hr) : '–');
      if (act.hr) { var z = hrZone(act.hr); setText('#h-zone', 'Zone: ' + z[0]); $('#h-zone').style.color = z[1]; }
      else setText('#h-zone', settings.hr === 'off' ? 'Messung aus' : 'Misst …');
    } else if (page === 'data') {
      setText('#d-time', HF.fmtDur(t));
      setText('#d-dist', HF.fmtDist(st.dist));
      setText('#d-up', HF.fmtNum(st.up) + ' m');
      setText('#d-down', HF.fmtNum(st.down) + ' m');
      if (nav) {
        var left = route.total - nav.along;
        var rest = HF.hikeTime(left, nav.upLeft, nav.downLeft);
        setText('#d-l5', 'Verbleibend'); setText('#d-5', HF.fmtDist(left));
        setText('#d-l6', 'Ankunft'); setText('#d-6', HF.fmtClock(Date.now() + rest * 1000));
      } else {
        setText('#d-l5', 'Ø Tempo'); setText('#d-5', t > 0 ? (st.dist / t * 3.6).toFixed(1).replace('.', ',') + ' km/h' : '–');
        setText('#d-l6', 'Uhrzeit'); setText('#d-6', HF.fmtClock(Date.now()));
      }
    } else if (page === 'profile') {
      var info = $('#p-info');
      if (route) {
        var along = nav ? nav.along : -1;
        if (act.profDrawn == null || Math.abs(along - act.profDrawn) > route.total / 270) {
          HF.drawProfile($('#profc'), route.cum, route.ele, nav ? nav.along : null, settings.routeColor);
          act.profDrawn = along;
        }
        var next = nav && route.waypoints.filter(function (w) { return w.along > nav.along + 30; })[0];
        setHtml(info, nav
          ? '<span class="pi">' + HF.icon('trending-up', 15) + HF.fmtNum(nav.upLeft) + ' m</span><span class="pi">' + HF.icon('trending-down', 15) + HF.fmtNum(nav.downLeft) + ' m</span>' + (next ? '<div class="next">' + HF.icon('flag', 15) + HF.esc(next.name) + ' · ' + HF.fmtDist(next.along - nav.along) + '</div>' : '')
          : 'Aufstieg gesamt ' + HF.fmtNum(route.gain) + ' m');
      } else if (act.profDrawn !== act.points.length) {
        act.profDrawn = act.points.length;
        var d = [0], e = [];
        act.points.forEach(function (p, i) {
          if (i) d.push(d[i - 1] + HF.dist(act.points[i - 1][0], act.points[i - 1][1], p[0], p[1]));
          e.push(p[2] == null ? NaN : p[2]);
        });
        HF.drawProfile($('#profc'), d, e, d[d.length - 1], settings.accent);
        info.textContent = st.maxAlt != null ? 'Höchster Punkt ' + HF.fmtNum(st.maxAlt) + ' m' : 'Noch keine Höhendaten';
      }
    } else if (page === 'music') {
      act.musicTick = ((act.musicTick || 0) + 1) % 3; // Player nur alle 3 s abfragen
      if (act.musicTick === 1) refreshMusic(app.querySelector('[data-p=music]'));
    } else if (page === 'ctrl') {
      setText('#c-clock', HF.fmtClock(Date.now()));
      var b = $('#b-pause');
      if (b && b.dataset.s !== act.status) { b.dataset.s = act.status; b.innerHTML = act.status === 'running' ? HF.icon('player-pause', 20) + 'Pause' : HF.icon('player-play', 20) + 'Weiter'; }
      HF.battery(function (lvl) {
        if (!act) return;
        var gpsTxt = { ok: 'GPS' + (act.fix && act.fix.acc ? ' ±' + Math.round(act.fix.acc) + ' m' : ' bereit'), searching: 'GPS sucht …', denied: 'GPS verweigert' }[act.gpsStatus] || '';
        var mode = { eco: 'Smart', precise: 'Genau', ultra: 'Ultra' }[settings.gps] || '';
        var el = $('#c-status');
        var wv = HF.weather.view(HF.weather.cached('tour')) || HF.weather.view(HF.weather.cached('here'));
        setHtml(el, HF.esc(gpsTxt + ' · ' + mode) + (lvl != null ? '<br>' + HF.icon('battery-3', 15) + ' ' + lvl + ' %' + batteryForecast(lvl) : '') +
          (wv && wv.storm ? '<br><span class="wx-warn">' + HF.icon('cloud-storm', 15) + ' Gewitter ab ' + HF.fmtClock(wv.storm) + '</span>' : ''));
      });
    }
  }

  // ---------- Eingaben: Wischen, Lünette, Zurück-Taste ----------
  var tx0 = null, ty0 = null;
  document.addEventListener('touchstart', function (e) { tx0 = e.touches[0].clientX; ty0 = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (tx0 == null || (!act && !pager)) return;
    var dx = e.changedTouches[0].clientX - tx0, dy = e.changedTouches[0].clientY - ty0;
    tx0 = null;
    var swipe = Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3;
    if (!act) { if (swipe) pager.go(dx < 0 ? 1 : -1); return; }
    if (swipe) showPage(act.page + (dx < 0 ? 1 : -1));
    else if (dy > 70 && Math.abs(dy) > Math.abs(dx) * 1.3 && act.page !== 0) showPage(0);
  });

  function rotary(cw) {
    if (act) {
      if (act.page === 0 && mapView && !mapView.overview) {
        mapView.zoom = Math.max(12, Math.min(17, mapView.zoom + (cw ? 1 : -1)));
        HF.storageSet('hf-zoom', mapView.zoom);
        drawMap();
      } else if (act.page === 0 && mapView) { mapView.overview = false; drawMap(); }
      else if (PAGES[act.page] === 'music') musicVolume(app.querySelector('[data-p=music]'), cw);
      else showPage(act.page + (cw ? 1 : -1));
      return;
    }
    if (pager) { pager.go(cw ? 1 : -1); return; }
    if (current && current.name === 'music') { musicVolume(app, cw); return; }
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
    if (!act && pager && e.key === 'ArrowRight') pager.go(1);
    if (!act && pager && e.key === 'ArrowLeft') pager.go(-1);
  });

  // Display aus → nichts zeichnen (spart Akku); GPS-Sparmodus ortet dann nur gebündelt
  document.addEventListener('visibilitychange', function () {
    visible = document.visibilityState !== 'hidden';
    if (gps) gps.setLive(visible);
    if (baro) baro.setLive(visible);
    if (act) startUiTimer();
    updateCompass();
    if (visible && act) { updateUI(); drawMap(); }
    if (!visible && act) persist();
  });

  // Startbildschirm: Matterhorn, 1,4 s oder bis Tippen
  var splash = document.getElementById('splash');
  document.getElementById('sp-brand').innerHTML = HF.logoMark(84) + '<div>Matterwatch</div>';
  function hideSplash() { if (splash) { splash.className = 'hide'; setTimeout(function () { if (splash && splash.parentNode) splash.parentNode.removeChild(splash); splash = null; }, 450); } }
  splash.addEventListener('click', hideSplash);
  setTimeout(hideSplash, 1400);
  go('home');

  // Diagnose (für Tests am PC und zur Fehlersuche)
  HF.debug = {
    act: function () { return act ? { points: act.points.length, savedChunk: act.savedChunk, alt: act.alt, hasBaro: act.hasBaro, status: act.status } : null; },
    map: function () { return mapView ? mapView.stats : null; }
  };

  // Morgenbericht: Gibt es einen neuen, ungesehenen Schlafbericht, erscheint er nach dem Start automatisch
  refreshSleep().then(function (rep) {
    if (rep && !rep.seen && new Date().getHours() < 12 && !act && current && current.name === 'home') {
      setTimeout(function () { if (!act && current.name === 'home') go('sleep'); }, 1500);
    }
  });
})();
