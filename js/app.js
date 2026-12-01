// Höhenflug – App-Steuerung: Routing, Ansichten, Import
import { db, newId } from './db.js';
import { parseFile, toGPX } from './parsers.js';
import { analyze } from './geo.js';
import { SPORTS, sportOf, guessSportFromStats } from './sports.js';
import { fillElevations } from './elevation.js';
import { buildDemos } from './demo.js';
import { createMap, setBasemap, setExaggeration, Player, BASEMAPS, COLOR_MODES } from './map3d.js';
import { ElevationProfile, drawWeekly, routeSVG } from './charts.js';
import { Recorder } from './recorder.js';
import { renderWatch, createRoute, sendRoute, watchConf } from './watch.js';
import { fmtDist, fmtDuration, fmtDurationShort, fmtPace, fmtSpeed, fmtEle, fmtDate, fmtDateTime, esc } from './format.js';

const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
let cleanup = null;
let feedFilter = 'all';
const prefs = loadPrefs();

// ---------------- Hilfen ----------------
function loadPrefs() {
  try { return { basemap: 'sat', color: 'solid', exag: 1.3, ...JSON.parse(localStorage.getItem('hoehenflug-prefs')) }; }
  catch { return { basemap: 'sat', color: 'solid', exag: 1.3 }; }
}
function savePrefs() { try { localStorage.setItem('hoehenflug-prefs', JSON.stringify(prefs)); } catch { /* egal */ } }

export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3700);
}

function modal(html, onMount) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  const close = () => { root.innerHTML = ''; };
  root.firstElementChild.addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) close(); });
  onMount?.(root.querySelector('.modal'), close);
  root.querySelector('input,select,textarea,button')?.focus();
  return close;
}

function confirmDialog(text, okLabel = 'Löschen') {
  return new Promise((resolve) => {
    modal(`<p class="modal-text">${esc(text)}</p><div class="modal-actions"><button class="btn ghost" data-a="no">Abbrechen</button><button class="btn danger" data-a="yes">${esc(okLabel)}</button></div>`,
      (m, close) => m.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a) { close(); resolve(a === 'yes'); }
      }));
  });
}

function sportOptions(selected) {
  return Object.entries(SPORTS).map(([k, s]) => `<option value="${k}" ${k === selected ? 'selected' : ''}>${s.icon} ${s.label}</option>`).join('');
}

function download(name, text, type = 'application/gpx+xml') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const fileName = (s) => s.replace(/[^\p{L}\p{N}\-_ ]/gu, '').trim().replace(/\s+/g, '_') || 'aktivitaet';

// ---------------- Aktivitäten anlegen ----------------
async function createActivity({ id = null, name, sport, description = '', points, source = 'import' }) {
  if (points.length < 2) throw new Error('Zu wenige GPS-Punkte.');
  // fehlende Höhen aus Geländemodell ergänzen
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

async function loadDemos(btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Lade Gelände…'; }
  try {
    const demos = await buildDemos();
    for (const d of demos) await createActivity({ ...d, source: 'demo' });
    toast('3 Demo-Aktivitäten geladen', 'ok');
    route();
  } catch (e) {
    toast(`Demo fehlgeschlagen: ${e.message}`, 'error');
    if (btn) { btn.disabled = false; btn.textContent = 'Demo-Aktivitäten laden'; }
  }
}

// ---------------- Router ----------------
async function route() {
  cleanup?.(); cleanup = null;
  window.scrollTo(0, 0);
  const h = location.hash || '#/';
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === h || (h.startsWith('#/activity') && a.getAttribute('href') === '#/')));
  const m = h.match(/^#\/activity\/(.+)$/);
  if (m) return renderDetail(decodeURIComponent(m[1]));
  if (h === '#/record') return renderRecord();
  if (h === '#/uhr') return renderWatch(view, { toast, createActivity, confirmDialog });
  return renderFeed();
}

