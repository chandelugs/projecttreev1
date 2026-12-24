import { FIELDS, PROJECT_FIELDS, formatDate, parseDate, parseLinks, formatLinks, isDocumentation, todayISO, addDays, flag } from './schema.js';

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

// For dialogs built outside this file: shows the element as a modal and returns a function that closes it.
export const openDialog = modal => openModal(modal);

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

// Asks the person to pick one of a few options. Resolves the chosen id, or null if cancelled.
export function chooseDialog({ title, body, options, confirmLabel }) {
  return new Promise(resolve => {
    const select = el('select', { id: 'choose-option', 'aria-label': title }, ...options.map(o => el('option', { value: o.id, text: o.label })));
    const cancel = el('button', { class: 'btn', type: 'button', text: 'Cancel' });
    const ok = el('button', { class: 'btn btn-primary', type: 'button', text: confirmLabel });
    const modal = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      el('h2', { text: title }), el('p', { text: body }), el('div', { class: 'field' }, select), el('div', { class: 'modal-actions' }, cancel, ok));
    const close = openModal(modal);
    const done = v => { close(); resolve(v); };
    cancel.addEventListener('click', () => done(null));
    ok.addEventListener('click', () => done(select.value));
    modal.addEventListener('dismiss', () => done(null));
    select.focus();
  });
}

// Project details form built from PROJECT_FIELDS.
// Resolves {action:'save', project} | {action:'archive'} | null.
// api is the server level; fields that need a newer server than that are left out.
// opts.saveAsTemplate adds a button that resolves {action:'template'}.
export function projectEditor(project, api = 0, opts = {}) {
  return new Promise(resolve => {
    const inputs = {};
    const grid = el('div', { class: 'modal-grid' });
    const error = el('p', { class: 'form-error', role: 'alert', hidden: true });
    const fields = PROJECT_FIELDS.filter(f => !f.needsApi || api >= f.needsApi);
    for (const f of fields) {
      const id = 'project-field-' + f.id;
      let input;
      if (f.kind === 'select') {
        input = el('select', { id });
        if (f.optional) input.append(el('option', { value: '', text: f.optional }));
        for (const o of f.options) input.append(el('option', { value: o.id, text: o.label }));
        if (!f.boolean && project[f.id] && !f.options.some(o => o.id === project[f.id])) input.append(el('option', { value: project[f.id], text: project[f.id] }));
      } else if (f.kind === 'date') {
        input = el('input', { id, type: 'text', inputmode: 'numeric', placeholder: 'DD/MM/YYYY', autocomplete: 'off', maxlength: '10' });
        input.value = formatDate(/^\d{4}-\d\d-\d\d$/.test(project[f.id] || '') ? project[f.id] : '');
        inputs[f.id] = input;
        grid.append(el('div', { class: 'field' + (f.wide ? ' wide' : '') }, el('label', { for: id, text: f.label }), ...datePicker(input)));
        continue;
      } else if (f.kind === 'check') {
        input = el('input', { id, type: 'checkbox' });
        input.checked = flag(project[f.id]);
        inputs[f.id] = input;
        grid.append(el('div', { class: 'field' + (f.wide ? ' wide' : '') }, el('label', { class: 'check-inline', for: id }, input, f.label)));
        continue;
      } else input = f.kind === 'textarea' ? el('textarea', { id, rows: '4' }) : el('input', { id, type: 'text', autocomplete: 'off' });
      input.value = f.boolean ? (project[f.id] === true ? 'yes' : '') : project[f.id] || '';
      inputs[f.id] = input;
      grid.append(el('div', { class: 'field' + (f.wide ? ' wide' : '') }, el('label', { for: id, text: f.label }), input));
    }
    const archive = el('button', { class: 'btn', type: 'button', text: project.template ? 'Archive template' : 'Archive project' });
    const asTemplate = opts.saveAsTemplate ? el('button', { class: 'btn', type: 'button', text: 'Save as template' }) : null;
    const cancel = el('button', { class: 'btn', type: 'button', text: 'Cancel' });
    const modal = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Project details', novalidate: true },
      el('h2', { text: 'Project details' }), grid, error,
      el('div', { class: 'modal-actions' }, archive, asTemplate, el('span', { class: 'spacer' }), cancel, el('button', { class: 'btn btn-primary', type: 'submit', text: 'Save' })));
    const close = openModal(modal);
    const done = v => { close(); resolve(v); };
    if (asTemplate) asTemplate.addEventListener('click', () => done({ action: 'template' }));
    modal.addEventListener('submit', e => {
      e.preventDefault();
      const next = {};
      const fail = (text, input) => { error.textContent = text; error.hidden = false; input.focus(); };
      for (const f of fields) {
        if (f.kind === 'check') { next[f.id] = inputs[f.id].checked; continue; }
        if (f.kind === 'date') {
          next[f.id] = parseDate(inputs[f.id].value);
          if (next[f.id] === null) return fail(`Enter the ${f.label.toLowerCase()} as DD/MM/YYYY, for example 25/12/2027.`, inputs[f.id]);
          continue;
        }
        next[f.id] = f.boolean ? inputs[f.id].value === 'yes' : inputs[f.id].value.trim();
      }
      const missing = fields.find(f => f.required && !next[f.id]);
      if (missing) return fail(missing.label + ' cannot be empty.', inputs[missing.id]);
      if (next.start && next.target && next.target <= next.start) return fail('The target launch date must be after the start date.', inputs.target);
      // A tentative tick means nothing without a target date.
      if ('tentative' in next && !next.target) next.tentative = false;
      done({ action: 'save', project: next });
    });
    archive.addEventListener('click', () => done({ action: 'archive' }));
    cancel.addEventListener('click', () => done(null));
    modal.addEventListener('dismiss', () => done(null));
    inputs[fields[0].id].focus();
  });
}

