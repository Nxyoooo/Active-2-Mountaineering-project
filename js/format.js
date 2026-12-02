// Formatierung (deutsch)
export function fmtDist(m, digits = 2) {
  if (m == null) return '–';
  return m >= 1000 ? `${(m / 1000).toFixed(digits).replace('.', ',')} km` : `${Math.round(m)} m`;
}

export function fmtDuration(sec) {
  if (sec == null || !isFinite(sec)) return '–';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtDurationShort(sec) {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export function fmtPace(mps, unit = 1000) {
  if (!mps || mps < (unit < 1000 ? 0.05 : 0.2)) return '–';
  let spk = Math.round(unit / mps);
  if (spk > 60 * 60) return '–';
  return `${Math.floor(spk / 60)}:${String(spk % 60).padStart(2, '0')} ${unit === 1000 ? '/km' : `/${unit} m`}`;
}

/** Pace oder Geschwindigkeit je nach Sportart */
export function fmtSportSpeed(sport, mps) {
  return sport.pace ? fmtPace(mps, sport.paceUnit || 1000) : fmtSpeed(mps);
}

export function fmtNum(n, digits = 0) {
  if (n == null || !isFinite(n)) return '–';
  return n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtSpeed(mps) {
  if (mps == null) return '–';
  return `${(mps * 3.6).toFixed(1).replace('.', ',')} km/h`;
}

export function fmtEle(m) {
  if (m == null || !isFinite(m)) return '–';
  return `${Math.round(m).toLocaleString('de-DE')} m`;
}

export function fmtDate(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtDateTime(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleString('de-DE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
