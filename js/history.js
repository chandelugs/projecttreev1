// A person's history, read from the Log: what they changed, and what others changed on their tasks.
import { store } from './store.js';
import { formatDate } from './schema.js';
import { el, openDialog } from './ui.js';

const or = (v, fallback) => v || fallback;
function describe(r) {
  if (r.action === 'Card changed') return `${r.field}: ${or(r.from, 'none')} → ${or(r.to, 'none')}`;
  if (r.action === 'Card added') return 'Added' + (r.to ? ` (${r.to})` : '');
  if (r.action === 'Card deleted') return 'Deleted';
  if (r.action === 'Card seen') return 'Marked as seen';
  if (r.action === 'Card marked not yet seen') return 'Marked as not yet seen';
  if (r.action === 'Project changed') return `Project ${r.field.toLowerCase()}: ${or(r.from, 'none')} → ${or(r.to, 'none')}`;
  return r.action;
}

// name: whose history. onJump(projectId, cardId): open that card in its project.
export function openHistory({ name, onJump }) {
  const own = name === store.me.name;
  let mode = 'by', page = 0, loadId = 0, closed = false;
  const list = el('div', { class: 'changelog history-list' });
  const older = el('button', { class: 'btn', type: 'button', text: 'Show older', hidden: true });
  const status = el('p', { class: 'history-status', role: 'status' });
  const tab = (id, text) => {
    const b = el('button', { class: 'btn', type: 'button', text, onclick: () => { if (mode !== id) { mode = id; start(); } } });
    b.dataset.mode = id;
    return b;
  };
  const tabs = [tab('by', own ? 'What I did' : `What ${name} did`), tab('to', own ? 'Changes to my tasks' : `Changes to ${name}’s tasks`)];
  const close = el('button', { class: 'btn btn-primary', type: 'button', text: 'Close' });
  const modal = el('div', { class: 'modal modal-big', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'History' },
    el('h2', { text: own ? 'My history' : `${name}’s history` }),
    el('div', { class: 'people' }, ...tabs), status, list,
    el('div', { class: 'modal-actions' }, older, el('span', { class: 'spacer' }), close));
  const shut = openDialog(modal);
  const end = () => { closed = true; shut(); };
  close.addEventListener('click', end);
  modal.addEventListener('dismiss', end);

  let lastDay = '';
  function append(rows) {
    for (const r of rows) {
      const day = r.when.slice(0, 10);
      if (day !== lastDay) { lastDay = day; list.append(el('h3', { class: 'history-day', text: formatDate(day) })); }
      const card = r.card
        ? (r.exists && r.projectId ? el('button', { class: 'link-button', type: 'button', text: r.card, 'aria-label': 'Open ' + r.card, onclick: () => { end(); onJump(r.projectId, r.cardId); } }) : el('b', { text: r.card + (r.exists || r.action === 'Card deleted' ? '' : ' (deleted since)') }))
        : el('b', { text: r.project || 'Project' });
      list.append(el('div', { class: 'history-row' },
        el('span', { class: 'history-time', text: r.when.slice(11, 16) }),
        el('div', { class: 'history-what' }, card, r.card && r.project ? el('span', { class: 'history-project', text: r.project }) : null,
          el('span', { class: 'history-change', text: describe(r) + (mode === 'to' ? ' · by ' + r.who : '') }))));
    }
  }
  async function load() {
    const mine = ++loadId;
    status.textContent = 'Loading…'; older.hidden = true;
    let data = null;
    try { data = await store.history(name, mode, page); } catch (e) { if (!closed && mine === loadId) status.textContent = 'Could not load the history. ' + ((e && e.message) || ''); return; }
    if (closed || mine !== loadId) return;
    append(data.rows);
    const shown = list.querySelectorAll('.history-row').length;
    status.textContent = shown ? `Showing ${formatDate(data.from)} to today.` : (page ? 'Nothing recorded this far back.' : 'Nothing recorded in the last 30 days.');
    if (store.remote === false) status.textContent = 'This preview keeps no change record, so there is nothing to show here.';
    older.hidden = !(data.canOlder && data.hasOlder);
  }
  function start() {
    page = 0; lastDay = ''; list.replaceChildren();
    for (const t of tabs) t.setAttribute('aria-pressed', String(t.dataset.mode === mode));
    load();
  }
  older.addEventListener('click', () => { page++; load(); });
  start();
  close.focus();
}