// A calendar for a typed DD/MM/YYYY box. The box stays the source of truth, so the format is the
// same on every device; the calendar only fills it in. Returns the nodes to put under the label.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function datePicker(input) {
  const panel = el('div', { class: 'calendar', hidden: true });
  const toggle = el('button', { class: 'btn calendar-toggle', type: 'button', text: 'Calendar', 'aria-label': 'Choose the date from a calendar', 'aria-expanded': 'false' });
  const row = el('div', { class: 'date-row' }, input, toggle);
  let month = '';
  const close = () => { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); };
  const pick = iso => {
    input.value = formatDate(iso);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    close(); input.focus();
  };
  function draw() {
    const [y, m] = month.split('-').map(Number), chosen = parseDate(input.value) || '', today = todayISO();
    const first = `${month}-01`, lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, days = new Date(y, m, 0).getDate();
    const step = n => () => { const d = new Date(y, m - 1 + n, 1); month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; draw(); };
    const grid = el('div', { class: 'calendar-grid' }, ...['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => el('span', { class: 'calendar-head', text: d })));
    for (let i = 0; i < lead; i++) grid.append(el('span', { class: 'calendar-pad' }));
    for (let d = 1; d <= days; d++) {
      const iso = addDays(first, d - 1);
      const b = el('button', { class: 'calendar-day' + (iso === today ? ' today' : '') + (iso === chosen ? ' chosen' : ''), type: 'button', text: String(d), 'aria-label': formatDate(iso), onclick: () => pick(iso) });
      if (iso === chosen) b.setAttribute('aria-pressed', 'true');
      grid.append(b);
    }
    // Always six weeks of cells, so the calendar keeps one size whichever month is shown.
    for (let i = lead + days; i < 42; i++) grid.append(el('span', { class: 'calendar-pad' }));
    panel.replaceChildren(
      el('div', { class: 'calendar-bar' },
        el('button', { class: 'btn btn-quiet', type: 'button', text: '←', 'aria-label': 'Previous month', onclick: step(-1) }),
        el('span', { class: 'calendar-month', text: `${MONTHS[m - 1]} ${y}` }),
        el('button', { class: 'btn btn-quiet', type: 'button', text: '→', 'aria-label': 'Next month', onclick: step(1) })),
      grid,
      el('div', { class: 'calendar-bar' },
        el('button', { class: 'btn btn-quiet', type: 'button', text: 'Today', onclick: () => pick(today) }),
        el('button', { class: 'btn btn-quiet', type: 'button', text: 'No date', onclick: () => { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); close(); input.focus(); } })));
  }
  toggle.addEventListener('click', () => {
    if (!panel.hidden) return close();
    month = (parseDate(input.value) || todayISO()).slice(0, 7);
    draw();
    panel.hidden = false; toggle.setAttribute('aria-expanded', 'true');
    (panel.querySelector('.chosen') || panel.querySelector('.today') || panel.querySelector('.calendar-day')).focus();
  });
  // Esc closes the calendar only, not the whole dialog.
  for (const node of [row, panel]) node.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) { e.stopPropagation(); close(); toggle.focus(); } });
  return [row, panel];
}

