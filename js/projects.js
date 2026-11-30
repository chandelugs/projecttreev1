import { store } from './store.js';
import { CARD_TYPES, ASSIGNEES, slug, formatDate } from './schema.js';
import { el, toast, loaderAfter, confirmDialog, projectEditor, run } from './ui.js';
import { nav } from './nav.js';

// The Sheet may hand a tick box back as true or as the text "true".
const flag = v => v === true || String(v).toLowerCase() === 'true';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
let showArchive = false, query = '';

export function mountProjects(root) {
  let alive = true;
  const admin = store.me.admin;
  const input = el('input', { class: 'text-input', id: 'new-project-name', type: 'text', placeholder: 'Name a new project', 'aria-label': 'New project name', autocomplete: 'off' });
  const form = el('form', { class: 'new-project' }, input, el('button', { class: 'btn btn-primary', type: 'submit', text: 'Create project' }));
  // Filters the lists by project title as you type.
  const search = el('input', { class: 'search-input', id: 'project-search', type: 'search', placeholder: 'Search projects by title or ID', 'aria-label': 'Search projects by title or ID', autocomplete: 'off' });
  search.value = query;
  search.addEventListener('input', () => { query = search.value; render(current); });
  const searchRow = el('label', { class: 'search-row', for: 'project-search' }, el('span', { class: 'search-icon', 'aria-hidden': 'true' }), search);
  const criticalTitle = el('h3', { class: 'group-title critical-title', text: 'Critical', hidden: true });
  const criticalList = el('ul', { class: 'project-list', id: 'critical-projects' });
  const otherTitle = el('h3', { class: 'group-title', text: 'Other projects', hidden: true });
  const list = el('ul', { class: 'project-list', id: 'other-projects' });
  const archiveToggle = el('button', { class: 'btn btn-quiet archive-toggle', type: 'button', hidden: true,
    onclick: () => { showArchive = !showArchive; render(current); } });
  const archiveList = el('ul', { class: 'project-list archived', id: 'archived-projects' });
  archiveToggle.setAttribute('aria-controls', 'archived-projects');
  const screen = el('div', { class: 'screen projects' },
    el('div', { class: 'projects-inner' },
      el('header', {}, el('h1', { text: 'Project Tree' }), el('p', { class: 'lede', text: 'Each project has its own canvas of requirements and tasks.' })),
      el('section', { class: 'stack' }, el('h2', { class: 'section-title', text: 'Projects' }), admin ? form : null, searchRow, criticalTitle, criticalList, otherTitle, list, archiveToggle, archiveList),
      el('section', {}, el('h2', { class: 'section-title', text: 'Tasks by assignee, across all projects' }),
        el('div', { class: 'people' }, ...ASSIGNEES.map(a => el('button', { class: 'btn', type: 'button', text: a.label, onclick: () => nav.go('a-' + slug(a.id)) })))),
      admin ? el('section', {}, el('h2', { class: 'section-title', text: 'Admin only' }),
        el('div', { class: 'people' }, el('button', { class: 'btn', type: 'button', text: 'Completed tasks', onclick: () => nav.go('completed') }))) : null));
  root.replaceChildren(screen);
  let current = [];

  function row(p) {
    const s = p.summary;
    const meta = CARD_TYPES.map(t => plural(s[t.id] || 0, t.label.toLowerCase())).join(' · ');
    // Health at a glance, read from card deadlines and priorities.
    const health = el('span', { class: 'project-health' });
    if (s.overdue) health.append(el('span', { class: 'overdue', text: s.overdue + ' overdue' }), ' · ');
    health.append(`${s.highOpen} high priority open`, s.nextDue ? ' · next due ' + formatDate(s.nextDue) : '');
    // Outlined in red when nothing is left to do: no tasks at all, or every task is done.
    // (openTasks is missing only if the server is on an older version; then fall back to "no tasks".)
    const idle = s.openTasks === undefined ? !(s.task > 0) : s.openTasks === 0;
    const open = el('button', { class: 'project-open' + (!p.archived && idle ? ' no-tasks' : ''), type: 'button', onclick: () => nav.go('p-' + p.id) },
      el('span', { class: 'project-name' }, flag(p.critical) && !p.archived ? el('span', { class: 'critical-badge', text: 'Critical' }) : null, p.name),
      p.notionId ? el('span', { class: 'project-id', text: p.notionId }) : null,
      p.description ? el('span', { class: 'project-desc', text: p.description }) : null,
      el('span', { class: 'project-meta', text: meta }), health);
    const actions = [];
    if (admin && !p.archived) {
      const on = flag(p.critical);
      const toggle = el('button', { class: 'btn btn-quiet critical-toggle', type: 'button', text: 'Critical', 'aria-label': (on ? 'Remove critical mark from ' : 'Mark as critical: ') + p.name,
        onclick: () => change(p, { critical: !on }, on ? 'No longer critical' : 'Marked critical') });
      toggle.setAttribute('aria-pressed', String(on));
      actions.push(toggle);
    }
    if (admin && !p.archived) actions.push(el('button', { class: 'btn btn-quiet', type: 'button', text: 'Edit', 'aria-label': 'Edit details of ' + p.name, onclick: () => edit(p) }));
    if (admin && p.archived) actions.push(
      el('button', { class: 'btn', type: 'button', text: 'Restore', 'aria-label': 'Restore ' + p.name, onclick: () => change(p, { archived: false }, 'Project restored') }),
      el('button', { class: 'btn btn-quiet btn-danger', type: 'button', text: 'Delete', 'aria-label': 'Delete ' + p.name, onclick: () => remove(p) }));
    return el('li', { class: 'project-row' }, open, ...actions);
  }
  function render(projects) {
    current = projects;
    const q = query.trim().toLowerCase();
    const shown = q ? projects.filter(p => p.name.toLowerCase().includes(q) || String(p.notionId || '').toLowerCase().includes(q)) : projects;
    const active = shown.filter(p => !p.archived), archived = shown.filter(p => p.archived);
    searchRow.hidden = projects.length === 0;
    // Critical projects are listed first, under their own heading, so they are the first thing checked.
    const critical = active.filter(p => flag(p.critical)), others = active.filter(p => !flag(p.critical));
    criticalTitle.hidden = otherTitle.hidden = !critical.length;
    criticalList.replaceChildren(...critical.map(row));
    criticalList.hidden = !critical.length;
    list.replaceChildren(...others.map(row));
    list.hidden = critical.length > 0 && !others.length;
    otherTitle.hidden = otherTitle.hidden || !others.length;
    if (!active.length) list.append(el('li', { class: 'empty', text: q ? `No active project matches “${query.trim()}”.` : admin ? 'No projects yet. Name one above to create its canvas.' : 'No projects yet.' }));
    archiveToggle.hidden = !archived.length;
    archiveToggle.textContent = `${showArchive ? 'Hide' : 'Show'} archive (${archived.length})`;
    archiveToggle.setAttribute('aria-expanded', String(showArchive));
    archiveList.replaceChildren(...(showArchive ? archived.map(row) : []));
  }
  async function refresh() {
    const known = store.peekProjects();
    if (known) render(known);
    const clear = known ? () => {} : loaderAfter(list, () => el('li', { class: 'skeleton' }));
    const projects = await run(store.listProjects());
    clear();
    if (projects && alive) render(projects);
  }
  // Applies a change on screen at once, then saves it; a failed save is rolled back.
  async function change(p, patch, message) {
    const before = current;
    render(current.map(x => (x.id === p.id ? { ...x, ...patch } : x)));
    if (await run(store.updateProject(p.id, patch))) toast(message);
    else if (alive) render(before);
  }
  async function edit(p) {
    const result = await projectEditor(p);
    if (!result) return;
    if (result.action === 'archive') change(p, { archived: true }, 'Project archived');
    else change(p, result.project, 'Project saved');
  }
  async function remove(p) {
    const yes = await confirmDialog({ title: 'Delete this project for good?', body: `"${p.name}" and all of its cards will be removed. This cannot be undone.`, confirmLabel: 'Delete project' });
    if (!yes || !await run(store.deleteProject(p.id))) return;
    toast('Project deleted');
    refresh();
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    input.value = '';
    if (!await run(store.createProject(name))) return;
    toast('Project created');
    refresh();
  });

  refresh();
  return () => { alive = false; };
}
