// Seite „Statistik“: Jahresbilanz, Kalender-Heatmap, Monate, Fitness & Form, Bestzeiten, Gipfel, Serien
import { db } from './db.js';
import { sportOf, sportBadge } from './sports.js';
import { icon } from './icons.js';
import { BEST_VERT } from './geo.js';
import { fitnessSeries, formLabel, kcalOf, dayKey, startOfDay } from './training.js';
import { fmtDist, fmtDuration, fmtDurationShort, fmtEle, fmtNum, fmtDate, esc } from './format.js';
import { metric, mv } from './ui.js';

const state = { year: null, sport: 'all', metric: 'dist' };
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const DIST_LABEL = { 1000: '1 km', 5000: '5 km', 10000: '10 km', 21097: 'Halbmarathon', 42195: 'Marathon' };
const BEST_GROUPS = [
  { label: 'Laufen', sports: ['run', 'trailrun'], dists: [1000, 5000, 10000, 21097, 42195] },
  { label: 'Rad', sports: ['ride', 'gravel', 'mtb', 'ebike'], dists: [5000, 10000, 42195] },
];
const DAY = 86400000;

const METRICS = {
  dist: { label: 'Distanz', get: (a) => (a.stats?.distance || 0) / 1000, fmt: (v) => `${fmtNum(v, v < 10 ? 1 : 0)} km` },
  time: { label: 'Zeit', get: (a) => (a.stats?.movingTime || 0) / 3600, fmt: (v) => `${fmtNum(v, v < 10 ? 1 : 0)} h` },
  gain: { label: 'Höhenmeter', get: (a) => a.stats?.elevationGain || 0, fmt: (v) => `${fmtNum(v)} m` },
};

