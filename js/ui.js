import { FIELDS } from './schema.js';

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

// Card form built from FIELDS. Resolves {action:'save', card} | {action:'delete'} | null.
export function cardEditor(card, isNew) {
  return new Promise(resolve => {
    const inputs = {};
    const grid = el('div', { class: 'modal-grid' });
    for (const f of FIELDS) {
      const id = 'card-field-' + f.id;
      let input;
      if (f.kind === 'select') {
        input = el('select', { id });
        for (const o of f.options) input.append(el('option', { value: o.id, text: o.label }));
      } else {
        input = el('input', { id, type: f.kind === 'date' ? 'date' : 'text', required: !!f.required, autocomplete: 'off' });
      }
      input.value = card[f.id] ?? f.default ?? '';
      inputs[f.id] = input;
      grid.append(el('div', { class: 'field' + (f.wide ? ' wide' : '') }, el('label', { for: id, text: f.label }), input));
    }
    const del = el('button', { class: 'btn btn-danger', type: 'button', text: 'Delete' });
    const cancel = el('button', { class: 'btn', type: 'button', text: 'Cancel' });
    const save = el('button', { class: 'btn btn-primary', type: 'submit', text: isNew ? 'Add card' : 'Save' });
    const modal = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': isNew ? 'New card' : 'Edit card' },
      el('h2', { text: isNew ? 'New card' : 'Edit card' }), grid,
      el('div', { class: 'modal-actions' }, isNew ? null : del, el('span', { class: 'spacer' }), cancel, save));
    const close = openModal(modal);
    const done = v => { close(); resolve(v); };
    modal.addEventListener('submit', e => {
      e.preventDefault();
      const next = { ...card };
      for (const f of FIELDS) next[f.id] = inputs[f.id].value.trim();
      if (!next.title) { inputs.title.focus(); return; }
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
