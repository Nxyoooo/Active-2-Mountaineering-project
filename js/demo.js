// Demo-Aktivitäten: Routen werden aus Wegpunkten erzeugt, Höhen aus Wegpunkten bzw. Geländemodell,
// Zeiten aus einem einfachen Geschwindigkeitsmodell je Sportart.
import { fillElevations } from './elevation.js';
import { haversine } from './geo.js';

const DAY = 86400000;

const ROUTES = [
  {
    name: 'Zugspitze durchs Höllental',
    sport: 'mountaineering',
    daysAgo: 2, startHour: 6.5,
    description: 'Klassiker über Höllentalklamm, Höllentalferner und Klettersteig zum Gipfel.',
    // [lon, lat, ele, Optionen]
    wps: [
      [11.0558, 47.4806, 760],
      [11.0512, 47.4652, 960],
      [11.0446, 47.4512, 1250, { zz: [60, 260] }],
      [11.0373, 47.4412, 1390, { pause: 15 * 60 }],
      [11.0230, 47.4337, 1700, { zz: [90, 300] }],
      [11.0052, 47.4262, 2250, { zz: [70, 220] }],
      [10.9932, 47.4227, 2650, { zz: [40, 120] }],
      [10.9853, 47.4211, 2955],
    ],
  },
  {
    name: 'Stilfser Joch von Prad',
    sport: 'ride',
    daysAgo: 6, startHour: 8,
    description: '48 Kehren bis aufs Joch – hart, aber unvergesslich.',
    wps: [
      [10.5920, 46.6175, 915],
      [10.5648, 46.5975, 1100],
      [10.5452, 46.5784, 1270],
      [10.5235, 46.5590, 1460],
      [10.5098, 46.5508, 1570, { zz: [180, 520], pause: 6 * 60 }],
      [10.4950, 46.5440, 1900, { zz: [200, 480] }],
      [10.4780, 46.5370, 2190, { zz: [160, 400] }],
      [10.4650, 46.5330, 2500, { zz: [120, 320] }],
      [10.4529, 46.5286, 2757],
    ],
  },
  {
    name: 'Morgenrunde am Eibsee',
    sport: 'run',
    daysAgo: 9, startHour: 7.25,
    description: 'Lockere Runde ums Seeufer mit Blick auf die Zugspitze.',
    loop: { center: [10.9725, 47.4575], rx: 1050, ry: 640, wobble: 70, ele: 975 },
  },
];

function densify(wps, step) {
  const out = [];
  for (let s = 0; s < wps.length - 1; s++) {
    const [lon1, lat1, e1] = wps[s];
    const [lon2, lat2, e2, opt] = wps[s + 1];
    const kx = 111320 * Math.cos((lat1 * Math.PI) / 180), ky = 110540;
    const dx = (lon2 - lon1) * kx, dy = (lat2 - lat1) * ky;
    const len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    const [amp, wave] = opt?.zz || [0, 1];
    // Serpentinen verlängern den Weg – grob abschätzen, damit die Schrittweite stimmt
    const factor = amp ? Math.sqrt(1 + (4 * amp / wave) ** 2) : 1;
    const count = Math.max(2, Math.round((len * factor) / step));
    for (let i = 0; i < count; i++) {
      const u = i / count;
      const env = Math.min(1, u * 6, (1 - u) * 6);
      const tri = amp ? (2 / Math.PI) * Math.asin(Math.sin((2 * Math.PI * u * len) / wave)) : 0;
      const off = amp * tri * env;
      out.push({
        lon: lon1 + (dx * u + nx * off) / kx,
        lat: lat1 + (dy * u + ny * off) / ky,
        ele: e1 + (e2 - e1) * u,
        pauseNext: i === 0 ? wps[s][3]?.pause || 0 : 0,
      });
    }
  }
  const last = wps.at(-1);
  out.push({ lon: last[0], lat: last[1], ele: last[2], pauseNext: 0 });
  return out;
}

function loop({ center, rx, ry, wobble, ele }, step) {
  const kx = 111320 * Math.cos((center[1] * Math.PI) / 180), ky = 110540;
  const perim = 2 * Math.PI * Math.sqrt((rx * rx + ry * ry) / 2);
  const n = Math.round(perim / step);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI;
    const w = 1 + (wobble / rx) * (Math.sin(a * 3) * 0.6 + Math.sin(a * 7 + 1) * 0.4);
    pts.push({ lon: center[0] + (Math.cos(a) * rx * w) / kx, lat: center[1] + (Math.sin(a) * ry * w) / ky, ele });
  }
  return pts;
}

function speedFor(sport, g) {
  if (sport === 'ride') {
    const v = g > 0 ? 30 - g * 100 * 2.7 : 32 + Math.min(0.12, -g) * 100 * 2.2;
    return Math.max(7.5, Math.min(58, v)) / 3.6;
  }
  return Math.max(6, 12.2 * (1 - g * 4)) / 3.6; // Laufen
}

