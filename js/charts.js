// Höhenprofil (interaktiv) und Wochen-Balkendiagramm – reines Canvas, keine Bibliothek
import { fmtDist, fmtEle, fmtPace, fmtSpeed } from './format.js';
import { searchIdx } from './geo.js';

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export class ElevationProfile {
  constructor(canvas, an, { color, pace, paceUnit = 1000, onSeek, onHover }) {
    this.canvas = canvas; this.an = an; this.color = color; this.pace = pace; this.paceUnit = paceUnit;
    this.onSeek = onSeek; this.onHover = onHover;
    this.cursor = 0; this.hover = null;
    this.pad = { l: 44, r: 10, t: 12, b: 22 };
    const total = an.dist[an.dist.length - 1] || 1;
    this.total = total;
    let lo = Infinity, hi = -Infinity;
    for (const e of an.ele) { if (e < lo) lo = e; if (e > hi) hi = e; }
    const span = Math.max(40, hi - lo);
    this.lo = lo - span * 0.08; this.hi = hi + span * 0.12;

    const toDist = (ev) => {
      const r = canvas.getBoundingClientRect();
      const x = ev.clientX - r.left;
      return Math.max(0, Math.min(1, (x - this.pad.l) / (r.width - this.pad.l - this.pad.r))) * total;
    };
    let dragging = false;
    canvas.addEventListener('pointerdown', (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); onSeek?.(toDist(e)); });
    canvas.addEventListener('pointermove', (e) => {
      const d = toDist(e);
      if (dragging) onSeek?.(d);
      this.hover = d; this.draw(); onHover?.(d);
    });
    canvas.addEventListener('pointerup', () => { dragging = false; });
    canvas.addEventListener('pointerleave', () => { this.hover = null; this.draw(); onHover?.(null); });
    this.ro = new ResizeObserver(() => this.draw());
    this.ro.observe(canvas);
  }

  // Nur neu zeichnen, wenn sich der Cursor um mindestens einen halben Pixel bewegt
  setCursor(d) {
    const c = this.cache;
    if (c && Math.abs((d - this.cursor) / this.total * c.plotW) < 0.5) return;
    this.cursor = d;
    this.draw();
  }

  // Statischer Teil (Raster, Beschriftung, Fläche, Linie) wird pro Größe/Theme einmal gezeichnet
  // und zwischengespeichert – während der Wiedergabe kommt nur noch der Cursor dazu.
  _static() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width, h = rect.height;
    const key = `${w}x${h}@${dpr}|${document.documentElement.dataset.theme}`;
    if (this.cache?.key === key) return this.cache;
    const { l, r, t, b } = this.pad;
    const an = this.an, n = an.dist.length;
    const X = (d) => l + (d / this.total) * (w - l - r);
    const Y = (e) => t + (1 - (e - this.lo) / (this.hi - this.lo)) * (h - t - b);
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round(w * dpr));
    off.height = Math.max(1, Math.round(h * dpr));
    const ctx = off.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = css('--muted');
    ctx.strokeStyle = css('--grid');
    ctx.lineWidth = 1;
    const eleStep = niceStep((this.hi - this.lo) / 4);
    for (let e = Math.ceil(this.lo / eleStep) * eleStep; e < this.hi; e += eleStep) {
      ctx.beginPath(); ctx.moveTo(l, Y(e) + 0.5); ctx.lineTo(w - r, Y(e) + 0.5); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(`${Math.round(e)}`, l - 6, Y(e) + 4);
    }
    const dStep = niceStep(this.total / 6, true);
    ctx.textAlign = 'center';
    for (let d = 0; d <= this.total; d += dStep) ctx.fillText(fmtDist(d, d >= 1000 && dStep < 1000 ? 1 : 0).replace(',0 ', ' '), X(d), h - 5);

    const step = Math.max(1, Math.floor(n / (w * 1.5)));
    const path = new Path2D();
    path.moveTo(X(0), Y(an.ele[0]));
    for (let i = 0; i < n; i += step) path.lineTo(X(an.dist[i]), Y(an.ele[i]));
    path.lineTo(X(an.dist[n - 1]), Y(an.ele[n - 1]));
    const area = new Path2D(path);
    area.lineTo(X(this.total), h - b); area.lineTo(X(0), h - b); area.closePath();
    const grad = ctx.createLinearGradient(0, t, 0, h - b);
    grad.addColorStop(0, this.color + 'aa'); grad.addColorStop(1, this.color + '10');
    ctx.fillStyle = grad; ctx.fill(area);
    ctx.strokeStyle = this.color; ctx.lineWidth = 2; ctx.stroke(path);

    this.canvas.width = off.width; this.canvas.height = off.height;
    this.cache = { key, off, w, h, dpr, area, X, Y, plotW: w - l - r, colText: css('--text'), colMuted: css('--muted'), colSurface: css('--surface') };
    return this.cache;
  }

  draw() {
    const c = this._static();
    const { l, r, t, b } = this.pad;
    const { w, h, X, Y } = c;
    const an = this.an;
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.off.width, c.off.height);
    ctx.drawImage(c.off, 0, 0);
    ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);

    // bereits zurückgelegter Teil hervorheben
    ctx.save();
    ctx.beginPath(); ctx.rect(l, 0, X(this.cursor) - l, h); ctx.clip();
    ctx.fillStyle = this.color + '55'; ctx.fill(c.area);
    ctx.restore();

    const marker = (d, strong) => {
      const i = searchIdx(an.dist, d);
      const x = X(d), y = Y(an.ele[i]);
      ctx.strokeStyle = strong ? c.colText : c.colMuted;
      ctx.lineWidth = 1;
      ctx.setLineDash(strong ? [] : [3, 3]);
      ctx.beginPath(); ctx.moveTo(x + 0.5, t); ctx.lineTo(x + 0.5, h - b); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = strong ? this.color : c.colSurface;
      ctx.beginPath(); ctx.arc(x, y, strong ? 5 : 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = c.colSurface; ctx.lineWidth = 2; ctx.stroke();
      return { i, x, y };
    };
    marker(this.cursor, true);
    if (this.hover != null) {
      const { i, x } = marker(this.hover, false);
      const lines = [fmtDist(this.hover), fmtEle(an.ele[i]), `${(an.grade[i] * 100).toFixed(0)} %`,
        this.pace ? fmtPace(an.speed[i], this.paceUnit) : fmtSpeed(an.speed[i])];
      const txt = lines.join('  ·  ');
      ctx.font = '12px system-ui, sans-serif';
      const tw = ctx.measureText(txt).width + 14;
      const bx = Math.max(l, Math.min(w - r - tw, x - tw / 2));
      ctx.fillStyle = 'rgba(10,14,24,.9)';
      roundRect(ctx, bx, t, tw, 22, 6); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(txt, bx + 7, t + 15);
    }
  }

  destroy() { this.ro.disconnect(); }
}

