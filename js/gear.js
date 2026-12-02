// Ausrüstung: Schuhe, Räder, Ski & Co. mit Kilometerstand, Verschleißgrenze und Standard je Sportart
import { db, gearDb, newId } from './db.js';
import { SPORTS, sportOf } from './sports.js';
import { icon } from './icons.js';
import { fmtDist, fmtDurationShort, fmtNum, esc } from './format.js';
import { modal, confirmDialog, toast, mv } from './ui.js';

export const GEAR_KINDS = {
  shoe:  { label: 'Schuhe',      ic: 'shoe',      limit: 800 },
  bike:  { label: 'Fahrrad',     ic: 'bike',      limit: 0 },
  ski:   { label: 'Ski & Board', ic: 'snowflake', limit: 0 },
  pack:  { label: 'Rucksack & Bergausrüstung', ic: 'backpack', limit: 0 },
  other: { label: 'Sonstiges',   ic: 'tools',     limit: 0 },
};

/** Verwendung je Ausrüstung: Distanz (m, inkl. Startwert), Zeit, Anzahl, Höhenmeter */
export function gearUsage(acts, gear) {
  const map = new Map(gear.map((g) => [g.id, { dist: (g.startKm || 0) * 1000, time: 0, n: 0, gain: 0, last: 0 }]));
  for (const a of acts) {
    const u = a.gearId && map.get(a.gearId);
    if (!u) continue;
    u.dist += a.stats?.distance || 0; u.time += a.stats?.movingTime || 0; u.gain += a.stats?.elevationGain || 0; u.n++;
    u.last = Math.max(u.last, a.startTime || 0);
  }
  return map;
}

/** Standard-Ausrüstung für eine Sportart (nicht ausgemustert), sonst null */
export async function defaultGearFor(sport) {
  const list = await gearDb.all().catch(() => []);
  return list.find((g) => !g.retired && g.sports?.includes(sport))?.id || null;
}

export function gearOptions(list, selected) {
  const active = list.filter((g) => !g.retired || g.id === selected);
  return `<option value="">Keine</option>${active.map((g) => `<option value="${g.id}" ${g.id === selected ? 'selected' : ''}>${esc(g.name)}${g.retired ? ' (ausgemustert)' : ''}</option>`).join('')}`;
}

