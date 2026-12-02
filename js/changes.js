// Admin-only page: what changed in one week, read from the Log and grouped by project.
import { store } from './store.js';
import { formatDate, todayISO, weekOf, addDays } from './schema.js';
import { el, loaderAfter, textDialog, run } from './ui.js';
import { nav } from './nav.js';

const SECTIONS = ['Added', 'Completed', 'Flagged', 'Status changed', 'Reassigned', 'Deadline moved', 'Priority changed', 'Deleted', 'Project'];
const or = (v, fallback) => v || fallback;

// Log rows -> [{ project, sections: [{ label, lines }] }]. A field changed several times in the
// week is shown once, first value to last; notes, links and title edits are left out.
export function digest(rows) {
  const projects = new Map();
  for (const r of rows) {
    const key = r.projectId || r.project;
    if (!projects.has(key)) projects.set(key, { name: r.project, added: new Map(), deleted: new Map(), net: new Map(), titles: new Map(), events: [] });
    const p = projects.get(key);
    if (r.project) p.name = r.project;
    if (r.cardId && r.card) p.titles.set(r.cardId, r.card);
    if (r.action === 'Card added') p.added.set(r.cardId, r.to);
    else if (r.action === 'Card deleted') p.deleted.set(r.cardId, r.card);
    else if (r.action === 'Card changed' && ['Status', 'Assignee', 'Due date', 'Priority'].includes(r.field)) {
      const k = r.cardId + '|' + r.field, prev = p.net.get(k);
      p.net.set(k, { cardId: r.cardId, field: r.field, from: prev ? prev.from : r.from, to: r.to });
    } else if (r.action === 'Project created') p.events.push('Project created');
    else if (r.action === 'Project deleted') p.events.push('Project deleted');
    else if (r.action === 'Project changed' && ['Project name', 'Archived', 'Critical', 'Category', 'Owner', 'category', 'owner'].includes(r.field)) {
      const field = r.field[0].toUpperCase() + r.field.slice(1);
      p.events.push(`${field}: ${or(r.from, 'none')} → ${or(r.to, 'none')}`);
    }
  }
  const out = [];
  for (const p of projects.values()) {
    const lines = Object.fromEntries(SECTIONS.map(s => [s, []]));
    const title = id => p.titles.get(id) || 'Untitled card';
    for (const [id, summary] of p.added) if (!p.deleted.has(id)) lines.Added.push(title(id) + (summary ? ` (${summary})` : ''));
    for (const n of p.net.values()) {
      if (n.from === n.to || p.deleted.has(n.cardId)) continue;
      const change = `${title(n.cardId)}: ${or(n.from, 'none')} → ${or(n.to, 'none')}`;
      if (n.field === 'Status' && n.to === 'Done') lines.Completed.push(title(n.cardId));
      else if (n.field === 'Status' && n.to === 'Flagged') lines.Flagged.push(title(n.cardId));
      else if (n.field === 'Status') lines['Status changed'].push(change);
      else if (n.field === 'Assignee') lines.Reassigned.push(`${title(n.cardId)}: ${or(n.from, 'Unassigned')} → ${or(n.to, 'Unassigned')}`);
      else if (n.field === 'Due date') lines['Deadline moved'].push(change);
      else lines['Priority changed'].push(change);
    }
    for (const t of p.deleted.values()) lines.Deleted.push(t);
    lines.Project = p.events;
    const sections = SECTIONS.map(label => ({ label, lines: lines[label] })).filter(s => s.lines.length);
    if (sections.length) out.push({ project: p.name || 'Unnamed project', sections });
  }
  return out.sort((a, b) => a.project.localeCompare(b.project));
}

export function mountChanges(root) {
  let alive = true, monday = weekOf(todayISO()).monday, rows = [], who = '', loadId = 0;
  const heading = el('h1', { text: '' });
  const range = el('p', { class: 'lede', text: '' });
  const body = el('div', { class: 'changes-body' });
  const person = el('select', { class: 'btn', id: 'changes-person', 'aria-label': 'Changed by' });
  person.addEventListener('change', () => { who = person.value; render(); });
  const next = el('button', { class: 'btn', type: 'button', text: 'Next week →', onclick: () => go(7) });
  const screen = el('div', { class: 'screen report' },
    el('div', { class: 'report-inner' },
      el('div', {}, el('button', { class: 'btn btn-quiet', type: 'button', text: '← Projects', 'aria-label': 'Back to projects', onclick: () => nav.go('projects') })),
      heading, range,
      el('div', { class: 'people' },
        el('button', { class: 'btn', type: 'button', text: '← Previous week', onclick: () => go(-7) }), next, person,
        el('button', { class: 'btn btn-primary', type: 'button', text: 'Copy as text', onclick: () => textDialog({ title: heading.textContent, text: asText() }) })),
      body));
  root.replaceChildren(screen);

  const shown = () => digest(who ? rows.filter(r => r.who === who) : rows);
  function asText() {
    const out = [`${heading.textContent} (${range.textContent})`, ''];
    const groups = shown();
    if (!groups.length) out.push('No recorded changes.');
    for (const g of groups) {
      out.push(g.project);
      for (const s of g.sections) { out.push(`  ${s.label} (${s.lines.length})`); for (const l of s.lines) out.push('  - ' + l); }
      out.push('');
    }
    return out.join('\n').trimEnd();
  }
  function render() {
    const groups = shown();
    body.replaceChildren(...groups.map(g => el('section', { class: 'changes-project' }, el('h2', { text: g.project }),
      ...g.sections.map(s => el('div', { class: 'changes-section' }, el('h3', { class: 'group-title', text: `${s.label} · ${s.lines.length}` }),
        el('ul', {}, ...s.lines.map(l => el('li', { text: l }))))))));
    if (!groups.length) body.append(el('p', { class: 'empty', text: 'Nothing was recorded in this week. The change record began the day the Log was switched on.' }));
  }
  async function load() {
    const mine = ++loadId, w = weekOf(monday);
    heading.textContent = `Changes in week ${w.week} of ${w.year}`;
    range.textContent = `${formatDate(monday)} to ${formatDate(addDays(monday, 6))}`;
    next.disabled = addDays(monday, 7) > todayISO();
    body.replaceChildren();
    const clear = loaderAfter(body, () => el('p', { class: 'empty', text: 'Loading…' }));
    const data = await run(store.weekChanges(monday));
    clear();
    if (!alive || mine !== loadId) return;
    rows = data || [];
    const people = [...new Set(rows.map(r => r.who).filter(Boolean))].sort();
    if (!people.includes(who)) who = '';
    person.replaceChildren(el('option', { value: '', text: 'Changed by anyone' }), ...people.map(p => el('option', { value: p, text: 'Changed by ' + p })));
    person.value = who;
    render();
  }
  function go(days) { monday = addDays(monday, days); load(); }
  load();
  return () => { alive = false; };
}
