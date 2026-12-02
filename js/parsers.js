// GPX/TCX/FIT-Import und GPX-Export
import { guessSport } from './sports.js';
import { isFit, parseFIT } from './fit.js';

export const IMPORT_EXT = /\.(gpx|tcx|fit)$/i;

/** Liest eine Datei (File) beliebigen unterstützten Formats */
export async function parseAny(file) {
  if (/\.fit$/i.test(file.name)) {
    const buf = await file.arrayBuffer();
    if (!isFit(buf)) throw new Error('Keine gültige FIT-Datei.');
    const r = parseFIT(buf);
    return { name: r.name, sport: guessSport(r.sportName), points: r.points, allPoints: r.allPoints, session: r.session };
  }
  return parseFile(file.name, await file.text());
}

const byLocal = (el, name) => {
  if (!el) return null;
  for (const c of el.getElementsByTagName('*')) if (c.localName === name) return c;
  return null;
};
const textOf = (el, name) => byLocal(el, name)?.textContent?.trim() || null;
const num = (v) => (v == null || v === '' ? null : Number(v));

export function parseFile(name, text) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.tcx') || /<TrainingCenterDatabase/i.test(text.slice(0, 500))) return parseTCX(text);
  return parseGPX(text);
}

export function parseGPX(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('GPX-Datei ist nicht lesbar.');
  const all = [...doc.getElementsByTagName('*')];
  let pts = all.filter((e) => e.localName === 'trkpt');
  if (!pts.length) pts = all.filter((e) => e.localName === 'rtept');
  if (!pts.length) throw new Error('Keine Trackpunkte in der GPX-Datei gefunden.');

  const points = pts.map((p) => {
    const ext = byLocal(p, 'extensions');
    const t = textOf(p, 'time');
    return {
      lat: Number(p.getAttribute('lat')),
      lon: Number(p.getAttribute('lon')),
      ele: num(textOf(p, 'ele')),
      time: t ? Date.parse(t) : null,
      hr: num(textOf(ext, 'hr')),
      cad: num(textOf(ext, 'cad')),
      power: num(textOf(ext, 'power')),
    };
  }).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));

  // Wegpunkte (Hütten, Gipfel, Abzweige …)
  const waypoints = all.filter((e) => e.localName === 'wpt').map((w) => ({
    lat: Number(w.getAttribute('lat')),
    lon: Number(w.getAttribute('lon')),
    name: [...w.children].find((c) => c.localName === 'name')?.textContent?.trim() || 'Wegpunkt',
  })).filter((w) => Number.isFinite(w.lat) && Number.isFinite(w.lon));

  const trk = all.find((e) => e.localName === 'trk') || all.find((e) => e.localName === 'rte');
  const meta = all.find((e) => e.localName === 'metadata');
  const nameEl = trk && [...trk.children].find((c) => c.localName === 'name');
  const typeEl = trk && [...trk.children].find((c) => c.localName === 'type');
  return {
    name: nameEl?.textContent?.trim() || textOf(meta, 'name') || null,
    sport: guessSport(typeEl?.textContent) || null,
    points,
    waypoints,
  };
}

export function parseTCX(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('TCX-Datei ist nicht lesbar.');
  const all = [...doc.getElementsByTagName('*')];
  const act = all.find((e) => e.localName === 'Activity');
  const points = all.filter((e) => e.localName === 'Trackpoint').map((tp) => {
    const t = textOf(tp, 'Time');
    const hrEl = byLocal(tp, 'HeartRateBpm');
    return {
      lat: num(textOf(tp, 'LatitudeDegrees')),
      lon: num(textOf(tp, 'LongitudeDegrees')),
      ele: num(textOf(tp, 'AltitudeMeters')),
      time: t ? Date.parse(t) : null,
      hr: num(textOf(hrEl, 'Value')),
      cad: num(textOf(tp, 'Cadence')),
      power: num(textOf(tp, 'Watts')),
    };
  }).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.lat !== null);
  if (!points.length) throw new Error('Keine Trackpunkte mit GPS in der TCX-Datei gefunden.');
  return {
    name: textOf(act, 'Notes') || null,
    sport: guessSport(act?.getAttribute('Sport')),
    points,
  };
}

const xmlEsc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

export function toGPX(activity) {
  const pts = activity.points.map((p) => {
    let s = `      <trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">`;
    if (p.ele != null) s += `<ele>${p.ele.toFixed(1)}</ele>`;
    if (p.time != null) s += `<time>${new Date(p.time).toISOString()}</time>`;
    if (p.hr || p.cad) {
      s += '<extensions><gpxtpx:TrackPointExtension>';
      if (p.hr) s += `<gpxtpx:hr>${Math.round(p.hr)}</gpxtpx:hr>`;
      if (p.cad) s += `<gpxtpx:cad>${Math.round(p.cad)}</gpxtpx:cad>`;
      s += '</gpxtpx:TrackPointExtension></extensions>';
    }
    return s + '</trkpt>';
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Matterwatch" xmlns="http://www.topografix.com/GPX/1/1"
  xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <metadata><name>${xmlEsc(activity.name)}</name>${activity.startTime ? `<time>${new Date(activity.startTime).toISOString()}</time>` : ''}</metadata>
  <trk>
    <name>${xmlEsc(activity.name)}</name>
    <type>${xmlEsc(activity.sport)}</type>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}
