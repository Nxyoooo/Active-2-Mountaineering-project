/* Matterwatch – Schlafanalyse
 * Gemeinsamer Kern für Uhr (Tizen) und Web-App. Bewusst ES5 ohne Module, damit dieselbe Datei
 * auf der Uhr (watch/js/sleep-core.js ist eine identische Kopie) und im Browser läuft.
 *
 * Eingabe: Schlafstatus (ASLEEP/AWAKE-Intervalle aus dem SLEEP_MONITOR der Uhr) und
 *          Pulswerte (z. B. alle 10 Minuten aus dem HRM-Recorder).
 * Ausgabe: Schlaffenster, Schlafphasen in 5-Minuten-Abschnitten, Schlafwert 0–100 mit Faktoren.
 *
 * Hinweis: Ohne EEG lassen sich Schlafphasen nur schätzen. Tief- und REM-Schlaf werden aus dem
 * Pulsverlauf, der Position im typischen 90-Minuten-Schlafzyklus und dem Zeitpunkt in der Nacht
 * abgeleitet – ähnlich wie es Sportuhren tun, aber ohne Herzfrequenzvariabilität.
 */
(function (root) {
  'use strict';

  var MIN = 60000;
  var EPOCH = 5; // Minuten pro Abschnitt

  var QUALITY = [
    { key: 'excellent', min: 90, label: 'Ausgezeichnet', color: '#1fa37a' },
    { key: 'good', min: 80, label: 'Gut', color: '#2f8fe0' },
    { key: 'fair', min: 60, label: 'Mittel', color: '#e09a1c' },
    { key: 'poor', min: 0, label: 'Schlecht', color: '#e5484d' }
  ];

  var STAGES = {
    D: { key: 'deep', label: 'Tiefschlaf', color: '#2a4fd6' },
    L: { key: 'light', label: 'Leichtschlaf', color: '#4ea4f5' },
    R: { key: 'rem', label: 'REM', color: '#a75ef0' },
    W: { key: 'awake', label: 'Wach', color: '#f39cc2' }
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function percentile(arr, p) {
    if (!arr.length) return null;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return s[lo] + (s[hi] - s[lo]) * (i - lo);
  }

  function median(arr) { return percentile(arr, 0.5); }

  function quality(score) {
    for (var i = 0; i < QUALITY.length; i++) if (score >= QUALITY[i].min) return QUALITY[i];
    return QUALITY[QUALITY.length - 1];
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function dateKey(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function toMs(t) { return t < 1e11 ? t * 1000 : t; }

  /** Rohdaten der Tizen-Recorder (Sekunden, eigene Feldnamen) in das interne Format bringen */
  function normalize(sleepData, hrmData) {
    var statuses = (sleepData || []).map(function (d) {
      return { status: d.status, start: toMs(d.startTime != null ? d.startTime : d.start), end: toMs(d.endTime != null ? d.endTime : d.end) };
    }).filter(function (s) { return s.end > s.start && (s.status === 'ASLEEP' || s.status === 'AWAKE'); });
    var hr = (hrmData || []).map(function (d) {
      var a = toMs(d.startTime != null ? d.startTime : d.t), b = toMs(d.endTime != null ? d.endTime : a);
      return { t: (a + b) / 2, hr: d.heartRate != null ? d.heartRate : d.hr };
    }).filter(function (h) { return h.hr > 25 && h.hr < 220; });
    return { statuses: statuses, hr: hr };
  }

  // Schlafphasen-Blöcke: ASLEEP-Intervalle mit Lücken bis 40 Minuten zusammenfassen,
  // den Block mit der meisten Schlafzeit nehmen (Nickerchen werden ignoriert).
  function findMainSleep(statuses, from, to) {
    var asleep = statuses.filter(function (s) { return s.status === 'ASLEEP' && s.end > from && s.start < to; })
      .map(function (s) { return { start: Math.max(s.start, from), end: Math.min(s.end, to) }; })
      .sort(function (a, b) { return a.start - b.start; });
    var blocks = [], cur = null;
    asleep.forEach(function (s) {
      if (cur && s.start - cur.end <= 40 * MIN) {
        cur.end = Math.max(cur.end, s.end); cur.parts.push(s); cur.sleepMs += s.end - s.start;
      } else {
        cur = { start: s.start, end: s.end, parts: [s], sleepMs: s.end - s.start };
        blocks.push(cur);
      }
    });
    var best = null;
    blocks.forEach(function (b) { if (!best || b.sleepMs > best.sleepMs) best = b; });
    return best && best.sleepMs >= 120 * MIN ? best : null;
  }

  function hrAt(samples, t) {
    // lineare Interpolation; null wenn der nächste Messwert mehr als 25 min entfernt ist
    var lo = 0, hi = samples.length - 1;
    if (!samples.length) return null;
    if (t <= samples[0].t) return samples[0].t - t <= 25 * MIN ? samples[0].hr : null;
    if (t >= samples[hi].t) return t - samples[hi].t <= 25 * MIN ? samples[hi].hr : null;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (samples[m].t <= t) lo = m; else hi = m; }
    var a = samples[lo], b = samples[hi];
    if (b.t - a.t > 50 * MIN) return (t - a.t < b.t - t) ? (t - a.t <= 25 * MIN ? a.hr : null) : (b.t - t <= 25 * MIN ? b.hr : null);
    return a.hr + (b.hr - a.hr) * (t - a.t) / (b.t - a.t);
  }

  function fmtDur(min) {
    min = Math.round(min);
    var h = Math.floor(min / 60), m = min % 60;
    return h ? h + ' h ' + pad(m) + ' min' : m + ' min';
  }

  /**
   * input: { statuses:[{status,start,end}], hr:[{t,hr}], from, to, history:[frühere Berichte] }
   * Zeiten in Millisekunden. Rückgabe: Bericht oder null (keine Hauptschlafphase gefunden).
   */
  function analyze(input) {
    var statuses = (input.statuses || []).slice().sort(function (a, b) { return a.start - b.start; });
    var samples = (input.hr || []).slice().sort(function (a, b) { return a.t - b.t; });
    var from = input.from || (statuses.length ? statuses[0].start : 0);
    var to = input.to || (statuses.length ? statuses[statuses.length - 1].end : 0);
    var block = findMainSleep(statuses, from, to);
    if (!block) return null;

    var bed = block.start, wake = block.end;
    var inBedMin = (wake - bed) / MIN;
    var n = Math.ceil(inBedMin / EPOCH);
    var stage = new Array(n), hr = new Array(n), len = new Array(n), i, j;

    // 1) Wach/Schlaf je Abschnitt aus dem Status der Uhr
    for (i = 0; i < n; i++) {
      var t0 = bed + i * EPOCH * MIN, t1 = Math.min(wake, t0 + EPOCH * MIN), cover = 0;
      for (j = 0; j < block.parts.length; j++) {
        var p = block.parts[j];
        cover += Math.max(0, Math.min(t1, p.end) - Math.max(t0, p.start));
      }
      len[i] = (t1 - t0) / MIN;
      stage[i] = cover >= (t1 - t0) * 0.5 ? 'S' : 'W';
      hr[i] = hrAt(samples, (t0 + t1) / 2);
    }

    // 2) Puls-Kennwerte
    var sleepIdx = [];
    for (i = 0; i < n; i++) if (stage[i] === 'S') sleepIdx.push(i);
    var sleepHr = sleepIdx.map(function (k) { return hr[k]; }).filter(function (v) { return v != null; });
    var inWindow = samples.filter(function (s) { return s.t >= bed && s.t <= wake; }).map(function (s) { return s.hr; });
    var before = samples.filter(function (s) { return s.t >= bed - 120 * MIN && s.t < bed - 5 * MIN; }).map(function (s) { return s.hr; });
    var hasHr = sleepHr.length >= 6;
    var p10 = hasHr ? percentile(sleepHr, 0.1) : null;
    var p90 = hasHr ? percentile(sleepHr, 0.9) : null;
    var range = hasHr ? Math.max(4, p90 - p10) : 1;
    var pre = before.length >= 2 ? median(before) : (hasHr ? percentile(sleepHr.slice(0, 6), 0.75) : null);
    var sleepMedian = hasHr ? median(sleepHr) : null;
    var dip = hasHr && pre ? clamp((pre - sleepMedian) / pre, 0, 0.3) : 0.08;

    // 3) Tief- und REM-Schlaf schätzen
    var nSleep = sleepIdx.length;
    var hoursAsleep = sleepIdx.reduce(function (s, k) { return s + len[k]; }, 0) / 60;
    var deepT = clamp(0.08 + dip * 0.9, 0.08, 0.24);
    var remT = clamp(0.12 + 0.014 * hoursAsleep, 0.13, 0.24);
    var feat = sleepIdx.map(function (k) {
      var minutes = k * EPOCH, f = k / n, phase = (minutes % 90) / 90;
      var h = hr[k], hrn = h != null && hasHr ? clamp((h - p10) / range, 0, 1) : 0.5;
      var prev = hr[k - 1], next = hr[k + 1];
      var dv = h != null && hasHr ? ((prev != null ? Math.abs(h - prev) : 0) + (next != null ? Math.abs(next - h) : 0)) / range : 0;
      return {
        k: k, minutes: minutes,
        deep: (1 - hrn) * 1.0 + (1 - f) * 0.7 + (phase < 0.55 ? 0.2 : 0) - dv * 0.3,
        rem: hrn * 0.8 + f * 0.8 + (phase > 0.6 ? 0.25 : 0) + dv * 0.3
      };
    });
    feat.forEach(function (x) { stage[x.k] = 'L'; });
    var deepCand = feat.filter(function (x) { return x.minutes >= 10; }).sort(function (a, b) { return b.deep - a.deep; });
    var nDeep = Math.round(deepT * nSleep);
    for (i = 0; i < Math.min(nDeep, deepCand.length); i++) stage[deepCand[i].k] = 'D';
    var remCand = feat.filter(function (x) { return x.minutes >= 60 && stage[x.k] === 'L'; }).sort(function (a, b) { return b.rem - a.rem; });
    var nRem = Math.round(remT * nSleep);
    for (i = 0; i < Math.min(nRem, remCand.length); i++) stage[remCand[i].k] = 'R';

    // 4) Glätten: einzelne Abschnitte zwischen zwei gleichen Nachbarn angleichen (kein Flackern)
    for (var pass = 0; pass < 2; pass++) {
      for (i = 1; i < n - 1; i++) {
        if (stage[i] !== 'W' && stage[i - 1] === stage[i + 1] && stage[i - 1] !== 'W' && stage[i] !== stage[i - 1]) stage[i] = stage[i - 1];
      }
    }

    // 5) Kennzahlen
    var mins = { D: 0, L: 0, R: 0, W: 0 }, awakenings = 0;
    for (i = 0; i < n; i++) {
      mins[stage[i]] += len[i];
      if (stage[i] === 'W' && i > 0 && stage[i - 1] !== 'W') awakenings++;
    }
    var asleep = mins.D + mins.L + mins.R;
    var efficiency = asleep / inBedMin;
    var deepPct = asleep ? mins.D / asleep * 100 : 0, remPct = asleep ? mins.R / asleep * 100 : 0;
    var resting = inWindow.length ? Math.round(percentile(inWindow, 0.1)) : null;
    var avgHr = sleepHr.length ? Math.round(sleepHr.reduce(function (s, v) { return s + v; }, 0) / sleepHr.length) : null;
    var minHr = inWindow.length ? Math.round(Math.min.apply(null, inWindow)) : null;
    var hist = (input.history || []).filter(function (r) { return r && r.hr && r.hr.resting; });
    var baseline = hist.length >= 3 ? median(hist.map(function (r) { return r.hr.resting; })) : null;

    // 6) Schlafwert aus fünf Faktoren
    var h = asleep / 60;
    var fDur = h >= 7.5 && h <= 9 ? 100 : h > 9 ? Math.max(70, 100 - (h - 9) * 15)
      : h >= 6 ? 100 - (7.5 - h) * 20 : Math.max(0, 70 - (6 - h) * 25);
    var fDeep = deepPct >= 18 && deepPct <= 24 ? 100 : deepPct < 18 ? Math.max(20, 100 - (18 - deepPct) * 6.5) : Math.max(70, 100 - (deepPct - 24) * 3);
    var fRem = remPct >= 20 && remPct <= 25 ? 100 : remPct < 20 ? Math.max(20, 100 - (20 - remPct) * 5.5) : Math.max(70, 100 - (remPct - 25) * 3);
    var fRest = clamp(100 - Math.max(0, 0.95 - efficiency) * 300 - Math.max(0, awakenings - 1) * 5, 0, 100);
    var fRec = null;
    if (hasHr) {
      var elevated = baseline != null && resting != null ? resting - baseline : 0;
      fRec = clamp(100 - Math.max(0, elevated) * 7 - Math.max(0, 12 - dip * 100) * 5, 15, 100);
    }
    var parts = [[fDur, 0.3], [fDeep, 0.2], [fRem, 0.15], [fRest, 0.2]];
    if (fRec != null) parts.push([fRec, 0.15]);
    var wsum = 0, ssum = 0;
    parts.forEach(function (p2) { ssum += p2[0] * p2[1]; wsum += p2[1]; });
    // Zu kurzer Schlaf lässt sich durch gute Phasen nicht ausgleichen: Dauer wirkt zusätzlich als Faktor
    var score = Math.round(ssum / wsum * (0.55 + 0.45 * fDur / 100) * 0.98);
    if (h < 4) score = Math.min(score, 50);
    var q = quality(score);

    function factor(key, label, s, value) {
      if (s == null) return null;
      var fq = quality(Math.round(s));
      return { key: key, label: label, score: Math.round(s), quality: fq.key, rating: fq.label, value: value };
    }
    var factors = [
      factor('duration', 'Schlafdauer', fDur, fmtDur(asleep)),
      factor('deep', 'Tiefschlaf', fDeep, fmtDur(mins.D) + ' · ' + Math.round(deepPct) + ' %'),
      factor('rem', 'REM-Schlaf', fRem, fmtDur(mins.R) + ' · ' + Math.round(remPct) + ' %'),
      factor('restless', 'Unruhe', fRest, awakenings + '× wach · ' + Math.round(efficiency * 100) + ' % Effizienz'),
      factor('recovery', 'Erholung', fRec, resting != null ? 'Ruhepuls ' + resting + ' bpm · ' + Math.round(dip * 100) + ' % Absenkung' : '')
    ].filter(Boolean);

    // 7) Rückmeldung: spricht den schwächsten Faktor an
    var weakest = factors.slice().sort(function (a, b) { return a.score - b.score; })[0];
    var TIPS = {
      duration: 'Zu wenig Schlaf (' + fmtDur(asleep) + '). Plane heute Abend mehr Zeit im Bett ein.',
      deep: 'Wenig Tiefschlaf. Spätes Essen, Alkohol oder hartes Training am Abend können das verursachen.',
      rem: 'Wenig REM-Schlaf. Feste Schlafenszeiten und weniger Bildschirm am Abend helfen.',
      restless: 'Unruhige Nacht mit ' + awakenings + ' Wachphasen. Ein ruhiges, kühles und dunkles Schlafzimmer hilft.',
      recovery: 'Dein Puls ist nachts kaum gesunken. Der Körper hat sich weniger erholt – heute lieber locker trainieren.'
    };
    var feedback;
    if (weakest && weakest.score < 70) feedback = TIPS[weakest.key];
    else if (score >= 85) feedback = 'Erholsame Nacht mit viel Tief- und REM-Schlaf. Beste Voraussetzungen für eine Bergtour.';
    else if (score >= 70) feedback = 'Solide Nacht. Regelmäßige Schlafenszeiten können deinen Schlaf weiter verbessern.';
    else feedback = 'Durchwachsene Nacht. Achte heute auf Erholung, genug Trinken und einen frühen Abend.';

    // Pulsverlauf für Diagramme (max. ~150 Punkte, Minuten ab Einschlafen)
    var inner = samples.filter(function (s) { return s.t >= bed - 30 * MIN && s.t <= wake + 30 * MIN; });
    var step = Math.max(1, Math.ceil(inner.length / 150));
    var hrSeries = [];
    for (i = 0; i < inner.length; i += step) hrSeries.push([Math.round((inner[i].t - bed) / MIN), Math.round(inner[i].hr)]);

    return {
      v: 1,
      date: dateKey(wake),
      bed: bed, wake: wake,
      inBed: Math.round(inBedMin),
      asleep: Math.round(asleep),
      efficiency: Math.round(efficiency * 1000) / 1000,
      awakenings: awakenings,
      stages: { deep: Math.round(mins.D), light: Math.round(mins.L), rem: Math.round(mins.R), awake: Math.round(mins.W) },
      epochMin: EPOCH,
      epochs: stage.join(''),
      hr: { avg: avgHr, min: minHr, resting: resting, pre: pre != null ? Math.round(pre) : null, dip: Math.round(dip * 1000) / 10, series: hrSeries },
      score: score, quality: q.key, rating: q.label,
      factors: factors,
      feedback: feedback,
      estimated: true,
      created: Date.now()
    };
  }

  // ---------- Demo-Daten (für Web-App ohne Uhr und für Tests) ----------
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Erzeugt eine plausible Nacht, die am Morgen von wakeDay (Date) endet */
  function demoNight(wakeDay, seed) {
    var r = rng(seed || 1);
    var day = new Date(wakeDay); day.setHours(0, 0, 0, 0);
    var short = r() < 0.25;
    var bed = day.getTime() - (85 - r() * 70 - (short ? 70 : 0)) * MIN; // ca. 22:35–23:45 (kurze Nacht: später)
    var wake = day.getTime() + (375 + r() * 80 - (short ? 40 : 0)) * MIN;  // ca. 6:15–7:35
    var resting = 47 + r() * 9;
    var stress = r() < 0.25 ? 5 + r() * 6 : 0; // gelegentlich schlechte Erholung
    // „wahre" Phasen nach Schlafzyklen
    var truth = [], t = bed, cyc = 0;
    while (t < wake) {
      var len = (82 + r() * 20) * MIN, late = (t - bed) / (wake - bed);
      var seq = late < 0.4
        ? [['L', 0.25], ['D', 0.45], ['L', 0.15], ['R', 0.15]]
        : late < 0.7 ? [['L', 0.4], ['D', 0.2], ['L', 0.1], ['R', 0.3]] : [['L', 0.5], ['D', 0.05], ['R', 0.45]];
      for (var k = 0; k < seq.length && t < wake; k++) {
        var d = len * seq[k][1];
        truth.push({ s: seq[k][0], a: t, b: Math.min(wake, t + d) }); t += d;
      }
      cyc++;
      if (r() < 0.55 && t < wake - 30 * MIN) { var w = (4 + r() * 12) * MIN; truth.push({ s: 'W', a: t, b: t + w }); t += w; }
    }
    var statuses = [{ status: 'AWAKE', start: bed - 180 * MIN, end: bed }];
    truth.forEach(function (x) {
      var st = x.s === 'W' ? 'AWAKE' : 'ASLEEP', last = statuses[statuses.length - 1];
      if (last.status === st) last.end = x.b; else statuses.push({ status: st, start: x.a, end: x.b });
    });
    statuses.push({ status: 'AWAKE', start: wake, end: wake + 120 * MIN });
    var hr = [], level = 64 + r() * 8, tt;
    for (tt = bed - 150 * MIN; tt <= wake + 60 * MIN; tt += 10 * MIN) {
      var target;
      if (tt < bed || tt > wake) target = 64 + r() * 10;
      else {
        var cur = 'L';
        for (var q = 0; q < truth.length; q++) if (tt >= truth[q].a && tt < truth[q].b) { cur = truth[q].s; break; }
        target = resting + stress + { D: -1, L: 4, R: 10, W: 17 }[cur] + (r() - 0.5) * 4;
      }
      level = level * 0.35 + target * 0.65;
      hr.push({ t: tt, hr: Math.round(level) });
    }
    return { statuses: statuses, hr: hr, from: bed - 6 * 60 * MIN, to: wake + 3 * 60 * MIN };
  }

  var api = {
    analyze: analyze, normalize: normalize, quality: quality, demoNight: demoNight,
    dateKey: dateKey, fmtDur: fmtDur, QUALITY: QUALITY, STAGES: STAGES, EPOCH: EPOCH
  };
  root.HFSleep = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : this);
