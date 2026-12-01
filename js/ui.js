import { FIELDS, PROJECT_FIELDS, formatDate, parseDate, parseLinks, formatLinks, isDocumentation } from './schema.js';

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.filter(c => c != null));
  return node;
}

let toastTimer = 0;
export function toast(message) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// Shows a placeholder only if the wait passes 300ms. Returns a function that clears it.
export function loaderAfter(container, makeNode, ms = 300) {
  let node = null;
  const timer = setTimeout(() => { node = makeNode(); container.append(node); }, ms);
  return () => { clearTimeout(timer); if (node) node.remove(); };
}

// Wraps a save or load: shows a small "Working…" pill if it runs past 300ms and
// toasts the reason if it fails. Resolves to null on failure.
let busyCount = 0, busyNode = null;
export async function run(promise) {
  if (!busyNode) { busyNode = el('div', { class: 'busy', role: 'status', text: 'Working…' }); document.body.append(busyNode); }
  busyCount++;
  const timer = setTimeout(() => busyNode.classList.add('show'), 300);
  try { return await promise; }
  catch (e) { toast((e && e.message) || 'Something went wrong. Try again.'); return null; }
  finally { clearTimeout(timer); if (--busyCount === 0) busyNode.classList.remove('show'); }
}

function openModal(modal) {
  const backdrop = el('div', { class: 'backdrop' }, modal);
  const previous = document.activeElement;
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    document.removeEventListener('keydown', onKey);
    backdrop.classList.remove('show');
    setTimeout(() => backdrop.remove(), reducedMotion() ? 0 : 200);
    if (previous && previous.focus) previous.focus();
  };
  const onKey = e => { if (e.key === 'Escape') modal.dispatchEvent(new CustomEvent('dismiss')); };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('pointerdown', e => { if (e.target === backdrop) modal.dispatchEvent(new CustomEvent('dismiss')); });
  document.body.append(backdrop);
  requestAnimationFrame(() => backdrop.classList.add('show'));
  return close;
}

