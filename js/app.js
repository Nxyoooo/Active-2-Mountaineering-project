// Matterwatch – App-Steuerung: Shell, Routing, Übersicht, Detailansicht, Import, Eintragen, Aufzeichnen
import { db, gearDb, newId } from './db.js';
import { parseAny, toGPX, IMPORT_EXT } from './parsers.js';
import { analyze, BEST_VERT } from './geo.js';
import { SPORTS, sportOf, sportBadge, sportOptions, guessSportFromStats } from './sports.js';
import { fillElevations } from './elevation.js';
import { buildDemos, demoExtras } from './demo.js';
import { createMap, setBasemap, setExaggeration, Player, BASEMAPS, COLOR_MODES, preloadMapLib } from './map3d.js';
import { ElevationProfile, drawWeekly, routeSVG } from './charts.js';
import { Recorder } from './recorder.js';
import { renderSettings } from './settings.js';
import { renderStats } from './stats.js';
import { renderGear, defaultGearFor, gearOptions, gearBadge, gearUsage } from './gear.js';
import { ZONES, zoneTimes, zoneBounds, loadOf, kcalOf, loadRating, LOAD_LABEL, fitnessSeries, formLabel } from './training.js';
import { icon } from './icons.js';
import { logoMark, logoFull } from './brand.js';
import { applyTheme } from './theme.js';
import { prefs, savePrefs } from './prefs.js';
import { $, mv, metric, toast, modal, confirmDialog, download, fileName, rpeField, bindRpe, RPE_LABELS } from './ui.js';
import { fmtDist, fmtDuration, fmtDurationShort, fmtSportSpeed, fmtSpeed, fmtEle, fmtDate, fmtDateTime, fmtNum, esc } from './format.js';

const view = $('#view');
let cleanup = null;
let feedFilter = 'all';
let feedQuery = '';
let feedLimit = 30;
let navToken = 0; // erhöht sich bei jedem Seitenwechsel – verhindert, dass alte Ansichten nachträglich Karten erzeugen
applyTheme();

const speedOf = (s, v) => fmtSportSpeed(s, v);
const hasDistance = (a) => (a.stats?.distance || 0) > 50;

// ---------------- Aktivitäten anlegen ----------------
async function createActivity({ id = null, name, sport, description = '', points, source = 'import', rpe = null, gearId }) {
  if (points.length < 2) throw new Error('Zu wenige GPS-Punkte.');
  if (points.filter((p) => p.ele != null).length < points.length * 0.5) {
    await fillElevations(points, { overwrite: false }).catch(() => {});
  }
  let an = analyze(points, sportOf(sport).speed || 2);
  if (!sport) {
    const s = an.summary;
    sport = guessSportFromStats(s.avgSpeed, s.distance > 0 ? s.elevationGain / (s.distance / 1000) : 0);
    an = analyze(points, sportOf(sport).speed);
  }
  const startTime = points.find((p) => p.time)?.time || Date.now();
  if (!name) name = autoName(sport, startTime);
  const act = {
    id: id || newId(), name, sport, description, source, rpe,
    gearId: gearId === undefined ? await defaultGearFor(sport) : gearId,
    startTime, createdAt: Date.now(),
    points: points.map((p) => ({ lat: p.lat, lon: p.lon, ele: p.ele ?? null, time: an.hasTime ? p.time : null, hr: p.hr || null, cad: p.cad || null, power: p.power || null })),
    stats: an.summary,
  };
  await db.put(act);
  return act;
}

function autoName(sport, t) {
  const h = new Date(t).getHours();
  const tod = h < 11 ? 'Morgen' : h < 14 ? 'Mittag' : h < 18 ? 'Nachmittag' : 'Abend';
  return `${sportOf(sport).label} am ${tod}`;
}

/** Aktivität ohne GPS (Halle, Kraft, Yoga …) oder nachgetragen */
async function createManual({ id = null, name, sport, startTime, duration, distance = 0, gain = 0, avgHr = null, maxHr = null, hrHist = null, rpe = null, description = '', gearId, source = 'manual' }) {
  if (!(duration > 0)) throw new Error('Bitte eine Dauer angeben.');
  const act = {
    id: id || newId(), manual: true, name: name || autoName(sport, startTime), sport, description, source, rpe,
    gearId: gearId === undefined ? await defaultGearFor(sport) : gearId,
    startTime, createdAt: Date.now(),
    stats: {
      distance, duration, movingTime: duration, elevationGain: gain, elevationLoss: 0, maxEle: null, minEle: null,
      avgSpeed: distance > 0 ? distance / duration : 0, maxSpeed: null, avgHr, maxHr, hrHist,
      vam: null, climbTime: 0, descTime: 0, best: {}, pointCount: 0,
    },
  };
  await db.put(act);
  return act;
}

async function importFiles(files) {
  const list = [...files].filter((f) => IMPORT_EXT.test(f.name));
  if (!list.length) { toast('Bitte GPX-, TCX- oder FIT-Dateien auswählen.', 'error'); return; }
  let last = null, ok = 0;
  for (const f of list) {
    try {
      const parsed = await parseAny(f);
      if (parsed.points.length >= 2) {
        last = await createActivity({ ...parsed, name: parsed.name || null });
      } else if (parsed.session || parsed.allPoints?.length) {
        last = await createManual(fitToManual(parsed));
      } else throw new Error('Keine Trackpunkte gefunden.');
      ok++;
    } catch (e) {
      console.error(e);
      toast(`${f.name}: ${e.message}`, 'error');
    }
  }
  if (ok) {
    toast(ok === 1 ? `„${last.name}“ importiert` : `${ok} Aktivitäten importiert`, 'ok');
    location.hash = ok === 1 ? `#/activity/${last.id}` : '#/';
    if (ok > 1) route();
  }
}

// FIT-Datei ohne GPS (z. B. Krafttraining, Laufband, Indoor-Rad): Summen aus der Session, Puls aus den Records
function fitToManual(p) {
  const s = p.session || {};
  const recs = (p.allPoints || []).filter((r) => r.time);
  const start = s.start || recs[0]?.time || Date.now();
  const duration = s.timer || s.elapsed || (recs.length > 1 ? (recs.at(-1).time - recs[0].time) / 1000 : 0);
  let hrHist = null;
  for (let i = 1; i < recs.length; i++) {
    const h = recs[i].hr; if (!(h > 30)) continue;
    const dt = Math.min(30, (recs[i].time - recs[i - 1].time) / 1000); if (dt <= 0) continue;
    hrHist ||= {}; const bin = Math.floor(h / 5) * 5; hrHist[bin] = Math.round((hrHist[bin] || 0) + dt);
  }
  const hrs = recs.map((r) => r.hr).filter((h) => h > 30);
  return {
    name: p.name, sport: p.sport || 'other', startTime: start, duration,
    distance: s.distance || recs.at(-1)?.dist || 0, gain: s.ascent || 0,
    avgHr: s.avgHr || (hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null),
    maxHr: s.maxHr || (hrs.length ? Math.max(...hrs) : null), hrHist, source: 'import',
  };
}

export async function loadDemos(btn) {
  const label = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.textContent = 'Lade Gelände …'; }
  try {
    const { gear, manual } = demoExtras();
    for (const g of gear) if (!(await gearDb.get(g.id))) await gearDb.put(g);
    const demos = await buildDemos();
    for (const d of demos) await createActivity({ ...d, source: 'demo' });
    for (const m of manual) await createManual({ ...m, source: 'demo' });
    toast(`${demos.length + manual.length} Demo-Aktivitäten geladen`, 'ok');
    location.hash = '#/';
    route();
  } catch (e) {
    toast(`Demo fehlgeschlagen: ${e.message}`, 'error');
    if (btn) { btn.disabled = false; btn.innerHTML = label; }
  }
}