function niceStep(raw, dist = false) {
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const m = raw / p;
  let s = m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10;
  s *= p;
  if (dist && s < 100) s = 100;
  return s;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** weeks: [{label, value, current}] – value z. B. in Stunden */
export function drawWeekly(canvas, weeks) {
  const { ctx, w, h } = setupCanvas(canvas);
  const pad = { l: 6, r: 6, t: 18, b: 18 };
  const max = Math.max(1, ...weeks.map((x) => x.value));
  const bw = (w - pad.l - pad.r) / weeks.length;
  ctx.clearRect(0, 0, w, h);
  ctx.font = '10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  weeks.forEach((wk, i) => {
    const bh = (wk.value / max) * (h - pad.t - pad.b);
    const x = pad.l + i * bw + bw * 0.18;
    ctx.fillStyle = wk.current ? css('--accent') : css('--bar');
    roundRect(ctx, x, h - pad.b - bh, bw * 0.64, Math.max(2, bh), 3); ctx.fill();
    if (wk.value > 0 && (wk.current || wk.value === max)) {
      ctx.fillStyle = css('--text');
      ctx.fillText(wk.value.toFixed(wk.value < 10 ? 1 : 0).replace('.', ','), x + bw * 0.32, h - pad.b - bh - 5);
    }
    if (i % 3 === weeks.length % 3 - 1 || wk.current || (weeks.length % 3 === 0 && i % 3 === 2)) {
      ctx.fillStyle = css('--muted');
      ctx.fillText(wk.label, x + bw * 0.32, h - 4);
    }
  });
}

/** kleine SVG-Routenvorschau für Karten im Feed */
export function routeSVG(points, color, size = 120) {
  if (!points?.length) return '';
  // akzeptiert {lat, lon}-Objekte oder kompakte [lat, lon]-Paare (Vorschau aus der Datenbank)
  if (Array.isArray(points[0])) points = points.map((p) => ({ lat: p[0], lon: p[1] }));
  const lat0 = points[0].lat * Math.PI / 180;
  const xs = points.map((p) => p.lon * Math.cos(lat0)), ys = points.map((p) => -p.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const pad = 8, s = (size - pad * 2) / span;
  const ox = pad + (size - pad * 2 - (maxX - minX) * s) / 2, oy = pad + (size - pad * 2 - (maxY - minY) * s) / 2;
  const d = xs.map((x, i) => `${i ? 'L' : 'M'}${(ox + (x - minX) * s).toFixed(1)},${(oy + (ys[i] - minY) * s).toFixed(1)}`).join('');
  return `<svg viewBox="0 0 ${size} ${size}" class="route-svg" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
