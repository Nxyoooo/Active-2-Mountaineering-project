// Matterwatch – App-Steuerung: Shell, Routing, Ansichten, Import
import './sleep-core.js';
import { db, sleepDb, newId } from './db.js';
import { parseFile, toGPX } from './parsers.js';
import { analyze } from './geo.js';
import { SPORTS, sportOf, sportBadge, guessSportFromStats } from './sports.js';
import { fillElevations } from './elevation.js';
import { buildDemos } from './demo.js';
import { createMap, setBasemap, setExaggeration, Player, BASEMAPS, COLOR_MODES, preloadMapLib } from './map3d.js';
import { ElevationProfile, drawWeekly, routeSVG } from './charts.js';
import { Recorder } from './recorder.js';
import { renderWatch, createRoute, sendRoute, watchConf } from './watch.js';
import { renderSettings } from './settings.js';
import { renderSleep, sleepRing, lastNight, loadDemoWeek } from './sleep.js';
import { icon } from './icons.js';
import { logoMark, logoFull } from './brand.js';
import { applyTheme } from './theme.js';
import { prefs, savePrefs } from './prefs.js';
import { fmtDist, fmtDuration, fmtDurationShort, fmtPace, fmtSpeed, fmtEle, fmtDate, fmtDateTime, esc } from './format.js';

const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
let cleanup = null;
let feedFilter = 'all';
let feedLimit = 30;
let navToken = 0; // erhöht sich bei jedem Seitenwechsel – verhindert, dass alte Ansichten nachträglich Karten erzeugen
applyTheme();

// ---------------- Hilfen ----------------
// „12,34 km“ → Zahl groß, Einheit klein
export function mv(str) {
  const m = String(str).match(/^(.*?\d)\s?([^\d\s:,.–-][^\d]*)$/);
  return m ? `${esc(m[1])}<small>${esc(m[2].trim())}</small>` : esc(str);
}
export function metric(label, value, cls = '', attrs = '') {
  return `<div class="metric ${cls}"><span class="label">${label}</span><span class="value" ${attrs}>${mv(value)}</span></div>`;
}

