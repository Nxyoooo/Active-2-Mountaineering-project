// Handy-Seite „Uhr“: Touren (z. B. von Alpenverein aktiv) an die Galaxy Watch senden
// und Aufzeichnungen der Uhr abholen – über das Matterwatch-Relay.
import { routesDb, db, sleepDb, newId } from './db.js';
import { parseFile } from './parsers.js';
import { analyze, haversine } from './geo.js';
import { fillElevations } from './elevation.js';
import { SPORTS, sportOf, sportBadge } from './sports.js';
import { icon } from './icons.js';
import { fmtDist, fmtEle, fmtDate, esc } from './format.js';

const TILE_URL = 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png';
const KB_PER_TILE = 28;
const DEFAULT_RELAY = 'https://matterwatch-relay.cosmichub123123.workers.dev';

export const watchConf = {
  // Standard: eigenes Cloudflare-Relay; in der Seite „Uhr“ überschreibbar
  get relay() { return (localStorage.getItem('hf-relay') || DEFAULT_RELAY).replace(/\/+$/, ''); },
  set relay(v) { localStorage.setItem('hf-relay', v.trim()); },
  get code() { return localStorage.getItem('hf-watch-code') || ''; },
  set code(v) { localStorage.setItem('hf-watch-code', v); },
  get ok() { return /^https?:\/\//.test(this.relay) && /^[A-Z0-9]{8}$/.test(this.code); },
};

function relayFetch(path, opts) {
  return fetch(`${watchConf.relay}/v1/${path}`, opts).then(async (r) => {
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
    return r.json();
  });
}

/** Schlafberichte der Uhr vom Relay holen und lokal speichern. Gibt die Anzahl neuer Nächte zurück. */
export async function pullSleep() {
  if (!watchConf.ok) return 0;
  const list = await relayFetch(`${watchConf.code}/sleep`);
  let n = 0;
  for (const item of list) {
    const rep = await relayFetch(`${watchConf.code}/sleep/${item.id}`);
    if (rep?.date && rep.epochs) {
      const old = await sleepDb.get(rep.date);
      if (!old || (rep.created || 0) >= (old.created || 0)) { await sleepDb.put({ ...rep, source: 'watch' }); n++; }
    }
    await fetch(`${watchConf.relay}/v1/${watchConf.code}/sleep/${item.id}`, { method: 'DELETE' });
  }
  return n;
}

// ---------- Kacheln im Korridor um die Route ----------
function tileXY(lat, lon, z) {
  const n = 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

// Puffer in Metern je Zoomstufe: grob für die Übersicht, fein entlang des Wegs
const BUFFER = { 12: 2500, 13: 1500, 14: 900, 15: 500, 16: 260 };

export function corridorTiles(points) {
  const set = new Set();
  for (const [zs, buf] of Object.entries(BUFFER)) {
    const z = Number(zs);
    const tileM = (40075016 * Math.cos((points[0].lat * Math.PI) / 180)) / 2 ** z;
    const r = buf / tileM;
    const step = Math.max(10, tileM / 4);
    let acc = Infinity, prev = null;
    for (const p of points) {
      if (prev) acc += haversine(prev.lat, prev.lon, p.lat, p.lon);
      prev = p;
      if (acc < step && p !== points[points.length - 1]) continue;
      acc = 0;
      const { x, y } = tileXY(p.lat, p.lon, z);
      for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
        for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) set.add(`${z}/${tx}/${ty}`);
      }
    }
  }
  return [...set];
}

// ---------- Tour-Paket für die Uhr ----------
export function buildPackage(route) {
  // Route auf max. ~2500 Punkte ausdünnen (mind. 6 m Abstand)
  const pts = route.points;
  const minGap = Math.max(6, (route.stats.distance || 0) / 2500);
  const out = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
    if (acc >= minGap || i === pts.length - 1) { out.push(pts[i]); acc = 0; }
  }
  return {
    v: 1,
    id: route.id,
    name: route.name,
    sport: route.sport,
    dist: Math.round(route.stats.distance),
    gain: Math.round(route.stats.elevationGain),
    loss: Math.round(route.stats.elevationLoss),
    route: out.map((p) => [+p.lat.toFixed(6), +p.lon.toFixed(6), p.ele == null ? null : Math.round(p.ele)]),
    waypoints: (route.waypoints || []).slice(0, 60).map((w) => ({ lat: +w.lat.toFixed(6), lon: +w.lon.toFixed(6), name: w.name.slice(0, 40) })),
    tiles: { url: TILE_URL, list: corridorTiles(out.map((p) => ({ lat: p.lat, lon: p.lon }))) },
    created: Date.now(),
  };
}

export async function createRoute({ name, sport, points, waypoints = [], source = 'gpx' }) {
  if (points.length < 2) throw new Error('Die Datei enthält keine Route.');
  if (points.filter((p) => p.ele != null).length < points.length * 0.5) {
    await fillElevations(points, { overwrite: false }).catch(() => {});
  }
  const stats = analyze(points, sportOf(sport).speed).summary;
  const route = {
    id: newId(), name: name || 'Tour', sport: sport || 'hike', source,
    points: points.map((p) => ({ lat: p.lat, lon: p.lon, ele: p.ele ?? null })),
    waypoints, stats, createdAt: Date.now(), sentAt: null,
  };
  route.tileCount = corridorTiles(route.points).length;
  await routesDb.put(route);
  return route;
}