export function confirmDialog({ title, body, confirmLabel }) {
  return new Promise(resolve => {
    const cancel = el('button', { class: 'btn', type: 'button', text: 'Cancel' });
    const ok = el('button', { class: 'btn btn-danger armed', type: 'button', text: confirmLabel });
    const modal = el('div', { class: 'modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title },
      el('h2', { text: title }), el('p', { text: body }),
      el('div', { class: 'modal-actions' }, cancel, ok));
    const close = openModal(modal);
    const done = v => { close(); resolve(v); };
    cancel.addEventListener('click', () => done(false));
    ok.addEventListener('click', () => done(true));
    modal.addEventListener('dismiss', () => done(false));
    cancel.focus();
  });
}

// Shows text for copying. The Copy button uses the clipboard where the browser allows it;
// otherwise the text is left selected so Ctrl+C / Cmd+C finishes the job.
export function textDialog({ title, text }) {
  const area = el('textarea', { id: 'copy-text', class: 'copy-text', readonly: true, rows: '16', 'aria-label': title });
  area.value = text;
  const copy = el('button', { class: 'btn btn-primary', type: 'button', text: 'Copy' });
  const close = el('button', { class: 'btn', type: 'button', text: 'Close' });
  const modal = el('div', { class: 'modal modal-wide', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    el('h2', { text: title }), area, el('div', { class: 'modal-actions' }, close, copy));
  const shut = openModal(modal);
  copy.addEventListener('click', async () => {
    area.focus(); area.select();
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { try { ok = document.execCommand('copy'); } catch {} }
    toast(ok ? 'Copied' : 'Text selected. Press Ctrl+C or Cmd+C to copy.');
  });
  close.addEventListener('click', shut);
  modal.addEventListener('dismiss', shut);
  copy.focus();
}

// Project details form built from PROJECT_FIELDS.
// Resolves {action:'save', project} | {action:'archive'} | null.
export function projectEditor(project) {
  return new Promise(resolve => {
    const inputs = {};
    const grid = el('div', { class: 'modal-grid' });
    const error = el('p', { class: 'form-error', role: 'alert', hidden: true });
    for (const f of PROJECT_FIELDS) {
      const id = 'project-field-' + f.id;
      let input;
      if (f.kind === 'select') {
        input = el('select', { id });
        if (f.optional) input.append(el('option', { value: '', text: f.optional }));
        for (const o of f.options) input.append(el('option', { value: o.id, text: o.label }));
        if (project[f.id] && !f.options.some(o => o.id === project[f.id])) input.append(el('option', { value: project[f.id], text: project[f.id] }));
      } else input = f.kind === 'textarea' ? el('textarea', { id, rows: '4' }) : el('input', { id, type: 'text', autocomplete: 'off' });
      input.value = project[f.id] || '';
      inputs[f.id] = input;
      grid.append(el('div', { class: 'field' + (f.wide ? ' wide' : '') }, el('label', { for: id, text: f.label }), input));
    }
    const archive = el('button', { class: 'btn', type: 'button', text: 'Archive project' });
    const cancel = el('button', { class: 'btn', type: 'button', text: 'Cancel' });
    const modal = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Project details', novalidate: true },
      el('h2', { text: 'Project details' }), grid, error,
      el('div', { class: 'modal-actions' }, archive, el('span', { class: 'spacer' }), cancel, el('button', { class: 'btn btn-primary', type: 'submit', text: 'Save' })));
    const close = openModal(modal);
    const done = v => { close(); resolve(v); };
    modal.addEventListener('submit', e => {
      e.preventDefault();
      const next = {};
      for (const f of PROJECT_FIELDS) next[f.id] = inputs[f.id].value.trim();
      const missing = PROJECT_FIELDS.find(f => f.required && !next[f.id]);
      if (missing) { error.textContent = missing.label + ' cannot be empty.'; error.hidden = false; inputs[missing.id].focus(); return; }
      done({ action: 'save', project: next });
    });
    archive.addEventListener('click', () => done({ action: 'archive' }));
    cancel.addEventListener('click', () => done(null));
    modal.addEventListener('dismiss', () => done(null));
    inputs[PROJECT_FIELDS[0].id].focus();
  });
}

// Card form built from FIELDS. ctx.requirements lists the requirements a task can link to;
// ctx.canDelete === false hides the Delete button; ctx.hideLinks leaves links untouched.
// Resolves {action:'save', card} | {action:'delete'} | null.
export function cardEditor(card, isNew, ctx = {}) {
  return new Promise(resolve => {
    const inputs = {};
    const grid = el('div', { class: 'modal-grid' });
    const error = el('p', { class: 'form-error', role: 'alert', hidden: true });
    const fail = message => { error.textContent = message; error.hidden = false; };
    const fields = FIELDS.filter(f => (!f.onlyFor || f.onlyFor === card.type) && !(f.kind === 'links' && ctx.hideLinks));
    for (const f of fields) {
      const id = 'card-field-' + f.id;
      const wrap = el('div', { class: 'field' + (f.wide ? ' wide' : '') });
      if (f.kind === 'links') {
        const current = new Set(card[f.id] || []);
        const list = el('div', { class: 'link-list', role: 'group', 'aria-label': f.label });
        if (!(ctx.requirements || []).length) list.append(el('span', { class: 'topbar-label', text: 'No requirements in this project yet.' }));
        for (const r of ctx.requirements || []) {
          const box = el('input', { type: 'checkbox', id: id + '-' + r.id, value: r.id });
          box.checked = current.has(r.id);
          list.append(el('label', { class: 'check', for: id + '-' + r.id }, box, el('span', { text: r.title })));
        }
        inputs[f.id] = list;
        wrap.append(el('span', { class: 'field-label', text: f.label }), list);
      } else if (f.kind === 'urls') {
        // One row per link: a name and an https:// address.
        const rows = el('div', { class: 'url-rows' });
        const addRow = (link = { label: '', url: '' }) => {
          const n = rows.children.length + '-' + Date.now();
          const label = el('input', { type: 'text', id: id + '-label-' + n, class: 'url-label', placeholder: 'Name, e.g. Drive folder', 'aria-label': 'Link name', autocomplete: 'off' });
          const url = el('input', { type: 'url', id: id + '-url-' + n, class: 'url-address', placeholder: 'https://…', 'aria-label': 'Link address', autocomplete: 'off' });
          label.value = link.label; url.value = link.url;
          const row = el('div', { class: 'url-row' }, label, url);
          row.append(el('button', { class: 'btn btn-quiet', type: 'button', text: 'Remove', 'aria-label': 'Remove this link', onclick: () => row.remove() }));
          rows.append(row);
          return label;
        };
        parseLinks(card[f.id]).forEach(addRow);
        inputs[f.id] = rows;
        wrap.append(el('span', { class: 'field-label', text: f.label }), rows,
          el('button', { class: 'btn add-link', type: 'button', text: 'Add link', onclick: () => addRow().focus() }));
      } else {
        let input;
        if (f.kind === 'select') {
          input = el('select', { id, disabled: !!f.fixed });
          if (f.optional) input.append(el('option', { value: '', text: f.optional }));
          for (const o of f.options) input.append(el('option', { value: o.id, text: o.label }));
          // Keep a value that is no longer in the list rather than silently dropping it.
          if (card[f.id] && !f.options.some(o => o.id === card[f.id])) input.append(el('option', { value: card[f.id], text: card[f.id] }));
        } else if (f.kind === 'textarea') {
          input = el('textarea', { id, rows: '3' });
        } else if (f.kind === 'date') {
          // A plain text box, so the format is DD/MM/YYYY on every device.
          input = el('input', { id, type: 'text', inputmode: 'numeric', placeholder: 'DD/MM/YYYY', autocomplete: 'off', maxlength: '10' });
        } else {
          input = el('input', { id, type: 'text', required: !!f.required, autocomplete: 'off' });
        }
        input.value = f.kind === 'date' ? formatDate(card[f.id]) : card[f.id] ?? f.default ?? '';
        inputs[f.id] = input;
        wrap.append(el('label', { for: id, text: f.label }), input);
      }
      grid.append(wrap);
    }
    const typeLabel = isDocumentation(card) ? 'Documentation' : (FIELDS.find(f => f.id === 'type').options.find(o => o.id === card.type) || {}).label || 'card';
    const heading = (isNew ? 'New ' : 'Edit ') + typeLabel.toLowerCase();
    const del = el('button', { class: 'btn btn-danger', type: 'button', text: 'Delete' });
    const cancel = el('button', { class: 'btn', type: 'button', text: 'Cancel' });
    const save = el('button', { class: 'btn btn-primary', type: 'submit', text: isNew ? 'Add ' + typeLabel.toLowerCase() : 'Save' });
    const modal = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': heading, novalidate: true },
      el('h2', { text: heading }), grid, error,
      el('div', { class: 'modal-actions' }, isNew || ctx.canDelete === false ? null : del, el('span', { class: 'spacer' }), cancel, save));
    const close = openModal(modal);
    const done = v => { close(); resolve(v); };
    modal.addEventListener('submit', e => {
      e.preventDefault();
      const next = { ...card };
      for (const f of fields) {
        if (f.kind === 'links') next[f.id] = [...inputs[f.id].querySelectorAll('input:checked')].map(b => b.value);
        else if (f.kind === 'urls') {
          const links = [...inputs[f.id].children].map(r => ({ label: r.querySelector('.url-label').value.trim(), url: r.querySelector('.url-address').value.trim() })).filter(l => l.label || l.url);
          const bad = links.find(l => !/^https:\/\/\S+$/.test(l.url));
          if (bad) { fail('Each link needs an address starting with https://. Check “' + (bad.label || bad.url || 'the empty one') + '”.'); return; }
          next[f.id] = formatLinks(links);
        }
        else if (f.kind === 'date') {
          const iso = parseDate(inputs[f.id].value);
          if (iso === null) { fail(`Enter the ${f.label.toLowerCase()} as DD/MM/YYYY, for example 25/12/2026.`); inputs[f.id].focus(); return; }
          next[f.id] = iso;
        }
        else next[f.id] = inputs[f.id].value.trim();
      }
      if (!next.title) { fail('Give the card a title.'); inputs.title.focus(); return; }
      done({ action: 'save', card: next });
    });
    cancel.addEventListener('click', () => done(null));
    modal.addEventListener('dismiss', () => done(null));
    del.addEventListener('click', () => {
      if (del.classList.contains('armed')) return done({ action: 'delete' });
      del.classList.add('armed'); del.textContent = 'Confirm delete';
    });
    inputs.title.focus();
  });
}
