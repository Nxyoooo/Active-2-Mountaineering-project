// Sportarten: Bezeichnung, Icon (Tabler), Farbe, Gruppe, Standardgeschwindigkeit (m/s), MET-Wert
// pace: Tempo als Pace (min/km bzw. min/100 m) statt km/h anzeigen
// gps:  false = typischerweise ohne GPS (Halle), wird manuell eingetragen
// paceUnit: Strecke in Metern, auf die sich die Pace bezieht (Schwimmen: 100 m)
// climb: Bergsportart – Aufstiegsrate (Hm/h) und vertikale Bestzeiten sind relevant
import { icon } from './icons.js';

export const GROUPS = {
  foot:   'Laufen & Gehen',
  mount:  'Berg',
  bike:   'Rad',
  winter: 'Winter',
  water:  'Wasser',
  air:    'Luft',
  indoor: 'Halle & Training',
  misc:   'Sonstiges',
};

export const SPORTS = {
  run:            { label: 'Laufen',         ic: 'run',            color: '#f26b3a', group: 'foot',   pace: true,  speed: 2.9, met: 9.8 },
  trailrun:       { label: 'Trailrun',       ic: 'shoe',           color: '#c9472f', group: 'foot',   pace: true,  speed: 2.4, met: 10.5, climb: true },
  walk:           { label: 'Spazieren',      ic: 'walk',           color: '#1fa39a', group: 'foot',   pace: true,  speed: 1.3, met: 3.5 },
  hike:           { label: 'Wandern',        ic: 'trekking',       color: '#2f9e5f', group: 'mount',  pace: true,  speed: 1.2, met: 6.0, climb: true },
  mountaineering: { label: 'Bergsteigen',    ic: 'mountain',       color: '#2f7fd1', group: 'mount',  pace: false, speed: 0.9, met: 7.5, climb: true },
  viaferrata:     { label: 'Klettersteig',   ic: 'ladder',         color: '#3d63b8', group: 'mount',  pace: false, speed: 0.5, met: 7.0, climb: true },
  climbing:       { label: 'Klettern',       ic: 'helmet',         color: '#5a4fcf', group: 'mount',  pace: false, speed: 0.3, met: 8.0, climb: true },
  ride:           { label: 'Radfahren',      ic: 'bike',           color: '#e3a018', group: 'bike',   pace: false, speed: 6.5, met: 7.5 },
  gravel:         { label: 'Gravel',         ic: 'road',           color: '#c98b2a', group: 'bike',   pace: false, speed: 5.5, met: 8.0 },
  mtb:            { label: 'Mountainbike',   ic: 'bike',           color: '#a8792a', group: 'bike',   pace: false, speed: 4.5, met: 8.5, climb: true },
  ebike:          { label: 'E-Bike',         ic: 'bolt',           color: '#d4b11c', group: 'bike',   pace: false, speed: 6.0, met: 4.5 },
  skitour:        { label: 'Skitour',        ic: 'ski-jumping',    color: '#7461e0', group: 'winter', pace: false, speed: 1.0, met: 8.0, climb: true },
  ski:            { label: 'Ski alpin',      ic: 'snowflake',      color: '#3aa6d9', group: 'winter', pace: false, speed: 8.0, met: 5.5 },
  snowboard:      { label: 'Snowboard',      ic: 'snowboarding',   color: '#2bb3b3', group: 'winter', pace: false, speed: 7.5, met: 5.3 },
  xcski:          { label: 'Langlauf',       ic: 'ski-jumping',    color: '#4b8be6', group: 'winter', pace: false, speed: 3.5, met: 9.0 },
  snowshoe:       { label: 'Schneeschuh',    ic: 'snowman',        color: '#6f8fb3', group: 'winter', pace: true,  speed: 0.9, met: 7.0, climb: true },
  swim:           { label: 'Schwimmen',      ic: 'swimming',       color: '#1b8fd6', group: 'water',  pace: true,  speed: 0.7, met: 7.0, paceUnit: 100 },
  paddle:         { label: 'Kajak & SUP',    ic: 'kayak',          color: '#139c8c', group: 'water',  pace: false, speed: 1.8, met: 5.0 },
  sail:           { label: 'Segeln',         ic: 'sailboat',       color: '#4a7fa8', group: 'water',  pace: false, speed: 2.5, met: 3.0 },
  paraglide:      { label: 'Gleitschirm',    ic: 'parachute',      color: '#d9488f', group: 'air',    pace: false, speed: 9.0, met: 3.5 },
  strength:       { label: 'Krafttraining',  ic: 'barbell',        color: '#c2410c', group: 'indoor', pace: false, speed: 0,   met: 5.0, gps: false },
  boulder:        { label: 'Bouldern',       ic: 'hand-stop',      color: '#8b5cf6', group: 'indoor', pace: false, speed: 0,   met: 7.5, gps: false },
  yoga:           { label: 'Yoga & Mobility', ic: 'yoga',          color: '#d0699b', group: 'indoor', pace: false, speed: 0,   met: 3.0, gps: false },
  indoorride:     { label: 'Indoor-Rad',     ic: 'bike',           color: '#b98410', group: 'indoor', pace: false, speed: 8.0, met: 7.0, gps: false },
  treadmill:      { label: 'Laufband',       ic: 'treadmill',      color: '#e0713f', group: 'indoor', pace: true,  speed: 2.8, met: 9.0, gps: false },
  ballsport:      { label: 'Ballsport',      ic: 'ball-football',  color: '#2e9b49', group: 'indoor', pace: false, speed: 0,   met: 7.0, gps: false },
  racket:         { label: 'Tennis & Co.',   ic: 'ball-tennis',    color: '#9aab1e', group: 'indoor', pace: false, speed: 0,   met: 7.0, gps: false },
  other:          { label: 'Sonstiges',      ic: 'activity',       color: '#8a94a3', group: 'misc',   pace: false, speed: 2.0, met: 5.0 },
};