export async function renderStats(view, { rerender }) {
  const all = (await db.all()).sort((a, b) => a.startTime - b.startTime);
  if (!all.length) {
    view.innerHTML = `<section class="page narrow"><div class="page-head"><div><h1>Statistik</h1></div></div>
      <div class="panel empty-panel">${icon('chart-bar', 40, 'muted')}<h2>Noch keine Daten</h2><p>Sobald du Aktivitäten importierst oder aufzeichnest, erscheinen hier Jahresbilanz, Bestzeiten und deine Form.</p><a class="btn primary" href="#/">Zur Übersicht</a></div></section>`;
    return;
  }
  const years = [...new Set(all.map((a) => new Date(a.startTime).getFullYear()))].sort((a, b) => b - a);
  if (!years.includes(state.year)) state.year = years.includes(new Date().getFullYear()) ? new Date().getFullYear() : years[0];
  const sportsUsed = [...new Set(all.map((a) => a.sport))];
  if (state.sport !== 'all' && !sportsUsed.includes(state.sport)) state.sport = 'all';
  const bySport = state.sport === 'all' ? all : all.filter((a) => a.sport === state.sport);
  const inYear = (a, y) => new Date(a.startTime).getFullYear() === y;
  const acts = bySport.filter((a) => inYear(a, state.year));
  const prev = bySport.filter((a) => inYear(a, state.year - 1));

  const sum = (arr, f) => arr.reduce((s, a) => s + f(a), 0);
  const days = new Set(acts.map((a) => dayKey(a.startTime)));
  const totals = {
    n: acts.length,
    dist: sum(acts, (a) => a.stats?.distance || 0),
    time: sum(acts, (a) => a.stats?.movingTime || 0),
    gain: sum(acts, (a) => a.stats?.elevationGain || 0),
    kcal: sum(acts, (a) => kcalOf(a)),
    days: days.size,
  };
  const prevDist = sum(prev, (a) => a.stats?.distance || 0), prevTime = sum(prev, (a) => a.stats?.movingTime || 0);
  const delta = (now, before) => before > 0 ? `<span class="delta ${now >= before ? 'up' : 'down'}">${now >= before ? '+' : '−'}${Math.abs(Math.round((now / before - 1) * 100))} % zu ${state.year - 1}</span>` : '';

  // Fitness/Form: alle Sportarten zusammen
  const series = fitnessSeries(all, 120);
  const now = series[series.length - 1];
  const form = formLabel(now.tsb, now.ctl);
  const week7 = series.slice(-7).reduce((s, d) => s + d.load, 0);

  view.innerHTML = `
    <section class="page">
      <div class="page-head keep">
        <div><div class="eyebrow">Statistik</div><h1>${state.year}${state.sport !== 'all' ? ` · ${sportOf(state.sport).label}` : ''}</h1></div>
        <div class="actions">
          <select id="st-year" aria-label="Jahr">${years.map((y) => `<option ${y === state.year ? 'selected' : ''}>${y}</option>`).join('')}</select>
          <select id="st-sport" aria-label="Sportart"><option value="all">Alle Sportarten</option>${sportsUsed.map((k) => `<option value="${k}" ${k === state.sport ? 'selected' : ''}>${sportOf(k).label}</option>`).join('')}</select>
        </div>
      </div>

      <div class="panel totals-grid">
        ${metric('Aktivitäten', String(totals.n), 'lg')}
        ${metric('Distanz', fmtDist(totals.dist, 0), 'lg')}
        ${metric('Zeit', fmtDurationShort(totals.time), 'lg')}
        ${metric('Höhenmeter', fmtEle(totals.gain), 'lg')}
        ${metric('Aktive Tage', String(totals.days), 'lg')}
        ${metric('Kalorien', `${fmtNum(totals.kcal)} kcal`, 'lg')}
        <div class="totals-delta">${delta(totals.dist, prevDist) || delta(totals.time, prevTime)}</div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>Aktivitätskalender</h3><small>Farbe = Trainingszeit pro Tag</small></div>
        <div class="panel-pad heat-wrap">${heatmap(acts, state.year)}</div>
      </div>

      <div class="stats-grid">
        <div class="panel">
          <div class="panel-head"><h3>Monate</h3>
            <div class="segmented sm" id="st-metric">${Object.entries(METRICS).map(([k, m]) => `<button data-m="${k}" class="${state.metric === k ? 'on' : ''}">${m.label}</button>`).join('')}</div>
          </div>
          <div class="panel-pad">${monthBars(acts, prev, state.year)}</div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Fitness & Form</h3><small>letzte 120 Tage, alle Sportarten</small></div>
          <div class="panel-pad">
            <div class="form-row">
              ${metric('Fitness', fmtNum(now.ctl), '', 'title="Ø Belastung der letzten 6 Wochen"')}
              ${metric('Ermüdung', fmtNum(now.atl), '', 'title="Ø Belastung der letzten Woche"')}
              ${metric('Form', `${now.tsb >= 0 ? '+' : ''}${fmtNum(now.tsb)}`)}
              ${metric('Belastung 7 Tage', fmtNum(week7))}
            </div>
            <div class="form-badge ${form.tone}">${esc(form.label)}</div>
            ${fitnessChart(series)}
            <p class="hint">Belastung = Trainingsimpuls je Einheit, aus Puls (Profil in den Einstellungen), sonst aus Anstrengung und Dauer geschätzt. Fitness ist der gleitende 42-Tage-Schnitt, Ermüdung der 7-Tage-Schnitt, Form die Differenz.</p>
          </div>
        </div>
      </div>

      <div class="stats-grid">
        <div class="panel">
          <div class="panel-head"><h3>Nach Sportart</h3><small>${state.year}, Anteil an der Zeit</small></div>
          ${sportShare(state.sport === 'all' ? acts : all.filter((a) => inYear(a, state.year)))}
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Serien</h3>${icon('flame', 18, 'muted')}</div>
          ${streaks(bySport)}
        </div>
      </div>

      <div class="stats-grid">
        <div class="panel">
          <div class="panel-head"><h3>Bestzeiten</h3>${icon('trophy', 18, 'muted')}</div>
          ${bestTable(bySport)}
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Höchste Punkte</h3>${icon('mountain', 18, 'muted')}</div>
          ${summits(bySport)}
        </div>
      </div>
    </section>`;

  const $ = (s) => view.querySelector(s);
  $('#st-year').onchange = (e) => { state.year = Number(e.target.value); rerender(); };
  $('#st-sport').onchange = (e) => { state.sport = e.target.value; rerender(); };
  $('#st-metric').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { state.metric = b.dataset.m; rerender(); } };
}

