// 3D-Karte (MapLibre + Terrain) und Wiedergabe von Aktivitäten
import { DEM_URL } from './elevation.js';
import { bearing, angleDiff, searchIdx, downsampleIdx, bounds } from './geo.js';
import { sportOf } from './sports.js';
import { icon } from './icons.js';

// MapLibre (ca. 1 MB) wird erst geladen, wenn eine Karte gebraucht wird – die Übersicht startet so schneller.
let libPromise = null;
export function loadMapLib() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (!libPromise) {
    // Stylesheet vor unserem eigenen einfügen, damit die Theme-Anpassungen in style.css gewinnen
    const css = new Promise((resolve) => {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = 'vendor/maplibre/maplibre-gl.css';
      l.onload = l.onerror = resolve;
      document.head.insertBefore(l, document.querySelector('link[href="css/style.css"]'));
    });
    const js = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/maplibre/maplibre-gl.js';
      s.async = true;
      s.onload = () => resolve(window.maplibregl);
      s.onerror = () => reject(new Error('Kartenbibliothek konnte nicht geladen werden.'));
      document.head.append(s);
    });
    libPromise = Promise.all([js, css]).then(([lib]) => lib).catch((e) => { libPromise = null; throw e; });
  }
  return libPromise;
}

/** Vorladen, sobald der Nutzer auf eine Aktivität oder „Aufzeichnen“ zeigt bzw. tippt –
 *  so öffnet die Karte trotzdem schnell, ohne dass jeder App-Start 1 MB JavaScript verarbeitet */
export function preloadMapLib() {
  const warm = (e) => {
    if (!e.target.closest?.('a[href^="#/activity"], a[href="#/record"]')) return;
    document.removeEventListener('pointerover', warm);
    document.removeEventListener('touchstart', warm);
    loadMapLib().catch(() => {});
  };
  document.addEventListener('pointerover', warm, { passive: true });
  document.addEventListener('touchstart', warm, { passive: true });
}

export const BASEMAPS = {
  sat: 'Satellit',
  hybrid: 'Satellit + Orte',
  topo: 'Topografisch',
};

function buildStyle() {
  return {
    version: 8,
    sources: {
      sat: {
        type: 'raster', tileSize: 256, maxzoom: 19,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        attribution: 'Bilder © Esri, Maxar, Earthstar Geographics',
      },
      labels: {
        type: 'raster', tileSize: 256, maxzoom: 19,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],
      },
      topo: {
        type: 'raster', tileSize: 256, maxzoom: 17,
        tiles: ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
        attribution: '© OpenStreetMap-Mitwirkende, SRTM | © OpenTopoMap (CC-BY-SA)',
      },
      dem: { type: 'raster-dem', tiles: [DEM_URL], encoding: 'terrarium', tileSize: 256, maxzoom: 15, attribution: 'Gelände: Mapzen / AWS Terrain Tiles' },
      hs: { type: 'raster-dem', tiles: [DEM_URL], encoding: 'terrarium', tileSize: 256, maxzoom: 15 },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#0b1220' } },
      { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: 'none' } },
      { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-saturation': 0.1, 'raster-contrast': 0.05 } },
      { id: 'hillshade', type: 'hillshade', source: 'hs', layout: { visibility: 'none' }, paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#2a2a3a' } },
      { id: 'labels', type: 'raster', source: 'labels', layout: { visibility: 'none' } },
    ],
    terrain: { source: 'dem', exaggeration: 1.3 },
    sky: {
      'sky-color': '#6fa8e6',
      'horizon-color': '#dcebff',
      'fog-color': '#c9dbef',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.85,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 10, 1, 12, 0],
    },
  };
}

