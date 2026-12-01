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

export function fmtPace(mps) {
  if (!mps || mps < 0.2) return '–';
  const spk = 1000 / mps;
  if (spk > 60 * 60) return '–';
  return `${Math.floor(spk / 60)}:${String(Math.round(spk % 60)).padStart(2, '0')} /km`.replace(':60', ':59');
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