// ---- Kalender-Heatmap (Wochen als Spalten, Mo–So als Zeilen) ----
function heatmap(acts, year) {
  const per = new Map();
  for (const a of acts) {
    const k = dayKey(a.startTime);
    const e = per.get(k) || { min: 0, n: 0, first: a, names: [] };
    e.min += (a.stats?.movingTime || 0) / 60; e.n++; e.names.push(a.name);
    per.set(k, e);
  }
  const jan1 = new Date(year, 0, 1);
  const start = new Date(jan1); start.setDate(1 - ((jan1.getDay() + 6) % 7));
  const cell = 13, gap = 3, top = 16, left = 22;
  let rects = '', months = '';
  let col = 0;
  const today = startOfDay(Date.now());
  for (let d = new Date(start); d.getFullYear() <= year; col++) {
    for (let r = 0; r < 7; r++, d.setDate(d.getDate() + 1)) {
      if (d.getFullYear() !== year) continue;
      if (d.getDate() === 1) months += `<text x="${left + col * (cell + gap)}" y="10" class="hm-m">${MONTHS[d.getMonth()]}</text>`;
      const e = per.get(dayKey(d.getTime()));
      const lvl = !e ? 0 : e.min < 30 ? 1 : e.min < 75 ? 2 : e.min < 150 ? 3 : 4;
      const future = d.getTime() > today;
      const title = `${d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })}${e ? `: ${e.n} × · ${fmtDurationShort(e.min * 60)} – ${e.names.slice(0, 3).join(', ')}` : ''}`;
      const rect = `<rect x="${left + col * (cell + gap)}" y="${top + r * (cell + gap)}" width="${cell}" height="${cell}" rx="3" class="hm l${lvl}${future ? ' fut' : ''}"><title>${esc(title)}</title></rect>`;
      rects += e ? `<a href="#/activity/${encodeURIComponent(e.first.id)}">${rect}</a>` : rect;
    }
  }
  const w = left + col * (cell + gap), h = top + 7 * (cell + gap);
  const wd = ['Mo', '', 'Mi', '', 'Fr', '', ''].map((t, i) => t ? `<text x="0" y="${top + i * (cell + gap) + 10}" class="hm-m">${t}</text>` : '').join('');
  return `<svg class="heatmap" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Aktivitätskalender ${year}">${months}${wd}${rects}</svg>
    <div class="hm-legend">weniger <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> mehr</div>`;
}

// ---- Monatsbalken mit Vorjahr ----
function monthBars(acts, prev, year) {
  const m = METRICS[state.metric];
  const cur = new Array(12).fill(0), old = new Array(12).fill(0);
  for (const a of acts) cur[new Date(a.startTime).getMonth()] += m.get(a);
  for (const a of prev) old[new Date(a.startTime).getMonth()] += m.get(a);
  const max = Math.max(1e-9, ...cur, ...old);
  const W = 560, H = 210, pad = { l: 8, r: 8, t: 22, b: 22 };
  const bw = (W - pad.l - pad.r) / 12;
  const y = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  let s = '';
  const curMonth = new Date().getFullYear() === year ? new Date().getMonth() : 11;
  cur.forEach((v, i) => {
    const x = pad.l + i * bw;
    if (old[i] > 0) s += `<line x1="${x + bw * 0.15}" x2="${x + bw * 0.85}" y1="${y(old[i])}" y2="${y(old[i])}" class="mb-prev"><title>${MONTHS[i]} ${year - 1}: ${m.fmt(old[i])}</title></line>`;
    const bh = Math.max(v > 0 ? 2 : 0, H - pad.b - y(v));
    s += `<rect x="${x + bw * 0.2}" y="${H - pad.b - bh}" width="${bw * 0.6}" height="${bh}" rx="3" class="mb ${i === curMonth ? 'cur' : ''}"><title>${MONTHS[i]} ${year}: ${m.fmt(v)}</title></rect>`;
    if (v > 0 && v >= max * 0.15) s += `<text x="${x + bw / 2}" y="${H - pad.b - bh - 5}" class="mb-v">${esc(m.fmt(v).replace(/ (km|h|m)$/, ''))}</text>`;
    s += `<text x="${x + bw / 2}" y="${H - 6}" class="mb-l">${MONTHS[i]}</text>`;
  });
  const total = cur.reduce((a, b) => a + b, 0), totalOld = old.reduce((a, b) => a + b, 0);
  return `<svg class="month-bars" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${m.label} pro Monat">${s}</svg>
    <div class="chart-legend"><span><i class="sw cur"></i>${year}: <b>${m.fmt(total)}</b></span>${totalOld ? `<span><i class="sw prev"></i>${year - 1}: ${m.fmt(totalOld)}</span>` : ''}</div>`;
}

