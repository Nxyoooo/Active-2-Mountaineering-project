// Gemeinsame UI-Bausteine: Messwerte, Toasts, Dialoge, Download
import { icon } from './icons.js';
import { esc } from './format.js';

export const $ = (sel, root = document) => root.querySelector(sel);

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
  const close = () => { root.innerHTML = ''; document.removeEventListener('keydown', onEsc); };
  const onEsc = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onEsc);
  root.firstElementChild.addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) close(); });
  onMount?.(root.querySelector('.modal'), close);
  root.querySelector('input:not([type=hidden]),select,textarea,button')?.focus();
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

export function download(name, text, type = 'application/gpx+xml') {
  const url = URL.createObjectURL(text instanceof Blob ? text : new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const fileName = (s) => s.replace(/[^\p{L}\p{N}\-_ ]/gu, '').trim().replace(/\s+/g, '_') || 'aktivitaet';

/** Anstrengung 1–10 als Schieberegler mit Beschriftung */
export const RPE_LABELS = ['', 'Sehr leicht', 'Leicht', 'Locker', 'Moderat', 'Etwas hart', 'Hart', 'Hart', 'Sehr hart', 'Extrem hart', 'Maximal'];
export function rpeField(id, value) {
  const v = value || 0;
  return `<label class="field">Anstrengung <span class="rpe-out" id="${id}-out">${v ? `${v} · ${RPE_LABELS[v]}` : 'nicht angegeben'}</span>
    <input type="range" id="${id}" min="0" max="10" step="1" value="${v}" class="rpe" aria-label="Anstrengung 1 bis 10">
  </label>`;
}
export function bindRpe(root, id) {
  const inp = root.querySelector(`#${id}`), out = root.querySelector(`#${id}-out`);
  inp.addEventListener('input', () => { const v = Number(inp.value); out.textContent = v ? `${v} · ${RPE_LABELS[v]}` : 'nicht angegeben'; });
  return () => Number(inp.value) || null;
}
