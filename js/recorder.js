// GPS-Aufzeichnung im Browser (Geolocation API). Eine Instanz lebt für die ganze App,
// damit die Aufzeichnung beim Wechsel der Ansicht weiterläuft. Der Zwischenstand wird in localStorage
// gesichert, damit ein Neuladen der Seite die Aufzeichnung nicht verliert.
import { haversine } from './geo.js';

const KEY = 'hoehenflug-recording';

export class Recorder {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;
    this.state = load() || { status: 'idle', points: [], distance: 0, elapsed: 0, segStart: null, sport: 'run' };
    this.watchId = null;
    this.wakeLock = null;
    this.last = null;
    if (this.state.status === 'recording') this._watch(); // nach Neuladen weitermachen
    this.timer = setInterval(() => this._emit(), 1000);
    this._vis = () => { if (document.visibilityState === 'visible' && this.state.status === 'recording') this._lock(); };
    document.addEventListener('visibilitychange', this._vis);
  }

  get elapsed() {
    const s = this.state;
    return s.elapsed + (s.status === 'recording' && s.segStart ? (Date.now() - s.segStart) / 1000 : 0);
  }

  start(sport) {
    if (!('geolocation' in navigator)) throw new Error('Dein Browser unterstützt kein GPS (Geolocation).');
    this.state = { status: 'recording', points: [], distance: 0, gain: 0, eleRef: null, elapsed: 0, segStart: Date.now(), sport };
    this._watch(); this._save(); this._emit();
  }

  pause() {
    const s = this.state;
    if (s.status !== 'recording') return;
    s.elapsed = this.elapsed; s.segStart = null; s.status = 'paused';
    this._unwatch(); this._save(); this._emit();
  }

  resume() {
    const s = this.state;
    if (s.status !== 'paused') return;
    s.status = 'recording'; s.segStart = Date.now(); this.last = null;
    this._watch(); this._save(); this._emit();
  }

  finish() {
    this.pause();
    const result = { ...this.state, elapsed: this.elapsed };
    this.discard();
    return result;
  }

  discard() {
    this._unwatch();
    this.state = { status: 'idle', points: [], distance: 0, elapsed: 0, segStart: null, sport: this.state.sport };
    localStorage.removeItem(KEY);
    this._emit();
  }

  _watch() {
    this._lock();
    this.watchId = navigator.geolocation.watchPosition((pos) => this._onPos(pos), (err) => {
      this.error = err.code === 1 ? 'Standortzugriff verweigert – bitte in den Browser-Einstellungen erlauben.' : 'GPS-Signal nicht verfügbar…';
      this._emit();
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  }

  _unwatch() {
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
    this.wakeLock?.release?.().catch(() => {});
    this.wakeLock = null;
  }

  async _lock() {
    try { this.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
  }

  _onPos(pos) {
    const c = pos.coords;
    this.error = null;
    this.current = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, ele: c.altitude, speed: c.speed };
    if (this.state.status !== 'recording') return this._emit();
    if (c.accuracy > 40) return this._emit(); // zu ungenau
    const p = { lat: c.latitude, lon: c.longitude, ele: c.altitude ?? null, time: pos.timestamp || Date.now() };
    const pts = this.state.points;
    const prev = pts[pts.length - 1];
    if (prev) {
      const d = haversine(prev.lat, prev.lon, p.lat, p.lon);
      const dt = (p.time - prev.time) / 1000;
      if (d < Math.max(3, c.accuracy * 0.4) && dt < 15) return this._emit();
      if (dt > 0 && d / dt > 70) return this._emit(); // Ausreißer (> 250 km/h)
      if (this.last) this.state.distance += d; // nach Pause nicht über die Lücke zählen
    }
    pts.push(p);
    this.last = p;
    // Aufstieg live mitzählen (5 m Hysterese gegen GPS-Höhenrauschen; genau wird es nach dem Speichern)
    if (p.ele != null && !(c.altitudeAccuracy > 30)) {
      const s = this.state;
      if (s.eleRef == null) s.eleRef = p.ele;
      else if (p.ele - s.eleRef > 5) { s.gain = (s.gain || 0) + p.ele - s.eleRef; s.eleRef = p.ele; }
      else if (p.ele - s.eleRef < -5) s.eleRef = p.ele;
    }
    this._save(); this._emit();
  }

  _save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.state)); } catch { /* voll */ }
  }

  _emit() { this.onUpdate?.(this); }

}

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}
