import { store } from './store.js';
import { nav } from './nav.js';
import { ASSIGNEES, slug } from './schema.js';
import { el, loaderAfter } from './ui.js';
import { mountProjects } from './projects.js';
import { mountCanvas } from './canvas.js';
import { mountCompleted } from './completed.js';
import { mountChanges } from './changes.js';
import { mountCalendar } from './calendar.js';
import { closeLegend } from './legend.js';
import { applyTheme, currentTheme } from './theme.js';

applyTheme(currentTheme());

// Lets :active pressed states work in iOS Safari.
document.addEventListener('touchstart', () => {}, { passive: true });

const app = document.getElementById('app');
let unmount = null;

function route() {
  if (unmount) unmount();
  closeLegend();
  const r = nav.route;
  const person = r.startsWith('a-') && ASSIGNEES.find(a => slug(a.id) === r.slice(2));
  if (person) unmount = mountCanvas(app, { kind: 'assignee', name: person.id });
  else if (r === 'completed' && store.me.admin) unmount = mountCompleted(app);
  else if (r === 'changes' && store.me.admin) unmount = mountChanges(app);
  else if (r === 'calendar') unmount = mountCalendar(app);
  else unmount = r.startsWith('p-') ? mountCanvas(app, { kind: 'project', id: r.slice(2) }) : mountProjects(app);
}

const clear = loaderAfter(app, () => el('div', { class: 'canvas-empty', text: 'Loading Project Tree…' }));
store.init().then(() => {
  clear();
  nav.onChange(route);
  route();
}, e => {
  clear();
  app.replaceChildren(el('div', { class: 'canvas-empty', text: 'Project Tree could not load. ' + ((e && e.message) || '') }));
});