// ---- Fitness-Chart ----
function fitnessChart(series) {
  const W = 560, H = 170, pad = { l: 30, r: 8, t: 10, b: 20 };
  const n = series.length;
  const hi = Math.max(10, ...series.map((d) => Math.max(d.ctl, d.atl)));
  const lo = Math.min(0, ...series.map((d) => d.tsb));
  const X = (i) => pad.l + (i / (n - 1)) * (W - pad.l - pad.r);
  const Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const line = (k) => series.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(d[k]).toFixed(1)}`).join('');
  const maxLoad = Math.max(1, ...series.map((d) => d.load));
  let bars = '';
  series.forEach((d, i) => {
    if (!d.load) return;
    const h = (d.load / maxLoad) * (H - pad.t - pad.b) * 0.45;
    bars += `<rect x="${X(i) - 1.5}" y="${Y(lo) - h}" width="3" height="${h}" class="fc-load"><title>${new Date(d.t).toLocaleDateString('de-DE')}: Belastung ${Math.round(d.load)}</title></rect>`;
  });
  let ticks = '';
  series.forEach((d, i) => {
    const dt = new Date(d.t);
    if (dt.getDate() === 1) ticks += `<text x="${X(i)}" y="${H - 5}" class="mb-l">${MONTHS[dt.getMonth()]}</text><line x1="${X(i)}" x2="${X(i)}" y1="${pad.t}" y2="${H - pad.b}" class="fc-grid"/>`;
  });
  const zero = lo < 0 ? `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(0)}" y2="${Y(0)}" class="fc-zero"/>` : '';
  return `<svg class="fitness-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Fitness, Ermüdung und Form">
      ${ticks}${zero}${bars}
      <path d="${line('tsb')}" class="fc-tsb"/><path d="${line('atl')}" class="fc-atl"/><path d="${line('ctl')}" class="fc-ctl"/>
      <text x="${pad.l - 4}" y="${Y(hi) + 8}" class="mb-l" text-anchor="end">${Math.round(hi)}</text><text x="${pad.l - 4}" y="${Y(0) + 3}" class="mb-l" text-anchor="end">0</text>${lo < 0 ? `<text x="${pad.l - 4}" y="${Y(lo)}" class="mb-l" text-anchor="end">−${Math.round(-lo)}</text>` : ''}
    </svg>
    <div class="chart-legend"><span><i class="sw ctl"></i>Fitness</span><span><i class="sw atl"></i>Ermüdung</span><span><i class="sw tsb"></i>Form</span><span><i class="sw load"></i>Tagesbelastung</span></div>`;
}

function sportShare(acts) {
  const by = {};
  for (const a of acts) {
    const b = (by[a.sport] ||= { n: 0, time: 0, dist: 0, gain: 0 });
    b.n++; b.time += a.stats?.movingTime || 0; b.dist += a.stats?.distance || 0; b.gain += a.stats?.elevationGain || 0;
  }
  const total = Object.values(by).reduce((s, b) => s + b.time, 0) || 1;
  const rows = Object.entries(by).sort((a, b) => b[1].time - a[1].time);
  if (!rows.length) return '<p class="muted pad">Keine Aktivitäten in diesem Jahr.</p>';
  return `<ul class="share">${rows.map(([k, b]) => `
    <li>${sportBadge(k, 'sm')}
      <span class="sh-name">${sportOf(k).label}<small>${b.n} × · ${fmtDurationShort(b.time)}${b.dist > 100 ? ` · ${fmtDist(b.dist, 0)}` : ''}${b.gain > 50 ? ` · ${fmtEle(b.gain)} ↑` : ''}</small></span>
      <span class="sh-bar"><i style="width:${(b.time / total * 100).toFixed(1)}%;background:${sportOf(k).color}"></i></span>
      <b class="sh-pct">${Math.round(b.time / total * 100)} %</b>
    </li>`).join('')}</ul>`;
}