export function sportOf(key) {
  return SPORTS[key] || SPORTS.other;
}

/** <option>-Liste nach Gruppen; only: optionale Filterfunktion (key, sport) => bool */
export function sportOptions(selected, only = null) {
  return Object.entries(GROUPS).map(([g, label]) => {
    const opts = Object.entries(SPORTS).filter(([k, s]) => s.group === g && (!only || only(k, s)))
      .map(([k, s]) => `<option value="${k}" ${k === selected ? 'selected' : ''}>${s.label}</option>`).join('');
    return opts ? `<optgroup label="${label}">${opts}</optgroup>` : '';
  }).join('');
}

// Rundes Sport-Symbol in Sportfarbe
export function sportBadge(key, size = 'md') {
  const s = sportOf(key);
  const px = { sm: 16, md: 20, lg: 24 }[size] || 20;
  return `<span class="sport-badge ${size}" style="--c:${s.color}" title="${s.label}">${icon(s.ic, px)}</span>`;
}

// Typ-Strings aus GPX/TCX/FIT/Apps auf unsere Sportarten abbilden
export function guessSport(str) {
  const s = (str || '').toLowerCase().replace(/[_-]/g, ' ');
  if (!s) return null;
  if (/via ?ferrata|klettersteig/.test(s)) return 'viaferrata';
  if (/boulder|indoor climb|kletterhalle/.test(s)) return 'boulder';
  if (/rock climb|klettern|climbing/.test(s) && !/hill/.test(s)) return 'climbing';
  if (/treadmill|laufband|indoor run/.test(s)) return 'treadmill';
  if (/trail/.test(s)) return 'trailrun';
  if (/run|lauf|jog/.test(s)) return 'run';
  if (/indoor (cycl|bik|ride)|virtual ?ride|spin|ergometer|rolle/.test(s)) return 'indoorride';
  if (/e ?bike|e ?mtb|ebik|pedelec/.test(s)) return 'ebike';
  if (/gravel|cyclocross/.test(s)) return 'gravel';
  if (/mountain\s*bik|mtb/.test(s)) return 'mtb';
  if (/bik|cycl|ride|rad|velo/.test(s)) return 'ride';
  if (/back ?country|skitour|ski tour|touring|randonn/.test(s)) return 'skitour';
  if (/cross ?country|nordic|langlauf|xc ?ski|skat(e|ing) ski/.test(s)) return 'xcski';
  if (/snowboard/.test(s)) return 'snowboard';
  if (/snow ?shoe|schneeschuh/.test(s)) return 'snowshoe';
  if (/alpine ?ski|downhill|ski alpin|resort|^ski(ing)?$/.test(s)) return 'ski';
  if (/swim|schwimm/.test(s)) return 'swim';
  if (/kayak|canoe|kanu|paddl|\bsup\b|stand ?up|row/.test(s)) return 'paddle';
  if (/sail|segel/.test(s)) return 'sail';
  if (/parag|gleitschirm|hang ?glid|fly/.test(s)) return 'paraglide';
  if (/yoga|pilates|mobility|stretch/.test(s)) return 'yoga';
  if (/strength|kraft|weight|gym|training|hiit|crossfit/.test(s)) return 'strength';
  if (/tennis|squash|badminton|padel|tischtennis|racquet|racket/.test(s)) return 'racket';
  if (/soccer|football|fußball|fussball|basketball|volleyball|handball|hockey/.test(s)) return 'ballsport';
  if (/mountaineer|alpin|berg|climb/.test(s)) return 'mountaineering';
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