// ---------------- Shell ----------------
const NAV = [
  { href: '#/', ic: 'layout-dashboard', label: 'Übersicht' },
  { href: '#/record', ic: 'player-record', label: 'Aufzeichnen' },
  { href: '#/stats', ic: 'chart-bar', label: 'Statistik' },
  { href: '#/gear', ic: 'backpack', label: 'Ausrüstung' },
  { href: '#/settings', ic: 'settings', label: 'Einstellungen' },
];

function buildShell() {
  $('#brand-side').innerHTML = logoFull(30);
  $('#brand-top').innerHTML = logoMark(28);
  $('#sidenav').innerHTML = NAV.map((n) => `<a class="navlink" href="${n.href}">${icon(n.ic, 20)}<span>${n.label}</span></a>`).join('');
  $('#tabbar').innerHTML = NAV.map((n) => `<a class="tab" href="${n.href}">${icon(n.ic, 22)}<span>${n.label === 'Einstellungen' ? 'Mehr' : n.label}</span></a>`).join('');
  $('#btn-import').innerHTML = `${icon('upload', 18)}Datei importieren`;
  $('#btn-add').innerHTML = `${icon('circle-plus', 18)}Aktivität eintragen`;
  $('#btn-import-m').innerHTML = icon('upload', 22);
  $('#btn-add-m').innerHTML = icon('circle-plus', 22);
}

function setNav(h, title) {
  const key = h.startsWith('#/activity') ? '#/' : h;
  document.querySelectorAll('.navlink, .tab').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === key));
  $('#page-title').textContent = title;
  document.title = title === 'Übersicht' ? 'Matterwatch' : `${title} · Matterwatch`;
  const recording = recorder.state.status !== 'idle';
  document.querySelectorAll('[href="#/record"]').forEach((a) => {
    a.querySelector('.dot')?.remove();
    if (recording) a.insertAdjacentHTML('beforeend', '<i class="dot" title="Aufzeichnung läuft"></i>');
  });
}