function streaks(acts) {
  if (!acts.length) return '<p class="muted pad">Keine Daten.</p>';
  const dayset = new Set(acts.map((a) => startOfDay(a.startTime)));
  const weekOf = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
  const weekset = new Set([...dayset].map(weekOf));
  const longest = (set, step) => {
    const arr = [...set].sort((a, b) => a - b);
    let best = 0, cur = 0, prev = null;
    for (const t of arr) { cur = prev != null && Math.round((t - prev) / step) === 1 ? cur + 1 : 1; best = Math.max(best, cur); prev = t; }
    return best;
  };
  const current = (set, startT, step, move) => {
    let n = 0, t = startT;
    if (!set.has(t)) t = move(t, -1); // heute/diese Woche darf noch fehlen
    while (set.has(t)) { n++; t = move(t, -1); }
    return n;
  };
  const moveDay = (t, k) => { const d = new Date(t); d.setDate(d.getDate() + k); return startOfDay(d.getTime()); };
  const moveWeek = (t, k) => { const d = new Date(t); d.setDate(d.getDate() + 7 * k); return weekOf(d.getTime()); };
  const now = Date.now();
  const rows = [
    ['Wochen in Folge aktiv', current(weekset, weekOf(now), 7 * DAY, moveWeek), longest(weekset, 7 * DAY)],
    ['Tage in Folge aktiv', current(dayset, startOfDay(now), DAY, moveDay), longest(dayset, DAY)],
  ];
  const busiest = [...acts.reduce((m, a) => { const k = weekOf(a.startTime); m.set(k, (m.get(k) || 0) + (a.stats?.movingTime || 0)); return m; }, new Map())].sort((a, b) => b[1] - a[1])[0];
  return `<div class="streaks">${rows.map(([l, c, b]) => `<div class="streak"><span>${l}</span><b>${c}</b><small>Rekord ${b}</small></div>`).join('')}
    ${busiest ? `<div class="streak"><span>Aktivste Woche</span><b>${mv(fmtDurationShort(busiest[1]))}</b><small>ab ${new Date(busiest[0]).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}</small></div>` : ''}</div>`;
}

function bestTable(acts) {
  const sections = [];
  for (const g of BEST_GROUPS) {
    const pool = acts.filter((a) => g.sports.includes(a.sport));
    const rows = g.dists.map((d) => best(pool, `d${d}`)).map((r, i) => r && `<a href="#/activity/${encodeURIComponent(r.a.id)}"><span>${DIST_LABEL[g.dists[i]]}<small>${esc(r.a.name)} · ${fmtDate(r.a.startTime)}</small></span><b>${fmtDuration(r.v)}</b><em>${pace(g.dists[i], r.v, g.label === 'Rad')}</em></a>`).filter(Boolean);
    if (rows.length) sections.push(`<div class="best-sec"><h4>${g.label}</h4>${rows.join('')}</div>`);
  }
  const climbPool = acts.filter((a) => sportOf(a.sport).climb);
  const vrows = BEST_VERT.map((v) => best(climbPool, `v${v}`)).map((r, i) => r && `<a href="#/activity/${encodeURIComponent(r.a.id)}"><span>${fmtNum(BEST_VERT[i])} Hm am Stück<small>${sportOf(r.a.sport).label} · ${esc(r.a.name)}</small></span><b>${fmtDuration(r.v)}</b><em>${fmtNum(BEST_VERT[i] / r.v * 3600)} Hm/h</em></a>`).filter(Boolean);
  if (vrows.length) sections.push(`<div class="best-sec"><h4>Aufstieg</h4>${vrows.join('')}</div>`);
  return sections.length ? `<div class="best">${sections.join('')}</div>` : '<p class="muted pad">Noch keine Bestzeiten. Sie entstehen aus Aktivitäten mit Zeitstempeln (Laufen, Rad, Bergsport).</p>';
}

function best(pool, key) {
  let r = null;
  for (const a of pool) { const v = a.stats?.best?.[key]; if (v && (!r || v < r.v)) r = { a, v }; }
  return r;
}

function pace(d, sec, speed) {
  if (speed) return `${fmtNum(d / sec * 3.6, 1)} km/h`;
  const s = Math.round(sec / (d / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} /km`;
}

function summits(acts) {
  const top = acts.filter((a) => a.stats?.maxEle != null).sort((a, b) => b.stats.maxEle - a.stats.maxEle).slice(0, 6);
  if (!top.length) return '<p class="muted pad">Keine Aktivitäten mit Höhendaten.</p>';
  const max = top[0].stats.maxEle;
  return `<div class="records">${top.map((a) => `<a href="#/activity/${encodeURIComponent(a.id)}"><span>${esc(a.name)}<small>${sportOf(a.sport).label} · ${fmtDate(a.startTime)}</small></span><b>${mv(fmtEle(a.stats.maxEle))}</b></a>`).join('')}</div>
    <p class="hint pad-x">Höchster Punkt aller Zeiten: ${fmtEle(max)}</p>`;
}

