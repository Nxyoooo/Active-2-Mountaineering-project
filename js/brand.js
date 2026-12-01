// Logo: Matterhorn-Silhouette (abgeleitet aus dem Zermatt-Blick), zweifarbig
const LIT = 'M2 82 L21 50 L28.5 37 L32 29.5 L33 22.5 L36 19.5 L37 11.5 L40 6.5 L43.5 2 L46 1 L48.5 2.6 L57 82 Z';
const SHADE = 'M48.5 2.6 L54 7.5 L60 11.5 L62.5 19 L65.5 29 L72 38.5 L77 40 L98 82 L57 82 Z';

/** Bildmarke. Farben über CSS: .mark-lit / .mark-shade (Standard: Akzentfarbe) */
export function logoMark(width = 32, cls = '') {
  return `<svg class="logo-mark ${cls}" width="${width}" height="${Math.round(width * 0.82)}" viewBox="0 0 100 82" aria-hidden="true"><path class="mark-lit" d="${LIT}"/><path class="mark-shade" d="${SHADE}"/></svg>`;
}

export function logoFull(width = 30) {
  return `<span class="logo">${logoMark(width)}<span class="wordmark">Höhenflug</span></span>`;
}