// ---------------- Router ----------------
async function route() {
  cleanup?.(); cleanup = null;
  navToken++;
  window.scrollTo(0, 0);
  const h = location.hash || '#/';
  const m = h.match(/^#\/activity\/(.+)$/);
  if (m) { setNav(h, 'Aktivität'); return renderDetail(decodeURIComponent(m[1])); }
  if (h === '#/record') { setNav(h, 'Aufzeichnen'); return renderRecord(); }
  if (h === '#/stats') { setNav(h, 'Statistik'); document.body.dataset.view = 'stats'; return renderStats(view, { rerender: route }); }
  if (h === '#/gear') { setNav(h, 'Ausrüstung'); document.body.dataset.view = 'gear'; return renderGear(view, { rerender: route }); }
  if (h === '#/settings') { setNav(h, 'Einstellungen'); document.body.dataset.view = 'settings'; return renderSettings(view, { toast, confirmDialog, download, loadDemos, rerender: route }); }
  // Alte Links auf entfernte Seiten (Uhr, Schlaf) landen in der Übersicht
  if (h !== '#/' && h !== '#') history.replaceState(null, '', '#/');
  setNav('#/', 'Übersicht');
  return renderFeed();
}

// ---------------- Übersicht ----------------
function weekStart(ms) {
  const d = new Date(ms); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 18 ? 'Guten Tag' : 'Guten Abend';
}

function matches(a, q) {
  if (!q) return true;
  const hay = `${a.name} ${a.description || ''} ${sportOf(a.sport).label}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

async function renderFeed() {
  const [acts, gear] = await Promise.all([db.all(), gearDb.all().catch(() => [])]);
  acts.sort((a, b) => b.startTime - a.startTime);
  document.body.dataset.view = 'feed';
  if (!acts.length) return renderEmpty();

  const thisWeek = weekStart(Date.now());
  const weekActs = acts.filter((a) => a.startTime >= thisWeek);
  const sum = (arr, k) => arr.reduce((s, a) => s + (a.stats[k] || 0), 0);
  const weekDist = sum(weekActs, 'distance'), weekGain = sum(weekActs, 'elevationGain'), weekTime = sum(weekActs, 'movingTime');
  const weeks = [];
  for (let i = 11; i >= 0; i--) {
    const ws = new Date(thisWeek); ws.setDate(ws.getDate() - i * 7);
    const we = new Date(ws); we.setDate(we.getDate() + 7);
    const inWeek = acts.filter((a) => a.startTime >= ws.getTime() && a.startTime < we.getTime());
    weeks.push({ label: `${ws.getDate()}.${ws.getMonth() + 1}.`, value: sum(inWeek, 'movingTime') / 3600, current: i === 0 });
  }
  const bySport = {};
  for (const a of acts) {
    const b = (bySport[a.sport] ||= { n: 0, dist: 0, gain: 0, time: 0 });
    b.n++; b.dist += a.stats.distance || 0; b.gain += a.stats.elevationGain || 0; b.time += a.stats.movingTime || 0;
  }
  const best = (f) => acts.reduce((m, a) => ((f(a) ?? -Infinity) > (m ? f(m) ?? -Infinity : -Infinity) ? a : m), null);
  const fastest = (key, sports) => acts.filter((a) => sports.includes(a.sport) && a.stats.best?.[key])
    .reduce((m, a) => (!m || a.stats.best[key] < m.stats.best[key] ? a : m), null);
  const records = [
    ['Längste Strecke', best((a) => a.stats.distance), (a) => fmtDist(a.stats.distance, 1)],
    ['Meiste Höhenmeter', best((a) => a.stats.elevationGain), (a) => fmtEle(a.stats.elevationGain)],
    ['Höchster Punkt', best((a) => a.stats.maxEle), (a) => fmtEle(a.stats.maxEle)],
    ['Längste Dauer', best((a) => a.stats.movingTime), (a) => fmtDurationShort(a.stats.movingTime)],
    ['Schnellste 5 km (Lauf)', fastest('d5000', ['run', 'trailrun']), (a) => fmtDuration(a.stats.best.d5000)],
    ['Schnellste 1.000 Hm', fastest('v1000', Object.keys(SPORTS).filter((k) => SPORTS[k].climb)), (a) => fmtDuration(a.stats.best.v1000)],
  ].filter((r) => r[1] && (r[0] !== 'Höchster Punkt' || r[1].stats.maxEle != null));
  const filtered = acts.filter((a) => (feedFilter === 'all' || a.sport === feedFilter) && matches(a, feedQuery));
  const shown = filtered.slice(0, feedLimit);
  const series = fitnessSeries(acts, 14);
  const now = series[series.length - 1];
  const form = formLabel(now.tsb, now.ctl);
  const weekLoad = weekActs.reduce((s, a) => s + loadOf(a).value, 0);
  const use = gearUsage(acts, gear);
  const worn = gear.filter((g) => !g.retired && g.limitKm > 0 && use.get(g.id).dist / 1000 >= g.limitKm);
  const goal = (val, target, unit, fmt) => target > 0 ? `
    <div class="goal">
      <div class="goal-row"><span>Wochenziel ${unit}</span><span>${fmt(val)} / ${fmt(target)}</span></div>
      <div class="goal-bar"><i style="width:${Math.min(100, (val / target) * 100).toFixed(1)}%"></i></div>
    </div>` : '';

  view.innerHTML = `
    <section class="page">
      <div class="page-head">
        <div><div class="eyebrow">${new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</div><h1>${greeting()}</h1></div>
        <div class="actions">
          <button class="btn" data-act="add">${icon('circle-plus', 18)}Eintragen</button>
          <a class="btn primary" href="#/record">${icon('player-record', 18)}Aufzeichnen</a>
        </div>
      </div>

      <div class="hero-week">
        <div class="hero-inner">
          <div><div class="eyebrow">Diese Woche</div><h2>${weekActs.length ? `${weekActs.length} ${weekActs.length === 1 ? 'Aktivität' : 'Aktivitäten'}` : 'Noch keine Aktivität'}</h2></div>
          <div class="hero-metrics">
            ${metric('Distanz', fmtDist(weekDist, 1), 'xl')}
            ${metric('Zeit', fmtDurationShort(weekTime), 'xl')}
            ${metric('Höhenmeter', fmtEle(weekGain), 'xl')}
            ${metric('Belastung', fmtNum(weekLoad), 'xl')}
          </div>
          ${goal(weekDist / 1000, prefs.goalKm, 'Distanz', (v) => `${fmtNum(v, v < 10 ? 1 : 0)} km`)}
          ${goal(weekGain, prefs.goalGain, 'Höhenmeter', (v) => `${fmtNum(v)} m`)}
          ${goal(weekTime / 3600, prefs.goalHours, 'Zeit', (v) => `${fmtNum(v, 1)} h`)}
        </div>
      </div>

      <div class="overview">
        <div>
          <div class="toolbar">
            <label class="search">${icon('search', 16)}<input type="search" id="q" placeholder="Aktivitäten suchen" value="${esc(feedQuery)}" aria-label="Aktivitäten suchen"></label>
          </div>
          <div class="chips feed-chips">
            <button class="chip ${feedFilter === 'all' ? 'on' : ''}" data-f="all">Alle</button>
            ${Object.keys(bySport).sort((a, b) => bySport[b].n - bySport[a].n).map((k) => `<button class="chip ${feedFilter === k ? 'on' : ''}" data-f="${k}">${icon(sportOf(k).ic, 16)}${sportOf(k).label}</button>`).join('')}
          </div>
          <div class="cards" id="cards">
            ${shown.map(cardHTML).join('') || `<p class="muted">${feedQuery ? 'Keine Treffer.' : 'Keine Aktivitäten in dieser Sportart.'}</p>`}
          </div>
          ${filtered.length > shown.length ? `<div class="more"><button class="btn" id="more">${icon('plus', 18)}Weitere ${Math.min(30, filtered.length - shown.length)} von ${filtered.length - shown.length} anzeigen</button></div>` : ''}
          ${acts.some((a) => a.source === 'demo') ? '<p class="hint center">Demo-Aktivitäten kannst du in der Detailansicht oder unter Einstellungen löschen.</p>' : ''}
        </div>
        <aside class="side-col">
          ${worn.length ? `
          <a class="panel gear-alert" href="#/gear">
            ${icon('alert-triangle', 22)}
            <span><b>${worn.length === 1 ? esc(worn[0].name) : `${worn.length} Ausrüstungsteile`}</b><small>Verschleißgrenze erreicht – Zeit für Ersatz?</small></span>
          </a>` : ''}
          <a class="panel form-mini" href="#/stats">
            <div class="fm-head"><span class="eyebrow">Form</span><span class="form-badge sm ${form.tone}">${esc(form.label)}</span></div>
            <div class="fm-metrics">
              ${metric('Fitness', fmtNum(now.ctl))}
              ${metric('Ermüdung', fmtNum(now.atl))}
              ${metric('Form', `${now.tsb >= 0 ? '+' : ''}${fmtNum(now.tsb)}`)}
            </div>
          </a>
          <div class="panel">
            <div class="panel-head"><h3>Letzte 12 Wochen</h3><small>Stunden</small></div>
            <div class="panel-pad"><canvas class="weekly" id="weekly"></canvas></div>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>Persönliche Rekorde</h3>${icon('trophy', 18, 'muted')}</div>
            <div class="records">
              ${records.map(([label, a, f]) => `<a href="#/activity/${encodeURIComponent(a.id)}"><span>${label}<small>${esc(a.name)}</small></span><b>${mv(f(a))}</b></a>`).join('')}
            </div>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>Gesamt nach Sportart</h3><a class="link" href="#/stats">Statistik</a></div>
            <ul class="totals">
              ${Object.entries(bySport).sort((a, b) => b[1].time - a[1].time).map(([k, v]) => `
                <li>${sportBadge(k, 'sm')}
                <span class="t-name">${sportOf(k).label}<small>${v.n} ${v.n === 1 ? 'Aktivität' : 'Aktivitäten'}</small></span>
                <span class="t-val">${v.dist > 100 ? mv(fmtDist(v.dist, 0)) : mv(fmtDurationShort(v.time))}<small>${v.gain > 0 ? `${fmtEle(v.gain)} hoch` : `${v.dist > 100 ? fmtDurationShort(v.time) : ''}`}</small></span></li>`).join('')}
            </ul>
          </div>
        </aside>
      </div>
    </section>`;

  const canvas = $('#weekly');
  const redraw = () => drawWeekly(canvas, weeks);
  redraw();
  const ro = new ResizeObserver(redraw); ro.observe(canvas);
  cleanup = () => ro.disconnect();
  view.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { feedFilter = b.dataset.f; feedLimit = 30; renderFeed(); }));
  view.querySelector('[data-act=add]').onclick = () => manualDialog();
  const q = $('#q');
  let qt;
  q.oninput = () => {
    clearTimeout(qt);
    qt = setTimeout(() => {
      feedQuery = q.value.trim(); feedLimit = 30;
      const list = acts.filter((a) => (feedFilter === 'all' || a.sport === feedFilter) && matches(a, feedQuery));
      $('#cards').innerHTML = list.slice(0, feedLimit).map(cardHTML).join('') || '<p class="muted">Keine Treffer.</p>';
      view.querySelector('.more')?.remove();
    }, 150);
  };
  const more = view.querySelector('#more');
  if (more) more.onclick = () => { const y = window.scrollY; feedLimit += 30; renderFeed().then(() => window.scrollTo(0, y)); };
}

function renderEmpty() {
  view.innerHTML = `
    <section class="empty-hero">
      <div class="empty-inner">
        ${logoMark(64)}
        <h1>Deine Touren. In 3D.</h1>
        <p>Importiere GPX-, TCX- oder FIT-Dateien aus Garmin, Komoot, Alpenverein aktiv, Suunto, Wahoo oder Strava, zeichne direkt auf oder trage Training ohne GPS ein. Jede Tour spielst du danach auf einer 3D-Satellitenkarte ab.</p>
        <div class="empty-actions">
          <button class="btn primary lg" data-act="import">${icon('upload', 20)}Datei importieren</button>
          <button class="btn lg" data-act="add">${icon('circle-plus', 20)}Eintragen</button>
          <button class="btn lg" data-act="demo">${icon('mountain', 20)}Demo laden</button>
        </div>
        <p class="hint">Dateien kannst du auch einfach auf die Seite ziehen.</p>
      </div>
    </section>`;
  view.querySelector('[data-act=import]').onclick = () => $('#file-input').click();
  view.querySelector('[data-act=add]').onclick = () => manualDialog();
  view.querySelector('[data-act=demo]').onclick = (e) => loadDemos(e.currentTarget);
}

function cardHTML(a) {
  const s = sportOf(a.sport), st = a.stats;
  const preview = a.preview || [];
  const stats = hasDistance(a) ? `
          ${metric('Distanz', fmtDist(st.distance))}
          ${metric('Zeit', fmtDuration(st.movingTime))}
          ${metric(s.pace ? 'Ø Pace' : 'Ø Tempo', speedOf(s, st.avgSpeed))}
          ${metric('Aufstieg', fmtEle(st.elevationGain))}` : `
          ${metric('Zeit', fmtDuration(st.movingTime))}
          ${metric('Belastung', fmtNum(loadOf(a).value))}
          ${metric('Kalorien', `${fmtNum(kcalOf(a))} kcal`)}
          ${metric(st.avgHr ? 'Ø Puls' : 'Anstrengung', st.avgHr ? `${st.avgHr} bpm` : a.rpe ? `${a.rpe}/10` : '–')}`;
  return `
    <a class="card" href="#/activity/${encodeURIComponent(a.id)}">
      <div class="card-head">
        ${sportBadge(a.sport)}
        <div class="card-titles">
          <div class="card-title">${esc(a.name)}</div>
          <div class="card-sub">${s.label} · ${fmtDateTime(a.startTime)}${a.manual ? ' · ohne GPS' : ''}</div>
        </div>
      </div>
      <div class="card-body">
        <div class="card-stats">${stats}</div>
        <div class="card-route ${preview.length ? '' : 'no-map'}" style="--c:${s.color}">${preview.length ? routeSVG(preview, s.color, 100) : icon(s.ic, 34)}</div>
        <span class="card-chev">${icon('chevron-right', 20)}</span>
      </div>
    </a>`;
}

// ---------------- Bausteine Detailansicht ----------------
function zonesHTML(hrHist) {
  const t = zoneTimes(hrHist);
  if (!t) return '';
  const total = t.reduce((a, b) => a + b, 0) || 1;
  const b = zoneBounds();
  return `
    <div class="section-title"><h2>Pulszonen</h2><small>max. Puls ${prefs.hrMax} bpm · <a href="#/settings">ändern</a></small></div>
    <div class="zone-bar">${t.map((s, i) => s > 0 ? `<i style="width:${(s / total * 100).toFixed(2)}%;background:${ZONES[i].color}" title="${ZONES[i].label}: ${fmtDurationShort(s)}"></i>` : '').join('')}</div>
    <ul class="zones">${ZONES.map((z, i) => `
      <li><i style="background:${z.color}"></i><span>${z.label}<small>${b[i]}${b[i + 1] ? `–${b[i + 1] - 1}` : '+'} bpm</small></span>
      <b>${fmtDurationShort(t[i])}</b><em>${Math.round(t[i] / total * 100)} %</em></li>`).join('')}
    </ul>`;
}

function bestHTML(act) {
  const b = act.stats.best || {};
  const label = { d1000: '1 km', d5000: '5 km', d10000: '10 km', d21097: 'Halbmarathon', d42195: 'Marathon' };
  const s = sportOf(act.sport);
  const rows = [];
  if (s.pace || ['ride', 'gravel', 'mtb', 'ebike'].includes(act.sport)) {
    for (const k of Object.keys(label)) if (b[k]) rows.push([label[k], fmtDuration(b[k])]);
  }
  if (s.climb) for (const v of BEST_VERT) if (b[`v${v}`]) rows.push([`${fmtNum(v)} Hm am Stück`, `${fmtDuration(b[`v${v}`])} · ${fmtNum(v / b[`v${v}`] * 3600)} Hm/h`]);
  if (!rows.length) return '';
  return `<div class="section-title"><h2>Bestzeiten in dieser Aktivität</h2></div>
    <div class="stat-table one">${rows.map(([l, v]) => `<div>${l}<b>${mv(v)}</b></div>`).join('')}</div>`;
}

function effortHTML(act) {
  const ld = loadOf(act);
  const k = kcalOf(act);
  return `
    <div class="effort">
      <div><span>Belastung</span><b>${fmtNum(ld.value)}</b><small>${loadRating(ld.value)} · ${LOAD_LABEL[ld.source]}</small></div>
      <div><span>Kalorien</span><b>${fmtNum(k)}<small> kcal</small></b><small>geschätzt</small></div>
      <div><span>Anstrengung</span><b>${act.rpe ? `${act.rpe}<small>/10</small>` : '–'}</b><small>${act.rpe ? RPE_LABELS[act.rpe] : 'unter „Bearbeiten“'}</small></div>
    </div>`;
}

// ---------------- Detail ----------------
const PLAY = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M7.5 4.8v14.4c0 .8.9 1.3 1.6.8l11-7.2c.6-.4.6-1.2 0-1.6l-11-7.2c-.7-.5-1.6 0-1.6.8z" fill="currentColor"/></svg>';
const PAUSE = '<svg viewBox="0 0 24 24" width="24" height="24"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/></svg>';

async function renderDetail(id) {
  const token = navToken;
  const act = await db.getFull(id);
  if (token !== navToken) return;
  if (!act) { view.innerHTML = `<section class="page"><h1>Aktivität nicht gefunden</h1><p><a class="btn" href="#/">Zur Übersicht</a></p></section>`; return; }
  if (act.manual || act.points.length < 2) return renderManualDetail(act, token);
  document.body.dataset.view = 'detail';
  const s = sportOf(act.sport);
  const an = analyze(act.points, s.speed || 2);
  const st = an.summary;
  // Ältere Aktivitäten bekommen die neuen Kennzahlen (Bestzeiten, Pulszonen, Aufstiegsrate) beim ersten Öffnen
  if (!act.stats.best) { act.stats = st; const { points, ...meta } = act; db.put(meta).catch(() => {}); }
  const hasHr = act.points.some((p) => p.hr);
  const gearHtml = await gearBadge(act.gearId);
  if (token !== navToken) return;
  $('#page-title').textContent = act.name;

  view.innerHTML = `
    <section class="detail">
      <div class="map-wrap">
        <div id="map"></div>
        <div class="hud ovl" id="hud">
          ${metric('Zeit', '0:00', '', 'data-h="time"')}
          ${metric('Distanz', '0 m', '', 'data-h="dist"')}
          ${metric('Höhe', '–', '', 'data-h="ele"')}
          ${metric(s.pace ? 'Pace' : 'Tempo', '–', '', 'data-h="speed"')}
          ${metric('Steigung', '–', '', 'data-h="grade"')}
          ${hasHr ? metric('Puls', '–', '', 'data-h="hr"') : ''}
        </div>
        <div class="map-tools">
          <select id="sel-basemap" title="Kartenstil">${Object.entries(BASEMAPS).map(([k, v]) => `<option value="${k}" ${prefs.basemap === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <select id="sel-color" title="Spur einfärben">${Object.entries(COLOR_MODES).filter(([k]) => k !== 'hr' || hasHr).map(([k, v]) => `<option value="${k}" ${prefs.color === k ? 'selected' : ''}>Spur: ${v}</option>`).join('')}</select>
          <label class="exag ovl" title="Gelände-Überhöhung">${icon('mountain', 16)}<input type="range" id="exag" min="1" max="3" step="0.1" value="${prefs.exag}"><span id="exag-v">${prefs.exag.toFixed(1)}×</span></label>
          <div class="legend ovl" id="legend" hidden></div>
        </div>
        <div class="loading ovl" id="map-loading"><span class="spinner"></span>Lade 3D-Gelände …</div>
        <div class="player ovl">
          <button class="play-btn" id="btn-play" aria-label="Abspielen">${PLAY}</button>
          <div class="player-mid">
            <input type="range" id="scrub" min="0" max="1000" value="0" aria-label="Zeitleiste">
            <div class="player-row">
              <span id="clock" class="clock">0:00 / ${fmtDuration(st.duration)}</span>
              <div class="player-opts">
                <select id="sel-cam" title="Kamera">
                  <option value="follow">Verfolgen</option>
                  <option value="orbit">Orbit</option>
                  <option value="overview">Übersicht</option>
                  <option value="free">Frei</option>
                </select>
                <select id="sel-rate" title="Geschwindigkeit">${Player.RATES.map((r) => `<option value="${r}">${r}×</option>`).join('')}</select>
                <button class="btn sm" id="btn-video" title="Wiedergabe als Video aufnehmen">${icon('video', 16)}Video</button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <aside class="side">
        <div class="side-head">
          <a href="#/" class="back">${icon('arrow-left', 16)}Übersicht</a>
          <div class="title-row">
            ${sportBadge(act.sport, 'lg')}
            <div>
              <h1>${esc(act.name)}</h1>
              <div class="muted">${s.label} · ${fmtDate(act.startTime)}${an.hasTime ? ', ' + new Date(act.startTime).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr' : ''}</div>
            </div>
          </div>
          ${gearHtml ? `<div class="meta-row">${gearHtml}</div>` : ''}
          ${act.description ? `<p class="desc">${esc(act.description)}</p>` : ''}
        </div>
        <div class="side-body">
          <div class="primary-stats">
            ${metric('Distanz', fmtDist(st.distance))}
            ${metric('Zeit', fmtDuration(st.movingTime))}
            ${metric('Aufstieg', fmtEle(st.elevationGain))}
          </div>
          <div class="stat-table">
            <div>${s.pace ? 'Ø Pace' : 'Ø Tempo'}<b>${mv(speedOf(s, st.avgSpeed))}</b></div>
            <div>Gesamtzeit<b>${fmtDuration(st.duration)}</b></div>
            <div>Abstieg<b>${mv(fmtEle(st.elevationLoss))}</b></div>
            <div>Max. Tempo<b>${mv(fmtSpeed(st.maxSpeed))}</b></div>
            <div>Höchster Punkt<b>${mv(fmtEle(st.maxEle))}</b></div>
            <div>Tiefster Punkt<b>${mv(fmtEle(st.minEle))}</b></div>
            ${st.vam ? `<div title="Ø Höhenmeter pro Stunde in Anstiegen">Aufstiegsrate<b>${fmtNum(st.vam)}<small>Hm/h</small></b></div><div>Zeit im Anstieg<b>${fmtDurationShort(st.climbTime)}</b></div>` : ''}
            ${st.avgHr ? `<div>Ø Puls<b>${st.avgHr}<small>bpm</small></b></div><div>Max. Puls<b>${st.maxHr}<small>bpm</small></b></div>` : ''}
          </div>
          ${an.hasTime ? '' : '<p class="hint">Diese Datei enthält keine Zeitstempel. Die Zeiten sind aus einem typischen Tempo geschätzt.</p>'}
          ${effortHTML(act)}
          <div class="section-title"><h2>Höhenprofil</h2><small>Klicken oder ziehen zum Spulen</small></div>
          <canvas id="profile" class="profile"></canvas>
          ${zonesHTML(st.hrHist)}
          ${bestHTML(act)}
          ${an.splits.length > 1 ? `
          <div class="section-title"><h2>Splits</h2></div>
          <table class="splits">
            <thead><tr><th>km</th><th>${s.pace ? 'Pace' : 'Tempo'}</th><th></th><th>Höhe</th></tr></thead>
            <tbody>${splitsHTML(an.splits, s)}</tbody>
          </table>` : ''}
          <div class="action-row">
            <button class="btn sm" data-act="edit">${icon('pencil', 16)}Bearbeiten</button>
            <button class="btn sm" data-act="gpx">${icon('download', 16)}GPX</button>
            <button class="btn sm" data-act="dem" title="Höhenwerte aus dem Geländemodell neu berechnen">${icon('mountain', 16)}Höhen korrigieren</button>
            <button class="btn sm ghost danger" data-act="delete">${icon('trash', 16)}Löschen</button>
          </div>
        </div>
      </aside>
    </section>`;

  const first = act.points[0];
  let player = null, profile = null, recorderStop = null, map = null;
  const hud = {};
  view.querySelectorAll('[data-h]').forEach((el) => (hud[el.dataset.h] = el));
  const scrub = $('#scrub'), clock = $('#clock'), btnPlay = $('#btn-play');
  let scrubbing = false;

  const onUpdate = (state) => {
    hud.time.innerHTML = mv(fmtDuration(state.time));
    hud.dist.innerHTML = mv(fmtDist(state.dist));
    hud.ele.innerHTML = mv(fmtEle(state.ele));
    hud.speed.innerHTML = mv(speedOf(s, state.speed));
    hud.grade.innerHTML = mv(`${(state.grade * 100).toFixed(0)} %`);
    if (hud.hr) hud.hr.textContent = state.hr ? `${Math.round(state.hr)}` : '–';
    clock.textContent = `${fmtDuration(state.time)} / ${fmtDuration(st.duration)}`;
    if (!scrubbing) scrub.value = Math.round(state.progress * 1000);
    profile?.setCursor(state.dist);
  };
  const setPlayIcon = (playing) => {
    btnPlay.innerHTML = playing ? PAUSE : PLAY;
    btnPlay.setAttribute('aria-label', playing ? 'Pause' : 'Abspielen');
  };

  profile = new ElevationProfile($('#profile'), an, {
    color: s.color, pace: s.pace, paceUnit: s.paceUnit,
    onSeek: (d) => { if (player) player.seek(player.timeAtDist(d)); },
  });
  profile.draw();

  // Wiedergabe pausieren, wenn der Tab im Hintergrund ist (spart Akku)
  const onVisibility = () => { if (document.hidden && player?.playing) { player.pause(); setPlayIcon(false); } };
  document.addEventListener('visibilitychange', onVisibility);
  cleanup = () => {
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('keydown', onKey);
    recorderStop?.();
    player?.destroy(); profile?.destroy(); map?.remove();
  };

  function applyColor() {
    const g = player?.setColorMode(prefs.color);
    const lg = $('#legend');
    if (!g) { lg.hidden = true; return; }
    const unit = { speed: (v) => speedOf(s, v), grade: (v) => `${Math.round(v * 100)} %`, ele: fmtEle, hr: (v) => `${Math.round(v)} bpm` }[prefs.color];
    lg.hidden = false;
    lg.innerHTML = `<span>${unit(g.lo)}</span><i></i><span>${unit(g.hi)}</span>`;
  }

  const togglePlay = () => {
    if (!player) return;
    if (!player.playing && player.camMode !== $('#sel-cam').value) player.camMode = $('#sel-cam').value;
    setPlayIcon(player.toggle());
  };
  btnPlay.onclick = togglePlay;
  scrub.addEventListener('input', () => { scrubbing = true; player?.seek((scrub.value / 1000) * player.total); });
  scrub.addEventListener('change', () => { scrubbing = false; });
  $('#sel-rate').onchange = (e) => player?.setRate(Number(e.target.value));
  $('#sel-cam').onchange = (e) => player?.setCamMode(e.target.value);
  $('#sel-basemap').onchange = (e) => { prefs.basemap = e.target.value; savePrefs(); if (map) setBasemap(map, prefs.basemap); };
  $('#sel-color').onchange = (e) => { prefs.color = e.target.value; savePrefs(); applyColor(); };
  $('#exag').oninput = (e) => {
    prefs.exag = Number(e.target.value); savePrefs();
    $('#exag-v').textContent = `${prefs.exag.toFixed(1)}×`;
    if (map) setExaggeration(map, prefs.exag);
  };
  const videoBtn = $('#btn-video');
  videoBtn.onclick = () => {
    if (!player) return;
    if (recorderStop) { recorderStop(); return; }
    recorderStop = startVideo(map, act, player, () => {
      recorderStop = null; videoBtn.classList.remove('rec'); videoBtn.innerHTML = `${icon('video', 16)}Video`; setPlayIcon(false);
    });
    if (recorderStop) { videoBtn.classList.add('rec'); videoBtn.innerHTML = `${icon('player-stop', 16)}Stopp`; setPlayIcon(true); }
  };

  function onKey(e) {
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range') return;
    if ($('#modal-root').childElementCount) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    if (e.code === 'ArrowRight' && player) player.seek(player.t + player.total * 0.02);
    if (e.code === 'ArrowLeft' && player) player.seek(player.t - player.total * 0.02);
  }
  document.addEventListener('keydown', onKey);

  view.querySelector('.action-row').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    const a = btn?.dataset.act;
    if (a === 'gpx') download(`${fileName(act.name)}.gpx`, toGPX(act));
    if (a === 'delete' && await confirmDialog(`„${act.name}“ wirklich löschen?`)) {
      await db.remove(act.id); toast('Aktivität gelöscht'); location.hash = '#/';
    }
    if (a === 'edit') editDialog(act);
    if (a === 'dem') {
      const label = btn.innerHTML;
      btn.disabled = true; btn.textContent = 'Berechne …';
      const ok = await fillElevations(act.points, { overwrite: true }).catch(() => false);
      if (!ok) { toast('Geländemodell nicht erreichbar.', 'error'); btn.disabled = false; btn.innerHTML = label; return; }
      act.stats = analyze(act.points, s.speed || 2).summary;
      await db.put(act); toast('Höhen aus dem Geländemodell übernommen', 'ok'); route();
    }
  });

  // Karte zuletzt laden – Seitenleiste und Bedienung sind sofort benutzbar
  try { map = await createMap($('#map'), { center: [first.lon, first.lat], zoom: 12 }); }
  catch (e) { toast(e.message, 'error'); return; }
  if (token !== navToken) { map.remove(); return; }

  map.on('load', () => {
    setBasemap(map, prefs.basemap);
    setExaggeration(map, prefs.exag);
    player = new Player(map, act, an, {
      onUpdate,
      onEnd: () => { setPlayIcon(false); recorderStop?.(); },
      onCamMode: (m) => { $('#sel-cam').value = m; },
    });
    $('#sel-rate').value = player.rate;
    applyColor();
    player.fit(true);
    player.camMode = 'overview';
    $('#sel-cam').value = 'follow';
    player.refresh();
    map.once('idle', () => $('#map-loading')?.remove());
    setTimeout(() => $('#map-loading')?.remove(), 6000);
  });
}

async function renderManualDetail(act, token) {
  document.body.dataset.view = 'manual';
  const s = sportOf(act.sport), st = act.stats;
  const gearHtml = await gearBadge(act.gearId);
  if (token !== navToken) return;
  $('#page-title').textContent = act.name;
  view.innerHTML = `
    <section class="page narrow">
      <a href="#/" class="back">${icon('arrow-left', 16)}Übersicht</a>
      <div class="panel manual-head" style="--c:${s.color}">
        <div class="title-row">
          ${sportBadge(act.sport, 'lg')}
          <div>
            <h1>${esc(act.name)}</h1>
            <div class="muted">${s.label} · ${fmtDate(act.startTime)}, ${new Date(act.startTime).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr · ohne GPS</div>
          </div>
        </div>
        ${gearHtml ? `<div class="meta-row">${gearHtml}</div>` : ''}
        ${act.description ? `<p class="desc">${esc(act.description)}</p>` : ''}
        <div class="manual-metrics">
          ${metric('Dauer', fmtDuration(st.movingTime), 'lg')}
          ${hasDistance(act) ? metric('Distanz', fmtDist(st.distance), 'lg') : ''}
          ${hasDistance(act) ? metric(s.pace ? 'Ø Pace' : 'Ø Tempo', speedOf(s, st.avgSpeed), 'lg') : ''}
          ${st.elevationGain > 0 ? metric('Aufstieg', fmtEle(st.elevationGain), 'lg') : ''}
          ${st.avgHr ? metric('Ø Puls', `${st.avgHr} bpm`, 'lg') : ''}
          ${st.maxHr ? metric('Max. Puls', `${st.maxHr} bpm`, 'lg') : ''}
        </div>
        ${effortHTML(act)}
        ${zonesHTML(st.hrHist)}
        <div class="action-row">
          <button class="btn sm" data-act="edit">${icon('pencil', 16)}Bearbeiten</button>
          <button class="btn sm ghost danger" data-act="delete">${icon('trash', 16)}Löschen</button>
        </div>
      </div>
    </section>`;
  view.querySelector('.action-row').addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'edit') manualDialog(act);
    if (a === 'delete' && await confirmDialog(`„${act.name}“ wirklich löschen?`)) {
      await db.remove(act.id); toast('Aktivität gelöscht'); location.hash = '#/';
    }
  });
}

