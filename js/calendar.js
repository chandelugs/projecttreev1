// The calendar page: every project that has a target launch date, drawn on one horizontal
// timeline. A project appears here once an admin has given it a target date; nothing else
// places it. Kept deliberately bare: a bar from start to launch, the launch date, and today.
import { store } from './store.js';
import { projectTimeline, finishedUpTo, formatDate, todayISO, daysBetween, addDays } from './schema.js';
import { el, loaderAfter, run, toast, projectEditor } from './ui.js';
import { nav } from './nav.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_WIDTH = 84;
const firstOfMonth = iso => iso.slice(0, 8) + '01';
const nextMonth = iso => { const [y, m] = iso.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; };

export function mountCalendar(root) {
  let alive = true, queueOpen = false;
  const body = el('div', { class: 'cal-body' });
  const screen = el('div', { class: 'screen report' },
    el('div', { class: 'report-inner cal-inner' },
      el('div', {}, el('button', { class: 'btn btn-quiet', type: 'button', text: '← Projects', 'aria-label': 'Back to projects', onclick: () => nav.go('projects') })),
      el('h1', { text: 'Calendar' }),
      el('p', { class: 'lede', text: 'Projects with a target launch date, earliest launch first. A bar is solid up to its latest finished phase, or up to today if the project has no phases.' }),
      body));
  root.replaceChildren(screen);

  const open = p => { nav.viaCalendar = p.id; nav.go('p-' + p.id); };
  // Admins set a queued project's dates here; saving moves it onto the timeline.
  async function setDates(p) {
    const result = await projectEditor(p, store.api);
    if (!result || !alive) return;
    const patch = result.action === 'archive' ? { archived: true } : result.project;
    if (!await run(store.updateProject(p.id, patch)) || !alive) return;
    toast(result.action === 'archive' ? 'Project archived' : patch.target ? 'On the calendar' : 'Project saved');
    const list = await run(store.listProjects());
    if (alive && list) render(list);
  }
  // The queue: projects that have no target launch date yet, so are not on the timeline.
  function queue(projects) {
    const waiting = projects.filter(p => !p.archived && !p.template && !projectTimeline(p)).sort((a, b) => a.name.localeCompare(b.name));
    if (!waiting.length) return null;
    const admin = store.me.admin;
    // Closed until asked for, so the timeline is all that shows on arrival. It stays as the
    // person left it while they work through the queue.
    const list = el('ul', { class: 'cal-queue-list', id: 'cal-queue-list', hidden: !queueOpen }, ...waiting.map(p => el('li', { class: 'cal-queue-item' },
      el('button', { class: 'cal-queue-name', type: 'button', text: p.name, 'aria-label': 'Open ' + p.name, onclick: () => open(p) }),
      admin ? el('button', { class: 'btn btn-quiet cal-queue-set', type: 'button', text: 'Set dates', 'aria-label': 'Set dates for ' + p.name, onclick: () => setDates(p) }) : null)));
    const label = () => `${queueOpen ? 'Hide' : 'Show'} queue: no target launch date yet (${waiting.length})`;
    const toggle = el('button', { class: 'btn cal-queue-toggle', type: 'button', text: label(), 'aria-expanded': String(queueOpen), 'aria-controls': 'cal-queue-list',
      onclick: () => { queueOpen = !queueOpen; list.hidden = !queueOpen; toggle.textContent = label(); toggle.setAttribute('aria-expanded', String(queueOpen)); } });
    return el('section', { class: 'cal-queue' }, toggle, list);
  }
  function render(projects) {
    const today = todayISO();
    const rows = projects.filter(p => !p.archived && !p.template).map(p => ({ p, t: projectTimeline(p, today) })).filter(r => r.t)
      .sort((a, b) => (a.t.target < b.t.target ? -1 : a.t.target > b.t.target ? 1 : a.p.name.localeCompare(b.p.name)));
    if (!rows.length) {
      body.replaceChildren(...[el('p', { class: 'empty', text: 'No project has a target launch date yet.' + (store.me.admin ? ' Open the queue below and set dates for a project; it will then appear here.' : '') }), queue(projects)].filter(Boolean));
      return;
    }
    // The span shown: whole months, from the earliest start (or today) to the latest launch.
    let from = today, to = today;
    for (const { t } of rows) { if ((t.start || t.target) < from) from = t.start || t.target; if (t.target > to) to = t.target; }
    from = firstOfMonth(from); to = nextMonth(to);
    const total = daysBetween(from, to), at = iso => (daysBetween(from, iso) / total * 100).toFixed(3) + '%';
    const months = [];
    for (let m = from; m < to; m = nextMonth(m)) months.push(m);
    const head = el('div', { class: 'cal-months', 'aria-hidden': 'true' }, ...months.map(m => el('span', { class: 'cal-month', style: `left:${at(m)}`,
      text: MONTHS[Number(m.slice(5, 7)) - 1] + (m.slice(5, 7) === '01' || m === from ? ' ' + m.slice(0, 4) : '') })));
    const grid = el('div', { class: 'cal-grid', 'aria-hidden': 'true' }, ...months.map(m => el('span', { class: 'cal-line', style: `left:${at(m)}` })),
      el('span', { class: 'cal-today', style: `left:${at(today)}` }, el('span', { class: 'cal-today-label', text: 'Today' })));
    const track = el('div', { class: 'cal-track', style: `min-width:${months.length * MONTH_WIDTH}px` }, head, grid);
    const names = el('div', { class: 'cal-names' }, el('div', { class: 'cal-name cal-name-head' }));
    for (const { p, t } of rows) {
      const state = (t.late ? ' late' : '') + (t.tentative ? ' tentative' : '');
      const label = `${p.name}: ${t.start ? formatDate(t.start) + ' to ' : 'launch '}${formatDate(t.target)}${t.tentative ? ', tentative' : ''}${t.late ? ', past the target' : ''}`;
      names.append(el('button', { class: 'cal-name', type: 'button', text: p.name, title: p.name, 'aria-label': 'Open ' + label, onclick: () => open(p) }));
      // Without a start date there is no bar to draw, only the launch marker.
      // The finished stretch of the bar is solid and the rest is pale.
      const upTo = finishedUpTo(p.summary, today), span = t.start && t.start < t.target ? daysBetween(t.start, t.target) : 0;
      const share = span && upTo > t.start ? Math.min(1, daysBetween(t.start, upTo) / span) : 0;
      const bar = span ? el('span', { class: 'cal-bar', style: `left:${at(t.start)};width:calc(${at(t.target)} - ${at(t.start)})` },
        el('span', { class: 'cal-bar-done', style: `width:${(share * 100).toFixed(2)}%` })) : null;
      track.append(el('div', { class: 'cal-row' + state }, ...[bar,
        el('span', { class: 'cal-end', style: `left:${at(t.target)}` }, el('span', { class: 'cal-dot' }), el('span', { class: 'cal-date', text: formatDate(t.target) + (t.tentative ? ' (tentative)' : '') }))].filter(Boolean)));
    }
    const scroller = el('div', { class: 'cal-scroll', tabindex: '0', role: 'group', 'aria-label': 'Timeline of projects' }, track);
    body.replaceChildren(...[el('div', { class: 'cal-wrap' }, names, scroller),
      el('p', { class: 'cal-key' }, el('span', { class: 'cal-key-bar' }), 'Finished so far', el('span', { class: 'cal-key-bar pale' }), 'Still to come', el('span', { class: 'cal-key-dot' }), 'Tentative launch date',
        el('span', { class: 'cal-key-bar late' }), 'Past its target'), queue(projects)].filter(Boolean));
    // Open with today in view when the timeline is wider than the page.
    const x = daysBetween(from, today) / total * track.scrollWidth;
    scroller.scrollLeft = Math.max(0, x - 120);
  }

  const cached = store.peekProjects();
  if (cached) render(cached);
  const clear = cached ? () => {} : loaderAfter(body, () => el('div', { class: 'skeleton' }));
  run(store.listProjects()).then(list => { clear(); if (alive && list) render(list); });
  return () => { alive = false; };
}
