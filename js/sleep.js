// Schlafbericht: Schlafwert, Phasen, Faktoren, Puls und 7-Nächte-Verlauf
import { sleepDb } from './db.js';
import { icon } from './icons.js';
import { esc } from './format.js';
import { watchConf, pullSleep } from './watch.js';

const H = () => window.HFSleep;
const STAGE_ORDER = ['W', 'R', 'L', 'D']; // von oben nach unten im Hypnogramm
const MIN = 60000;
const clock = (ms) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function nightTitle(date) {
  const d = new Date(`${date}T12:00:00`);
  return `Nacht zum ${d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}`;
}

/** Letzte Nacht (nur wenn sie höchstens ~1,5 Tage zurückliegt) – für die Übersicht */
export async function lastNight() {
  const all = await sleepDb.all();
  if (!all.length) return null;
  all.sort((a, b) => b.date.localeCompare(a.date));
  return Date.now() - all[0].wake < 36 * 3600 * 1000 ? all[0] : null;
}

/** Ring mit Schlafwert in Qualitätsfarbe */
export function sleepRing(r, size = 120) {
  const q = H().quality(r.score);
  const sw = Math.max(6, Math.round(size * 0.085));
  const rad = (size - sw) / 2, c = 2 * Math.PI * rad, mid = size / 2;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Schlafwert ${r.score} von 100, ${q.label}">
    <circle cx="${mid}" cy="${mid}" r="${rad}" fill="none" stroke="var(--line)" stroke-width="${sw}"/>
    <circle cx="${mid}" cy="${mid}" r="${rad}" fill="none" stroke="${q.color}" stroke-width="${sw}" stroke-linecap="round"
      stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - r.score / 100)).toFixed(1)}" transform="rotate(-90 ${mid} ${mid})"/>
    <text x="${mid}" y="${mid}" text-anchor="middle" dominant-baseline="central" class="ring-num" style="font-size:${Math.round(size * 0.34)}px">${r.score}</text>
  </svg>`;
}

// ---------- Diagramme ----------
function setup(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}

function timeAxis(ctx, r, x0, x1, y) {
  ctx.fillStyle = css('--muted');
  ctx.font = '11px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  const first = new Date(r.bed); first.setMinutes(0, 0, 0);
  for (let t = first.getTime() + 3600e3; t < r.wake; t += 3600e3) {
    const x = x0 + ((t - r.bed) / (r.wake - r.bed)) * (x1 - x0);
    if (x > x0 + 14 && x < x1 - 14) ctx.fillText(new Date(t).getHours() + ' Uhr', x, y);
  }
}

/** Hypnogramm: vier Bahnen (Wach, REM, Leicht, Tief), Abschnitte farbig */
export function drawHypnogram(canvas, r) {
  const { ctx, w, h } = setup(canvas);
  const left = 0, right = w, top = 4, bottom = h - 22;
  const laneH = (bottom - top) / 4;
  const n = r.epochs.length, total = (r.wake - r.bed) / MIN;
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = css('--grid'); ctx.lineWidth = 1;
  for (let k = 0; k <= 4; k++) { const y = Math.round(top + k * laneH) + 0.5; ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke(); }
  const X = (min) => left + (min / total) * (right - left);
  // Verbindungslinie zwischen Phasenwechseln
  ctx.strokeStyle = css('--line2'); ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const lane = STAGE_ORDER.indexOf(r.epochs[i]);
    const y = top + lane * laneH + laneH / 2;
    const x = X(i * r.epochMin);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    ctx.lineTo(X(Math.min(total, (i + 1) * r.epochMin)), y);
  }
  ctx.stroke();
  // Blöcke
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && r.epochs[j + 1] === r.epochs[i]) j++;
    const st = r.epochs[i], lane = STAGE_ORDER.indexOf(st);
    const x0 = X(i * r.epochMin), x1 = X(Math.min(total, (j + 1) * r.epochMin));
    const y = top + lane * laneH + 3;
    ctx.fillStyle = H().STAGES[st].color;
    roundRect(ctx, x0, y, Math.max(2, x1 - x0), laneH - 6, 3); ctx.fill();
    i = j + 1;
  }
  timeAxis(ctx, r, left, right, h - 5);
}

/** Puls im Schlaf als Linie mit Ruhepuls-Linie */
export function drawSleepHr(canvas, r) {
  const { ctx, w, h } = setup(canvas);
  ctx.clearRect(0, 0, w, h);
  const pts = (r.hr?.series || []).filter((p) => p[0] >= -30 && p[0] <= r.inBed + 30);
  if (pts.length < 2) {
    ctx.fillStyle = css('--muted'); ctx.font = '13px Inter, system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('Keine Pulsdaten für diese Nacht', w / 2, h / 2);
    return;
  }
  const lo = Math.min(...pts.map((p) => p[1])) - 4, hi = Math.max(...pts.map((p) => p[1])) + 4;
  const left = 30, right = w - 4, top = 8, bottom = h - 22;
  const X = (m) => left + ((m + 0) / r.inBed) * (right - left);
  const Y = (v) => top + (1 - (v - lo) / (hi - lo)) * (bottom - top);
  ctx.font = '11px Inter, system-ui, sans-serif'; ctx.fillStyle = css('--muted'); ctx.textAlign = 'right';
  ctx.strokeStyle = css('--grid'); ctx.lineWidth = 1;
  const step = hi - lo > 30 ? 10 : 5;
  for (let v = Math.ceil(lo / step) * step; v < hi; v += step) {
    ctx.beginPath(); ctx.moveTo(left, Y(v) + 0.5); ctx.lineTo(right, Y(v) + 0.5); ctx.stroke();
    ctx.fillText(String(v), left - 6, Y(v) + 4);
  }
  ctx.save(); ctx.beginPath(); ctx.rect(left, 0, right - left, h); ctx.clip();
  const line = new Path2D();
  pts.forEach((p, k) => (k ? line.lineTo(X(p[0]), Y(p[1])) : line.moveTo(X(p[0]), Y(p[1]))));
  const area = new Path2D(line);
  area.lineTo(X(pts[pts.length - 1][0]), bottom); area.lineTo(X(pts[0][0]), bottom); area.closePath();
  const g = ctx.createLinearGradient(0, top, 0, bottom);
  g.addColorStop(0, 'rgba(229,72,77,.28)'); g.addColorStop(1, 'rgba(229,72,77,0)');
  ctx.fillStyle = g; ctx.fill(area);
  ctx.strokeStyle = '#e5484d'; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke(line);
  if (r.hr.resting) {
    ctx.setLineDash([4, 4]); ctx.strokeStyle = css('--muted'); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(left, Y(r.hr.resting) + 0.5); ctx.lineTo(right, Y(r.hr.resting) + 0.5); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
  timeAxis(ctx, r, left, right, h - 5);
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** 7-Nächte-Verlauf als SVG-Balken (Höhe = Schlafwert, Farbe = Qualität) */
function historySVG(nights, selected) {
  const W = 420, Hh = 190, pad = 4, bw = (W - pad * 2) / 7;
  const days = [];
  const end = new Date(`${selected}T12:00:00`);
  for (let k = 6; k >= 0; k--) { const d = new Date(end); d.setDate(d.getDate() - k); days.push(H().dateKey(d.getTime())); }
  const byDate = Object.fromEntries(nights.map((n) => [n.date, n]));
  const bars = days.map((key, k) => {
    const n = byDate[key];
    const x = pad + k * bw + bw * 0.2, w = bw * 0.6;
    const label = new Date(`${key}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '');
    if (!n) return `<g><rect x="${x}" y="${Hh - 46}" width="${w}" height="4" rx="2" fill="var(--bar)"/><text x="${x + w / 2}" y="${Hh - 10}" class="h-day">${label}</text></g>`;
    const bh = Math.max(6, (n.score / 100) * (Hh - 70));
    const q = H().quality(n.score);
    return `<a href="#/schlaf/${key}"><g class="h-bar ${key === selected ? 'sel' : ''}">
      <rect x="${x}" y="${Hh - 42 - bh}" width="${w}" height="${bh}" rx="5" fill="${q.color}"/>
      <text x="${x + w / 2}" y="${Hh - 48 - bh}" class="h-val">${n.score}</text>
      <text x="${x + w / 2}" y="${Hh - 24}" class="h-dur">${(n.asleep / 60).toFixed(1).replace('.', ',')} h</text>
      <text x="${x + w / 2}" y="${Hh - 10}" class="h-day">${label}</text></g></a>`;
  }).join('');
  return `<svg class="sleep-history" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="xMidYMid meet">${bars}</svg>`;
}

