// Sportarten: Bezeichnung, Icon (Tabler), Farbe, Standardgeschwindigkeit
import { icon } from './icons.js';

export const SPORTS = {
  run:            { label: 'Laufen',       ic: 'run',         color: '#f26b3a', pace: true,  speed: 2.9 },
  trailrun:       { label: 'Trailrun',     ic: 'shoe',        color: '#c9472f', pace: true,  speed: 2.4 },
  ride:           { label: 'Radfahren',    ic: 'bike',        color: '#e3a018', pace: false, speed: 6.5 },
  mtb:            { label: 'Mountainbike', ic: 'bike',        color: '#a8792a', pace: false, speed: 4.5 },
  hike:           { label: 'Wandern',      ic: 'trekking',    color: '#2f9e5f', pace: true,  speed: 1.2 },
  mountaineering: { label: 'Bergsteigen',  ic: 'mountain',    color: '#2f7fd1', pace: false, speed: 0.9 },
  skitour:        { label: 'Skitour',      ic: 'ski-jumping', color: '#7461e0', pace: false, speed: 1.0 },
  walk:           { label: 'Spazieren',    ic: 'walk',        color: '#1fa39a', pace: true,  speed: 1.3 },
  other:          { label: 'Sonstiges',    ic: 'activity',    color: '#8a94a3', pace: false, speed: 2.0 },
};

export function sportOf(key) {
  return SPORTS[key] || SPORTS.other;
}

// Rundes Sport-Symbol in Sportfarbe
export function sportBadge(key, size = 'md') {
  const s = sportOf(key);
  const px = { sm: 16, md: 20, lg: 24 }[size] || 20;
  return `<span class="sport-badge ${size}" style="--c:${s.color}" title="${s.label}">${icon(s.ic, px)}</span>`;
}

// Typ-Strings aus GPX/TCX/Apps auf unsere Sportarten abbilden
export function guessSport(str) {
  const s = (str || '').toLowerCase();
  if (!s) return null;
  if (/trail/.test(s)) return 'trailrun';
  if (/run|lauf|jog/.test(s)) return 'run';
  if (/mountain\s*bik|mtb/.test(s)) return 'mtb';
  if (/bik|cycl|ride|rad|velo/.test(s)) return 'ride';
  if (/climb|mountaineer|alpin|berg/.test(s)) return 'mountaineering';
  if (/ski/.test(s)) return 'skitour';
  if (/hik|wander|trek/.test(s)) return 'hike';
  if (/walk|spazier|geh/.test(s)) return 'walk';
  return null;
}

// Aus Durchschnittsgeschwindigkeit + Höhenmetern raten, falls Datei nichts verrät
export function guessSportFromStats(avgSpeed, gainPerKm) {
  if (avgSpeed > 4.5) return 'ride';
  if (gainPerKm > 120) return avgSpeed > 1.6 ? 'trailrun' : 'mountaineering';
  if (avgSpeed > 2.0) return 'run';
  if (gainPerKm > 40) return 'hike';
  return 'walk';
}
