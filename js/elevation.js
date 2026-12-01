// Höhen aus dem freien Terrarium-Geländemodell (AWS Terrain Tiles) lesen
export const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const Z = 13;
const cache = new Map();

function tileXY(lat, lon, z) {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const latR = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n;
  return { x, y };
}

function loadTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (!cache.has(key)) {
    const url = DEM_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    cache.set(key, fetch(url, { mode: 'cors' })
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
      .then((b) => createImageBitmap(b))
      .then((bmp) => {
        const c = document.createElement('canvas');
        c.width = bmp.width; c.height = bmp.height;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(bmp, 0, 0);
        return ctx.getImageData(0, 0, c.width, c.height);
      })
      .catch(() => null));
  }
  return cache.get(key);
}

function px(img, x, y) {
  x = Math.max(0, Math.min(img.width - 1, x));
  y = Math.max(0, Math.min(img.height - 1, y));
  const i = (y * img.width + x) * 4;
  const d = img.data;
  return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
}

/** Ergänzt/ersetzt p.ele für alle Punkte. Gibt true zurück, wenn es geklappt hat. */
export async function fillElevations(points, { overwrite = true, onProgress } = {}) {
  const coords = points.map((p) => tileXY(p.lat, p.lon, Z));
  const needed = new Set(coords.map((c) => `${Math.floor(c.x)}/${Math.floor(c.y)}`));
  const tiles = new Map();
  let done = 0;
  await Promise.all([...needed].map(async (k) => {
    const [x, y] = k.split('/').map(Number);
    tiles.set(k, await loadTile(Z, x, y));
    onProgress?.(++done / needed.size);
  }));
  let ok = 0;
  points.forEach((p, i) => {
    const { x, y } = coords[i];
    const tx = Math.floor(x), ty = Math.floor(y);
    const img = tiles.get(`${tx}/${ty}`);
    if (!img) return;
    const fx = (x - tx) * img.width - 0.5, fy = (y - ty) * img.height - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const ax = fx - x0, ay = fy - y0;
    const e = px(img, x0, y0) * (1 - ax) * (1 - ay) + px(img, x0 + 1, y0) * ax * (1 - ay) +
      px(img, x0, y0 + 1) * (1 - ax) * ay + px(img, x0 + 1, y0 + 1) * ax * ay;
    if (overwrite || p.ele == null) p.ele = Math.round(e * 10) / 10;
    ok++;
  });
  return ok > points.length * 0.9;
}
