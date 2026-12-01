// Darstellung: Hell/Dunkel/System und Akzentfarbe
export const ACCENTS = {
  gletscher:   { label: 'Gletscher',   color: '#1a8fe3' },
  enzian:      { label: 'Enzian',      color: '#4c5ff0' },
  alpenglow:   { label: 'Alpenglühen', color: '#f2622e' },
  laerche:     { label: 'Lärche',      color: '#23a35b' },
  gipfelrot:   { label: 'Gipfelrot',   color: '#d93a3a' },
  gold:        { label: 'Gold',        color: '#dca11d' },
};

export const MODES = { system: 'System', light: 'Hell', dark: 'Dunkel' };

const KEY = 'hoehenflug-theme';
const DEFAULT = { mode: 'system', accent: 'gletscher', splash: true };

export function getTheme() {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { ...DEFAULT }; }
}

export function setTheme(patch) {
  const t = { ...getTheme(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* privat */ }
  applyTheme(t);
  return t;
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isDark(t = getTheme()) {
  return t.mode === 'dark' || (t.mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
}

export function applyTheme(t = getTheme()) {
  const root = document.documentElement;
  const dark = isDark(t);
  root.dataset.theme = dark ? 'dark' : 'light';
  const c = (ACCENTS[t.accent] || ACCENTS.gletscher).color;
  root.style.setProperty('--accent', c);
  root.style.setProperty('--accent-ink', luminance(c) > 0.42 ? '#111418' : '#ffffff');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0c0e12' : '#ffffff');
}

matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (getTheme().mode === 'system') { applyTheme(); window.dispatchEvent(new Event('themechange')); }
});
