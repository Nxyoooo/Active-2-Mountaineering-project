// Sportarten: Anzeige, Farben und Standardgeschwindigkeiten
export const SPORTS = {
  run:            { label: 'Laufen',      icon: '🏃', color: '#ff5a1f', pace: true,  speed: 2.9 },
  trailrun:       { label: 'Trailrun',    icon: '⛰️', color: '#e8452c', pace: true,  speed: 2.4 },
  ride:           { label: 'Radfahren',   icon: '🚴', color: '#ffb020', pace: false, speed: 6.5 },
  mtb:            { label: 'Mountainbike',icon: '🚵', color: '#c9a227', pace: false, speed: 4.5 },
  hike:           { label: 'Wandern',     icon: '🥾', color: '#3fbf6f', pace: true,  speed: 1.2 },
  mountaineering: { label: 'Bergsteigen', icon: '🏔️', color: '#4aa8ff', pace: false,  speed: 0.9 },
  skitour:        { label: 'Skitour',     icon: '⛷️', color: '#8f7bff', pace: false, speed: 1.0 },
  walk:           { label: 'Spazieren',   icon: '🚶', color: '#2ec4b6', pace: true,  speed: 1.3 },
  other:          { label: 'Sonstiges',   icon: '⭐', color: '#e94fb2', pace: false, speed: 2.0 },
};

export function sportOf(key) {
  return SPORTS[key] || SPORTS.other;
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
