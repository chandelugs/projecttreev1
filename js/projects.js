import { store } from './store.js';
import { CARD_TYPES, ASSIGNEES, slug, formatDate } from './schema.js';
import { el, toast, loaderAfter, confirmDialog, run } from './ui.js';
import { nav } from './nav.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function mountProjects(root) {
  const admin = store.me.admin;
  const input = el('input', { class: 'text-input', id: 'new-project-name', type: 'text', placeholder: 'Project name', 'aria-label': 'Project name', autocomplete: 'off' });
  const form = el('form', { class: 'new-project' }, input, el('button', { class: 'btn btn-primary', type: 'submit', text: 'Create project' }));
  const list = el('ul', { class: 'project-list' });
  const screen = el('div', { class: 'screen projects' },
    el('div', { class: 'projects-inner' },
      el('header', {}, el('h1', { text: 'Project Tree' }), el('p', { class: 'lede', text: 'Each project has its own canvas of requirements and tasks.' })),
      el('section', {}, el('h2', { class: 'section-title', text: 'Projects' }), el('div', { class: 'projects-inner', style: 'gap:12px' }, admin ? form : null, list)),
      el('section', {}, el('h2', { class: 'section-title', text: 'Tasks by assignee, across all projects' }),
        el('div', { class: 'people' }, ...ASSIGNEES.map(a => el('button', { class: 'btn', type: 'button', text: a.label, onclick: () => nav.go('a-' + slug(a.id)) }))))));
  root.replaceChildren(screen);

  async function refresh() {
    const clear = loaderAfter(list, () => el('li', { class: 'skeleton' }));
    const projects = await run(store.listProjects());
    clear();
    if (!projects) return;
    list.replaceChildren();
    if (!projects.length) {
      list.append(el('li', { class: 'empty', text: admin ? 'No projects yet. Name one above to create its canvas.' : 'No projects yet.' }));
      return;
    }
    for (const p of projects) {
      const s = p.summary;
      const meta = CARD_TYPES.map(t => plural(s[t.id] || 0, t.label.toLowerCase())).join(' · ');
      // Health at a glance, read from card deadlines and priorities.
      const health = el('span', { class: 'project-health' });
      if (s.overdue) health.append(el('span', { class: 'overdue', text: s.overdue + ' overdue' }), ' · ');
      health.append(`${s.highOpen} high priority open`, s.nextDue ? ' · next due ' + formatDate(s.nextDue) : '');
      const open = el('button', { class: 'project-open', type: 'button', onclick: () => nav.go('p-' + p.id) },
        el('span', { class: 'project-name', text: p.name }), el('span', { class: 'project-meta', text: meta }), health);
      const del = el('button', { class: 'btn btn-quiet btn-danger', type: 'button', text: 'Delete', 'aria-label': 'Delete ' + p.name,
        onclick: async () => {
          const yes = await confirmDialog({ title: 'Delete this project?', body: `"${p.name}" and all of its cards will be removed. This cannot be undone.`, confirmLabel: 'Delete project' });
          if (!yes) return;
          if (!await run(store.deleteProject(p.id))) return;
          toast('Project deleted');
          refresh();
        } });
      list.append(el('li', { class: 'project-row' }, open, admin ? del : null));
    }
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
  return () => {};
}