function splitsHTML(splits, s) {
  const speeds = splits.map((x) => x.distance / x.time);
  const max = Math.max(...speeds);
  return splits.map((x, i) => {
    const v = speeds[i];
    return `<tr><td>${Number.isInteger(x.km) ? x.km : x.km.toFixed(1).replace('.', ',')}</td>
      <td>${speedOf(s, v)}</td>
      <td class="bar-cell"><i style="width:${Math.round((v / max) * 100)}%;background:${s.color}"></i></td>
      <td class="${x.eleDiff >= 0 ? 'up' : 'down'}">${x.eleDiff >= 0 ? '+' : ''}${Math.round(x.eleDiff)} m</td></tr>`;
  }).join('');
}

async function editDialog(act) {
  const gear = await gearDb.all().catch(() => []);
  modal(`
    <h2>Aktivität bearbeiten</h2>
    <label class="field">Name<input id="e-name" value="${esc(act.name)}" maxlength="120"></label>
    <div class="field-row">
      <label class="field">Sportart<select id="e-sport">${sportOptions(act.sport)}</select></label>
      <label class="field">Ausrüstung<select id="e-gear">${gearOptions(gear, act.gearId)}</select></label>
    </div>
    ${rpeField('e-rpe', act.rpe)}
    <label class="field">Beschreibung<textarea id="e-desc" rows="3" maxlength="1000">${esc(act.description || '')}</textarea></label>
    <div class="modal-actions"><button class="btn ghost" data-a="cancel">Abbrechen</button><button class="btn primary" data-a="save">Speichern</button></div>`,
  (m, close) => {
    const getRpe = bindRpe(m, 'e-rpe');
    m.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'cancel') close();
      if (a === 'save') {
        act.name = $('#e-name', m).value.trim() || act.name;
        act.description = $('#e-desc', m).value.trim();
        act.gearId = $('#e-gear', m).value || null;
        act.rpe = getRpe();
        if (act.sport !== $('#e-sport', m).value) {
          act.sport = $('#e-sport', m).value;
          act.stats = analyze(act.points, sportOf(act.sport).speed || 2).summary;
        }
        const { points, ...meta } = act; // Spur bleibt unverändert – nur Metadaten schreiben
        await db.put(meta); close(); toast('Gespeichert', 'ok'); route();
      }
    });
  });
}

