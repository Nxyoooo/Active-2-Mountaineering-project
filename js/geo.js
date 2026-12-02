// Geometrie, Statistik und Zeitachsen für Aktivitäten
const R = 6371008.8;
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

/** Distanzen (m) und Höhenmeter (m), für die Bestzeiten gesucht werden */
export const BEST_DIST = [1000, 5000, 10000, 21097, 42195];
export const BEST_VERT = [100, 500, 1000];

export function haversine(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function bearing(lat1, lon1, lat2, lon2) {
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function angleDiff(from, to) {
  return ((to - from + 540) % 360) - 180;
}

// Gleitender Mittelwert (ignoriert null)
function smooth(arr, radius) {
  const out = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(arr.length - 1, i + radius); j++) {
      if (arr[j] != null) { s += arr[j]; n++; }
    }
    out[i] = n ? s / n : null;
  }
  return out;
}

/**
 * Punkte: [{lat, lon, ele, time (ms epoch|null), hr, cad, power}]
 * Liefert berechnete Arrays + Zusammenfassung.
 */
export function analyze(points, sportSpeed = 2.5) {
  const n = points.length;
  const dist = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    dist[i] = dist[i - 1] + haversine(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon);
  }

  // Zeiten: echte Zeiten oder aus Standardtempo synthetisieren
  const hasTime = points.filter((p) => p.time != null).length > n * 0.8;
  const time = new Float64Array(n); // Sekunden seit Start
  if (hasTime) {
    const t0 = points.find((p) => p.time != null).time;
    let last = 0;
    for (let i = 0; i < n; i++) {
      const t = points[i].time != null ? (points[i].time - t0) / 1000 : last;
      time[i] = Math.max(last, t);
      last = time[i];
    }
  } else {
    for (let i = 1; i < n; i++) time[i] = time[i - 1] + (dist[i] - dist[i - 1]) / sportSpeed;
  }

  // Höhen: Lücken füllen, glätten
  let rawEle = points.map((p) => (Number.isFinite(p.ele) ? p.ele : null));
  const hasEle = rawEle.some((e) => e != null);
  if (!hasEle) rawEle = rawEle.map(() => 0);
  const ele = smooth(rawEle, 2).map((e, i, a) => (e == null ? (i ? a[i - 1] : 0) : e));

  // Auf-/Abstieg mit Hysterese (3 m), vermeidet GPS-Rauschen
  let gain = 0, loss = 0, ref = ele[0];
  for (let i = 1; i < n; i++) {
    const d = ele[i] - ref;
    if (d > 3) { gain += d; ref = ele[i]; }
    else if (d < -3) { loss -= d; ref = ele[i]; }
  }

  // Bewegungs-Zeitachse: lange Stopps werden beim Abspielen übersprungen
  const replay = new Float64Array(n);
  let movingTime = 0;
  for (let i = 1; i < n; i++) {
    const dt = time[i] - time[i - 1];
    const dd = Math.hypot(dist[i] - dist[i - 1], (ele[i] - ele[i - 1]) || 0);
    const v = dt > 0 ? dd / dt : 0;
    const stopped = dt > 0 && v < 0.08; // auch langsames Steigen am Klettersteig zählt als Bewegung
    if (!stopped) movingTime += dt;
    replay[i] = replay[i - 1] + (stopped && dt > 10 ? Math.min(dt, 1.5) : dt);
  }

  // Geschwindigkeit pro Punkt (über ±~15 s Fenster), Steigung über ±~40 m
  const speed = new Float64Array(n);
  const grade = new Float64Array(n);
  let a = 0, b = 0, ga = 0, gb = 0;
  for (let i = 0; i < n; i++) {
    while (a < i && time[i] - time[a + 1] >= 15) a++;
    while (b < n - 1 && time[b] - time[i] < 15) b++;
    const dt = time[b] - time[a];
    speed[i] = dt > 0 ? (dist[b] - dist[a]) / dt : 0;
    while (ga < i && dist[i] - dist[ga + 1] >= 40) ga++;
    while (gb < n - 1 && dist[gb] - dist[i] < 40) gb++;
    const dd = dist[gb] - dist[ga];
    grade[i] = dd > 5 ? (ele[gb] - ele[ga]) / dd : 0;
  }

  const total = dist[n - 1] || 0;
  const duration = time[n - 1] || 0;
  let maxEle = -Infinity, minEle = Infinity, maxSpeed = 0;
  for (let i = 0; i < n; i++) {
    if (ele[i] > maxEle) maxEle = ele[i];
    if (ele[i] < minEle) minEle = ele[i];
    if (speed[i] > maxSpeed) maxSpeed = speed[i];
  }
  // Zeit im Anstieg (für Aufstiegsrate, „VAM“) und im Abstieg
  let climbTime = 0, descTime = 0;
  for (let i = 1; i < n; i++) {
    const dt = time[i] - time[i - 1];
    if (dt <= 0 || dt > 120) continue;
    const de = ele[i] - ele[i - 1];
    const dd = dist[i] - dist[i - 1];
    const g = dd > 0.5 ? de / dd : (de > 0 ? 1 : de < 0 ? -1 : 0);
    if (g > 0.04 || (grade[i] > 0.06 && de >= 0)) climbTime += dt;
    else if (g < -0.04 || (grade[i] < -0.06 && de <= 0)) descTime += dt;
  }

  // Bestzeiten: schnellste Zeit für feste Distanzen und für feste Höhenmeter am Stück
  const best = {};
  if (hasTime) {
    for (const d of BEST_DIST) {
      if (total < d) break;
      let lo = 0, bestT = Infinity;
      for (let j = 1; j < n; j++) {
        if (dist[j] < d) continue;
        while (lo < j - 1 && dist[j] - dist[lo + 1] >= d) lo++;
        const t = (time[j] - time[lo]) * d / Math.max(d, dist[j] - dist[lo]);
        if (t < bestT) bestT = t;
      }
      if (isFinite(bestT) && bestT > 0) best[`d${d}`] = Math.round(bestT);
    }
    if (hasEle) {
      const cg = new Float64Array(n); // kumulierter Aufstieg (geglättete Höhe)
      for (let i = 1; i < n; i++) cg[i] = cg[i - 1] + Math.max(0, ele[i] - ele[i - 1]);
      for (const v of BEST_VERT) {
        if (cg[n - 1] < v) break;
        let lo = 0, bestT = Infinity;
        for (let j = 1; j < n; j++) {
          if (cg[j] < v) continue;
          while (lo < j - 1 && cg[j] - cg[lo + 1] >= v) lo++;
          const t = time[j] - time[lo];
          if (t > 0 && t < bestT) bestT = t;
        }
        if (isFinite(bestT)) best[`v${v}`] = Math.round(bestT);
      }
    }
  }

  // Puls-Histogramm in 5-bpm-Schritten (Sekunden je Klasse) – daraus lassen sich Zonen und
  // Trainingsbelastung jederzeit mit den aktuellen Profilwerten neu berechnen
  let hrHist = null;
  if (hasTime) {
    for (let i = 1; i < n; i++) {
      const h = points[i].hr;
      if (!(h > 30 && h < 250)) continue;
      const dt = Math.min(30, time[i] - time[i - 1]);
      if (dt <= 0) continue;
      hrHist ||= {};
      const bin = Math.floor(h / 5) * 5;
      hrHist[bin] = (hrHist[bin] || 0) + dt;
    }
    if (hrHist) for (const k in hrHist) hrHist[k] = Math.round(hrHist[k]);
  }

  const hrs = points.map((p) => p.hr).filter((h) => h > 0);
  const avgHr = hrs.length ? Math.round(hrs.reduce((s, h) => s + h, 0) / hrs.length) : null;
  const maxHr = hrs.length ? Math.max(...hrs) : null;

  // Kilometer-Splits
  const splits = [];
  let km = 1, lastIdx = 0;
  for (let i = 1; i < n; i++) {
    if (dist[i] >= km * 1000 || i === n - 1) {
      const d = dist[i] - dist[lastIdx];
      if (d > 50) {
        splits.push({
          km: i === n - 1 && dist[i] < km * 1000 ? total / 1000 : km,
          distance: d,
          time: time[i] - time[lastIdx],
          eleDiff: ele[i] - ele[lastIdx],
        });
      }
      lastIdx = i; km++;
    }
  }

  return {
    hasTime, hasEle,
    dist, time, ele, replay, speed, grade,
    summary: {
      distance: total,
      duration,
      movingTime: hasTime ? movingTime : duration,
      elevationGain: gain,
      elevationLoss: loss,
      maxEle: hasEle ? maxEle : null,
      minEle: hasEle ? minEle : null,
      avgSpeed: movingTime > 0 ? total / movingTime : (duration ? total / duration : 0),
      maxSpeed,
      avgHr, maxHr,
      climbTime: Math.round(climbTime),
      descTime: Math.round(descTime),
      vam: climbTime > 300 && gain > 50 ? Math.round(gain / climbTime * 3600) : null,
      best,
      hrHist,
      pointCount: n,
    },
    splits,
  };
}

export function bounds(points) {
  let w = 180, s = 90, e = -180, nn = -90;
  for (const p of points) {
    if (p.lon < w) w = p.lon;
    if (p.lon > e) e = p.lon;
    if (p.lat < s) s = p.lat;
    if (p.lat > nn) nn = p.lat;
  }
  return [[w, s], [e, nn]];
}

// Douglas-Peucker light: Punkte auf max. N reduzieren (für Vorschau/Anzeige)
export function downsampleIdx(n, max) {
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  const step = (n - 1) / (max - 1);
  const out = [];
  for (let i = 0; i < max; i++) out.push(Math.round(i * step));
  return out;
}

// Binärsuche: Index i mit arr[i] <= v < arr[i+1]
export function searchIdx(arr, v) {
  let lo = 0, hi = arr.length - 1;
  if (v <= arr[0]) return 0;
  if (v >= arr[hi]) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= v) lo = mid; else hi = mid;
  }
  return lo;
}