// ---------- Ansicht ----------
export async function renderSleep(view, { toast, confirmDialog, date }) {
  const nights = (await sleepDb.all()).sort((a, b) => a.date.localeCompare(b.date));

  if (!nights.length) {
    view.innerHTML = `
      <section class="page narrow">
        <div class="page-head"><div><div class="eyebrow">Erholung</div><h1>Schlaf</h1></div></div>
        <div class="panel sleep-empty">
          <div class="se-icon">${icon('moon-stars', 34)}</div>
          <h2>Noch keine Schlafdaten</h2>
          <p>Trage deine Galaxy Watch nachts. Die Matterwatch-App auf der Uhr zeichnet Puls und Schlafstatus stromsparend im Hintergrund auf und erstellt morgens deinen Schlafbericht mit Schlafwert, Phasen und Erholung. Beim Synchronisieren landet er hier.</p>
          <div class="row" style="justify-content:center">
            ${watchConf.ok ? `<button class="btn primary" id="pull">${icon('cloud-download', 18)}Von der Uhr abrufen</button>` : `<a class="btn primary" href="#/uhr">${icon('device-watch', 18)}Uhr koppeln</a>`}
            <button class="btn" id="demo">${icon('zzz', 18)}Beispielwoche laden</button>
          </div>
        </div>
      </section>`;
    view.querySelector('#demo').onclick = async () => { await loadDemoWeek(); toast('Beispielwoche geladen', 'ok'); renderSleep(view, { toast, confirmDialog }); };
    const pull = view.querySelector('#pull');
    if (pull) pull.onclick = () => pullAndRender(view, { toast, confirmDialog }, pull);
    return;
  }

  const r = nights.find((n) => n.date === date) || nights[nights.length - 1];
  const idx = nights.indexOf(r);
  const prev = nights[idx - 1], next = nights[idx + 1];
  const q = H().quality(r.score);
  const st = r.stages, asleep = r.asleep || 1;
  const week = nights.filter((n) => n.date <= r.date).slice(-7);
  const avg = Math.round(week.reduce((s, n) => s + n.score, 0) / week.length);
  const stageTiles = [['D', st.deep], ['L', st.light], ['R', st.rem], ['W', st.awake]].map(([k, min]) => {
    const S = H().STAGES[k];
    const pct = k === 'W' ? Math.round((min / r.inBed) * 100) : Math.round((min / asleep) * 100);
    return `<div class="stage-tile">
      <span class="dot" style="background:${S.color}"></span>
      <div><span class="label">${S.label}</span><b>${H().fmtDur(min)}</b><small>${pct} %</small></div>
      <i class="bar"><i style="width:${Math.min(100, pct * (k === 'W' ? 3 : 2))}%;background:${S.color}"></i></i>
    </div>`;
  }).join('');

  view.innerHTML = `
    <section class="page sleep-page">
      <div class="page-head">
        <div><div class="eyebrow">Schlafbericht</div><h1>${nightTitle(r.date)}</h1></div>
        <div class="actions">
          ${watchConf.ok ? `<button class="btn" id="pull">${icon('cloud-download', 18)}Von der Uhr abrufen</button>` : ''}
        </div>
      </div>
      <div class="night-nav">
        <a class="btn sm ghost ${prev ? '' : 'disabled'}" ${prev ? `href="#/schlaf/${prev.date}"` : 'aria-disabled="true"'} aria-label="Vorherige Nacht">${icon('chevron-left', 18)}<span class="nn-label">Vorherige Nacht</span></a>
        <span class="nn-title">${nightTitle(r.date)}</span>
        <a class="btn sm ghost ${next ? '' : 'disabled'}" ${next ? `href="#/schlaf/${next.date}"` : 'aria-disabled="true"'} aria-label="Nächste Nacht"><span class="nn-label">Nächste Nacht</span>${icon('chevron-right', 18)}</a>
      </div>

      <div class="panel sleep-hero">
        <div class="sh-ring">${sleepRing(r, 150)}<div class="sh-rating" style="color:${q.color}">${q.label}</div></div>
        <div class="sh-body">
          <div class="sh-metrics">
            <div class="metric"><span class="label">Schlafdauer</span><span class="value">${H().fmtDur(r.asleep).replace(' min', '<small>min</small>').replace(' h ', '<small>h</small> ')}</span></div>
            <div class="metric"><span class="label">Im Bett</span><span class="value">${clock(r.bed)}<small class="dash">–</small>${clock(r.wake)}</span></div>
            <div class="metric"><span class="label">Effizienz</span><span class="value">${Math.round(r.efficiency * 100)}<small>%</small></span></div>
            <div class="metric"><span class="label">Ruhepuls</span><span class="value">${r.hr?.resting ?? '–'}<small>bpm</small></span></div>
          </div>
          <p class="sh-feedback">${icon('info-circle', 18)}<span>${esc(r.feedback)}</span></p>
        </div>
      </div>

      <div class="sleep-grid">
        <div class="panel">
          <div class="panel-head"><h3>Schlafphasen</h3><small>geschätzt aus Puls und Bewegung</small></div>
          <div class="panel-pad">
            <div class="hyp-wrap">
              <div class="hyp-labels">${STAGE_ORDER.map((k) => `<span>${H().STAGES[k].label}</span>`).join('')}</div>
              <canvas id="hyp" class="hypnogram"></canvas>
            </div>
            <div class="stage-tiles">${stageTiles}</div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Faktoren</h3><small>Einfluss auf den Schlafwert</small></div>
          <div class="factors">
            ${r.factors.map((f) => `
              <div class="factor">
                <div class="f-text"><b>${f.label}</b><small>${esc(f.value)}</small></div>
                <span class="pill q-${f.quality}">${f.rating}</span>
                <i class="f-bar"><i class="q-${f.quality}" style="width:${f.score}%"></i></i>
              </div>`).join('')}
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Puls im Schlaf</h3>${icon('heart', 18, 'muted')}</div>
          <div class="panel-pad">
            <div class="hr-metrics">
              <div class="metric sm"><span class="label">Niedrigster</span><span class="value">${r.hr?.min ?? '–'}<small>bpm</small></span></div>
              <div class="metric sm"><span class="label">Durchschnitt</span><span class="value">${r.hr?.avg ?? '–'}<small>bpm</small></span></div>
              <div class="metric sm"><span class="label">Absenkung</span><span class="value">${r.hr?.dip != null ? Math.round(r.hr.dip) : '–'}<small>%</small></span></div>
            </div>
            <canvas id="hr" class="sleep-hr"></canvas>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Letzte 7 Nächte</h3><small>Ø Schlafwert ${avg}</small></div>
          <div class="panel-pad">${historySVG(nights, r.date)}</div>
        </div>
      </div>

      <div class="sleep-foot">
        <p class="hint">Schlafphasen werden aus Pulsverlauf und Schlafstatus der Uhr geschätzt. Das ist keine medizinische Messung.</p>
        <button class="btn sm ghost danger" id="del">${icon('trash', 16)}Diese Nacht löschen</button>
      </div>
    </section>`;

  const draw = () => {
    drawHypnogram(view.querySelector('#hyp'), r);
    drawSleepHr(view.querySelector('#hr'), r);
  };
  draw();
  const ro = new ResizeObserver(draw);
  view.querySelectorAll('canvas').forEach((c) => ro.observe(c));
  const pull = view.querySelector('#pull');
  if (pull) pull.onclick = () => pullAndRender(view, { toast, confirmDialog }, pull);
  view.querySelector('#del').onclick = async () => {
    if (!(await confirmDialog(`${nightTitle(r.date)} löschen?`))) return;
    await sleepDb.remove(r.date);
    toast('Nacht gelöscht');
    if (location.hash === '#/schlaf') renderSleep(view, { toast, confirmDialog }); else location.hash = '#/schlaf';
  };
  // ResizeObserver beim Verlassen der Seite lösen
  const stop = () => { ro.disconnect(); window.removeEventListener('hashchange', stop); };
  window.addEventListener('hashchange', stop);
}

async function pullAndRender(view, helpers, btn) {
  btn.disabled = true;
  try {
    const n = await pullSleep();
    helpers.toast(n ? `${n} ${n === 1 ? 'neuer Schlafbericht' : 'neue Schlafberichte'}` : 'Keine neuen Schlafberichte. Auf der Uhr zuerst synchronisieren.', n ? 'ok' : '');
    if (n) { location.hash = '#/schlaf'; return renderSleep(view, helpers); }
  } catch (e) { helpers.toast(`Relay nicht erreichbar: ${e.message}`, 'error'); }
  btn.disabled = false;
}

/** Sieben Beispielnächte bis heute erzeugen und analysieren */
export async function loadDemoWeek() {
  const reports = [];
  const today = new Date(); today.setHours(12, 0, 0, 0);
  for (let k = 6; k >= 0; k--) {
    const d = new Date(today); d.setDate(d.getDate() - k);
    const raw = H().demoNight(d, 4100 + d.getDate() * 7 + d.getMonth() * 31);
    const rep = H().analyze({ ...raw, history: reports.slice(-7) });
    if (rep && rep.wake < Date.now()) { rep.source = 'demo'; reports.push(rep); await sleepDb.put(rep); }
  }
  return reports.length;
}