export async function createMap(container, { center = [10.98, 47.42], zoom = 11, pitch = 55, bearing: b = -20 } = {}) {
  const maplibregl = await loadMapLib();
  const dpr = window.devicePixelRatio || 1;
  const map = new maplibregl.Map({
    container,
    style: buildStyle(),
    center, zoom, pitch, bearing: b,
    maxPitch: 85,
    attributionControl: { compact: true },
    // Handys mit 3×-Display rendern sonst 9× so viele Pixel wie nötig – 2× sieht gleich scharf aus
    pixelRatio: Math.min(dpr, 2),
    renderWorldCopies: false,
    canvasContextAttributes: { antialias: dpr < 1.5 },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
  return map;
}

export function setBasemap(map, key) {
  const vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  vis('sat', key !== 'topo');
  vis('labels', key === 'hybrid');
  vis('topo', key === 'topo');
  vis('hillshade', key === 'topo');
}

export function setExaggeration(map, ex) {
  map.setTerrain({ source: 'dem', exaggeration: ex });
}

// ---------- Farbskalen für die Spur ----------
export const COLOR_MODES = {
  solid: 'Einfarbig',
  speed: 'Tempo',
  grade: 'Steigung',
  ele: 'Höhe',
  hr: 'Herzfrequenz',
};

const RAMP = ['#2b6cff', '#21c8e8', '#38e07b', '#f5e23a', '#ff9a2e', '#ff3b3b'];

function rampColor(t) {
  t = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(t));
  const f = t - i;
  const a = hex(RAMP[i]), b = hex(RAMP[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(',')})`;
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

function percentile(arr, p) {
  const s = [...arr].filter(Number.isFinite).sort((x, y) => x - y);
  return s.length ? s[Math.floor((s.length - 1) * p)] : 0;
}

export function colorValues(mode, act, an) {
  if (mode === 'speed') return Array.from(an.speed);
  if (mode === 'grade') return Array.from(an.grade);
  if (mode === 'ele') return an.ele;
  if (mode === 'hr') return act.points.map((p) => p.hr || null);
  return null;
}

/** liefert {expr, legend:{min,max,label}} */
export function gradientFor(mode, act, an, idx) {
  const vals = colorValues(mode, act, an);
  if (!vals) return null;
  let lo, hi;
  if (mode === 'grade') { lo = -0.15; hi = 0.15; }
  else if (mode === 'hr') {
    if (!vals.some((v) => v > 0)) return null;
    lo = percentile(vals.filter((v) => v > 0), 0.05); hi = percentile(vals.filter((v) => v > 0), 0.98);
  } else { lo = percentile(vals, 0.04); hi = percentile(vals, 0.97); }
  if (hi - lo < 1e-6) hi = lo + 1;
  const total = an.dist[an.dist.length - 1] || 1;
  const stops = [];
  let lastF = -1;
  const step = Math.max(1, Math.floor(idx.length / 250));
  for (let k = 0; k < idx.length; k += step) {
    const i = idx[k];
    const f = an.dist[i] / total;
    if (f <= lastF + 1e-6) continue;
    // lokal mitteln, damit die Spur nicht flackert
    let s = 0, c = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(vals.length - 1, i + 3); j++) if (vals[j] != null) { s += vals[j]; c++; }
    const v = c ? s / c : lo;
    stops.push(f, rampColor((v - lo) / (hi - lo)));
    lastF = f;
  }
  if (stops.length < 4) return null;
  return { expr: ['interpolate', ['linear'], ['line-progress'], ...stops], lo, hi };
}

// ---------- Spur & Wiedergabe ----------
export class Player {
  constructor(map, act, an, { onUpdate, onEnd, onCamMode } = {}) {
    this.map = map; this.act = act; this.an = an;
    this.onUpdate = onUpdate; this.onEnd = onEnd; this.onCamMode = onCamMode;
    this.sport = sportOf(act.sport);
    this.isBike = act.sport === 'ride' || act.sport === 'mtb';
    this.t = 0;
    this.total = an.replay[an.replay.length - 1] || 1;
    this.playing = false;
    this.rate = Player.autoRate(this.total);
    this.camMode = 'follow';
    this.camBearing = map.getBearing();
    this.blend = null;
    this.lastFrame = 0;
    this.lastRest = 0; this.restIdx = -1;
    this.idx = downsampleIdx(act.points.length, 4000);
    this.coordsAll = this.idx.map((i) => [act.points[i].lon, act.points[i].lat]);
    this._raf = 0;
    this._addLayers();
    this.refresh();
    map.on('dragstart', this._onDrag = (e) => {
      if (e.originalEvent && this.camMode !== 'free' && this.camMode !== 'overview') this.setCamMode('free');
    });
  }

  static RATES = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500];
  static autoRate(total) {
    const want = total / 70; // etwa 70 Sekunden Wiedergabe
    return Player.RATES.reduce((best, r) => (Math.abs(Math.log(r / want)) < Math.abs(Math.log(best / want)) ? r : best), 1);
  }

  // Koordinaten ab Punktindex `from` (Binärsuche statt Schleife über alle Punkte)
  _coords(from = 0) {
    let lo = 0, hi = this.idx.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.idx[m] < from) lo = m + 1; else hi = m; }
    return this.coordsAll.slice(lo);
  }

  // Animations-Schleife nur anstoßen, wenn sich etwas ändert (spart CPU und Akku)
  _kick() {
    if (!this._raf && !this.destroyed) this._raf = requestAnimationFrame((ts) => { this._raf = 0; this._frame(ts); });
  }
  refresh() { this.dirty = true; this._kick(); }

  _addLayers() {
    const map = this.map, pts = this.act.points;
    // maxzoom 14: Linien werden nur bis Zoom 14 zerlegt und darüber hochskaliert (Genauigkeit < 1 m),
    // das spart beim ständigen Aktualisieren der Restspur viel Arbeit im Hintergrund-Thread
    map.addSource('track', { type: 'geojson', lineMetrics: true, maxzoom: 14, data: { type: 'Feature', geometry: { type: 'LineString', coordinates: this._coords() } } });
    map.addSource('rest', { type: 'geojson', maxzoom: 14, data: { type: 'Feature', geometry: { type: 'LineString', coordinates: this._coords() } } });
    map.addSource('pos', { type: 'geojson', data: { type: 'Point', coordinates: [pts[0].lon, pts[0].lat] } });
    map.addLayer({ id: 'track-shadow', type: 'line', source: 'track', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#000', 'line-opacity': 0.45, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4, 16, 11], 'line-blur': 2 } });
    map.addLayer({ id: 'track-line', type: 'line', source: 'track', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': this.sport.color, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.5, 16, 6.5] } });
    map.addLayer({ id: 'track-rest', type: 'line', source: 'rest', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#ffffff', 'line-opacity': 0.55, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.5, 16, 6.5] } });
    // Positionspunkt als Kartenebene – nur für die Videoaufnahme (HTML-Marker landen nicht im Video)
    map.addLayer({ id: 'pos-glow', type: 'circle', source: 'pos', layout: { visibility: 'none' },
      paint: { 'circle-radius': 14, 'circle-color': this.sport.color, 'circle-opacity': 0.35, 'circle-blur': 0.6, 'circle-pitch-alignment': 'map' } });
    map.addLayer({ id: 'pos-dot', type: 'circle', source: 'pos', layout: { visibility: 'none' },
      paint: { 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-color': this.sport.color, 'circle-stroke-width': 3, 'circle-pitch-alignment': 'viewport' } });

    const mk = (cls, html) => { const el = document.createElement('div'); el.className = cls; el.innerHTML = html; return el; };
    const first = pts[0], last = pts[pts.length - 1];
    const maplibregl = window.maplibregl;
    this.markers = [
      new maplibregl.Marker({ element: mk('pin pin-start', icon('player-play', 13)), anchor: 'center' }).setLngLat([first.lon, first.lat]).addTo(map),
      new maplibregl.Marker({ element: mk('pin pin-finish', icon('flag', 13)), anchor: 'center' }).setLngLat([last.lon, last.lat]).addTo(map),
    ];
    this.athleteEl = mk('athlete', `<span class="athlete-pulse" style="--c:${this.sport.color}"></span><span class="athlete-icon" style="--c:${this.sport.color}">${icon(this.sport.ic, 17)}</span>`);
    this.athlete = new maplibregl.Marker({ element: this.athleteEl, anchor: 'center' }).setLngLat([first.lon, first.lat]).addTo(map);
  }

  setVideoMode(on) {
    this.videoMode = on;
    for (const id of ['pos-glow', 'pos-dot']) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    this.athleteEl.style.visibility = on ? 'hidden' : '';
    this.refresh();
  }

  setColorMode(mode) {
    const g = gradientFor(mode, this.act, this.an, this.idx);
    const map = this.map;
    if (g) {
      map.setPaintProperty('track-line', 'line-gradient', g.expr);
    } else {
      map.setPaintProperty('track-line', 'line-gradient', undefined);
      map.setPaintProperty('track-line', 'line-color', this.sport.color);
    }
    return g;
  }

  fit(animate = true) {
    const b = bounds(this.act.points);
    this.map.fitBounds(b, { padding: { top: 70, bottom: 120, left: 50, right: 70 }, pitch: 55, bearing: this.map.getBearing(), duration: animate ? 1800 : 0, maxZoom: 15.5 });
  }

  // Zustand zur Wiedergabezeit t (Sekunden auf der Wiedergabe-Zeitachse)
  stateAt(t) {
    const an = this.an, pts = this.act.points;
    const i = searchIdx(an.replay, t);
    const j = Math.min(i + 1, pts.length - 1);
    const span = an.replay[j] - an.replay[i];
    const f = span > 0 ? Math.max(0, Math.min(1, (t - an.replay[i]) / span)) : 0;
    const L = (a, b) => a + (b - a) * f;
    const hr = pts[i].hr && pts[j].hr ? L(pts[i].hr, pts[j].hr) : pts[i].hr || null;
    return {
      i, f,
      lat: L(pts[i].lat, pts[j].lat), lon: L(pts[i].lon, pts[j].lon),
      ele: L(an.ele[i], an.ele[j]),
      dist: L(an.dist[i], an.dist[j]),
      time: L(an.time[i], an.time[j]),
      speed: L(an.speed[i], an.speed[j]),
      grade: L(an.grade[i], an.grade[j]),
      hr,
      progress: t / this.total,
    };
  }

  // Position bei Distanz d (für Kamerablickrichtung)
  posAtDist(d) {
    const an = this.an, pts = this.act.points;
    d = Math.max(0, Math.min(an.dist[an.dist.length - 1], d));
    const i = searchIdx(an.dist, d);
    const j = Math.min(i + 1, pts.length - 1);
    const span = an.dist[j] - an.dist[i];
    const f = span > 0 ? (d - an.dist[i]) / span : 0;
    return [pts[i].lon + (pts[j].lon - pts[i].lon) * f, pts[i].lat + (pts[j].lat - pts[i].lat) * f];
  }

  timeAtDist(d) {
    const an = this.an;
    const i = searchIdx(an.dist, d);
    const j = Math.min(i + 1, an.dist.length - 1);
    const span = an.dist[j] - an.dist[i];
    const f = span > 0 ? (d - an.dist[i]) / span : 0;
    return an.replay[i] + (an.replay[j] - an.replay[i]) * f;
  }

  play() {
    if (this.t >= this.total) this.seek(0);
    this.playing = true;
    if (this.camMode === 'follow' || this.camMode === 'orbit') this._startBlend();
    this.refresh();
  }
  pause() { this.playing = false; }
  toggle() { this.playing ? this.pause() : this.play(); return this.playing; }
  seek(t) { this.t = Math.max(0, Math.min(this.total, t)); this.forceRest = true; this.refresh(); }
  setRate(r) { this.rate = r; }

  setCamMode(mode) {
    this.camMode = mode;
    if (mode === 'overview') this.fit(true);
    if (mode === 'follow' || mode === 'orbit') this._startBlend();
    this.onCamMode?.(mode);
    this.refresh();
  }

  _startBlend() {
    const m = this.map;
    const ride = this.isBike;
    this.blend = {
      start: performance.now(), dur: 1600,
      center: m.getCenter().toArray(), zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing(),
      tZoom: this.camMode === 'orbit' ? 14.6 : ride ? 14.9 : 15.6,
      tPitch: this.camMode === 'orbit' ? 58 : 64,
    };
    this.camBearing = m.getBearing();
  }

  _frame(ts) {
    if (this.destroyed) return;
    // Während der Wiedergabe reichen 30 Bilder pro Sekunde – das halbiert die Render-Last der
    // 3D-Karte (und damit Akkuverbrauch). Kamerafahrten (blend) und Spulen laufen weiter flüssig.
    if (this.playing && !this.dirty && !this.blend && this.lastFrame && ts - this.lastFrame < 25) { this._kick(); return; }
    const dt = this.lastFrame ? Math.min(0.1, (ts - this.lastFrame) / 1000) : 0;
    this.lastFrame = ts;
    if (!this.playing && !this.dirty && !this.blend) { this.lastFrame = 0; return; }
    this.dirty = false;

    if (this.playing) {
      this.t += dt * this.rate;
      if (this.t >= this.total) { this.t = this.total; this.playing = false; this.onEnd?.(); }
    }
    const s = this.stateAt(this.t);
    this.athlete.setLngLat([s.lon, s.lat]);
    if (this.videoMode) this.map.getSource('pos')?.setData({ type: 'Point', coordinates: [s.lon, s.lat] });

    // „noch nicht gelaufene“ Strecke aktualisieren (gedrosselt auf 5× pro Sekunde)
    if (this.forceRest || (s.i !== this.restIdx && ts - this.lastRest > 200)) {
      this.forceRest = false;
      this.lastRest = ts; this.restIdx = s.i;
      const coords = [[s.lon, s.lat], ...this._coords(s.i + 1)];
      if (coords.length < 2) coords.push([s.lon, s.lat]);
      this.map.getSource('rest')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords } });
    }

    this._camera(s, dt);
    this.onUpdate?.(s);
    if (this.playing || this.blend) this._kick(); else this.lastFrame = 0;
  }

  _camera(s, dt) {
    const m = this.map;
    if (this.camMode !== 'follow' && this.camMode !== 'orbit') { this.blend = null; return; }
    let target;
    if (this.camMode === 'follow') {
      const look = this.isBike ? 260 : 120;
      const a = this.posAtDist(s.dist - look * 0.4), b = this.posAtDist(s.dist + look);
      target = (a[0] === b[0] && a[1] === b[1]) ? this.camBearing : bearing(a[1], a[0], b[1], b[0]);
      const k = 1 - Math.exp(-dt * 1.6);
      this.camBearing += angleDiff(this.camBearing, target) * k;
    } else {
      this.camBearing += dt * 14;
    }
    const center = [s.lon, s.lat];
    if (this.blend) {
      const B = this.blend;
      let k = Math.min(1, (performance.now() - B.start) / B.dur);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      m.jumpTo({
        center: [B.center[0] + (center[0] - B.center[0]) * e, B.center[1] + (center[1] - B.center[1]) * e],
        zoom: B.zoom + (B.tZoom - B.zoom) * e,
        pitch: B.pitch + (B.tPitch - B.pitch) * e,
        bearing: B.bearing + angleDiff(B.bearing, this.camBearing) * e,
      });
      if (k >= 1) this.blend = null;
    } else {
      m.jumpTo({ center, bearing: this.camBearing });
    }
  }

  destroy() {
    this.destroyed = true;
    if (this._raf) cancelAnimationFrame(this._raf);
    this.map.off('dragstart', this._onDrag);
    this.markers?.forEach((mk) => mk.remove());
    this.athlete?.remove();
  }
}