// ---------------- Feed ----------------
function weekStart(ms) {
  const d = new Date(ms); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

async function renderFeed() {
  const acts = (await db.all()).sort((a, b) => b.startTime - a.startTime);
  document.body.dataset.view = 'feed';
  if (!acts.length) {
    view.innerHTML = `
      <section class="empty">
        <div class="empty-art">${heroSVG()}</div>
        <h1>Deine Touren. In 3D.</h1>
        <p>Importiere GPX- oder TCX-Dateien (z. B. aus Garmin, Komoot, Apple Health-Exporten oder Strava) oder zeichne direkt im Browser auf – und spiel jede Aktivität auf einer 3D-Satellitenkarte ab.</p>
        <div class="empty-actions">
          <button class="btn primary" data-act="import">GPX/TCX importieren</button>
          <button class="btn" data-act="demo">Demo-Aktivitäten laden</button>
          <a class="btn ghost" href="#/record">● Aufzeichnung starten</a>
        </div>
        <p class="hint">Tipp: Dateien einfach irgendwo auf die Seite ziehen.</p>
      </section>`;
    view.querySelector('[data-act=import]').onclick = () => $('#file-input').click();
    view.querySelector('[data-act=demo]').onclick = (e) => loadDemos(e.currentTarget);
    return;
  }

  const now = Date.now();
  const thisWeek = weekStart(now);
  const weekActs = acts.filter((a) => a.startTime >= thisWeek);
  const sum = (arr, k) => arr.reduce((s, a) => s + (a.stats[k] || 0), 0);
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
  const filtered = feedFilter === 'all' ? acts : acts.filter((a) => a.sport === feedFilter);

  view.innerHTML = `
    <section class="feed">
      <aside class="feed-side">
        <div class="panel">
          <h3>Diese Woche</h3>
          <div class="kpis">
            <div><b>${fmtDist(sum(weekActs, 'distance'), 1)}</b><label>Distanz</label></div>
            <div><b>${fmtDurationShort(sum(weekActs, 'movingTime'))}</b><label>Zeit</label></div>
            <div><b>${fmtEle(sum(weekActs, 'elevationGain'))}</b><label>Höhenmeter</label></div>
            <div><b>${weekActs.length}</b><label>Aktivitäten</label></div>
          </div>
        </div>
        <div class="panel">
          <h3>Letzte 12 Wochen <small>km</small></h3>
          <canvas class="weekly" id="weekly"></canvas>
        </div>
        <div class="panel">
          <h3>Gesamt nach Sportart</h3>
          <ul class="totals">
            ${Object.entries(bySport).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `
              <li><span class="sport-badge sm" style="--c:${sportOf(k).color}">${sportOf(k).icon}</span>
              <span class="t-name">${sportOf(k).label}<small>${v.n}×</small></span>
              <span class="t-val">${fmtDist(v.dist, 0)}<small>${fmtEle(v.gain)} ↑</small></span></li>`).join('')}
          </ul>
        </div>
      </aside>
      <div class="feed-main">
        <div class="feed-toolbar">
          <div class="chips">
            <button class="chip ${feedFilter === 'all' ? 'on' : ''}" data-f="all">Alle</button>
            ${Object.keys(bySport).map((k) => `<button class="chip ${feedFilter === k ? 'on' : ''}" data-f="${k}">${sportOf(k).icon} ${sportOf(k).label}</button>`).join('')}
          </div>
          <button class="btn sm" data-act="import">+ Import</button>
        </div>
        <div class="cards">
          ${filtered.map(cardHTML).join('') || '<p class="muted">Keine Aktivitäten in dieser Sportart.</p>'}
        </div>
        ${acts.every((a) => a.source !== 'demo') ? '' : '<p class="hint center">Demo-Aktivitäten kannst du in der Detailansicht löschen.</p>'}
      </div>
    </section>`;

  const canvas = $('#weekly');
  const redraw = () => drawWeekly(canvas, weeks);
  redraw();
  const ro = new ResizeObserver(redraw); ro.observe(canvas);
  cleanup = () => ro.disconnect();
  view.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { feedFilter = b.dataset.f; renderFeed(); }));
  view.querySelector('[data-act=import]').onclick = () => $('#file-input').click();
}

