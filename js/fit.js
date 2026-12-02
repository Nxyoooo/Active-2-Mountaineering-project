// FIT-Import (Garmin-Binärformat, auch Wahoo, Coros, Suunto, Polar, Zwift …)
// Liest Trackpunkte (record), Sportart (session/sport) und Summenwerte (session).
// Spezifikation: Garmin FIT SDK, „FIT File Protocol“. Entwickler-Felder werden übersprungen.

const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in Unix-Sekunden
const SEMI = 180 / 2 ** 31;

// Basistypen: Größe, Leser, ungültiger Wert
const BASE = {
  0x00: [1, 'u8', 0xff], 0x01: [1, 's8', 0x7f], 0x02: [1, 'u8', 0xff],
  0x83: [2, 's16', 0x7fff], 0x84: [2, 'u16', 0xffff], 0x85: [4, 's32', 0x7fffffff], 0x86: [4, 'u32', 0xffffffff],
  0x07: [1, 'str', null], 0x88: [4, 'f32', null], 0x89: [8, 'f64', null],
  0x0a: [1, 'u8', 0x00], 0x8b: [2, 'u16', 0x0000], 0x8c: [4, 'u32', 0x00000000], 0x0d: [1, 'u8', null],
  0x8e: [8, 's64', null], 0x8f: [8, 'u64', null], 0x90: [8, 'u64', null],
};

const SPORT = {
  0: 'generic', 1: 'running', 2: 'cycling', 4: 'fitness equipment', 5: 'swimming', 6: 'basketball', 7: 'soccer',
  8: 'tennis', 10: 'training', 11: 'walking', 12: 'cross country skiing', 13: 'alpine skiing', 14: 'snowboarding',
  15: 'rowing', 16: 'mountaineering', 17: 'hiking', 19: 'paddling', 20: 'flying', 21: 'e biking', 26: 'hang gliding',
  30: 'inline skating', 31: 'rock climbing', 32: 'sailing', 35: 'snowshoeing', 37: 'stand up paddleboarding',
  41: 'kayaking', 48: 'floor climbing', 64: 'racket',
};
const SUB = {
  1: 'treadmill', 3: 'trail', 5: 'spin', 6: 'indoor cycling', 8: 'mountain', 11: 'cyclocross', 14: 'indoor rowing',
  17: 'lap swimming', 18: 'open water swimming', 19: 'flexibility', 20: 'strength training', 25: 'indoor skiing',
  26: 'cardio training', 28: 'e bike', 37: 'backcountry', 38: 'resort', 42: 'skate skiing', 43: 'yoga', 44: 'pilates',
  45: 'indoor running', 46: 'gravel cycling', 47: 'e bike mountain', 58: 'virtual ride', 68: 'indoor climbing',
  69: 'bouldering', 70: 'hiit',
};

/** Wandelt FIT-Sportart (+ Untersportart) in einen Text, den guessSport() versteht */
export function fitSportName(sport, sub) {
  const s = SPORT[sport] || '';
  const u = SUB[sub] || '';
  if (sport === 2 && u === 'mountain') return 'mountain bike';
  return `${u} ${s}`.trim();
}

export function isFit(buf) {
  if (buf.byteLength < 12) return false;
  const b = new Uint8Array(buf, 0, 12);
  return String.fromCharCode(b[8], b[9], b[10], b[11]) === '.FIT';
}