export async function sendRoute(route) {
  if (!watchConf.ok) throw new Error('Bitte zuerst Relay-Adresse und Kopplungscode eintragen.');
  const pkg = buildPackage(route);
  await relayFetch(`${watchConf.code}/tours/${route.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Name': encodeURIComponent(route.name) },
    body: JSON.stringify(pkg),
  });
  route.sentAt = Date.now();
  route.tileCount = pkg.tiles.list.length;
  await routesDb.put(route);
  return pkg;
}

// ---------- Ansicht ----------
export async function renderWatch(view, { toast, createActivity, confirmDialog }) {
  const routes = (await routesDb.all()).sort((a, b) => b.createdAt - a.createdAt);
  view.innerHTML = `
    <section class="page narrow">
      <div class="page-head"><div><div class="eyebrow">Galaxy Watch</div><h1>Uhr</h1></div></div>
      <div class="stack">
        <div class="panel">
          <div class="panel-head"><h3>Kopplung</h3>${icon('link', 18, 'muted')}</div>
          <div class="panel-pad" style="padding-top:4px">
            <label class="field">Relay-Adresse<input id="w-relay" placeholder="https://matterwatch-relay.….workers.dev" value="${esc(watchConf.relay)}" inputmode="url" autocomplete="off"></label>
            <label class="field">Kopplungscode der Uhr<input id="w-code" placeholder="z. B. K7PQ 2M9X" value="${esc(watchConf.code.replace(/(.{4})/, '$1 '))}" maxlength="9" autocomplete="off" autocapitalize="characters"></label>
            <p class="hint" style="margin:-4px 0 14px">Den Code zeigt die Matterwatch-App auf der Uhr unter <b>Synchronisieren</b>.</p>
            <div class="row"><button class="btn primary" id="w-save">${icon('check', 18)}Speichern und testen</button><span id="w-status" class="hint"></span></div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Touren für die Uhr</h3><button class="btn sm primary" id="w-import">${icon('upload', 16)}GPX importieren</button></div>
          <div class="panel-pad" style="padding-bottom:0">
            <details class="howto">
              <summary>So kommt eine Tour von Alpenverein aktiv auf die Uhr</summary>
              <ol>
                <li>Auf <b>alpenvereinaktiv.com</b> oder in der App die Tour öffnen und angemeldet die <b>GPX-Datei herunterladen</b> (Download-Symbol oder Menü „…“ → GPX).</li>
                <li>Hier auf <b>GPX importieren</b> tippen und die Datei wählen. Komoot, outdooractive und Bergfex funktionieren genauso.</li>
                <li><b>An Uhr senden</b> tippen.</li>
                <li>Auf der Uhr <b>Synchronisieren</b> wählen. Die Uhr lädt Route und Kartenausschnitt und speichert beides offline. Danach funktioniert die Navigation ohne Handy und ohne Netz.</li>
              </ol>
            </details>
          </div>
          <input type="file" id="w-file" accept=".gpx,.tcx" multiple hidden>
          <div class="routes" id="w-routes">
            ${routes.length ? routes.map(routeRow).join('') : '<p class="hint" style="padding:0 18px 18px">Noch keine Touren. Importiere eine GPX-Datei oder sende eine Aktivität aus der Detailansicht mit „An Uhr senden“.</p>'}
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Aufzeichnungen und Schlaf</h3><button class="btn sm" id="w-pull">${icon('cloud-download', 16)}Abrufen</button></div>
          <p class="hint panel-pad" id="w-pull-msg" style="margin:0">Auf der Uhr gespeicherte Touren und Schlafberichte werden beim Synchronisieren hochgeladen und hier übernommen.</p>
        </div>
      </div>
    </section>`;

  const status = view.querySelector('#w-status');
  view.querySelector('#w-save').onclick = async () => {
    watchConf.relay = view.querySelector('#w-relay').value;
    watchConf.code = view.querySelector('#w-code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!watchConf.ok) { status.textContent = 'Bitte gültige Adresse (https://…) und 8-stelligen Code eingeben.'; return; }
    status.textContent = 'Teste …';
    try { await relayFetch('ping'); status.textContent = 'Verbunden'; refreshStatus(); }
    catch (e) { status.textContent = `Relay nicht erreichbar (${e.message})`; }
  };

  const fileInput = view.querySelector('#w-file');
  view.querySelector('#w-import').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    for (const f of fileInput.files) {
      try {
        const parsed = parseFile(f.name, await f.text());
        const r = await createRoute({ ...parsed, name: parsed.name || f.name.replace(/\.(gpx|tcx)$/i, ''), sport: parsed.sport || 'hike' });
        toast(`„${r.name}“ hinzugefügt`, 'ok');
      } catch (e) { toast(`${f.name}: ${e.message}`, 'error'); }
    }
    fileInput.value = '';
    renderWatch(view, { toast, createActivity, confirmDialog });
  };

  view.querySelector('#w-routes').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const route = await routesDb.get(btn.closest('[data-id]').dataset.id);
    if (btn.dataset.act === 'send') {
      btn.disabled = true; btn.textContent = 'Sende…';
      try { await sendRoute(route); toast('Gesendet – jetzt auf der Uhr synchronisieren', 'ok'); }
      catch (err) { toast(err.message, 'error'); }
      renderWatch(view, { toast, createActivity, confirmDialog });
    }
    if (btn.dataset.act === 'del' && await confirmDialog(`Tour „${route.name}“ löschen?`)) {
      await routesDb.remove(route.id);
      if (route.sentAt && watchConf.ok) fetch(`${watchConf.relay}/v1/${watchConf.code}/tours/${route.id}`, { method: 'DELETE' }).catch(() => {});
      renderWatch(view, { toast, createActivity, confirmDialog });
    }
  });
  view.querySelectorAll('select[data-act=sport]').forEach((s) => (s.onchange = async () => {
    const route = await routesDb.get(s.closest('[data-id]').dataset.id);
    route.sport = s.value; await routesDb.put(route);
  }));

  view.querySelector('#w-pull').onclick = async (e) => {
    const msg = view.querySelector('#w-pull-msg');
    if (!watchConf.ok) { msg.textContent = 'Bitte zuerst die Uhr koppeln.'; return; }
    e.target.disabled = true; msg.textContent = 'Frage Relay ab…';
    try {
      const list = await relayFetch(`${watchConf.code}/recs`);
      let imported = 0, last = null;
      for (const item of list) {
        const rec = await relayFetch(`${watchConf.code}/recs/${item.id}`);
        const id = `watch-${rec.id}`;
        if (!(await db.get(id))) {
          const points = (rec.points || []).map((p) => ({ lat: p[0], lon: p[1], ele: p[2], time: p[3], hr: p[4] }));
          if (points.length >= 2) {
            last = await createActivity({ id, name: rec.name, sport: rec.sport || 'hike', points, source: 'watch' });
            imported++;
          }
        }
        await fetch(`${watchConf.relay}/v1/${watchConf.code}/recs/${item.id}`, { method: 'DELETE' });
      }
      const nights = await pullSleep().catch(() => 0);
      const sleepTxt = nights ? ` <a href="#/schlaf">${nights} ${nights === 1 ? 'Schlafbericht' : 'Schlafberichte'} ansehen</a>` : '';
      msg.innerHTML = imported
        ? `${imported} ${imported === 1 ? 'Aktivität' : 'Aktivitäten'} übernommen. <a href="#/activity/${encodeURIComponent(last.id)}">In 3D ansehen</a>${sleepTxt}`
        : nights ? `Keine neuen Touren.${sleepTxt}` : 'Keine neuen Aufzeichnungen. Auf der Uhr zuerst „Synchronisieren“ tippen.';
    } catch (err) { msg.textContent = `Fehler: ${err.message}`; }
    e.target.disabled = false;
  };

  // Status „wartet auf Uhr“ / „auf der Uhr“
  async function refreshStatus() {
    if (!watchConf.ok) return;
    try {
      const waiting = new Set((await relayFetch(`${watchConf.code}/tours`)).map((t) => t.id));
      view.querySelectorAll('[data-id]').forEach((row) => {
        const el = row.querySelector('.r-status');
        if (!el || !row.dataset.sent) return;
        el.textContent = waiting.has(row.dataset.id) ? 'Wartet auf die Uhr' : 'Auf der Uhr';
        el.className = `r-status ${waiting.has(row.dataset.id) ? 'wait' : 'done'}`;
      });
    } catch { /* offline */ }
  }
  refreshStatus();
}

function routeRow(r) {
  const mb = Math.max(1, Math.round((r.tileCount * KB_PER_TILE) / 1024));
  return `
    <div class="route-row" data-id="${esc(r.id)}" ${r.sentAt ? 'data-sent="1"' : ''}>
      ${sportBadge(r.sport, 'sm')}
      <div class="r-main">
        <b>${esc(r.name)}</b>
        <small>${fmtDist(r.stats.distance, 1)} · ${fmtEle(r.stats.elevationGain)} Aufstieg · Karte ca. ${mb} MB${r.waypoints?.length ? ` · ${r.waypoints.length} Wegpunkte` : ''}</small>
        <small class="r-status">${r.sentAt ? `Gesendet am ${fmtDate(r.sentAt)}` : 'Noch nicht gesendet'}</small>
      </div>
      <select data-act="sport" title="Sportart">${Object.entries(SPORTS).map(([k, v]) => `<option value="${k}" ${k === r.sport ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
      <button class="btn sm primary" data-act="send">${icon('device-watch', 16)}${r.sentAt ? 'Erneut senden' : 'An Uhr senden'}</button>
      <button class="icon-btn danger" data-act="del" aria-label="Löschen" title="Löschen">${icon('trash', 18)}</button>
    </div>`;
}
