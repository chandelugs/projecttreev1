// The calendar page: every project that has a target launch date, drawn on one horizontal
// timeline. A project appears here once an admin has given it a target date; nothing else
// places it. Kept deliberately bare: a bar from start to launch, the launch date, and today.
import { store } from './store.js';
import { projectTimeline, finishedUpTo, layoutPhases, skippedPhases, formatDate, todayISO, daysBetween, addDays } from './schema.js';
import { el, loaderAfter, run, toast, projectEditor } from './ui.js';
import { nav } from './nav.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_WIDTH = 84;
// What the page shows beyond bars and launch dates. Off on arrival; kept while Project Tree stays open.
const show = { phases: false, countdowns: false, tasks: false };
const firstOfMonth = iso => iso.slice(0, 8) + '01';
const nextMonth = iso => { const [y, m] = iso.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; };

export function mountCalendar(root) {
  let alive = true, queueOpen = false;
  const body = el('div', { class: 'cal-body' });
  let latest = null;
  const switchFor = (key, label, hint) => {
    const b = el('button', { class: 'btn cal-switch', type: 'button', text: label, title: hint, 'aria-pressed': String(show[key]),
      onclick: () => { show[key] = !show[key]; b.setAttribute('aria-pressed', String(show[key])); if (latest) render(latest); } });
    return b;
  };
  // The Phases switch needs phase details from the server (api 11).
  const switches = el('div', { class: 'cal-switches', role: 'group', 'aria-label': 'What the timeline shows' },
    store.api >= 11 ? switchFor('phases', 'Phases', 'Show each project’s phases in place of its bar') : null,
    switchFor('countdowns', 'Countdowns', 'Show the time left beside each launch date'),
    store.api >= 12 ? switchFor('tasks', 'Tasks without a phase', 'Mark the due dates of open tasks that are outside every phase') : null);
  const screen = el('div', { class: 'screen report' },
    el('div', { class: 'report-inner cal-inner' },
      el('div', {}, el('button', { class: 'btn btn-quiet', type: 'button', text: '← Projects', 'aria-label': 'Back to projects', onclick: () => nav.go('projects') })),
      el('h1', { text: 'Calendar' }),
      el('p', { class: 'lede', text: 'Projects with a target launch date, earliest launch first. A bar is solid up to its latest finished phase, or up to today if the project has no phases.' }),
      switches, body));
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
    latest = projects;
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
    const track = el('div', { class: 'cal-track' + (show.countdowns ? ' wide-dates' : ''), style: `min-width:${months.length * MONTH_WIDTH}px` }, head, grid);
    const names = el('div', { class: 'cal-names' }, el('div', { class: 'cal-name cal-name-head' }));
    for (const { p, t } of rows) {
      const state = (t.late ? ' late' : '') + (t.tentative ? ' tentative' : '');
      const label = `${p.name}: ${t.start ? formatDate(t.start) + ' to ' : 'launch '}${formatDate(t.target)}${t.tentative ? ', tentative' : ''}${t.late ? ', past the target' : ''}`;
      // With Phases on, a project that has phases shows them in place of its bar, on as many
      // lanes as their dates need. Phases after the launch are left to the project's own strip.
      const span0 = t.start && t.start < t.target;
      const plan = show.phases && span0 && p.summary && p.summary.phaseList && p.summary.phaseList.length ? layoutPhases(p.summary.phaseList, t.start, t.target, today) : null;
      const blocks = plan ? plan.items.filter(it => it.from < t.target && it.to > t.start) : [];
      const lanes = blocks.length ? Math.max(...blocks.map(it => it.lane + 1)) : 1;
      const height = blocks.length ? lanes * 20 + 16 : 36;
      // A project with a skipped phase carries one warning mark beside its name, whatever the switches say.
      const skipped = p.summary && p.summary.phaseList ? skippedPhases(p.summary.phaseList) : new Map();
      const warn = skipped.size ? `${skipped.size} phase${skipped.size === 1 ? ' is' : 's are'} still open although a later phase is Done` : '';
      names.append(el('button', { class: 'cal-name', type: 'button', title: p.name + (warn ? '. ' + warn : ''), style: `height:${height}px`, 'aria-label': 'Open ' + label + (warn ? '. Warning: ' + warn : ''), onclick: () => open(p) },
        skipped.size ? el('span', { class: 'phase-warn', text: '!' }) : null, p.name));
      // Without a start date there is no bar to draw, only the launch marker.
      // The finished stretch of the bar is solid and the rest is pale.
      const upTo = finishedUpTo(p.summary, today), span = t.start && t.start < t.target ? daysBetween(t.start, t.target) : 0;
      const share = span && upTo > t.start ? Math.min(1, daysBetween(t.start, upTo) / span) : 0;
      const bar = span ? el('span', { class: 'cal-bar', style: `left:${at(t.start)};width:calc(${at(t.target)} - ${at(t.start)})` },
        el('span', { class: 'cal-bar-done', style: `width:${(share * 100).toFixed(2)}%` })) : null;
      const clamp = iso => (iso < t.start ? t.start : iso > t.target ? t.target : iso);
      const phases = blocks.map(it => {
        const c = it.card, kind = it.done ? 'done' : it.late ? 'late' : it.estimated ? 'estimated' : 'fixed';
        const says = `Phase ${c.phaseNo}: ${c.title}. ${it.done ? 'Finished ' + formatDate(it.to) : formatDate(it.from) + ' to ' + formatDate(it.to) + (it.estimated ? ' (estimated)' : '') + (it.late ? ', past its end date' : '')}`;
        return el('span', { class: 'timeline-phase cal-phase ' + kind, title: says + (skipped.has(c.id) ? ` Warning: phase ${skipped.get(c.id)} is Done but this is still open.` : ''), style: `left:${at(clamp(it.from))};width:max(4px, calc(${at(clamp(it.to))} - ${at(clamp(it.from))}));top:${8 + it.lane * 20}px` },
          skipped.has(c.id) ? el('span', { class: 'phase-warn', text: '!' }) : null,
          el('span', { class: 'timeline-phase-text', text: (it.done ? '✓ ' : '') + c.phaseNo + ' ' + c.title }));
      });
      // With Tasks on: one marker per due date for open tasks outside every phase. A date beyond the
      // months shown is pinned to the nearest edge; its real date is in the hover text.
      const dues = new Map();
      if (show.tasks && p.summary && p.summary.taskDues) for (const d of p.summary.taskDues) dues.set(d.due, [...(dues.get(d.due) || []), d.title]);
      const marks = [...dues].map(([due, titles]) => el('span', { class: 'cal-task' + (due < today ? ' overdue' : ''), style: `left:${at(due < from ? from : due > to ? to : due)}`,
        title: `Due ${formatDate(due)}${due < today ? ' (overdue)' : ''}: ${titles.join('; ')}`, role: 'img', 'aria-label': `${titles.length} task${titles.length === 1 ? '' : 's'} due ${formatDate(due)}${due < today ? ', overdue' : ''}` }));
      track.append(el('div', { class: 'cal-row' + state, style: `height:${height}px` }, ...[blocks.length ? null : bar, ...phases, ...marks,
        el('span', { class: 'cal-end', style: `left:${at(t.target)}` }, el('span', { class: 'cal-dot' }), el('span', { class: 'cal-date', text: formatDate(t.target) + (t.tentative ? ' (tentative)' : '') + (show.countdowns ? ' · ' + t.text : '') }))].filter(Boolean)));
    }
    const scroller = el('div', { class: 'cal-scroll', tabindex: '0', role: 'group', 'aria-label': 'Timeline of projects' }, track);
    body.replaceChildren(...[el('div', { class: 'cal-wrap' }, names, scroller),
      el('p', { class: 'cal-key' }, el('span', { class: 'cal-key-bar' }), 'Finished so far', el('span', { class: 'cal-key-bar pale' }), 'Still to come', el('span', { class: 'cal-key-dot' }), 'Tentative launch date',
        el('span', { class: 'cal-key-bar late' }), 'Past its target', el('span', { class: 'phase-warn cal-key-warn', text: '!' }), 'A phase was skipped', ...(show.tasks ? [el('span', { class: 'cal-task cal-key-task' }), 'Task due, outside every phase', el('span', { class: 'cal-task overdue cal-key-task' }), 'Overdue task'] : [])), queue(projects)].filter(Boolean));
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