function cardHTML(a) {
  const s = sportOf(a.sport), st = a.stats;
  const step = Math.max(1, Math.floor(a.points.length / 150));
  const preview = a.points.filter((_, i) => i % step === 0);
  return `
    <a class="card" href="#/activity/${encodeURIComponent(a.id)}">
      <div class="card-head">
        <span class="sport-badge" style="--c:${s.color}">${s.icon}</span>
        <div class="card-titles">
          <div class="card-title">${esc(a.name)}</div>
          <div class="card-sub">${s.label} · ${fmtDateTime(a.startTime)}</div>
        </div>
      </div>
      <div class="card-body">
        <div class="card-stats">
          <div><label>Distanz</label><b>${fmtDist(st.distance)}</b></div>
          <div><label>Zeit</label><b>${fmtDuration(st.movingTime)}</b></div>
          <div><label>${s.pace ? 'Pace' : 'Ø Tempo'}</label><b>${s.pace ? fmtPace(st.avgSpeed) : fmtSpeed(st.avgSpeed)}</b></div>
          <div><label>Höhenmeter</label><b>${fmtEle(st.elevationGain)}</b></div>
        </div>
        <div class="card-route">${routeSVG(preview, s.color, 110)}<span class="play-hint">▶ 3D</span></div>
      </div>
    </a>`;
}

function heroSVG() {
  return `<svg viewBox="0 0 320 150" aria-hidden="true">
    <defs><linearGradient id="hg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".9"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    <path d="M0 150 L60 80 L95 105 L150 30 L200 95 L230 70 L320 150Z" fill="url(#hg)" opacity=".35"/>
    <path d="M0 150 L60 80 L95 105 L150 30 L200 95 L230 70 L320 150" fill="none" stroke="var(--accent)" stroke-width="2"/>
    <path d="M40 140 C70 120 80 110 100 112 S130 70 150 34" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="6 6" stroke-linecap="round"/>
    <circle cx="150" cy="32" r="6" fill="#fff"/><circle cx="150" cy="32" r="12" fill="#fff" opacity=".25"/>
  </svg>`;
}