export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${kind === 'ok' ? icon('check', 18) : kind === 'error' ? icon('alert-triangle', 18) : icon('info-circle', 18)}<span></span>`;
  el.querySelector('span').textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3600);
}

export function modal(html, onMount) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  const close = () => { root.innerHTML = ''; };
  root.firstElementChild.addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) close(); });
  onMount?.(root.querySelector('.modal'), close);
  root.querySelector('input,select,textarea,button')?.focus();
  return close;
}

export function confirmDialog(text, okLabel = 'Löschen') {
  return new Promise((resolve) => {
    modal(`<p class="modal-text">${esc(text)}</p><div class="modal-actions"><button class="btn ghost" data-a="no">Abbrechen</button><button class="btn danger solid" data-a="yes">${esc(okLabel)}</button></div>`,
      (m, close) => m.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a) { close(); resolve(a === 'yes'); }
      }));
  });
}

function sportOptions(selected) {
  return Object.entries(SPORTS).map(([k, s]) => `<option value="${k}" ${k === selected ? 'selected' : ''}>${s.label}</option>`).join('');
}

export function download(name, text, type = 'application/gpx+xml') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const fileName = (s) => s.replace(/[^\p{L}\p{N}\-_ ]/gu, '').trim().replace(/\s+/g, '_') || 'aktivitaet';
const paceOrSpeed = (s, v) => (s.pace ? fmtPace(v) : fmtSpeed(v));

// ---------------- Aktivitäten anlegen ----------------
async function createActivity({ id = null, name, sport, description = '', points, source = 'import' }) {
  if (points.length < 2) throw new Error('Zu wenige GPS-Punkte.');
  if (points.filter((p) => p.ele != null).length < points.length * 0.5) {
    await fillElevations(points, { overwrite: false }).catch(() => {});
  }
  let an = analyze(points, sportOf(sport).speed);
  if (!sport) {
    const s = an.summary;
    sport = guessSportFromStats(s.avgSpeed, s.distance > 0 ? s.elevationGain / (s.distance / 1000) : 0);
    an = analyze(points, sportOf(sport).speed);
  }
  const startTime = points.find((p) => p.time)?.time || Date.now();
  if (!name) {
    const h = new Date(startTime).getHours();
    const tod = h < 11 ? 'Morgen' : h < 14 ? 'Mittag' : h < 18 ? 'Nachmittag' : 'Abend';
    name = `${sportOf(sport).label} am ${tod}`;
  }
  const act = {
    id: id || newId(), name, sport, description, source,
    startTime, createdAt: Date.now(),
    points: points.map((p) => ({ lat: p.lat, lon: p.lon, ele: p.ele ?? null, time: an.hasTime ? p.time : null, hr: p.hr || null, cad: p.cad || null, power: p.power || null })),
    stats: an.summary,
  };
  await db.put(act);
  return act;
}

async function importFiles(files) {
  const list = [...files].filter((f) => /\.(gpx|tcx)$/i.test(f.name));
  if (!list.length) { toast('Bitte GPX- oder TCX-Dateien auswählen.', 'error'); return; }
  let last = null, ok = 0;
  for (const f of list) {
    try {
      const parsed = parseFile(f.name, await f.text());
      last = await createActivity({ ...parsed, name: parsed.name || null });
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

export async function loadDemos(btn) {
  const label = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.textContent = 'Lade Gelände …'; }
  try {
    const demos = await buildDemos();
    for (const d of demos) await createActivity({ ...d, source: 'demo' });
    await loadDemoWeek().catch(() => 0);
    toast('3 Demo-Touren und eine Beispiel-Schlafwoche geladen', 'ok');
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
  { href: '#/schlaf', ic: 'zzz', label: 'Schlaf' },
  { href: '#/uhr', ic: 'device-watch', label: 'Uhr' },
  { href: '#/settings', ic: 'settings', label: 'Einstellungen' },
];

function buildShell() {
  $('#brand-side').innerHTML = logoFull(30);
  $('#brand-top').innerHTML = logoMark(28);
  $('#sidenav').innerHTML = NAV.map((n) => `<a class="navlink" href="${n.href}">${icon(n.ic, 20)}<span>${n.label}</span></a>`).join('');
  $('#tabbar').innerHTML = NAV.map((n) => `<a class="tab" href="${n.href}">${icon(n.ic, 22)}<span>${n.label}</span></a>`).join('');
  $('#btn-import').innerHTML = `${icon('upload', 18)}GPX/TCX importieren`;
  $('#btn-import-m').innerHTML = icon('upload', 22);
}

function setNav(h, title) {
  const key = h.startsWith('#/activity') ? '#/' : h.startsWith('#/schlaf') ? '#/schlaf' : h;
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
  if (h.startsWith('#/schlaf')) { setNav('#/schlaf', 'Schlaf'); document.body.dataset.view = 'sleep'; return renderSleep(view, { toast, confirmDialog, date: h.split('/')[2] || null }); }
  if (h === '#/uhr') { setNav(h, 'Uhr'); document.body.dataset.view = 'watch'; return renderWatch(view, { toast, createActivity, confirmDialog, metric }); }
  if (h === '#/settings') { setNav(h, 'Einstellungen'); document.body.dataset.view = 'settings'; return renderSettings(view, { toast, confirmDialog, download, loadDemos, rerender: route }); }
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

async function renderFeed() {
  const acts = (await db.all()).sort((a, b) => b.startTime - a.startTime);
  document.body.dataset.view = 'feed';
  if (!acts.length) return renderEmpty();

  const thisWeek = weekStart(Date.now());
  const weekActs = acts.filter((a) => a.startTime >= thisWeek);
  const sum = (arr, k) => arr.reduce((s, a) => s + (a.stats[k] || 0), 0);
  const weekDist = sum(weekActs, 'distance'), weekGain = sum(weekActs, 'elevationGain');
  const weeks = [];
  for (let i = 11; i >= 0; i--) {
    const ws = new Date(thisWeek); ws.setDate(ws.getDate() - i * 7);
    const we = new Date(ws); we.setDate(we.getDate() + 7);
    const inWeek = acts.filter((a) => a.startTime >= ws.getTime() && a.startTime < we.getTime());
    weeks.push({ label: `${ws.getDate()}.${ws.getMonth() + 1}.`, value: sum(inWeek, 'distance') / 1000, current: i === 0 });
  }
  const bySport = {};
  for (const a of acts) {
    const b = (bySport[a.sport] ||= { n: 0, dist: 0, gain: 0, time: 0 });
    b.n++; b.dist += a.stats.distance; b.gain += a.stats.elevationGain; b.time += a.stats.movingTime;
  }
  const best = (k) => acts.reduce((m, a) => ((a.stats[k] ?? -Infinity) > (m?.stats[k] ?? -Infinity) ? a : m), null);
  const records = [
    ['Längste Strecke', best('distance'), (a) => fmtDist(a.stats.distance, 1)],
    ['Meiste Höhenmeter', best('elevationGain'), (a) => fmtEle(a.stats.elevationGain)],
    ['Höchster Punkt', best('maxEle'), (a) => fmtEle(a.stats.maxEle)],
    ['Längste Dauer', best('movingTime'), (a) => fmtDurationShort(a.stats.movingTime)],
  ].filter((r) => r[1]);
  const filtered = feedFilter === 'all' ? acts : acts.filter((a) => a.sport === feedFilter);
  const shown = filtered.slice(0, feedLimit);
  const night = await lastNight();
  const goal = (val, target, unit, fmt) => target > 0 ? `
    <div class="goal">
      <div class="goal-row"><span>Wochenziel ${unit}</span><span>${fmt(val)} / ${fmt(target)}</span></div>
      <div class="goal-bar"><i style="width:${Math.min(100, (val / target) * 100).toFixed(1)}%"></i></div>
    </div>` : '';

  view.innerHTML = `
    <section class="page">
      <div class="page-head">
        <div><div class="eyebrow">${new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</div><h1>${greeting()}</h1></div>
        <div class="actions"><a class="btn" href="#/record">${icon('player-record', 18)}Aufzeichnen</a></div>
      </div>

      <div class="hero-week">
        <div class="hero-inner">
          <div><div class="eyebrow">Diese Woche</div><h2>${weekActs.length ? `${weekActs.length} ${weekActs.length === 1 ? 'Aktivität' : 'Aktivitäten'}` : 'Noch keine Aktivität'}</h2></div>
          <div class="hero-metrics">
            ${metric('Distanz', fmtDist(weekDist, 1), 'xl')}
            ${metric('Zeit', fmtDurationShort(sum(weekActs, 'movingTime')), 'xl')}
            ${metric('Höhenmeter', fmtEle(weekGain), 'xl')}
          </div>
          ${goal(weekDist / 1000, prefs.goalKm, 'Distanz', (v) => `${v.toFixed(v < 10 ? 1 : 0).replace('.', ',')} km`)}
          ${goal(weekGain, prefs.goalGain, 'Höhenmeter', (v) => `${Math.round(v).toLocaleString('de-DE')} m`)}
        </div>
      </div>

      <div class="overview">
        <div>
          <div class="toolbar">
            <div class="chips">
              <button class="chip ${feedFilter === 'all' ? 'on' : ''}" data-f="all">Alle</button>
              ${Object.keys(bySport).map((k) => `<button class="chip ${feedFilter === k ? 'on' : ''}" data-f="${k}">${icon(sportOf(k).ic, 16)}${sportOf(k).label}</button>`).join('')}
            </div>
          </div>
          <div class="cards">
            ${shown.map(cardHTML).join('') || '<p class="muted">Keine Aktivitäten in dieser Sportart.</p>'}
          </div>
          ${filtered.length > shown.length ? `<div class="more"><button class="btn" id="more">${icon('plus', 18)}Weitere ${Math.min(30, filtered.length - shown.length)} von ${filtered.length - shown.length} anzeigen</button></div>` : ''}
          ${acts.some((a) => a.source === 'demo') ? '<p class="hint center">Demo-Aktivitäten kannst du in der Detailansicht oder unter Einstellungen löschen.</p>' : ''}
        </div>
        <aside class="side-col">
          ${night ? `
          <a class="panel sleep-mini" href="#/schlaf">
            ${sleepRing(night, 64)}
            <div class="sm-text">
              <div class="eyebrow">Schlaf letzte Nacht</div>
              <b>${night.rating}</b>
              <small>${HFSleep.fmtDur(night.asleep)} · ${new Date(night.bed).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}–${new Date(night.wake).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</small>
            </div>
            <span class="card-chev">${icon('chevron-right', 20)}</span>
          </a>` : ''}
          <div class="panel">
            <div class="panel-head"><h3>Letzte 12 Wochen</h3><small>km</small></div>
            <div class="panel-pad"><canvas class="weekly" id="weekly"></canvas></div>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>Persönliche Rekorde</h3>${icon('target', 18, 'muted')}</div>
            <div class="records">
              ${records.map(([label, a, f]) => `<a href="#/activity/${encodeURIComponent(a.id)}"><span>${label}<small>${esc(a.name)}</small></span><b>${mv(f(a))}</b></a>`).join('')}
            </div>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>Gesamt nach Sportart</h3></div>
            <ul class="totals">
              ${Object.entries(bySport).sort((a, b) => b[1].dist - a[1].dist).map(([k, v]) => `
                <li>${sportBadge(k, 'sm')}
                <span class="t-name">${sportOf(k).label}<small>${v.n} ${v.n === 1 ? 'Aktivität' : 'Aktivitäten'}</small></span>
                <span class="t-val">${mv(fmtDist(v.dist, 0))}<small>${fmtEle(v.gain)} hoch</small></span></li>`).join('')}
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
  const more = view.querySelector('#more');
  if (more) more.onclick = () => { const y = window.scrollY; feedLimit += 30; renderFeed().then(() => window.scrollTo(0, y)); };
}