const pad2 = (n) => String(n).padStart(2, '0');
function toLocalInput(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Aktivität ohne GPS eintragen oder bearbeiten */
async function manualDialog(act = null) {
  const gear = await gearDb.all().catch(() => []);
  const st = act?.stats || {};
  const sport = act?.sport || 'strength';
  const start = act?.startTime || (() => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() - 1); return d.getTime(); })();
  const dur = st.movingTime || 3600;
  modal(`
    <h2>${act ? 'Aktivität bearbeiten' : 'Aktivität eintragen'}</h2>
    <p class="muted small">Für Training ohne GPS – Halle, Kraft, Yoga, Bouldern – oder um eine Tour nachzutragen.</p>
    <div class="field-row">
      <label class="field">Sportart<select id="m-sport">${sportOptions(sport)}</select></label>
      <label class="field">Start<input id="m-start" type="datetime-local" value="${toLocalInput(start)}"></label>
    </div>
    <label class="field">Name<input id="m-name" value="${esc(act?.name || '')}" maxlength="120" placeholder="${esc(autoName(sport, start))}"></label>
    <div class="field-row">
      <label class="field">Dauer<span class="dur-in"><input id="m-h" type="number" min="0" max="99" value="${Math.floor(dur / 3600)}" aria-label="Stunden"> h <input id="m-min" type="number" min="0" max="59" value="${Math.round(dur % 3600 / 60)}" aria-label="Minuten"> min</span></label>
      <label class="field" id="m-dist-f">Distanz (km)<input id="m-dist" type="number" min="0" step="0.01" value="${st.distance ? +(st.distance / 1000).toFixed(2) : ''}" placeholder="optional"></label>
      <label class="field" id="m-gain-f">Aufstieg (m)<input id="m-gain" type="number" min="0" step="10" value="${st.elevationGain || ''}" placeholder="optional"></label>
    </div>
    <div class="field-row">
      <label class="field">Ø Puls<input id="m-avghr" type="number" min="30" max="230" value="${st.avgHr || ''}" placeholder="optional"></label>
      <label class="field">Max. Puls<input id="m-maxhr" type="number" min="30" max="240" value="${st.maxHr || ''}" placeholder="optional"></label>
      <label class="field">Ausrüstung<select id="m-gear">${gearOptions(gear, act ? act.gearId : null)}</select></label>
    </div>
    ${rpeField('m-rpe', act?.rpe)}
    <label class="field">Beschreibung<textarea id="m-desc" rows="2" maxlength="1000" placeholder="z. B. Übungen, Sätze, Routen">${esc(act?.description || '')}</textarea></label>
    <div class="modal-actions"><button class="btn ghost" data-a="cancel">Abbrechen</button><button class="btn primary" data-a="save">Speichern</button></div>`,
  async (m, close) => {
    const q = (s) => $(s, m);
    const getRpe = bindRpe(m, 'm-rpe');
    let gearTouched = !!act;
    q('#m-gear').onchange = () => { gearTouched = true; };
    const syncSport = async () => {
      const k = q('#m-sport').value, sp = sportOf(k);
      q('#m-dist-f').classList.toggle('dim', sp.gps === false && !['treadmill', 'indoorride'].includes(k));
      q('#m-gain-f').classList.toggle('dim', !sp.climb);
      q('#m-name').placeholder = autoName(k, new Date(q('#m-start').value).getTime() || Date.now());
      if (!gearTouched) q('#m-gear').value = (await defaultGearFor(k)) || '';
    };
    q('#m-sport').onchange = syncSport;
    syncSport();
    m.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'cancel') close();
      if (a !== 'save') return;
      const num = (s) => { const v = Number(q(s).value); return Number.isFinite(v) && v > 0 ? v : 0; };
      const duration = num('#m-h') * 3600 + num('#m-min') * 60;
      if (!duration) { toast('Bitte eine Dauer angeben.', 'error'); q('#m-min').focus(); return; }
      const startTime = new Date(q('#m-start').value).getTime() || Date.now();
      try {
        const saved = await createManual({
          id: act?.id, sport: q('#m-sport').value, startTime, duration,
          name: q('#m-name').value.trim() || null,
          distance: num('#m-dist') * 1000, gain: num('#m-gain'),
          avgHr: num('#m-avghr') || null, maxHr: num('#m-maxhr') || null,
          hrHist: act?.stats?.hrHist || null,
          rpe: getRpe(), description: q('#m-desc').value.trim(),
          gearId: q('#m-gear').value || null, source: act?.source || 'manual',
        });
        close(); toast(act ? 'Gespeichert' : 'Aktivität eingetragen', 'ok');
        if (location.hash === `#/activity/${saved.id}`) route(); else location.hash = `#/activity/${saved.id}`;
      } catch (err) { toast(err.message, 'error'); }
    });
  });
}

