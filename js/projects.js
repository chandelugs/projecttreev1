import { store } from './store.js';
import { CARD_TYPES } from './schema.js';
import { el, toast, loaderAfter, confirmDialog } from './ui.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function mountProjects(root) {
  const input = el('input', { class: 'text-input', id: 'new-project-name', type: 'text', placeholder: 'Project name', 'aria-label': 'Project name', autocomplete: 'off' });
  const form = el('form', { class: 'new-project' }, input, el('button', { class: 'btn btn-primary', type: 'submit', text: 'Create project' }));
  const list = el('ul', { class: 'project-list' });
  const screen = el('div', { class: 'screen projects' },
    el('div', { class: 'projects-inner' },
      el('header', {}, el('h1', { text: 'Project Tree' }), el('p', { class: 'lede', text: 'Each project has its own canvas of requirements and tasks.' })),
      form, list));
  root.replaceChildren(screen);

  async function refresh() {
    const clear = loaderAfter(list, () => el('li', { class: 'skeleton' }));
    const projects = await store.listProjects();
    clear();
    list.replaceChildren();
    if (!projects.length) {
      list.append(el('li', { class: 'empty', text: 'No projects yet. Name one above to create its canvas.' }));
      return;
    }
    for (const p of projects) {
      const meta = CARD_TYPES.map(t => plural(p.counts[t.id] || 0, t.label.toLowerCase())).join(' · ');
      const open = el('button', { class: 'project-open', type: 'button', onclick: () => { location.hash = 'p-' + p.id; } },
        el('span', { class: 'project-name', text: p.name }), el('span', { class: 'project-meta', text: meta }));
      const del = el('button', { class: 'btn btn-quiet btn-danger', type: 'button', text: 'Delete', 'aria-label': 'Delete ' + p.name,
        onclick: async () => {
          const yes = await confirmDialog({ title: 'Delete this project?', body: `"${p.name}" and all of its cards will be removed. This cannot be undone.`, confirmLabel: 'Delete project' });
          if (!yes) return;
          await store.deleteProject(p.id);
          toast('Project deleted');
          refresh();
        } });
      list.append(el('li', { class: 'project-row' }, open, del));
    }
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    input.value = '';
    await store.createProject(name);
    toast('Project created');
    refresh();
  });

  refresh();
  return () => {};
}