// Bergsport: Faustformel des Alpenvereins (horizontal 4 km/h, 300–400 Hm/h bergauf)
function hikeSeconds(d, up) {
  const th = d / (4000 / 3600);
  const tv = up > 0 ? up / ((up / Math.max(d, 1) > 0.5 ? 280 : 380) / 3600) : -up / (550 / 3600);
  return Math.max(th, tv) + Math.min(th, tv) / 2;
}

async function build(route) {
  const step = route.sport === 'ride' ? 18 : 10;
  let pts = route.loop ? loop(route.loop, step) : densify(route.wps, step);
  // Etwas GPS-Rauschen
  pts.forEach((p) => {
    p.lat += (Math.random() - 0.5) * 0.000018;
    p.lon += (Math.random() - 0.5) * 0.000024;
  });
  if (route.loop) {
    // Rundkurs: echte Höhen aus dem Geländemodell, leicht geglättet
    if (await fillElevations(pts).catch(() => false)) {
      const raw = pts.map((p) => p.ele);
      pts.forEach((p, i) => {
        let sum = 0, c = 0;
        for (let k = Math.max(0, i - 12); k <= Math.min(raw.length - 1, i + 12); k++) { sum += raw[k]; c++; }
        p.ele = sum / c;
      });
    }
  } else {
    // Aufstieg: Höhen zwischen den (realen) Wegpunkt-Höhen interpolieren, mit leichter Welligkeit.
    // Die Spur selbst liegt immer auf dem 3D-Gelände der Karte.
    pts.forEach((p, i) => { p.ele += Math.sin(i / 9) * 3 + Math.sin(i / 23) * 5; });
  }
  const start = new Date(Date.now() - route.daysAgo * DAY);
  start.setHours(Math.floor(route.startHour), Math.round((route.startHour % 1) * 60), 0, 0);
  let t = start.getTime();
  let hr = 95;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i > 0) {
      const q = pts[i - 1];
      const d = haversine(q.lat, q.lon, p.lat, p.lon);
      const j = Math.min(pts.length - 1, i + 12), k = Math.max(0, i - 12);
      const dd = haversine(pts[k].lat, pts[k].lon, pts[j].lat, pts[j].lon);
      const g = dd > 1 ? (pts[j].ele - pts[k].ele) / dd : 0;
      const jitter = 0.93 + Math.random() * 0.14;
      t += (route.sport === 'ride' || route.sport === 'run'
        ? d / speedFor(route.sport, g) : hikeSeconds(d, p.ele - q.ele)) * jitter * 1000;
      const effort = route.sport === 'ride' ? 118 + g * 650 : route.sport === 'run' ? 148 + g * 400 : 112 + g * 120;
      hr += (Math.max(85, Math.min(188, effort)) - hr) * 0.08 + (Math.random() - 0.5) * 2;
      if (q.pauseNext) { t += q.pauseNext * 1000; hr = 100; }
    }
    out.push({ lat: p.lat, lon: p.lon, ele: p.ele, time: Math.round(t), hr: Math.round(hr) });
  }
  return { name: route.name, sport: route.sport, description: route.description, points: out };
}

export async function buildDemos() {
  return Promise.all(ROUTES.map(build));
}

// Ausrüstung und Einheiten ohne GPS (Halle, Kraft, Yoga, Schwimmen) für die Demo
export function demoExtras() {
  const ago = (d, h) => { const t = new Date(Date.now() - d * DAY); t.setHours(h, 0, 0, 0); return t.getTime(); };
  const gear = [
    { id: 'demo-shoe', name: 'Trailschuh (Demo)', kind: 'shoe', sports: ['run', 'trailrun'], startKm: 795, limitKm: 800, retired: false, source: 'demo', createdAt: Date.now() },
    { id: 'demo-bike', name: 'Rennrad (Demo)', kind: 'bike', sports: ['ride', 'gravel'], startKm: 3120, limitKm: 0, retired: false, source: 'demo', createdAt: Date.now() },
    { id: 'demo-boots', name: 'Bergschuhe (Demo)', kind: 'pack', sports: ['hike', 'mountaineering', 'viaferrata'], startKm: 210, limitKm: 0, retired: false, source: 'demo', createdAt: Date.now() },
  ];
  const manual = [
    { name: 'Oberkörper & Core', sport: 'strength', startTime: ago(1, 18), duration: 55 * 60, avgHr: 112, maxHr: 151, rpe: 6, description: 'Klimmzüge 5×6, Rudern 4×10, Plank 3×60 s' },
    { name: 'Boulderhalle', sport: 'boulder', startTime: ago(4, 19), duration: 100 * 60, rpe: 7, description: 'Zwei 6b geschafft, am Überhang-Projekt noch dran.' },
    { name: 'Mobility nach der Tour', sport: 'yoga', startTime: ago(3, 20), duration: 35 * 60, rpe: 2 },
    { name: 'Hallenbad 2 km', sport: 'swim', startTime: ago(9, 7), duration: 44 * 60, distance: 2000, avgHr: 134, maxHr: 158, rpe: 5 },
  ];
  return { gear, manual };
}