// Wiedergabe als WebM/MP4-Video aufnehmen (zeichnet die Karten-Leinwand auf)
function startVideo(map, act, player, onDone) {
  const canvas = map.getCanvas();
  if (!canvas.captureStream || !window.MediaRecorder) { toast('Video-Aufnahme wird von diesem Browser nicht unterstützt.', 'error'); return null; }
  const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(canvas.captureStream(30), { mimeType, videoBitsPerSecond: 8_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    const ext = (mimeType || '').includes('mp4') ? 'mp4' : 'webm';
    download(`${fileName(act.name)}.${ext}`, new Blob(chunks, { type: mimeType }));
    toast('Video gespeichert', 'ok');
  };
  player.setVideoMode(true);
  player.seek(0);
  if (player.camMode === 'overview' || player.camMode === 'free') player.camMode = 'follow';
  player.play();
  rec.start(500);
  toast('Aufnahme läuft und endet automatisch am Ziel');
  let stopped = false;
  return () => {
    if (stopped) return; stopped = true;
    player.pause();
    player.setVideoMode(false);
    if (rec.state !== 'inactive') rec.stop();
    onDone();
  };
}

// ---------------- Aufzeichnen ----------------
const recorder = new Recorder();

async function renderRecord() {
  document.body.dataset.view = 'record';
  view.innerHTML = `
    <section class="record">
      <div class="map-wrap"><div id="map"></div></div>
      <div class="rec-panel">
        <div class="rec-status" id="rec-status"></div>
        <div class="rec-fields">
          ${metric('Zeit', '0:00', 'full', 'id="r-time"')}
          ${metric('Distanz', '0 m', '', 'id="r-dist"')}
          ${metric('<span id="r-speed-l">Ø Pace</span>', '–', '', 'id="r-speed"')}
          ${metric('Höhe', '–', '', 'id="r-ele"')}
          ${metric('Aufstieg', '0 m', '', 'id="r-gain"')}
          ${metric('GPS-Genauigkeit', '–', 'full', 'id="r-acc"')}
        </div>
        <div class="rec-controls">
          <label class="field" id="r-sport-wrap" style="margin:0">Sportart<select id="r-sport">${sportOptions(recorder.state.sport, (k, s) => s.gps !== false)}</select></label>
          <div class="rec-buttons" id="rec-buttons"></div>
          <p class="hint">Browser zeichnen nur zuverlässig auf, solange die Seite offen und der Bildschirm an ist. Die Karte ist beim Aufzeichnen 2D, das spart Akku. Für lange Touren besser mit Uhr oder Handy-App aufzeichnen und als GPX/FIT importieren.</p>
        </div>
      </div>
    </section>`;

  const token = navToken;
  let meMarker = null, centered = false, map = null, previewWatch = null;
  cleanup = () => {
    recorder.onUpdate = null;
    if (previewWatch != null) navigator.geolocation.clearWatch(previewWatch);
    meMarker?.remove(); map?.remove();
  };
  function line(pts) { return { type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map((p) => [p.lon, p.lat]) } }; }

  if ('geolocation' in navigator && recorder.state.status === 'idle') {
    previewWatch = navigator.geolocation.watchPosition((pos) => {
      recorder.current = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, ele: pos.coords.altitude };
      update(recorder);
    }, (err) => { recorder.error = err.code === 1 ? 'Standortzugriff verweigert. Bitte im Browser erlauben.' : null; update(recorder); }, { enableHighAccuracy: true });
  }

  let drawnPoints = -1;
  function update(r) {
    if (document.hidden) return; // im Hintergrund nichts zeichnen – die Aufzeichnung läuft trotzdem weiter
    const st = r.state;
    const sp = sportOf(st.status === 'idle' ? $('#r-sport')?.value : st.sport);
    $('#r-time').innerHTML = mv(fmtDuration(r.elapsed));
    $('#r-dist').innerHTML = mv(fmtDist(st.distance));
    const avg = r.elapsed > 0 ? st.distance / r.elapsed : 0;
    $('#r-speed-l').textContent = sp.pace ? 'Ø Pace' : 'Ø Tempo';
    $('#r-speed').innerHTML = mv(speedOf(sp, avg));
    $('#r-ele').innerHTML = mv(fmtEle(r.current?.ele ?? st.points.at(-1)?.ele));
    $('#r-gain').innerHTML = mv(fmtEle(st.gain || 0));
    $('#r-acc').innerHTML = r.current?.acc ? mv(`±${Math.round(r.current.acc)} m`) : '–';
    $('#r-sport-wrap').hidden = st.status !== 'idle';
    const status = $('#rec-status');
    status.className = `rec-status ${st.status === 'idle' ? (r.current ? 'ready' : '') : st.status}`;
    status.textContent = r.error || ({ idle: r.current ? 'GPS bereit' : 'Suche GPS-Signal …', recording: 'Aufnahme läuft', paused: 'Pausiert' }[st.status]);
    const btns = $('#rec-buttons');
    if (btns.dataset.s !== st.status) {
      btns.dataset.s = st.status;
      btns.innerHTML = {
        idle: `<button class="btn primary" data-r="start">${icon('player-record', 20)}Start</button>`,
        recording: `<button class="btn" data-r="pause">${icon('player-pause', 20)}Pause</button><button class="btn danger solid" data-r="finish">${icon('player-stop', 20)}Beenden</button>`,
        paused: `<button class="btn primary" data-r="resume">${icon('player-play', 20)}Weiter</button><button class="btn danger solid" data-r="finish">${icon('player-stop', 20)}Beenden</button>`,
      }[st.status];
    }
    // Spur nur übergeben, wenn ein neuer Punkt dazukam (sonst würde die Karte jede Sekunde neu rechnen)
    if (map?.getSource('rec') && st.points.length !== drawnPoints) { drawnPoints = st.points.length; map.getSource('rec').setData(line(st.points)); }
    const c = r.current;
    if (c && map?.loaded()) {
      if (!meMarker) {
        const el = document.createElement('div'); el.className = 'me-dot';
        meMarker = new window.maplibregl.Marker({ element: el }).setLngLat([c.lon, c.lat]).addTo(map);
      } else meMarker.setLngLat([c.lon, c.lat]);
      if (!centered) { map.jumpTo({ center: [c.lon, c.lat], zoom: 16 }); centered = true; }
      else if (st.status === 'recording') {
        // nur nachführen, wenn der Punkt das mittlere Drittel verlässt – ohne Animation
        const p = map.project([c.lon, c.lat]), cv = map.getCanvas();
        const w = cv.clientWidth, h = cv.clientHeight;
        if (Math.abs(p.x - w / 2) > w / 6 || Math.abs(p.y - h / 2) > h / 6) map.jumpTo({ center: [c.lon, c.lat] });
      }
    }
  }

  $('#rec-buttons').addEventListener('click', async (e) => {
    const a = e.target.closest('[data-r]')?.dataset.r;
    try {
      if (a === 'start') {
        if (previewWatch != null) { navigator.geolocation.clearWatch(previewWatch); previewWatch = null; }
        recorder.start($('#r-sport').value);
      }
      if (a === 'pause') recorder.pause();
      if (a === 'resume') recorder.resume();
      if (a === 'finish') { recorder.pause(); finishDialog(); }
      setNav('#/record', 'Aufzeichnen');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#r-sport').onchange = () => update(recorder);

  recorder.onUpdate = update;
  update(recorder);

  // Karte zuletzt laden – Bedienung und Messwerte stehen sofort bereit
  // Beim Aufzeichnen 2D ohne Gelände: die Karte bleibt stundenlang offen, 3D würde viel Akku kosten
  try { map = await createMap($('#map'), { zoom: 15, pitch: 0, bearing: 0 }); }
  catch (e) { toast(e.message, 'error'); return; }
  if (token !== navToken) { map.remove(); return; }
  map.on('load', () => {
    setBasemap(map, prefs.basemap); map.setTerrain(null);
    map.addSource('rec', { type: 'geojson', data: line([]) });
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1a8fe3';
    map.addLayer({ id: 'rec-line', type: 'line', source: 'rec', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': accent, 'line-width': 5 } });
    update(recorder);
  });
}

async function finishDialog() {
  const st = recorder.state;
  const gear = await gearDb.all().catch(() => []);
  const defGear = await defaultGearFor(st.sport);
  modal(`
    <h2>Aktivität speichern</h2>
    <p class="muted">${fmtDist(st.distance)} · ${fmtDuration(recorder.elapsed)} · ${st.points.length} GPS-Punkte</p>
    <label class="field">Name<input id="f-name" placeholder="${esc(autoName(st.sport, Date.now()))}"></label>
    <div class="field-row">
      <label class="field">Sportart<select id="f-sport">${sportOptions(st.sport)}</select></label>
      <label class="field">Ausrüstung<select id="f-gear">${gearOptions(gear, defGear)}</select></label>
    </div>
    ${rpeField('f-rpe', null)}
    <label class="field">Beschreibung<textarea id="f-desc" rows="2"></textarea></label>
    <div class="modal-actions">
      <button class="btn ghost danger" data-a="discard">Verwerfen</button>
      <button class="btn ghost" data-a="back">Weiter aufzeichnen</button>
      <button class="btn primary" data-a="save">Speichern</button>
    </div>`,
  (m, close) => {
    const getRpe = bindRpe(m, 'f-rpe');
    m.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'back') { close(); recorder.resume(); }
      if (a === 'discard' && await confirmDialog('Aufzeichnung wirklich verwerfen?', 'Verwerfen')) { recorder.discard(); route(); }
      if (a === 'save') {
        if (recorder.state.points.length < 2) { toast('Noch keine GPS-Punkte aufgezeichnet.', 'error'); return; }
        const name = $('#f-name', m).value.trim() || null;
        const sport = $('#f-sport', m).value;
        const description = $('#f-desc', m).value.trim();
        const gearId = $('#f-gear', m).value || null;
        const rpe = getRpe();
        const res = recorder.finish();
        close();
        try {
          const act = await createActivity({ name, sport, description, points: res.points, source: 'recording', rpe, gearId });
          toast('Aktivität gespeichert', 'ok');
          location.hash = `#/activity/${act.id}`;
        } catch (err) { toast(err.message, 'error'); }
      }
    });
  });
}

// Ältere Aktivitäten im Hintergrund um Bestzeiten, Pulszonen und Aufstiegsrate ergänzen
async function upgradeStats() {
  const old = (await db.all()).filter((a) => !a.manual && a.pointCount >= 2 && !a.stats?.best);
  for (const m of old) {
    await new Promise((r) => (window.requestIdleCallback || setTimeout)(r));
    const full = await db.getFull(m.id);
    if (!full?.points?.length) continue;
    const { points, ...meta } = full;
    meta.stats = analyze(points, sportOf(meta.sport).speed || 2).summary;
    await db.put(meta);
  }
}

// ---------------- Start ----------------
buildShell();
window.addEventListener('hashchange', route);
window.addEventListener('themechange', () => { if (!location.hash.startsWith('#/activity')) route(); });
const openImport = () => $('#file-input').click();
$('#btn-import').onclick = openImport;
$('#btn-import-m').onclick = openImport;
$('#btn-add').onclick = () => manualDialog();
$('#btn-add-m').onclick = () => manualDialog();
$('#file-input').onchange = (e) => { importFiles(e.target.files); e.target.value = ''; };

let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { dragDepth++; document.body.classList.add('dragging'); } });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging');
  if (e.dataTransfer?.files?.length) importFiles(e.dataTransfer.files);
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Startbildschirm: einmal pro Sitzung, mindestens 1,6 s, Tippen überspringt
const splash = $('#splash');
const splashStart = performance.now();
function hideSplash() {
  if (!splash || splash.classList.contains('hide')) return;
  splash.classList.add('hide');
  try { sessionStorage.setItem('hf-splash', '1'); } catch { /* egal */ }
  setTimeout(() => splash.remove(), 700);
}
splash?.addEventListener('click', hideSplash);

await route();
preloadMapLib();
setTimeout(() => upgradeStats().catch(() => {}), 2500);
if (recorder.state.status !== 'idle' && location.hash !== '#/record') {
  toast('Eine Aufzeichnung läuft noch. Unter „Aufzeichnen“ fortsetzen.');
}
if (document.documentElement.classList.contains('no-splash')) splash?.remove();
else setTimeout(hideSplash, Math.max(0, 1600 - (performance.now() - splashStart)));