function renderEmpty() {
  view.innerHTML = `
    <section class="empty-hero">
      <div class="empty-inner">
        ${logoMark(64)}
        <h1>Deine Touren. In 3D.</h1>
        <p>Importiere GPX- oder TCX-Dateien aus Garmin, Komoot, Alpenverein aktiv oder Strava oder zeichne direkt auf. Danach spielst du jede Aktivität auf einer 3D-Satellitenkarte ab.</p>
        <div class="empty-actions">
          <button class="btn primary lg" data-act="import">${icon('upload', 20)}GPX/TCX importieren</button>
          <button class="btn lg" data-act="demo">${icon('mountain', 20)}Demo-Touren laden</button>
        </div>
        <p class="hint">Dateien kannst du auch einfach auf die Seite ziehen.</p>
      </div>
    </section>`;
  view.querySelector('[data-act=import]').onclick = () => $('#file-input').click();
  view.querySelector('[data-act=demo]').onclick = (e) => loadDemos(e.currentTarget);
}

function cardHTML(a) {
  const s = sportOf(a.sport), st = a.stats;
  const preview = a.preview || [];
  return `
    <a class="card" href="#/activity/${encodeURIComponent(a.id)}">
      <div class="card-head">
        ${sportBadge(a.sport)}
        <div class="card-titles">
          <div class="card-title">${esc(a.name)}</div>
          <div class="card-sub">${s.label} · ${fmtDateTime(a.startTime)}</div>
        </div>
      </div>
      <div class="card-body">
        <div class="card-stats">
          ${metric('Distanz', fmtDist(st.distance))}
          ${metric('Zeit', fmtDuration(st.movingTime))}
          ${metric(s.pace ? 'Ø Pace' : 'Ø Tempo', paceOrSpeed(s, st.avgSpeed))}
          ${metric('Aufstieg', fmtEle(st.elevationGain))}
        </div>
        <div class="card-route">${routeSVG(preview, s.color, 100)}</div>
        <span class="card-chev">${icon('chevron-right', 20)}</span>
      </div>
    </a>`;
}

