// Admin-only report: which task was completed on which date. Click a column heading to sort.
import { store } from './store.js';
import { formatDate } from './schema.js';
import { el, loaderAfter, run } from './ui.js';
import { nav } from './nav.js';

const COLUMNS = [
  { id: 'completedAt', label: 'Completed' },
  { id: 'title', label: 'Task' },
  { id: 'assignee', label: 'Assignee' },
  { id: 'projectName', label: 'Project' },
];

export function mountCompleted(root) {
  let alive = true, rows = [], sort = { id: 'completedAt', dir: -1 };
  const head = el('tr', {}), body = el('tbody', {});
  const note = el('p', { class: 'lede', text: '' });
  const screen = el('div', { class: 'screen report' },
    el('div', { class: 'report-inner' },
      el('div', {}, el('button', { class: 'btn btn-quiet', type: 'button', text: '← Projects', 'aria-label': 'Back to projects', onclick: () => nav.go('projects') })),
      el('h1', { text: 'Completed tasks' }), note,
      el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, head), body))));
  root.replaceChildren(screen);

  function render() {
    head.replaceChildren(...COLUMNS.map(c => {
      const active = sort.id === c.id;
      const th = el('th', { scope: 'col' }, el('button', { class: 'btn btn-quiet', type: 'button', text: c.label + (active ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''),
        onclick: () => { sort = { id: c.id, dir: active ? -sort.dir : (c.id === 'completedAt' ? -1 : 1) }; render(); } }));
      if (active) th.setAttribute('aria-sort', sort.dir > 0 ? 'ascending' : 'descending');
      return th;
    }));
    // Ties fall back to newest completion first, so sorting by assignee reads as a history per person.
    const sorted = [...rows].sort((a, b) => sort.dir * String(a[sort.id]).localeCompare(String(b[sort.id])) || b.completedAt.localeCompare(a.completedAt));
    body.replaceChildren(...sorted.map(r => el('tr', {},
      el('td', { text: (r.completedAt ? formatDate(r.completedAt) : 'Not recorded') + (r.approx && r.completedAt ? ' *' : '') }),
      el('td', { class: 'wrap', text: r.title }), el('td', { text: r.assignee || 'Unassigned' }), el('td', { class: 'wrap', text: r.projectName }))));
    if (!rows.length) body.append(el('tr', {}, el('td', { colspan: String(COLUMNS.length), text: 'No tasks have been marked Done yet.' })));
    note.textContent = `${rows.length} task${rows.length === 1 ? '' : 's'} marked Done.` + (rows.some(r => r.approx && r.completedAt) ? ' * Finished before completion dates were recorded; the date shown is the last edit.' : '');
  }

  (async () => {
    const clear = loaderAfter(body, () => el('tr', {}, el('td', { colspan: String(COLUMNS.length), text: 'Loading…' })));
    const data = await run(store.completedTasks());
    clear();
    if (!alive || !data) return;
    rows = data;
    render();
  })();
  return () => { alive = false; };
}