export function parseFIT(buf) {
  if (!isFit(buf)) throw new Error('Keine gültige FIT-Datei.');
  const dv = new DataView(buf);
  const headerSize = dv.getUint8(0);
  const dataSize = dv.getUint32(4, true);
  const end = Math.min(buf.byteLength, headerSize + dataSize);
  let pos = headerSize;
  const defs = new Array(16);
  let lastTs = 0;

  const points = [];
  let session = null, sportMsg = null;
  const laps = [];

  const read = (type, off, little) => {
    switch (type) {
      case 'u8': return dv.getUint8(off);
      case 's8': return dv.getInt8(off);
      case 'u16': return dv.getUint16(off, little);
      case 's16': return dv.getInt16(off, little);
      case 'u32': return dv.getUint32(off, little);
      case 's32': return dv.getInt32(off, little);
      case 'f32': return dv.getFloat32(off, little);
      case 'f64': return dv.getFloat64(off, little);
      default: return null;
    }
  };

  while (pos < end) {
    const h = dv.getUint8(pos++);
    if (h & 0x80) {
      // Kompakter Zeitstempel-Header
      const local = (h >> 5) & 0x03;
      const off = h & 0x1f;
      let ts = (lastTs & ~0x1f) + off;
      if (off < (lastTs & 0x1f)) ts += 0x20;
      lastTs = ts;
      pos = readData(defs[local], pos, ts);
      continue;
    }
    const local = h & 0x0f;
    if (h & 0x40) {
      // Definitionsnachricht
      const little = dv.getUint8(pos + 1) === 0;
      const global = dv.getUint16(pos + 2, little);
      const nf = dv.getUint8(pos + 4);
      pos += 5;
      const fields = [];
      for (let i = 0; i < nf; i++, pos += 3) {
        fields.push({ num: dv.getUint8(pos), size: dv.getUint8(pos + 1), base: dv.getUint8(pos + 2) });
      }
      let devSize = 0;
      if (h & 0x20) {
        const nd = dv.getUint8(pos++);
        for (let i = 0; i < nd; i++, pos += 3) devSize += dv.getUint8(pos + 1);
      }
      defs[local] = { global, little, fields, devSize };
    } else {
      pos = readData(defs[local], pos, null);
    }
  }

  function readData(def, p, compressedTs) {
    if (!def) throw new Error('FIT-Datei ist beschädigt (Daten ohne Definition).');
    const m = {};
    for (const f of def.fields) {
      const bt = BASE[f.base] || BASE[f.base & 0x1f] || [1, null, null];
      const [size, type, invalid] = bt;
      if (type === 'str') {
        let s = '';
        for (let i = 0; i < f.size; i++) { const c = dv.getUint8(p + i); if (!c) break; s += String.fromCharCode(c); }
        try { s = decodeURIComponent(escape(s)); } catch { /* kein UTF-8 */ }
        m[f.num] = s;
      } else if (type && f.size >= size && p + size <= end) {
        const v = read(type, p, def.little);
        if (v !== invalid && v != null && !(typeof v === 'number' && Number.isNaN(v))) m[f.num] = v;
      }
      p += f.size;
    }
    p += def.devSize;
    if (m[253] != null) lastTs = m[253];
    else if (compressedTs != null) m[253] = compressedTs;
    handle(def.global, m);
    return p;
  }

  function handle(global, m) {
    if (global === 20) {
      // record
      const alt = m[78] != null ? m[78] / 5 - 500 : m[2] != null ? m[2] / 5 - 500 : null;
      points.push({
        lat: m[0] != null ? m[0] * SEMI : null,
        lon: m[1] != null ? m[1] * SEMI : null,
        ele: alt,
        time: m[253] != null ? (m[253] + FIT_EPOCH) * 1000 : null,
        hr: m[3] ?? null,
        cad: m[4] ?? null,
        power: m[7] ?? null,
        dist: m[5] != null ? m[5] / 100 : null,
      });
    } else if (global === 18) {
      session ||= {
        sport: m[5], sub: m[6],
        start: m[2] != null ? (m[2] + FIT_EPOCH) * 1000 : null,
        elapsed: m[7] != null ? m[7] / 1000 : null,
        timer: m[8] != null ? m[8] / 1000 : null,
        distance: m[9] != null ? m[9] / 100 : null,
        kcal: m[11] ?? null,
        avgHr: m[16] ?? null, maxHr: m[17] ?? null,
        ascent: m[22] ?? null, descent: m[23] ?? null,
      };
    } else if (global === 12) {
      sportMsg = { sport: m[0], sub: m[1], name: m[3] || null };
    } else if (global === 19) {
      laps.push({ start: m[2] != null ? (m[2] + FIT_EPOCH) * 1000 : null, time: m[8] != null ? m[8] / 1000 : null, distance: m[9] != null ? m[9] / 100 : null });
    }
  }

  const sp = session || sportMsg || {};
  const gps = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && !(p.lat === 0 && p.lon === 0));
  return {
    name: sportMsg?.name || null,
    sportName: fitSportName(sp.sport, sp.sub),
    points: gps,
    allPoints: points,
    session,
    laps,
  };
}
