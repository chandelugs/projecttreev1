import { store } from './store.js';
import { CARD_TYPES, ASSIGNEES, PROJECT_FIELDS, PROJECT_GROUPINGS, slug, formatDate } from './schema.js';
import { el, toast, loaderAfter, confirmDialog, projectEditor, run } from './ui.js';
import { nav } from './nav.js';
import { toggleLegend } from './legend.js';
import { versionText, openChangelog } from './about.js';
import { THEMES, currentTheme, setTheme } from './theme.js';

// The Sheet may hand a tick box back as true or as the text "true".
const flag = v => v === true || String(v).toLowerCase() === 'true';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
let showArchive = false, query = '';
// The chosen grouping is remembered per browser; the page works the same if that storage is unavailable.
let groupBy = '';
try { groupBy = localStorage.getItem('projecttree.groupBy') || ''; } catch {}
if (!PROJECT_GROUPINGS.includes(groupBy)) groupBy = '';
// Order of projects within each list: '' is the order they were created in, 'name' is A to Z.
let sortBy = '';
try { sortBy = localStorage.getItem('projecttree.sortBy') === 'name' ? 'name' : ''; } catch {}
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });

export function mountProjects(root) {
  let alive = true;
  const admin = store.me.admin;
  const input = el('input', { class: 'text-input', id: 'new-project-name', type: 'text', placeholder: 'Name a new project', 'aria-label': 'New project name', autocomplete: 'off' });
  // Private: only offered when the server can enforce it.
  const privateBox = el('input', { type: 'checkbox', id: 'new-project-private' });
  const privateOpt = store.api >= 7 ? el('label', { class: 'check-inline', for: 'new-project-private' }, privateBox, 'Private: only I can see it') : null;
  // Start from: copies a template's cards into the new project. Offered once a template exists.
  const canTemplate = store.api >= 10;
  const startSelect = el('select', { class: 'btn', id: 'new-project-template', 'aria-label': 'Start the project from', hidden: true });
  const form = el('form', { class: 'new-project' }, input, startSelect, el('button', { class: 'btn btn-primary', type: 'submit', text: 'Create project' }), privateOpt);
  // Templates: projects kept as patterns. Listed apart, for admins.
  const templateInput = el('input', { class: 'text-input', id: 'new-template-name', type: 'text', placeholder: 'Name a new template', 'aria-label': 'New template name', autocomplete: 'off' });
  const templateForm = el('form', { class: 'new-project' }, templateInput, el('button', { class: 'btn', type: 'submit', text: 'Create template' }));
  const templateList = el('ul', { class: 'project-list', id: 'template-projects' });
  const templateSection = admin && canTemplate ? el('section', { class: 'stack' }, el('h2', { class: 'section-title', text: 'Templates' }),
    el('p', { class: 'lede', text: 'A template is a project you edit like any other. Its cards can be copied into a new project, or added to an existing one from inside that project.' }),
    templateForm, templateList) : null;
  // Filters the lists by project title as you type.
  const search = el('input', { class: 'search-input', id: 'project-search', type: 'search', placeholder: 'Search projects by title or ID', 'aria-label': 'Search projects by title or ID', autocomplete: 'off' });
  search.value = query;
  search.addEventListener('input', () => { query = search.value; render(current); });
  const groupSelect = el('select', { class: 'btn', id: 'project-group-by', 'aria-label': 'Group projects by' }, el('option', { value: '', text: 'No grouping' }),
    ...PROJECT_GROUPINGS.map(id => el('option', { value: id, text: 'Group by ' + PROJECT_FIELDS.find(f => f.id === id).label.toLowerCase() })));
  groupSelect.value = groupBy;
  groupSelect.addEventListener('change', () => { groupBy = groupSelect.value; try { localStorage.setItem('projecttree.groupBy', groupBy); } catch {} render(current); });
  const sortSelect = el('select', { class: 'btn', id: 'project-sort', 'aria-label': 'Order projects by' },
    el('option', { value: '', text: 'Order: as created' }), el('option', { value: 'name', text: 'Order: A to Z' }));
  sortSelect.value = sortBy;
  sortSelect.addEventListener('change', () => { sortBy = sortSelect.value; try { localStorage.setItem('projecttree.sortBy', sortBy); } catch {} render(current); });
  const searchRow = el('div', { class: 'filter-row' },
    el('label', { class: 'search-row', for: 'project-search' }, el('span', { class: 'search-icon', 'aria-hidden': 'true' }), search), sortSelect, groupSelect);
  const groupsBox = el('div', { class: 'board', id: 'project-groups' });
  const criticalTitle = el('h3', { class: 'group-title critical-title', text: 'Critical', hidden: true });
  const criticalList = el('ul', { class: 'project-list', id: 'critical-projects' });
  const otherTitle = el('h3', { class: 'group-title', text: 'Other projects', hidden: true });
  const list = el('ul', { class: 'project-list', id: 'other-projects' });
  const archiveToggle = el('button', { class: 'btn btn-quiet archive-toggle', type: 'button', hidden: true,
    onclick: () => { showArchive = !showArchive; render(current); } });
  const archiveList = el('ul', { class: 'project-list archived', id: 'archived-projects' });
  archiveToggle.setAttribute('aria-controls', 'archived-projects');
  // One button per person. Each shows how many tasks that person has been given but not yet seen.
  const personButtons = ASSIGNEES.map(a => ({ id: a.id, node: el('button', { class: 'btn', type: 'button', onclick: () => nav.go('a-' + slug(a.id)) }) }));
  const people = el('div', { class: 'people' }, ...personButtons.map(b => b.node));
  function showPeople() {
    for (const b of personButtons) {
      const n = (store.unseen || {})[b.id] || 0;
      b.node.replaceChildren(b.id + (b.id === store.me.name ? ' (you)' : ''), n ? el('span', { class: 'unseen-pill', text: n + ' new' }) : '');
      b.node.setAttribute('aria-label', b.id + (n ? ', ' + n + ' tasks not yet seen' : ''));
    }
  }
  showPeople();
  const themeSelect = el('select', { class: 'btn', id: 'theme-choice' }, ...THEMES.map(t => el('option', { value: t.id, text: t.label })));
  themeSelect.value = currentTheme();
  themeSelect.addEventListener('change', () => setTheme(themeSelect.value));
  const inner = el('div', { class: 'projects-inner' });
  const screen = el('div', { class: 'screen projects' }, inner);
  inner.append(
      el('header', { class: 'page-head' }, el('div', {}, el('h1', { text: 'Project Tree' }), el('p', { class: 'lede', text: 'Each project has its own canvas of requirements and tasks.' })),
        el('div', { class: 'topbar-group' }, el('button', { class: 'btn', type: 'button', text: 'Calendar', 'aria-label': 'Open the calendar of project launch dates', onclick: () => nav.go('calendar') }),
          el('button', { class: 'btn', type: 'button', text: 'Legend', 'aria-label': 'Show or hide the legend', onclick: () => toggleLegend() }))),
      el('section', { class: 'stack' }, el('h2', { class: 'section-title', text: 'Projects' }), admin ? form : null, searchRow, criticalTitle, criticalList, otherTitle, list, groupsBox, archiveToggle, archiveList),
      templateSection,
      el('section', {}, el('h2', { class: 'section-title', text: 'Tasks by assignee, across all projects' }),
        people),
      admin ? el('section', {}, el('h2', { class: 'section-title', text: 'Admin only' }),
        el('div', { class: 'people' }, el('button', { class: 'btn', type: 'button', text: 'Completed tasks', onclick: () => nav.go('completed') }),
          el('button', { class: 'btn', type: 'button', text: 'Weekly changes', onclick: () => nav.go('changes') }))) : null,
      el('footer', { class: 'page-foot' }, el('span', { class: 'version', text: versionText }),
        el('button', { class: 'btn', type: 'button', text: 'Changelog', 'aria-label': 'Open the changelog', onclick: () => openChangelog() }),
        el('span', { class: 'spacer' }), el('label', { class: 'version', for: 'theme-choice', text: 'Appearance' }), themeSelect));
  root.replaceChildren(screen);
  let current = [];

  function row(p) {
    const s = p.summary;
    const meta = CARD_TYPES.map(t => plural(s[t.id] || 0, t.label.toLowerCase())).join(' · ');
    // Health at a glance, read from card deadlines and priorities.
    const health = el('span', { class: 'project-health' });
    if (s.overdue) health.append(el('span', { class: 'overdue', text: s.overdue + ' overdue' }), ' · ');
    if (!p.template) health.append(s.nextDue ? 'Next due ' + formatDate(s.nextDue) : (s.overdue ? '' : 'No deadlines ahead'));
    // Outlined in red when nothing is left to do: no tasks at all, or every task is done.
    // (openTasks is missing only if the server is on an older version; then fall back to "no tasks".)
    const idle = s.openTasks === undefined ? !(s.task > 0) : s.openTasks === 0;
    const open = el('button', { class: 'project-open' + (!p.archived && !p.template && idle ? ' no-tasks' : ''), type: 'button', onclick: () => nav.go('p-' + p.id) },
      el('span', { class: 'project-name' }, flag(p.critical) && !p.archived ? el('span', { class: 'critical-badge', text: 'Critical' }) : null,
        p.private ? el('span', { class: 'private-badge', text: 'Private' }) : null,
        p.template ? el('span', { class: 'private-badge', text: 'Template' }) : null, p.name),
      [p.notionId, p.category, p.owner].some(Boolean) ? el('span', { class: 'project-id', text: [p.notionId, p.category, p.owner].filter(Boolean).join(' · ') }) : null,
      p.description ? el('span', { class: 'project-desc', text: p.description }) : null,
      el('span', { class: 'project-meta', text: meta }), health);
    const actions = [];
    if (admin && !p.archived && !p.template) {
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
    return el('li', { class: 'project-row' }, open, actions.length ? el('div', { class: 'project-actions' }, ...actions) : null);
  }
  function render(projects) {
    current = projects;
    const q = query.trim().toLowerCase();
    const matching = q ? projects.filter(p => p.name.toLowerCase().includes(q) || String(p.notionId || '').toLowerCase().includes(q)) : projects;
    const shown = sortBy === 'name' ? [...matching].sort(byName) : matching;
    // Templates are kept out of the project list; archived ones still appear in the archive.
    const active = shown.filter(p => !p.archived && !p.template), archived = shown.filter(p => p.archived);
    const templates = projects.filter(p => p.template && !p.archived);
    templateList.replaceChildren(...templates.map(row));
    if (!templates.length) templateList.append(el('li', { class: 'empty', text: 'No templates yet. Create one above, or open a project’s Edit dialog and choose “Save as template”.' }));
    const keep = startSelect.value;
    startSelect.replaceChildren(el('option', { value: '', text: 'Start blank' }), ...templates.map(t => el('option', { value: t.id, text: 'From: ' + t.name })));
    startSelect.value = templates.some(t => t.id === keep) ? keep : '';
    startSelect.hidden = !canTemplate || !templates.length;
    searchRow.hidden = projects.length === 0;
    // Critical projects are listed first, under their own heading, so they are the first thing checked.
    const critical = active.filter(p => flag(p.critical)), others = active.filter(p => !flag(p.critical));
    // With a grouping chosen, the page widens into a board: one column per value, in the order
    // the options are defined, projects with no value last, and Critical pinned as the first column.
    const field = PROJECT_FIELDS.find(f => f.id === groupBy);
    const grouped = !!field && active.length > 0;
    inner.classList.toggle('wide', grouped);
    criticalTitle.hidden = grouped || !critical.length;
    otherTitle.hidden = !critical.length;
    criticalList.replaceChildren(...(grouped ? [] : critical.map(row)));
    criticalList.hidden = grouped || !critical.length;
    groupsBox.replaceChildren();
    groupsBox.hidden = !grouped;
    if (grouped) {
      const column = (heading, members, cls = '') => el('div', { class: 'group-col' },
        el('h3', { class: 'group-title ' + cls, text: `${heading} · ${members.length}` }), el('ul', { class: 'project-list' }, ...members.map(row)));
      if (critical.length) groupsBox.append(column('Critical', critical, 'critical-title'));
      const known = field.options.map(o => o.id);
      const extra = [...new Set(others.map(p => p[groupBy]).filter(v => v && !known.includes(v)))];
      for (const value of [...known, ...extra, '']) {
        const members = others.filter(p => (p[groupBy] || '') === value);
        if (members.length) groupsBox.append(column(value || field.optional, members));
      }
    }
    list.replaceChildren(...(grouped ? [] : others.map(row)));
    list.hidden = grouped || (critical.length > 0 && !others.length);
    otherTitle.hidden = grouped || otherTitle.hidden || !others.length;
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
    if (projects && alive) { render(projects); showPeople(); }
  }
  // Applies a change on screen at once, then saves it; a failed save is rolled back.
  async function change(p, patch, message) {
    const before = current;
    render(current.map(x => (x.id === p.id ? { ...x, ...patch } : x)));
    if (await run(store.updateProject(p.id, patch))) toast(message);
    else if (alive) render(before);
  }
  async function edit(p) {
    const result = await projectEditor(p, store.api, { saveAsTemplate: canTemplate && !p.template });
    if (!result) return;
    if (result.action === 'template') {
      const made = await run(store.saveAsTemplate(p.id, p.name + ' template'));
      if (made) { toast(`Template created with ${made.added} card${made.added === 1 ? '' : 's'}`); refresh(); }
      return;
    }
    if (result.action === 'archive') change(p, { archived: true }, p.template ? 'Template archived' : 'Project archived');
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
    const isPrivate = privateBox.checked, from = startSelect.value;
    privateBox.checked = false; startSelect.value = '';
    if (!await run(store.createProject(name, isPrivate, from))) return;
    toast((isPrivate ? 'Private project created' : 'Project created') + (from ? ' from its template' : ''));
    refresh();
  });

  templateForm.addEventListener('submit', async e => {
    e.preventDefault();
    const name = templateInput.value.trim();
    if (!name) { templateInput.focus(); return; }
    templateInput.value = '';
    if (!await run(store.createProject(name, false, '', true))) return;
    toast('Template created');
    refresh();
  });

  refresh();
  return () => { alive = false; };
}