// ---------------- Detail mit 3D-Wiedergabe ----------------
const PLAY = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M7.5 4.8v14.4c0 .8.9 1.3 1.6.8l11-7.2c.6-.4.6-1.2 0-1.6l-11-7.2c-.7-.5-1.6 0-1.6.8z" fill="currentColor"/></svg>';
const PAUSE = '<svg viewBox="0 0 24 24" width="24" height="24"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/></svg>';

async function renderDetail(id) {
  const token = navToken;
  const act = await db.getFull(id);
  if (token !== navToken) return;
  if (!act) { view.innerHTML = `<section class="page"><h1>Aktivität nicht gefunden</h1><p><a class="btn" href="#/">Zur Übersicht</a></p></section>`; return; }
  document.body.dataset.view = 'detail';
  const s = sportOf(act.sport);
  const an = analyze(act.points, s.speed);
  const st = an.summary;
  const hasHr = act.points.some((p) => p.hr);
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
          ${act.description ? `<p class="desc">${esc(act.description)}</p>` : ''}
        </div>
        <div class="side-body">
          <div class="primary-stats">
            ${metric('Distanz', fmtDist(st.distance))}
            ${metric('Zeit', fmtDuration(st.movingTime))}
            ${metric('Aufstieg', fmtEle(st.elevationGain))}
          </div>
          <div class="stat-table">
            <div>${s.pace ? 'Ø Pace' : 'Ø Tempo'}<b>${mv(paceOrSpeed(s, st.avgSpeed))}</b></div>
            <div>Gesamtzeit<b>${fmtDuration(st.duration)}</b></div>
            <div>Abstieg<b>${mv(fmtEle(st.elevationLoss))}</b></div>
            <div>Max. Tempo<b>${mv(fmtSpeed(st.maxSpeed))}</b></div>
            <div>Höchster Punkt<b>${mv(fmtEle(st.maxEle))}</b></div>
            <div>Tiefster Punkt<b>${mv(fmtEle(st.minEle))}</b></div>
            ${st.avgHr ? `<div>Ø Puls<b>${st.avgHr}<small>bpm</small></b></div><div>Max. Puls<b>${st.maxHr}<small>bpm</small></b></div>` : ''}
          </div>
          ${an.hasTime ? '' : '<p class="hint">Diese Datei enthält keine Zeitstempel. Die Zeiten sind aus einem typischen Tempo geschätzt.</p>'}
          <div class="section-title"><h2>Höhenprofil</h2><small>Klicken oder ziehen zum Spulen</small></div>
          <canvas id="profile" class="profile"></canvas>
          ${an.splits.length > 1 ? `
          <div class="section-title"><h2>Splits</h2></div>
          <table class="splits">
            <thead><tr><th>km</th><th>${s.pace ? 'Pace' : 'Tempo'}</th><th></th><th>Höhe</th></tr></thead>
            <tbody>${splitsHTML(an.splits, s)}</tbody>
          </table>` : ''}
          <div class="action-row">
            <button class="btn sm" data-act="edit">${icon('pencil', 16)}Bearbeiten</button>
            <button class="btn sm" data-act="gpx">${icon('download', 16)}GPX</button>
            <button class="btn sm" data-act="watch" title="Diese Strecke als Tour an die Uhr senden">${icon('device-watch', 16)}An Uhr senden</button>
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
    hud.speed.innerHTML = mv(paceOrSpeed(s, state.speed));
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
    color: s.color, pace: s.pace,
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
    const unit = { speed: (v) => paceOrSpeed(s, v), grade: (v) => `${Math.round(v * 100)} %`, ele: fmtEle, hr: (v) => `${Math.round(v)} bpm` }[prefs.color];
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
    if (a === 'watch') {
      const r = await createRoute({ name: act.name, sport: act.sport, points: act.points.map((p) => ({ ...p })), source: 'activity' });
      if (!watchConf.ok) { toast('Tour gespeichert. Bitte zuerst die Uhr koppeln.'); location.hash = '#/uhr'; return; }
      try { await sendRoute(r); toast('An die Uhr gesendet. Jetzt auf der Uhr synchronisieren.', 'ok'); }
      catch (err) { toast(err.message, 'error'); }
    }
    if (a === 'dem') {
      const label = btn.innerHTML;
      btn.disabled = true; btn.textContent = 'Berechne …';
      const ok = await fillElevations(act.points, { overwrite: true }).catch(() => false);
      if (!ok) { toast('Geländemodell nicht erreichbar.', 'error'); btn.disabled = false; btn.innerHTML = label; return; }
      act.stats = analyze(act.points, s.speed).summary;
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

function splitsHTML(splits, s) {
  const speeds = splits.map((x) => x.distance / x.time);
  const max = Math.max(...speeds);
  return splits.map((x, i) => {
    const v = speeds[i];
    return `<tr><td>${Number.isInteger(x.km) ? x.km : x.km.toFixed(1).replace('.', ',')}</td>
      <td>${paceOrSpeed(s, v)}</td>
      <td class="bar-cell"><i style="width:${Math.round((v / max) * 100)}%;background:${s.color}"></i></td>
      <td class="${x.eleDiff >= 0 ? 'up' : 'down'}">${x.eleDiff >= 0 ? '+' : ''}${Math.round(x.eleDiff)} m</td></tr>`;
  }).join('');
}

function editDialog(act) {
  modal(`
    <h2>Aktivität bearbeiten</h2>
    <label class="field">Name<input id="e-name" value="${esc(act.name)}" maxlength="120"></label>
    <label class="field">Sportart<select id="e-sport">${sportOptions(act.sport)}</select></label>
    <label class="field">Beschreibung<textarea id="e-desc" rows="3" maxlength="1000">${esc(act.description || '')}</textarea></label>
    <div class="modal-actions"><button class="btn ghost" data-a="cancel">Abbrechen</button><button class="btn primary" data-a="save">Speichern</button></div>`,
  (m, close) => m.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'cancel') close();
    if (a === 'save') {
      act.name = $('#e-name', m).value.trim() || act.name;
      act.description = $('#e-desc', m).value.trim();
      if (act.sport !== $('#e-sport', m).value) {
        act.sport = $('#e-sport', m).value;
        act.stats = analyze(act.points, sportOf(act.sport).speed).summary;
      }
      const { points, ...meta } = act; // Spur bleibt unverändert – nur Metadaten schreiben
      await db.put(meta); close(); toast('Gespeichert', 'ok'); route();
    }
  }));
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
    const url = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${fileName(act.name)}.${ext}` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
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
          ${metric('GPS-Genauigkeit', '–', '', 'id="r-acc"')}
        </div>
        <div class="rec-controls">
          <label class="field" id="r-sport-wrap" style="margin:0">Sportart<select id="r-sport">${sportOptions(recorder.state.sport)}</select></label>
          <div class="rec-buttons" id="rec-buttons"></div>
          <p class="hint">Browser zeichnen nur zuverlässig auf, solange die Seite offen und der Bildschirm an ist. Die Karte ist beim Aufzeichnen 2D, das spart Akku. Für lange Touren eignet sich die Uhr-App oder ein GPX-Import.</p>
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
    $('#r-speed').innerHTML = mv(paceOrSpeed(sp, avg));
    $('#r-ele').innerHTML = mv(fmtEle(r.current?.ele ?? st.points.at(-1)?.ele));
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

function finishDialog() {
  const st = recorder.state;
  modal(`
    <h2>Aktivität speichern</h2>
    <p class="muted">${fmtDist(st.distance)} · ${fmtDuration(recorder.elapsed)} · ${st.points.length} GPS-Punkte</p>
    <label class="field">Name<input id="f-name" placeholder="${sportOf(st.sport).label} am ${new Date().toLocaleDateString('de-DE')}"></label>
    <label class="field">Sportart<select id="f-sport">${sportOptions(st.sport)}</select></label>
    <label class="field">Beschreibung<textarea id="f-desc" rows="2"></textarea></label>
    <div class="modal-actions">
      <button class="btn ghost danger" data-a="discard">Verwerfen</button>
      <button class="btn ghost" data-a="back">Weiter aufzeichnen</button>
      <button class="btn primary" data-a="save">Speichern</button>
    </div>`,
  (m, close) => m.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'back') { close(); recorder.resume(); }
    if (a === 'discard' && await confirmDialog('Aufzeichnung wirklich verwerfen?', 'Verwerfen')) { recorder.discard(); route(); }
    if (a === 'save') {
      if (recorder.state.points.length < 2) { toast('Noch keine GPS-Punkte aufgezeichnet.', 'error'); return; }
      const name = $('#f-name', m).value.trim() || null;
      const sport = $('#f-sport', m).value;
      const description = $('#f-desc', m).value.trim();
      const res = recorder.finish();
      close();
      try {
        const act = await createActivity({ name, sport, description, points: res.points, source: 'recording' });
        toast('Aktivität gespeichert', 'ok');
        location.hash = `#/activity/${act.id}`;
      } catch (err) { toast(err.message, 'error'); }
    }
  }));
}

// ---------------- Start ----------------
buildShell();
window.addEventListener('hashchange', route);
window.addEventListener('themechange', () => { if (!location.hash.startsWith('#/activity')) route(); });
const openImport = () => $('#file-input').click();
$('#btn-import').onclick = openImport;
$('#btn-import-m').onclick = openImport;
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
if (recorder.state.status !== 'idle' && location.hash !== '#/record') {
  toast('Eine Aufzeichnung läuft noch. Unter „Aufzeichnen“ fortsetzen.');
}
if (document.documentElement.classList.contains('no-splash')) splash?.remove();
else setTimeout(hideSplash, Math.max(0, 1600 - (performance.now() - splashStart)));
