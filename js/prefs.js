// Gemeinsame Einstellungen (Karte, Ziele) – lokal im Browser
const KEY = 'hoehenflug-prefs';
const DEFAULTS = { basemap: 'sat', color: 'solid', exag: 1.3, goalKm: 25, goalGain: 1500 };

export const prefs = (() => {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { ...DEFAULTS }; }
})();

export function savePrefs() {
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* privat */ }
}
