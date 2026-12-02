// Trainingswissenschaft light: Pulszonen, Trainingsbelastung (TRIMP), Kalorien, Fitness/Ermüdung/Form
// Alle Werte sind Schätzungen aus Profilangaben (Einstellungen → Profil) und keine medizinische Messung.
import { prefs } from './prefs.js';
import { sportOf } from './sports.js';

export const ZONES = [
  { label: 'Z1 Regeneration', short: 'Z1', from: 0.5, color: '#8fa3b8' },
  { label: 'Z2 Grundlage',    short: 'Z2', from: 0.6, color: '#2f9e5f' },
  { label: 'Z3 Tempo',        short: 'Z3', from: 0.7, color: '#e3a018' },
  { label: 'Z4 Schwelle',     short: 'Z4', from: 0.8, color: '#f26b3a' },
  { label: 'Z5 Maximal',      short: 'Z5', from: 0.9, color: '#d93a3a' },
];

export function profile() {
  return { weight: prefs.weight || 70, hrMax: prefs.hrMax || 190, hrRest: prefs.hrRest || 55 };
}

/** Pulsgrenzen in bpm (Untergrenze je Zone) */
export function zoneBounds(p = profile()) {
  return ZONES.map((z) => Math.round(p.hrMax * z.from));
}

/** Sekunden je Zone aus dem Puls-Histogramm */
export function zoneTimes(hrHist, p = profile()) {
  const out = [0, 0, 0, 0, 0];
  if (!hrHist) return null;
  for (const [bin, sec] of Object.entries(hrHist)) {
    const rel = (Number(bin) + 2.5) / p.hrMax;
    let z = 0;
    for (let i = ZONES.length - 1; i >= 0; i--) if (rel >= ZONES[i].from) { z = i; break; }
    out[z] += sec;
  }
  return out;
}

// Banister-TRIMP: Minuten × Herzfrequenzreserve × 0,64 × e^(1,92 × HRR)
function trimpAt(hr, sec, p) {
  const hrr = Math.max(0, Math.min(1, (hr - p.hrRest) / (p.hrMax - p.hrRest)));
  return (sec / 60) * hrr * 0.64 * Math.exp(1.92 * hrr);
}

/** Anstrengung 1–10 aus dem MET-Wert der Sportart (wenn nichts angegeben ist) */
export function defaultRpe(sportKey) {
  return Math.max(2, Math.min(8, Math.round(sportOf(sportKey).met * 0.6)));
}

/**
 * Trainingsbelastung einer Aktivität (TRIMP-ähnliche Punkte).
 * Reihenfolge: Puls-Histogramm → Ø-Puls → Anstrengung (RPE) × Minuten → Schätzung aus der Sportart.
 * Liefert { value, source: 'hr' | 'avghr' | 'rpe' | 'estimate' }
 */
export function loadOf(act, p = profile()) {
  const st = act.stats || {};
  const minutes = (st.movingTime || st.duration || 0) / 60;
  if (st.hrHist) {
    let v = 0;
    for (const [bin, sec] of Object.entries(st.hrHist)) v += trimpAt(Number(bin) + 2.5, sec, p);
    return { value: Math.round(v), source: 'hr' };
  }
  if (st.avgHr) return { value: Math.round(trimpAt(st.avgHr, minutes * 60, p)), source: 'avghr' };
  if (act.rpe) return { value: Math.round(minutes * act.rpe * 0.25), source: 'rpe' };
  return { value: Math.round(minutes * defaultRpe(act.sport) * 0.25), source: 'estimate' };
}

/** Kalorien grob über MET × Gewicht × Stunden (bei Puls etwas genauer gewichtet) */
export function kcalOf(act, p = profile()) {
  const st = act.stats || {};
  const h = (st.movingTime || st.duration || 0) / 3600;
  let met = sportOf(act.sport).met;
  // Steile Bergtouren sind anstrengender als die Durchschnitts-MET der Sportart
  if (st.distance > 0 && st.elevationGain > 0) met += Math.min(2, (st.elevationGain / (st.distance / 1000)) / 150);
  if (st.avgHr && p.hrMax) {
    const hrr = (st.avgHr - p.hrRest) / (p.hrMax - p.hrRest);
    if (hrr > 0) met = met * 0.5 + met * Math.min(1.6, hrr / 0.6) * 0.5;
  }
  return Math.round(met * p.weight * h);
}

export const LOAD_LABEL = { hr: 'aus Puls', avghr: 'aus Ø-Puls', rpe: 'aus Anstrengung', estimate: 'geschätzt' };

/** Einordnung der Belastung einer einzelnen Einheit */
export function loadRating(v) {
  if (v < 40) return 'Locker';
  if (v < 90) return 'Moderat';
  if (v < 160) return 'Hoch';
  if (v < 250) return 'Sehr hoch';
  return 'Extrem';
}

const DAY = 86400000;
export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }

/**
 * Fitness (CTL, 42 Tage), Ermüdung (ATL, 7 Tage) und Form (CTL − ATL) als Tagesreihe.
 * Die Reihe startet 42 Tage vor dem angezeigten Zeitraum, damit die Kurven eingeschwungen sind.
 */
export function fitnessSeries(acts, days = 120, p = profile()) {
  const today = startOfDay(Date.now());
  const warm = 84;
  const start = today - (days + warm) * DAY;
  const daily = new Map();
  for (const a of acts) {
    if (a.startTime < start) continue;
    const k = dayKey(a.startTime);
    daily.set(k, (daily.get(k) || 0) + loadOf(a, p).value);
  }
  let ctl = 0, atl = 0;
  const kc = 1 - Math.exp(-1 / 42), ka = 1 - Math.exp(-1 / 7);
  const out = [];
  for (let t = start; t <= today; t += DAY) {
    const d = new Date(t); d.setHours(12); // Sommerzeit-sicher
    const load = daily.get(dayKey(d.getTime())) || 0;
    ctl += (load - ctl) * kc;
    atl += (load - atl) * ka;
    if (t >= today - days * DAY) out.push({ t, load, ctl, atl, tsb: ctl - atl });
  }
  return out;
}

export function formLabel(tsb, ctl) {
  if (ctl < 5) return { label: 'Zu wenig Daten', tone: 'muted' };
  if (tsb > 15) return { label: 'Erholt – bereit für eine große Tour', tone: 'good' };
  if (tsb > 0) return { label: 'Frisch', tone: 'good' };
  if (tsb > -15) return { label: 'Ausgewogen', tone: 'ok' };
  if (tsb > -30) return { label: 'Produktiv belastet', tone: 'warn' };
  return { label: 'Überlastet – Ruhetag einplanen', tone: 'bad' };
}