// ---------------- Detail mit 3D-Wiedergabe ----------------
async function renderDetail(id) {
  const act = await db.get(id);
  if (!act) { view.innerHTML = '<section class="empty"><h1>Aktivität nicht gefunden</h1><a class="btn" href="#/">Zurück</a></section>'; return; }
  document.body.dataset.view = 'detail';
  const s = sportOf(act.sport);
  const an = analyze(act.points, s.speed);
  const st = an.summary;
  const hasHr = act.points.some((p) => p.hr);

  view.innerHTML = `
    <section class="detail">
      <div class="map-wrap">
        <div id="map"></div>
        <div class="hud" id="hud">
          <div><label>Zeit</label><b data-h="time">0:00</b></div>
          <div><label>Distanz</label><b data-h="dist">0 m</b></div>
          <div><label>Höhe</label><b data-h="ele">–</b></div>
          <div><label>${s.pace ? 'Pace' : 'Tempo'}</label><b data-h="speed">–</b></div>
          <div><label>Steigung</label><b data-h="grade">–</b></div>
          ${hasHr ? '<div><label>Puls</label><b data-h="hr">–</b></div>' : ''}
        </div>
        <div class="map-tools">
          <select id="sel-basemap" title="Kartenstil">${Object.entries(BASEMAPS).map(([k, v]) => `<option value="${k}" ${prefs.basemap === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <select id="sel-color" title="Spur einfärben">${Object.entries(COLOR_MODES).filter(([k]) => k !== 'hr' || hasHr).map(([k, v]) => `<option value="${k}" ${prefs.color === k ? 'selected' : ''}>Spur: ${v}</option>`).join('')}</select>
          <label class="exag" title="Gelände-Überhöhung">⛰ <input type="range" id="exag" min="1" max="3" step="0.1" value="${prefs.exag}"><span id="exag-v">${prefs.exag.toFixed(1)}×</span></label>
          <div class="legend" id="legend" hidden></div>
        </div>
        <div class="loading" id="map-loading"><span class="spinner"></span>Lade 3D-Gelände…</div>
        <div class="player">
          <button class="play-btn" id="btn-play" aria-label="Abspielen">${iconPlay()}</button>
          <div class="player-mid">
            <input type="range" id="scrub" min="0" max="1000" value="0" aria-label="Zeitleiste">
            <div class="player-row">
              <span id="clock" class="mono">0:00 / ${fmtDuration(st.duration)}</span>
              <div class="player-opts">
                <select id="sel-cam" title="Kamera">
                  <option value="follow">🎥 Verfolgen</option>
                  <option value="orbit">🔄 Orbit</option>
                  <option value="overview">🗺 Übersicht</option>
                  <option value="free">✋ Frei</option>
                </select>
                <select id="sel-rate" title="Geschwindigkeit">${Player.RATES.map((r) => `<option value="${r}">${r}×</option>`).join('')}</select>
                <button class="btn sm ghost" id="btn-video" title="Wiedergabe als Video aufnehmen">⏺ Video</button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <aside class="side">
        <a href="#/" class="back">← Alle Aktivitäten</a>
        <div class="title-row">
          <span class="sport-badge lg" style="--c:${s.color}">${s.icon}</span>
          <div>
            <h1>${esc(act.name)}</h1>
            <div class="muted">${s.label} · ${fmtDate(act.startTime)}${an.hasTime ? ', ' + new Date(act.startTime).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr' : ''}</div>
          </div>
        </div>
        ${act.description ? `<p class="desc">${esc(act.description)}</p>` : ''}
        <div class="stats-grid">
          <div class="big"><label>Distanz</label><b>${fmtDist(st.distance)}</b></div>
          <div class="big"><label>Bewegungszeit</label><b>${fmtDuration(st.movingTime)}</b></div>
          <div class="big"><label>Höhenmeter</label><b>${fmtEle(st.elevationGain)}</b></div>
          <div><label>${s.pace ? 'Ø Pace' : 'Ø Tempo'}</label><b>${s.pace ? fmtPace(st.avgSpeed) : fmtSpeed(st.avgSpeed)}</b></div>
          <div><label>Gesamtzeit</label><b>${fmtDuration(st.duration)}</b></div>
          <div><label>Abstieg</label><b>${fmtEle(st.elevationLoss)}</b></div>
          <div><label>Höchster Punkt</label><b>${fmtEle(st.maxEle)}</b></div>
          <div><label>Tiefster Punkt</label><b>${fmtEle(st.minEle)}</b></div>
          <div><label>Max. Tempo</label><b>${fmtSpeed(st.maxSpeed)}</b></div>
          ${st.avgHr ? `<div><label>Ø Puls</label><b>${st.avgHr} bpm</b></div><div><label>Max. Puls</label><b>${st.maxHr} bpm</b></div>` : ''}
        </div>
        ${an.hasTime ? '' : '<p class="hint">Diese Datei enthält keine Zeitstempel – Zeiten wurden aus einem typischen Tempo geschätzt.</p>'}
        <div class="panel flat">
          <h3>Höhenprofil <small>klicken/ziehen zum Spulen</small></h3>
          <canvas id="profile" class="profile"></canvas>
        </div>
        ${an.splits.length > 1 ? `
        <div class="panel flat">
          <h3>Splits</h3>
          <table class="splits">
            <thead><tr><th>km</th><th>${s.pace ? 'Pace' : 'Tempo'}</th><th></th><th>Höhe</th></tr></thead>
            <tbody>${splitsHTML(an.splits, s)}</tbody>
          </table>
        </div>` : ''}
        <div class="actions">
          <button class="btn" data-act="edit">✎ Bearbeiten</button>
          <button class="btn" data-act="gpx">⬇ GPX</button>
          <button class="btn" data-act="watch" title="Diese Strecke als Tour zur Navigation an die Uhr senden">⌚ An Uhr</button>
          <button class="btn" data-act="dem" title="Höhenwerte aus dem Geländemodell neu berechnen">⛰ Höhen korrigieren</button>
          <button class="btn danger ghost" data-act="delete">🗑 Löschen</button>
        </div>
      </aside>
    </section>`;

  const first = act.points[0];
  const map = createMap($('#map'), { center: [first.lon, first.lat], zoom: 12 });
  let player = null, profile = null, recorderStop = null;
  const hud = {};
  view.querySelectorAll('[data-h]').forEach((el) => (hud[el.dataset.h] = el));
  const scrub = $('#scrub'), clock = $('#clock'), btnPlay = $('#btn-play');
  let scrubbing = false;

  const onUpdate = (state) => {
    hud.time.textContent = fmtDuration(state.time);
    hud.dist.textContent = fmtDist(state.dist);
    hud.ele.textContent = fmtEle(state.ele);
    hud.speed.textContent = s.pace ? fmtPace(state.speed) : fmtSpeed(state.speed);
    hud.grade.textContent = `${(state.grade * 100).toFixed(0)} %`;
    if (hud.hr) hud.hr.textContent = state.hr ? `${Math.round(state.hr)}` : '–';
    clock.textContent = `${fmtDuration(state.time)} / ${fmtDuration(st.duration)}`;
    if (!scrubbing) scrub.value = Math.round(state.progress * 1000);
    profile?.setCursor(state.dist);
  };
  const setPlayIcon = (playing) => {
    btnPlay.innerHTML = playing ? iconPause() : iconPlay();
    btnPlay.setAttribute('aria-label', playing ? 'Pause' : 'Abspielen');
  };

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
    player.dirty = true;
    map.once('idle', () => $('#map-loading')?.remove());
    setTimeout(() => $('#map-loading')?.remove(), 6000);
  });

  profile = new ElevationProfile($('#profile'), an, {
    color: s.color, pace: s.pace,
    onSeek: (d) => { if (player) player.seek(player.timeAtDist(d)); },
  });
  profile.draw();

  function applyColor() {
    const g = player?.setColorMode(prefs.color);
    const lg = $('#legend');
    if (!g) { lg.hidden = true; return; }
    const unit = { speed: (v) => (s.pace ? fmtPace(v) : fmtSpeed(v)), grade: (v) => `${Math.round(v * 100)} %`, ele: fmtEle, hr: (v) => `${Math.round(v)} bpm` }[prefs.color];
    lg.hidden = false;
    lg.innerHTML = `<span>${unit(g.lo)}</span><i></i><span>${unit(g.hi)}</span>`;
  }

  const togglePlay = () => {
    if (!player) return;
    // Kamera-Auswahl übernehmen (anfangs zeigt die Karte die Übersicht, „Verfolgen“ ist vorgewählt)
    if (!player.playing && player.camMode !== $('#sel-cam').value) player.camMode = $('#sel-cam').value;
    setPlayIcon(player.toggle());
  };
  btnPlay.onclick = togglePlay;
  scrub.addEventListener('input', () => { scrubbing = true; player?.seek((scrub.value / 1000) * player.total); });
  scrub.addEventListener('change', () => { scrubbing = false; });
  $('#sel-rate').onchange = (e) => player?.setRate(Number(e.target.value));
  $('#sel-cam').onchange = (e) => player?.setCamMode(e.target.value);
  $('#sel-basemap').onchange = (e) => { prefs.basemap = e.target.value; savePrefs(); setBasemap(map, prefs.basemap); };
  $('#sel-color').onchange = (e) => { prefs.color = e.target.value; savePrefs(); applyColor(); };
  $('#exag').oninput = (e) => {
    prefs.exag = Number(e.target.value); savePrefs();
    $('#exag-v').textContent = `${prefs.exag.toFixed(1)}×`;
    setExaggeration(map, prefs.exag);
  };
  $('#btn-video').onclick = () => {
    if (!player) return;
    if (recorderStop) { recorderStop(); return; }
    recorderStop = startVideo(map, act, player, () => { recorderStop = null; $('#btn-video').classList.remove('rec'); $('#btn-video').textContent = '⏺ Video'; setPlayIcon(false); });
    if (recorderStop) { $('#btn-video').classList.add('rec'); $('#btn-video').textContent = '■ Stopp'; setPlayIcon(true); }
  };

  const onKey = (e) => {
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range') return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    if (e.code === 'ArrowRight' && player) player.seek(player.t + player.total * 0.02);
    if (e.code === 'ArrowLeft' && player) player.seek(player.t - player.total * 0.02);
  };
  document.addEventListener('keydown', onKey);

  view.querySelector('.actions').addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'gpx') download(`${fileName(act.name)}.gpx`, toGPX(act));
    if (a === 'delete' && await confirmDialog(`„${act.name}“ wirklich löschen?`)) {
      await db.remove(act.id); toast('Aktivität gelöscht'); location.hash = '#/';
    }
    if (a === 'edit') editDialog(act);
    if (a === 'watch') {
      const r = await createRoute({ name: act.name, sport: act.sport, points: act.points.map((p) => ({ ...p })), source: 'activity' });
      if (!watchConf.ok) { toast('Tour gespeichert – bitte zuerst die Uhr koppeln.'); location.hash = '#/uhr'; return; }
      try { await sendRoute(r); toast('An Uhr gesendet – jetzt auf der Uhr synchronisieren', 'ok'); }
      catch (err) { toast(err.message, 'error'); }
    }
    if (a === 'dem') {
      e.target.disabled = true; e.target.textContent = 'Berechne…';
      const ok = await fillElevations(act.points, { overwrite: true }).catch(() => false);
      if (!ok) { toast('Geländemodell nicht erreichbar.', 'error'); e.target.disabled = false; e.target.textContent = '⛰ Höhen korrigieren'; return; }
      act.stats = analyze(act.points, s.speed).summary;
      await db.put(act); toast('Höhen aus Geländemodell übernommen', 'ok'); route();
    }
  });

  cleanup = () => {
    document.removeEventListener('keydown', onKey);
    recorderStop?.();
    player?.destroy(); profile?.destroy(); map.remove();
  };
}

function splitsHTML(splits, s) {
  const speeds = splits.map((x) => x.distance / x.time);
  const max = Math.max(...speeds);
  return splits.map((x, i) => {
    const v = speeds[i];
    return `<tr><td>${Number.isInteger(x.km) ? x.km : x.km.toFixed(1).replace('.', ',')}</td>
      <td class="mono">${s.pace ? fmtPace(v) : fmtSpeed(v)}</td>
      <td class="bar-cell"><i style="width:${Math.round((v / max) * 100)}%;background:${s.color}"></i></td>
      <td class="mono ${x.eleDiff >= 0 ? 'up' : 'down'}">${x.eleDiff >= 0 ? '+' : ''}${Math.round(x.eleDiff)} m</td></tr>`;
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
      await db.put(act); close(); toast('Gespeichert', 'ok'); route();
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
  toast('Aufnahme läuft – endet automatisch am Ziel');
  let stopped = false;
  return () => {
    if (stopped) return; stopped = true;
    player.pause();
    player.setVideoMode(false);
    if (rec.state !== 'inactive') rec.stop();
    onDone();
  };
}

const iconPlay = () => '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>';
const iconPause = () => '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z" fill="currentColor"/></svg>';

// ---------------- Aufzeichnen ----------------
const recorder = new Recorder();

async function renderRecord() {
  document.body.dataset.view = 'record';
  view.innerHTML = `
    <section class="record">
      <div class="map-wrap"><div id="map"></div></div>
      <div class="rec-panel">
        <div class="rec-status" id="rec-status"></div>
        <div class="rec-stats">
          <div class="big"><label>Zeit</label><b id="r-time" class="mono">0:00</b></div>
          <div><label>Distanz</label><b id="r-dist">0,00 km</b></div>
          <div><label id="r-speed-l">Pace</label><b id="r-speed">–</b></div>
          <div><label>Höhe</label><b id="r-ele">–</b></div>
        </div>
        <label class="field inline" id="r-sport-wrap">Sportart <select id="r-sport">${sportOptions(recorder.state.sport)}</select></label>
        <div class="rec-buttons" id="rec-buttons"></div>
        <p class="hint">Hinweis: Browser zeichnen nur zuverlässig auf, solange die Seite geöffnet und der Bildschirm an ist. Für lange Touren eignet sich die Aufzeichnung mit Uhr/Handy-App und anschließender GPX-Import.</p>
      </div>
    </section>`;

  const map = createMap($('#map'), { zoom: 15, pitch: 50 });
  let meMarker = null, centered = false;
  map.on('load', () => {
    setBasemap(map, prefs.basemap); setExaggeration(map, prefs.exag);
    map.addSource('rec', { type: 'geojson', data: line([]) });
    map.addLayer({ id: 'rec-line', type: 'line', source: 'rec', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ff6b4a', 'line-width': 5 } });
    update(recorder);
  });
  function line(pts) { return { type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map((p) => [p.lon, p.lat]) } }; }

  // Position schon vor dem Start anzeigen
  let previewWatch = null;
  if ('geolocation' in navigator && recorder.state.status === 'idle') {
    previewWatch = navigator.geolocation.watchPosition((pos) => {
      recorder.current = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy };
      update(recorder);
    }, (err) => { recorder.error = err.code === 1 ? 'Standortzugriff verweigert – bitte erlauben, um aufzuzeichnen.' : null; update(recorder); }, { enableHighAccuracy: true });
  }

  function update(r) {
    const st = r.state;
    const sp = sportOf(st.status === 'idle' ? $('#r-sport')?.value : st.sport);
    $('#r-time').textContent = fmtDuration(r.elapsed);
    $('#r-dist').textContent = fmtDist(st.distance);
    const avg = r.elapsed > 0 ? st.distance / r.elapsed : 0;
    $('#r-speed-l').textContent = sp.pace ? 'Ø Pace' : 'Ø Tempo';
    $('#r-speed').textContent = sp.pace ? fmtPace(avg) : fmtSpeed(avg);
    $('#r-ele').textContent = fmtEle(r.current?.ele ?? st.points.at(-1)?.ele);
    $('#r-sport-wrap').hidden = st.status !== 'idle';
    const status = $('#rec-status');
    status.className = `rec-status ${st.status}`;
    status.textContent = r.error || ({ idle: r.current ? `GPS bereit (±${Math.round(r.current.acc)} m)` : 'Suche GPS…', recording: '● Aufnahme läuft', paused: 'Pausiert' }[st.status]);
    const btns = $('#rec-buttons');
    const want = st.status;
    if (btns.dataset.s !== want) {
      btns.dataset.s = want;
      btns.innerHTML = {
        idle: '<button class="btn primary xl" data-r="start">● Start</button>',
        recording: '<button class="btn xl" data-r="pause">❚❚ Pause</button><button class="btn danger xl" data-r="finish">■ Beenden</button>',
        paused: '<button class="btn primary xl" data-r="resume">▶ Weiter</button><button class="btn danger xl" data-r="finish">■ Beenden</button>',
      }[want];
    }
    if (map.getSource('rec')) map.getSource('rec').setData(line(st.points));
    const c = r.current;
    if (c && map.loaded()) {
      if (!meMarker) {
        const el = document.createElement('div'); el.className = 'me-dot';
        meMarker = new maplibregl.Marker({ element: el }).setLngLat([c.lon, c.lat]).addTo(map);
      } else meMarker.setLngLat([c.lon, c.lat]);
      if (!centered) { map.jumpTo({ center: [c.lon, c.lat], zoom: 16 }); centered = true; }
      else if (st.status === 'recording') map.easeTo({ center: [c.lon, c.lat], duration: 600 });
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
      if (a === 'finish') {
        recorder.pause();
        finishDialog();
      }
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#r-sport').onchange = () => update(recorder);

  recorder.onUpdate = update;
  update(recorder);

  cleanup = () => {
    recorder.onUpdate = null;
    if (previewWatch != null) navigator.geolocation.clearWatch(previewWatch);
    meMarker?.remove(); map.remove();
  };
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
      <button class="btn danger ghost" data-a="discard">Verwerfen</button>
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
window.addEventListener('hashchange', route);
$('#btn-import').onclick = () => $('#file-input').click();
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
if (recorder.state.status !== 'idle' && location.hash !== '#/record') {
  toast('Eine Aufzeichnung läuft noch – unter „Aufzeichnen“ fortsetzen.');
}
route();
