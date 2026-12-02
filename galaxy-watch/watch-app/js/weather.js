/* Wettervorhersage (Open-Meteo, kostenlos, ohne API-Schlüssel)
 * - Standort: aktuelle Position (grob, stromsparend)
 * - Tour: höchster Punkt der zuletzt geladenen Tour, Temperatur auf dessen Höhe umgerechnet
 * Beide Vorhersagen werden gespeichert und sind unterwegs auch ohne Netz verfügbar. */
(function () {
  var API = 'https://api.open-meteo.com/v1/forecast';
  var KEYS = { here: 'hf-weather-here', tour: 'hf-weather-tour' };

  // WMO-Wettercodes → Text und Icon
  function describe(code, day) {
    if (code === 0) return { text: day === 0 ? 'Klar' : 'Sonnig', ic: day === 0 ? 'moon' : 'sun' };
    if (code <= 2) return { text: 'Leicht bewölkt', ic: day === 0 ? 'moon' : 'sun-low' };
    if (code === 3) return { text: 'Bedeckt', ic: 'cloud' };
    if (code === 45 || code === 48) return { text: 'Nebel', ic: 'cloud-fog' };
    if (code >= 51 && code <= 57) return { text: 'Niesel', ic: 'cloud-rain' };
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { text: code >= 80 ? 'Schauer' : 'Regen', ic: 'cloud-rain' };
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { text: 'Schnee', ic: 'cloud-snow' };
    if (code >= 95) return { text: 'Gewitter', ic: 'cloud-storm' };
    return { text: '–', ic: 'cloud' };
  }

  function url(lat, lon, ele) {
    return API + '?latitude=' + lat.toFixed(4) + '&longitude=' + lon.toFixed(4) + (ele != null ? '&elevation=' + Math.round(ele) : '') +
      '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,is_day' +
      '&hourly=temperature_2m,precipitation_probability,weather_code,wind_gusts_10m,freezing_level_height' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_gusts_10m_max,sunrise,sunset' +
      '&timezone=auto&forecast_days=3&wind_speed_unit=kmh';
  }

  // Ortszeit der API → Zeitstempel
  function ts(str, off) { return Date.parse(str + 'Z') - off * 1000; }

  // Gespeicherte Vorhersage nur einmal aus dem Speicher lesen (JSON-Parsen kostet auf der Uhr Zeit)
  var mem = {};
  function load(which) {
    if (!(which in mem)) mem[which] = HF.storageGet(KEYS[which], null);
    return mem[which];
  }

  function get(which, lat, lon, ele, label) {
    return fetch(url(lat, lon, ele)).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      var w = { t: Date.now(), label: label, lat: lat, lon: lon, ele: ele, d: d };
      HF.storageSet(KEYS[which], w);
      mem[which] = w;
      return w;
    });
  }

  function position() {
    return new Promise(function (resolve) {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(function (p) { resolve({ lat: p.coords.latitude, lon: p.coords.longitude, ele: p.coords.altitude }); },
        function () { resolve(null); }, { enableHighAccuracy: false, maximumAge: 30 * 60000, timeout: 20000 });
    });
  }

  // höchster Punkt einer Tour
  function summit(tour) {
    var best = null;
    (tour.route || []).forEach(function (p) { if (p[2] != null && (!best || p[2] > best[2])) best = p; });
    return best || (tour.route && tour.route[0]);
  }

  HF.weather = {
    describe: describe,
    cached: load,

    /** Standort- und Tourvorhersage aktualisieren; liefert Anzahl erfolgreicher Abrufe */
    refresh: function (tour) {
      var jobs = [];
      jobs.push(position().then(function (p) {
        var old = load('here');
        if (!p && old) p = { lat: old.lat, lon: old.lon, ele: old.ele };
        if (!p && tour && tour.route && tour.route.length) p = { lat: tour.route[0][0], lon: tour.route[0][1], ele: tour.route[0][2] };
        return p ? get('here', p.lat, p.lon, null, 'Standort') : null;
      }));
      if (tour) {
        var s = summit(tour);
        if (s) jobs.push(get('tour', s[0], s[1], s[2], tour.name));
      }
      return Promise.all(jobs.map(function (j) { return j.then(function (r) { return r ? 1 : 0; }, function () { return 0; }); }))
        .then(function (r) { return r.reduce(function (a, b) { return a + b; }, 0); });
    },

    /** Aufbereitete Werte für die Anzeige – pro Vorhersage und Minute nur einmal berechnet */
    view: function (w) {
      if (!w || !w.d || !w.d.hourly) return null;
      var minute = Math.floor(Date.now() / 60000);
      if (w._view && w._view.minute === minute) return w._view.v;
      var v = build(w);
      w._view = { minute: minute, v: v };
      return v;
    }
  };

  function build(w) {
    {
      var d = w.d, off = d.utc_offset_seconds || 0, now = Date.now(), h = d.hourly, i, start = 0;
      for (i = 0; i < h.time.length; i++) if (ts(h.time[i], off) >= now - 30 * 60000) { start = i; break; }
      var hours = [];
      for (i = start; i < Math.min(h.time.length, start + 8); i++) {
        var t = ts(h.time[i], off), hr = new Date(t).getHours();
        hours.push({ t: t, temp: h.temperature_2m[i], rain: h.precipitation_probability ? h.precipitation_probability[i] : null,
          gust: h.wind_gusts_10m ? h.wind_gusts_10m[i] : null, zero: h.freezing_level_height ? h.freezing_level_height[i] : null,
          w: describe(h.weather_code[i], hr >= 7 && hr < 19 ? 1 : 0) });
      }
      // Gewitter in den nächsten 12 Stunden?
      var storm = null;
      for (i = start; i < Math.min(h.time.length, start + 12); i++) if (h.weather_code[i] >= 95) { storm = ts(h.time[i], off); break; }
      var zeroMax = null, zeroMin = null;
      for (i = start; i < Math.min(h.time.length, start + 12); i++) {
        var z = h.freezing_level_height ? h.freezing_level_height[i] : null;
        if (z != null) { zeroMax = zeroMax == null ? z : Math.max(zeroMax, z); zeroMin = zeroMin == null ? z : Math.min(zeroMin, z); }
      }
      var days = (d.daily.time || []).map(function (day, k) {
        return { t: ts(day + 'T12:00', off), max: d.daily.temperature_2m_max[k], min: d.daily.temperature_2m_min[k],
          rain: d.daily.precipitation_probability_max ? d.daily.precipitation_probability_max[k] : null,
          gust: d.daily.wind_gusts_10m_max ? d.daily.wind_gusts_10m_max[k] : null,
          sunrise: d.daily.sunrise ? ts(d.daily.sunrise[k], off) : null, sunset: d.daily.sunset ? ts(d.daily.sunset[k], off) : null,
          w: describe(d.daily.weather_code[k], 1) };
      });
      var c = d.current || {};
      return {
        label: w.label, ele: w.ele, age: now - w.t, fetched: w.t,
        now: { temp: c.temperature_2m, feel: c.apparent_temperature, wind: c.wind_speed_10m, gust: c.wind_gusts_10m, w: describe(c.weather_code, c.is_day) },
        hours: hours, days: days, storm: storm, zeroMax: zeroMax, zeroMin: zeroMin
      };
    }
  }
})();
