// Logo: Matterhorn – Umriss und helle Mittelkante aus dem Foto abgeleitet, zweifarbig
const VB_W = 112, VB_H = 82;
const LIT = 'M42.2 1.3 L45.5 0.5 L51.2 1 L56.9 9.2 L63.5 15.8 L66.3 23.6 L68.2 32.2 L73.9 42.7 L76.7 46 L78.6 51.3 L65.9 63.7 L60.6 81.5 L34.9 81.5 L33.4 65.7 L36.2 48.9 L46 31.8 L44.8 19.7 L43.6 9.4 Z';
const OUTLINE = 'M1 81.5 L12.4 65.7 L18.7 58.8 L22.8 48 L27.5 40.7 L28.5 35.5 L28.9 28.9 L33.2 25 L37 21.7 L37.5 14.4 L39.8 3.9 L42.2 1.3 L45.5 0.5 L51.2 1 L56.9 9.2 L63.5 15.8 L66.3 23.6 L68.2 32.2 L73.9 42.7 L76.7 46 L80.1 55.2 L85.3 56.8 L98.5 69 L111.4 81.5 Z';

/** Bildmarke. Farben über CSS: .mark-lit / .mark-shade (Standard: Akzentfarbe) */
export function logoMark(width = 32, cls = '') {
  return `<svg class="logo-mark ${cls}" width="${width}" height="${Math.round((width * VB_H) / VB_W)}" viewBox="0 0 ${VB_W} ${VB_H}" aria-hidden="true"><path class="mark-shade" d="${OUTLINE}"/><path class="mark-lit" d="${LIT}"/></svg>`;
}

export function logoFull(width = 30) {
  return `<span class="logo">${logoMark(width)}<span class="wordmark">Höhenflug</span></span>`;
}