function gearDialog(g, onSaved) {
  const isNew = !g;
  g ||= { id: newId(), name: '', kind: 'shoe', sports: [], startKm: 0, limitKm: GEAR_KINDS.shoe.limit, retired: false, notes: '', createdAt: Date.now() };
  modal(`
    <h2>${isNew ? 'Ausrüstung hinzufügen' : 'Ausrüstung bearbeiten'}</h2>
    <label class="field">Name<input id="g-name" value="${esc(g.name)}" maxlength="80" placeholder="z. B. Trailschuh Speedgoat 6"></label>
    <div class="field-row">
      <label class="field">Art<select id="g-kind">${Object.entries(GEAR_KINDS).map(([k, v]) => `<option value="${k}" ${g.kind === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <label class="field">Startwert (km)<input id="g-start" type="number" min="0" step="1" value="${g.startKm || 0}"></label>
      <label class="field">Erinnern ab (km)<input id="g-limit" type="number" min="0" step="50" value="${g.limitKm || 0}" title="0 = keine Erinnerung"></label>
    </div>
    <div class="field">Standard für diese Sportarten<small class="muted">Neue Aktivitäten dieser Sportarten bekommen die Ausrüstung automatisch.</small>
      <div class="chips wrap" id="g-sports">${Object.entries(SPORTS).filter(([k]) => k !== 'other').map(([k, s]) => `<button type="button" class="chip ${g.sports?.includes(k) ? 'on' : ''}" data-s="${k}">${icon(s.ic, 14)}${s.label}</button>`).join('')}</div>
    </div>
    <label class="field">Notizen<textarea id="g-notes" rows="2" maxlength="500">${esc(g.notes || '')}</textarea></label>
    ${isNew ? '' : `<label class="check"><input type="checkbox" id="g-retired" ${g.retired ? 'checked' : ''}> Ausgemustert (wird nicht mehr vorgeschlagen)</label>`}
    <div class="modal-actions">
      ${isNew ? '' : `<button class="btn ghost danger" data-a="delete">${icon('trash', 16)}Löschen</button>`}
      <button class="btn ghost" data-a="cancel">Abbrechen</button><button class="btn primary" data-a="save">Speichern</button>
    </div>`,
  (m, close) => {
    const q = (s) => m.querySelector(s);
    q('#g-kind').onchange = (e) => { if (isNew) q('#g-limit').value = GEAR_KINDS[e.target.value].limit; };
    q('#g-sports').onclick = (e) => e.target.closest('[data-s]')?.classList.toggle('on');
    m.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'cancel') close();
      if (a === 'delete') {
        if (!(await confirmDialog(`„${g.name}“ löschen? Die Aktivitäten bleiben erhalten.`))) return;
        await gearDb.remove(g.id);
        for (const act of (await db.all()).filter((x) => x.gearId === g.id)) { delete act.gearId; await db.put(act); }
        toast('Ausrüstung gelöscht'); onSaved();
      }
      if (a === 'save') {
        const name = q('#g-name').value.trim();
        if (!name) { q('#g-name').focus(); return; }
        Object.assign(g, {
          name, kind: q('#g-kind').value,
          startKm: Math.max(0, Number(q('#g-start').value) || 0),
          limitKm: Math.max(0, Number(q('#g-limit').value) || 0),
          sports: [...m.querySelectorAll('#g-sports .on')].map((b) => b.dataset.s),
          notes: q('#g-notes').value.trim(),
          retired: q('#g-retired')?.checked || false,
        });
        // Eine Sportart hat höchstens eine Standard-Ausrüstung
        for (const other of await gearDb.all()) {
          if (other.id === g.id) continue;
          const keep = (other.sports || []).filter((s) => !g.sports.includes(s));
          if (keep.length !== (other.sports || []).length) await gearDb.put({ ...other, sports: keep });
        }
        await gearDb.put(g); close(); toast('Gespeichert', 'ok'); onSaved();
      }
    });
  });
}

export async function renderGear(view, { rerender }) {
  const [gear, acts] = await Promise.all([gearDb.all(), db.all()]);
  const use = gearUsage(acts, gear);
  const active = gear.filter((g) => !g.retired).sort((a, b) => use.get(b.id).dist - use.get(a.id).dist);
  const retired = gear.filter((g) => g.retired);
  const unassigned = acts.filter((a) => !a.gearId && a.stats?.distance > 0).length;

  const row = (g) => {
    const u = use.get(g.id), k = GEAR_KINDS[g.kind] || GEAR_KINDS.other;
    const pct = g.limitKm > 0 ? u.dist / 1000 / g.limitKm : 0;
    const warn = g.limitKm > 0 && pct >= 1;
    return `
      <button class="gear-row ${g.retired ? 'retired' : ''}" data-id="${g.id}">
        <span class="gear-ic">${icon(k.ic, 22)}</span>
        <span class="gear-main">
          <b>${esc(g.name)}${warn ? `<span class="tag warn">${icon('alert-triangle', 13)}Grenze erreicht</span>` : ''}</b>
          <small>${k.label}${g.sports?.length ? ` · Standard für ${g.sports.map((s) => sportOf(s).label).join(', ')}` : ''}</small>
          ${g.limitKm > 0 ? `<span class="gear-bar ${warn ? 'warn' : pct > 0.8 ? 'near' : ''}"><i style="width:${Math.min(100, pct * 100).toFixed(1)}%"></i></span>` : ''}
        </span>
        <span class="gear-val">${mv(fmtDist(u.dist, 0))}<small>${g.limitKm > 0 ? `von ${fmtNum(g.limitKm)} km · ` : ''}${u.n} ${u.n === 1 ? 'Aktivität' : 'Aktivitäten'} · ${fmtDurationShort(u.time)}</small></span>
      </button>`;
  };

  view.innerHTML = `
    <section class="page narrow">
      <div class="page-head keep">
        <div><div class="eyebrow">Kilometerstand & Verschleiß</div><h1>Ausrüstung</h1></div>
        <div class="actions"><button class="btn primary" id="g-add">${icon('plus', 18)}Hinzufügen</button></div>
      </div>
      ${gear.length ? `
      <div class="panel">
        <div class="panel-head"><h3>Im Einsatz</h3><small>${active.length}</small></div>
        <div class="gear-list">${active.map(row).join('') || '<p class="muted pad">Keine aktive Ausrüstung.</p>'}</div>
      </div>
      ${retired.length ? `<div class="panel"><div class="panel-head"><h3>Ausgemustert</h3><small>${retired.length}</small></div><div class="gear-list">${retired.map(row).join('')}</div></div>` : ''}
      ${unassigned ? `<p class="hint">${unassigned} Aktivitäten ohne Ausrüstung. Die Ausrüstung legst du in der Aktivität unter „Bearbeiten“ fest. Mit „Standard für Sportarten“ geht es bei neuen Aktivitäten automatisch.</p>` : ''}
      ` : `
      <div class="panel empty-panel">
        ${icon('backpack', 40, 'muted')}
        <h2>Behalte deine Ausrüstung im Blick</h2>
        <p>Lege Laufschuhe, Räder, Ski oder Bergschuhe an. Matterwatch zählt die Kilometer jeder Aktivität mit und erinnert dich, wenn z. B. Laufschuhe nach 800 km durch sind.</p>
        <button class="btn primary" id="g-add2">${icon('plus', 18)}Erste Ausrüstung anlegen</button>
      </div>`}
    </section>`;

  const open = (g) => gearDialog(g, rerender);
  view.querySelector('#g-add').onclick = () => open(null);
  view.querySelector('#g-add2')?.addEventListener('click', () => open(null));
  view.querySelectorAll('.gear-row').forEach((b) => (b.onclick = () => open(gear.find((g) => g.id === b.dataset.id))));
}

/** Kurzinfo für die Detailansicht */
export async function gearBadge(gearId) {
  if (!gearId) return '';
  const g = await gearDb.get(gearId).catch(() => null);
  if (!g) return '';
  const k = GEAR_KINDS[g.kind] || GEAR_KINDS.other;
  return `<a class="gear-chip" href="#/gear">${icon(k.ic, 16)}${esc(g.name)}</a>`;
}

