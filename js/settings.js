// Einstellungen: Darstellung, Karte, Ziele, Daten
import { ACCENTS, MODES, getTheme, setTheme } from './theme.js';
import { prefs, savePrefs } from './prefs.js';
import { BASEMAPS, COLOR_MODES } from './map3d.js';
import { db, routesDb, sleepDb } from './db.js';
import { icon } from './icons.js';
import { logoMark } from './brand.js';

const MODE_ICONS = { system: 'device-desktop', light: 'sun', dark: 'moon' };

export async function renderSettings(view, { toast, confirmDialog, download, loadDemos, rerender }) {
  const t = getTheme();
  const [acts, routes, nights] = await Promise.all([db.all(), routesDb.all(), sleepDb.all()]);

  view.innerHTML = `
    <section class="page narrow">
      <div class="page-head"><div><div class="eyebrow">Matterwatch</div><h1>Einstellungen</h1></div></div>
      <div class="stack">
        <div class="panel">
          <div class="panel-head"><h3>Darstellung</h3>${icon('palette', 18, 'muted')}</div>
          <div class="setting">
            <div class="s-text"><b>Erscheinungsbild</b><span>Hell, dunkel oder wie das System</span></div>
            <div class="segmented" id="mode">
              ${Object.entries(MODES).map(([k, v]) => `<button data-mode="${k}" class="${t.mode === k ? 'on' : ''}">${icon(MODE_ICONS[k], 16)}${v}</button>`).join('')}
            </div>
          </div>
          <div class="setting">
            <div class="s-text"><b>Akzentfarbe</b><span id="accent-name">${(ACCENTS[t.accent] || ACCENTS.gletscher).label}</span></div>
            <div class="swatches" id="accents">
              ${Object.entries(ACCENTS).map(([k, a]) => `<button class="swatch ${t.accent === k ? 'on' : ''}" style="--c:${a.color}" data-accent="${k}" title="${a.label}" aria-label="${a.label}">${t.accent === k ? icon('check', 16) : ''}</button>`).join('')}
            </div>
          </div>
          <div class="setting">
            <div class="s-text"><b>Startbildschirm</b><span>Matterhorn-Bild beim Öffnen der App</span></div>
            <label class="switch"><input type="checkbox" id="splash" ${t.splash ? 'checked' : ''}><i></i></label>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Karte & Wiedergabe</h3>${icon('map', 18, 'muted')}</div>
          <div class="setting">
            <div class="s-text"><b>Kartenstil</b><span>Standard für die 3D-Wiedergabe</span></div>
            <select id="basemap">${Object.entries(BASEMAPS).map(([k, v]) => `<option value="${k}" ${prefs.basemap === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
          </div>
          <div class="setting">
            <div class="s-text"><b>Spur einfärben</b><span>Farbe der Strecke auf der Karte</span></div>
            <select id="color">${Object.entries(COLOR_MODES).map(([k, v]) => `<option value="${k}" ${prefs.color === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
          </div>
          <div class="setting">
            <div class="s-text"><b>Gelände-Überhöhung</b><span>Berge wirken bei höheren Werten steiler</span></div>
            <div class="row"><input type="range" id="exag" min="1" max="3" step="0.1" value="${prefs.exag}"><b class="num" id="exag-v">${prefs.exag.toFixed(1)}×</b></div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Wochenziele</h3>${icon('target', 18, 'muted')}</div>
          <div class="setting">
            <div class="s-text"><b>Distanz</b><span>0 blendet das Ziel aus</span></div>
            <div class="row"><input type="number" id="goal-km" min="0" max="2000" step="5" value="${prefs.goalKm}" style="width:96px"> km</div>
          </div>
          <div class="setting">
            <div class="s-text"><b>Höhenmeter</b><span>Aufstieg pro Woche</span></div>
            <div class="row"><input type="number" id="goal-gain" min="0" max="50000" step="100" value="${prefs.goalGain}" style="width:96px"> m</div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Daten</h3>${icon('database-export', 18, 'muted')}</div>
          <div class="setting">
            <div class="s-text"><b>Sicherung exportieren</b><span>${acts.length} Aktivitäten, ${routes.length} Touren und ${nights.length} Nächte als JSON-Datei</span></div>
            <button class="btn sm" id="export">${icon('download', 16)}Exportieren</button>
          </div>
          <div class="setting">
            <div class="s-text"><b>Sicherung importieren</b><span>Vorhandene Einträge bleiben erhalten</span></div>
            <button class="btn sm" id="import">${icon('upload', 16)}Importieren</button>
            <input type="file" id="import-file" accept=".json,application/json" hidden>
          </div>
          <div class="setting">
            <div class="s-text"><b>Demo-Daten</b><span>Zugspitze, Stilfser Joch, Eibsee und eine Beispiel-Schlafwoche</span></div>
            <div class="row">
              <button class="btn sm" id="demo-add">${icon('plus', 16)}Laden</button>
              <button class="btn sm ghost danger" id="demo-del">${icon('trash', 16)}Entfernen</button>
            </div>
          </div>
          <div class="setting">
            <div class="s-text"><b>Alle Daten löschen</b><span>Aktivitäten, Touren, Schlafdaten und Einstellungen in diesem Browser</span></div>
            <button class="btn sm danger" id="wipe">${icon('trash', 16)}Löschen</button>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Über</h3>${logoMark(28)}</div>
          <div class="credits">
            Matterwatch zeichnet Touren auf und spielt sie auf einer 3D-Karte ab. Alle Daten bleiben lokal in deinem Browser.<br>
            Karte: <a href="https://maplibre.org" target="_blank" rel="noopener">MapLibre GL JS</a> ·
            Satellitenbilder: Esri World Imagery ·
            Gelände: Mapzen/AWS Terrain Tiles ·
            Topo: © OpenStreetMap-Mitwirkende, OpenTopoMap (CC-BY-SA)<br>
            Icons: Tabler Icons (MIT) · Schriften: Inter, Barlow (OFL) · Foto: Matterhorn
          </div>
        </div>
      </div>
    </section>`;

  const $ = (s) => view.querySelector(s);
  const notifyTheme = () => window.dispatchEvent(new Event('themechange'));

  $('#mode').onclick = (e) => {
    const b = e.target.closest('[data-mode]'); if (!b) return;
    setTheme({ mode: b.dataset.mode }); notifyTheme();
  };
  $('#accents').onclick = (e) => {
    const b = e.target.closest('[data-accent]'); if (!b) return;
    setTheme({ accent: b.dataset.accent }); notifyTheme();
  };
  $('#splash').onchange = (e) => setTheme({ splash: e.target.checked });
  $('#basemap').onchange = (e) => { prefs.basemap = e.target.value; savePrefs(); };
  $('#color').onchange = (e) => { prefs.color = e.target.value; savePrefs(); };
  $('#exag').oninput = (e) => { prefs.exag = Number(e.target.value); $('#exag-v').textContent = `${prefs.exag.toFixed(1)}×`; savePrefs(); };
  $('#goal-km').onchange = (e) => { prefs.goalKm = Math.max(0, Number(e.target.value) || 0); savePrefs(); toast('Wochenziel gespeichert', 'ok'); };
  $('#goal-gain').onchange = (e) => { prefs.goalGain = Math.max(0, Number(e.target.value) || 0); savePrefs(); toast('Wochenziel gespeichert', 'ok'); };

  $('#export').onclick = async () => {
    const tracks = new Map((await db.allTracks()).map((t) => [t.id, t.points]));
    const activities = (await db.all()).map((m) => ({ ...m, points: m.points || tracks.get(m.id) || [] }));
    const data = { app: 'hoehenflug', version: 2, exportedAt: new Date().toISOString(), activities, routes: await routesDb.all(), sleep: await sleepDb.all(), prefs, theme: getTheme() };
    const d = new Date();
    download(`matterwatch-sicherung-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`, JSON.stringify(data), 'application/json');
  };
  $('#import').onclick = () => $('#import-file').click();
  $('#import-file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.app !== 'hoehenflug') throw new Error('Keine Matterwatch-Sicherung.');
      let n = 0;
      for (const a of data.activities || []) if (a.id && a.points?.length && !(await db.get(a.id))) { await db.put(a); n++; }
      for (const r of data.routes || []) if (r.id && !(await routesDb.get(r.id))) await routesDb.put(r);
      let k = 0;
      for (const r of data.sleep || []) if (r.date && !(await sleepDb.get(r.date))) { await sleepDb.put(r); k++; }
      toast(`${n} Aktivitäten${k ? ` und ${k} Nächte` : ''} wiederhergestellt`, 'ok');
      rerender();
    } catch (err) { toast(`Import fehlgeschlagen: ${err.message}`, 'error'); }
  };
  $('#demo-add').onclick = (e) => loadDemos(e.currentTarget);
  $('#demo-del').onclick = async () => {
    const demos = (await db.all()).filter((a) => a.source === 'demo');
    const nights = (await sleepDb.all()).filter((r) => r.source === 'demo');
    if (!demos.length && !nights.length) { toast('Keine Demo-Daten vorhanden'); return; }
    for (const a of demos) await db.remove(a.id);
    for (const r of nights) await sleepDb.remove(r.date);
    toast('Demo-Daten entfernt', 'ok'); rerender();
  };
  $('#wipe').onclick = async () => {
    if (!(await confirmDialog('Wirklich alle Aktivitäten, Touren, Schlafdaten und Einstellungen in diesem Browser löschen? Das lässt sich nicht rückgängig machen.', 'Alles löschen'))) return;
    for (const a of await db.all()) await db.remove(a.id);
    for (const r of await routesDb.all()) await routesDb.remove(r.id);
    for (const r of await sleepDb.all()) await sleepDb.remove(r.date);
    ['hoehenflug-prefs', 'hoehenflug-theme', 'hoehenflug-recording', 'hf-relay', 'hf-watch-code'].forEach((k) => localStorage.removeItem(k));
    location.hash = '#/'; location.reload();
  };
}