// Card form built from FIELDS. ctx.requirements lists what a task can link to: requirements and
// bigger tasks, each { id, title, group };
// ctx.lockAssignee fixes the assignee; ctx.canDelete === false hides the Delete button; ctx.hideLinks leaves links untouched.
// ctx.latest, if given, is a promise for the newest saved copy of the card (null if it has
// been deleted): when it arrives, every field the person has not touched is brought up to date.
// Resolves {action:'save', card, changed} | {action:'delete'} | {action: ctx.extra.action} | null, where "changed" holds
// only the fields this person altered, so a save never overwrites someone else's edit elsewhere.
export function cardEditor(card, isNew, ctx = {}) {
  return new Promise(resolve => {
    let base = card, closed = false;
    const readers = {}, setters = {}, dirty = new Set();
    const grid = el('div', { class: 'modal-grid' });
    const error = el('p', { class: 'form-error', role: 'alert', hidden: true });
    const note = el('p', { class: 'form-note', role: 'status', hidden: true });
    const fail = message => { error.textContent = message; error.hidden = false; };
    const fields = FIELDS.filter(f => (!f.onlyFor || f.onlyFor === card.type) && !(f.notFor && f.notFor === card.kind) && !(f.kind === 'links' && ctx.hideLinks));
    // Fields with "when" only show while the tick they depend on is ticked.
    const wraps = {}, showWhen = () => { for (const f of fields) if (f.when && wraps[f.id]) wraps[f.id].hidden = !(readers[f.when] && readers[f.when]()); };
    let titleInput = null, refillLinks = null, projectSelect = null;
    // ctx.projectChoice = { options: [{ id, name }], value } adds a Project choice at the top, for a
    // task captured on a person's canvas. "No project yet" is allowed. When a project is picked,
    // ctx.loadTargets(projectId) supplies what the task can be linked to inside it.
    if (ctx.projectChoice) {
      projectSelect = el('select', { id: 'card-field-project' }, el('option', { value: '', text: 'No project yet' }),
        ...ctx.projectChoice.options.map(o => el('option', { value: o.id, text: o.name })));
      projectSelect.value = ctx.projectChoice.value || '';
      let asked = 0;
      projectSelect.addEventListener('change', async () => {
        if (!refillLinks) return;
        dirty.add('requirements');
        const pid = projectSelect.value, mine = ++asked;
        if (!pid) return refillLinks([], ctx.emptyLinks);
        refillLinks([], 'Loading what this task can link to…');
        let items = [];
        try { items = await ctx.loadTargets(pid); } catch { items = []; }
        if (mine === asked && !closed) refillLinks(items, 'Nothing to link to in that project yet. The task will arrive there as a floater.');
      });
      grid.append(el('div', { class: 'field wide' }, el('label', { for: 'card-field-project', text: 'Project' }), projectSelect));
    }
    const startProject = projectSelect ? projectSelect.value : '';
    for (const f of fields) {
      const id = 'card-field-' + f.id;
      const wrap = el('div', { class: 'field' + (f.wide ? ' wide' : '') });
      const touch = () => dirty.add(f.id);
      wrap.addEventListener('input', touch);
      wrap.addEventListener('change', touch);
      wraps[f.id] = wrap;
      // A hint is a line of guidance, not a field: it holds no value and is never saved.
      if (f.kind === 'hint') { wrap.append(el('p', { class: 'field-hint', text: f.text })); grid.append(wrap); continue; }
      if (f.kind === 'check') {
        const box = el('input', { id, type: 'checkbox' });
        setters[f.id] = v => { box.checked = flag(v); showWhen(); };
        readers[f.id] = () => box.checked;
        box.addEventListener('change', showWhen);
        wrap.append(el('label', { class: 'check-inline', for: id }, box, f.label));
        setters[f.id](card[f.id]);
        grid.append(wrap);
        continue;
      }
      if (f.kind === 'links') {
        const list = el('div', { class: 'link-list', role: 'group', 'aria-label': f.label });
        // (Re)builds the tick list. Used again when a project is chosen for a task that had none.
        refillLinks = (items, emptyText) => {
          list.replaceChildren();
          if (!items.length) list.append(el('span', { class: 'topbar-label', text: emptyText || 'Nothing to link to in this project yet.' }));
          let group = '';
          for (const r of items) {
            if (r.group && r.group !== group) { group = r.group; list.append(el('span', { class: 'link-group', text: group })); }
            const box = el('input', { type: 'checkbox', id: id + '-' + r.id, value: r.id });
            list.append(el('label', { class: 'check', for: id + '-' + r.id }, box, el('span', { text: r.title })));
          }
        };
        refillLinks(ctx.requirements || [], ctx.emptyLinks);
        setters[f.id] = v => { const on = new Set(v || []); for (const b of list.querySelectorAll('input')) b.checked = on.has(b.value); };
        readers[f.id] = () => [...list.querySelectorAll('input:checked')].map(b => b.value);
        wrap.append(el('span', { class: 'field-label', text: f.label }), list);
      } else if (f.kind === 'urls') {
        const rows = el('div', { class: 'url-rows' });
        let serial = 0;
        const addRow = (link = { label: '', url: '' }) => {
          const n = ++serial;
          const label = el('input', { type: 'text', id: id + '-label-' + n, class: 'url-label', placeholder: 'Name, e.g. Drive folder', 'aria-label': 'Link name', autocomplete: 'off' });
          const url = el('input', { type: 'url', id: id + '-url-' + n, class: 'url-address', placeholder: 'https://…', 'aria-label': 'Link address', autocomplete: 'off' });
          label.value = link.label; url.value = link.url;
          const row = el('div', { class: 'url-row' }, label, url);
          row.append(el('button', { class: 'btn btn-quiet', type: 'button', text: 'Remove', 'aria-label': 'Remove this link', onclick: () => { row.remove(); touch(); } }));
          rows.append(row);
          return label;
        };
        setters[f.id] = v => { rows.replaceChildren(); parseLinks(v).forEach(addRow); };
        readers[f.id] = () => {
          const links = [...rows.children].map(r => ({ label: r.querySelector('.url-label').value.trim(), url: r.querySelector('.url-address').value.trim() })).filter(l => l.label || l.url);
          const bad = links.find(l => !/^https:\/\/\S+$/.test(l.url));
          if (bad) throw new Error('Each link needs an address starting with https:' + '/' + '/. Check “' + (bad.label || bad.url || 'the empty one') + '”.');
          return formatLinks(links);
        };
        wrap.append(el('span', { class: 'field-label', text: f.label }), rows,
          el('button', { class: 'btn add-link', type: 'button', text: 'Add link', onclick: () => { touch(); addRow().focus(); } }));
      } else {
        let input;
        if (f.kind === 'select') {
          input = el('select', { id, disabled: !!f.fixed || (f.id === 'assignee' && !!ctx.lockAssignee) });
          if (f.optional) input.append(el('option', { value: '', text: f.optional }));
          for (const o of f.options) input.append(el('option', { value: o.id, text: o.label }));
          setters[f.id] = v => {
            v = v ?? f.default ?? '';
            if (v && ![...input.options].some(o => o.value === v)) input.append(el('option', { value: v, text: v }));
            input.value = v;
          };
          readers[f.id] = () => input.value.trim();
        } else if (f.kind === 'date') {
          input = el('input', { id, type: 'text', inputmode: 'numeric', placeholder: 'DD/MM/YYYY', autocomplete: 'off', maxlength: '10' });
          setters[f.id] = v => { input.value = formatDate(v); };
          readers[f.id] = () => {
            const iso = parseDate(input.value);
            if (iso === null) { input.focus(); throw new Error(`Enter the ${f.label.toLowerCase()} as DD/MM/YYYY, for example 25/12/2026.`); }
            return iso;
          };
        } else {
          input = f.kind === 'textarea' ? el('textarea', { id, rows: '3' }) : el('input', { id, type: 'text', required: !!f.required, autocomplete: 'off' });
          setters[f.id] = v => { input.value = v ?? f.default ?? ''; };
          readers[f.id] = () => input.value.trim();
        }
        if (f.id === 'title') titleInput = input;
        if (f.kind === 'date') wrap.append(el('label', { for: id, text: f.label }), ...datePicker(input));
        else wrap.append(el('label', { for: id, text: f.label }), input);
      }
      setters[f.id](card[f.id]);
      grid.append(wrap);
    }
    showWhen();
    const typeLabel = isDocumentation(card) ? 'Documentation' : (FIELDS.find(f => f.id === 'type').options.find(o => o.id === card.type) || {}).label || 'card';
    const heading = (isNew ? 'New ' : 'Edit ') + typeLabel.toLowerCase();
    const del = el('button', { class: 'btn btn-danger', type: 'button', text: 'Delete' });
    const cancel = el('button', { class: 'btn', type: 'button', text: 'Cancel' });
    const save = el('button', { class: 'btn btn-primary', type: 'submit', text: isNew ? 'Add ' + typeLabel.toLowerCase() : 'Save' });
    // ctx.project = { name, open } shows which project the card belongs to, as a link that opens it.
    const projectLine = ctx.project ? el('p', { class: 'modal-project' }, 'Project: ',
      el('button', { class: 'link-button', type: 'button', text: ctx.project.name, 'aria-label': 'Open project ' + ctx.project.name, onclick: () => { done(null); ctx.project.open(); } })) : null;
    // ctx.extra = { label, action } adds one more button that closes the dialog with that action.
    const extra = ctx.extra ? el('button', { class: 'btn', type: 'button', text: ctx.extra.label, onclick: () => done({ action: ctx.extra.action }) }) : null;
    const modal = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': heading, novalidate: true },
      el('h2', { text: heading }), projectLine, note, grid, error,
      el('div', { class: 'modal-actions' }, isNew || ctx.canDelete === false ? null : del, extra, el('span', { class: 'spacer' }), cancel, save));
    const close = openModal(modal);
    const done = v => { closed = true; close(); resolve(v); };
    const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '') || (typeof a === 'boolean' || typeof b === 'boolean' ? flag(a) === flag(b) : String(a ?? '') === String(b ?? '')) || (Array.isArray(a) && !a.length && !b) || (Array.isArray(b) && !b.length && !a);
    // A task that already has a project: fetch what it can link to there, then tick its current links.
    if (startProject && refillLinks && ctx.loadTargets) {
      refillLinks([], 'Loading what this task can link to…');
      ctx.loadTargets(startProject).then(items => {
        if (closed || projectSelect.value !== startProject || dirty.has('requirements')) return;
        refillLinks(items, 'Nothing to link to in this project yet.');
        setters.requirements(base.requirements);
      }, () => { if (!closed && projectSelect.value === startProject) refillLinks([], 'Could not load the links for this project.'); });
    }
    if (ctx.latest) ctx.latest.then(latest => {
      if (closed || latest === undefined) return;
      if (latest === null) { fail('Someone else has deleted this card. Close this dialog.'); save.disabled = true; del.disabled = true; return; }
      let updated = false;
      for (const f of fields) {
        if (!setters[f.id] || dirty.has(f.id) || same(latest[f.id], base[f.id])) continue;
        setters[f.id](latest[f.id]); updated = true;
      }
      base = { ...base, ...latest };
      if (updated) { note.textContent = 'This card was changed by someone else since your screen last refreshed. The form now shows the latest version.'; note.hidden = false; }
    }, () => {});
    modal.addEventListener('submit', e => {
      e.preventDefault();
      const changed = {};
      try {
        for (const f of fields) {
          if (!readers[f.id]) continue;
          const value = readers[f.id]();
          if (isNew || (dirty.has(f.id) && !same(value, base[f.id]))) changed[f.id] = value;
        }
      } catch (err) { fail(err.message); return; }
      const next = { ...base, ...changed };
      if (!next.title) { fail('Give the card a title.'); if (titleInput) titleInput.focus(); return; }
      if (readers.phase && flag(next.phase)) {
        if (!/^[1-9]\d?$/.test(String(next.phaseNo || ''))) { fail('Give the phase a number from 1 to 99. It sets the order of phases on the timeline.'); return; }
        if (next.phaseStart && next.phaseEnd && next.phaseEnd < next.phaseStart) { fail('The phase end date cannot be before its start date.'); return; }
      }
      done({ action: 'save', card: next, changed, base, projectId: projectSelect ? projectSelect.value : undefined,
        links: readers.requirements ? readers.requirements() : undefined });
    });
    cancel.addEventListener('click', () => done(null));
    modal.addEventListener('dismiss', () => done(null));
    del.addEventListener('click', () => {
      if (del.classList.contains('armed')) return done({ action: 'delete' });
      del.classList.add('armed'); del.textContent = 'Confirm delete';
    });
    if (titleInput) titleInput.focus();
  });
}
