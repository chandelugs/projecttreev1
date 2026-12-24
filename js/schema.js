// Single source of truth for what a card holds. Cards, the edit form and any
// future table view all render from FIELDS, so adding a field means adding a row here.
export const CARD_TYPES = [
  { id: 'requirement', label: 'Requirement' },
  { id: 'task', label: 'Task' },
];
export const STATUSES = [
  { id: 'todo', label: 'To do' },
  { id: 'doing', label: 'Doing' },
  { id: 'done', label: 'Done' },
  { id: 'flagged', label: 'Flagged' },
];
export const PRIORITIES = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
];
// What a project holds besides its cards. Add a row to add a detail.
// One category per project, chosen by what the project is mainly developing: a fit for a
// specific watch is "Watch fitment" whatever it is made of; Leather, Rubber and Fabric are
// for projects about the material itself; a strap range mixing materials is "Strap collections".
export const PROJECT_CATEGORIES = ['Watch fitment', 'Leather', 'Rubber', 'Fabric', 'Strap collections', 'Hardware',
  'Tools and accessories', 'Packaging', 'VM and events', 'B2B', 'Internal and others'].map(name => ({ id: name, label: name }));
export const PROJECT_FIELDS = [
  { id: 'name', label: 'Project name', kind: 'text', required: true, wide: true },
  { id: 'category', label: 'Category', kind: 'select', options: PROJECT_CATEGORIES, optional: 'No category' },
  { id: 'owner', label: 'Owner', kind: 'select', options: 'assignees', optional: 'No owner' },
  // Matches the "Project ID" of the same project in Notion, so the two records can be paired up later.
  { id: 'notionId', label: 'Project ID (as in Notion)', kind: 'text', wide: true },
  { id: 'description', label: 'Description', kind: 'textarea', wide: true },
  // Project dates. The target is the launch. Both are optional and stored as YYYY-MM-DD text.
  // "tentative" marks a target that is a placeholder rather than a commitment.
  { id: 'start', label: 'Start date', kind: 'date' },
  { id: 'target', label: 'Target launch date', kind: 'date' },
  { id: 'tentative', label: 'The target date is tentative', kind: 'check', wide: true },
  // A private project is visible only to the admin who made it private. Stored as true/false.
  // It needs the server at api 7, which is what enforces it; without that the option is not offered.
  { id: 'private', label: 'Visible to', kind: 'select', options: [{ id: 'yes', label: 'Only me' }], optional: 'Everyone on the team', boolean: true, needsApi: 7, wide: true },
];
// How the Project Tree page can be grouped. Each entry names a project detail that is a single choice.
export const PROJECT_GROUPINGS = ['category', 'owner'];
// The team. Edit this list to add or remove assignees.
export const ASSIGNEES = ['Chan Leong', 'Cindy', 'Reynard', 'Jie Lin', 'Ronan', 'Alexis'].map(name => ({ id: name, label: name }));
export const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
PROJECT_FIELDS.find(f => f.id === 'owner').options = ASSIGNEES;
export const FIELDS = [
  { id: 'title', label: 'Title', kind: 'text', required: true, wide: true },
  { id: 'type', label: 'Type', kind: 'select', options: CARD_TYPES, default: 'task', fixed: true },
  // What a task belongs to: requirements, bigger tasks (which makes it a part of them), or
  // nothing at all (a floater). The field keeps its original name, "requirements".
  { id: 'requirements', label: 'Linked to', kind: 'links', onlyFor: 'task', wide: true },
  { id: 'status', label: 'Status', kind: 'select', options: STATUSES, default: 'todo' },
  { id: 'assignee', label: 'Assignee', kind: 'select', options: ASSIGNEES, optional: 'Unassigned' },
  { id: 'due', label: 'Due date', kind: 'date' },
  // Priority was removed from cards in version 43: nobody was using it. Values already saved stay
  // in the Sheet's "priority" column, so the field can be brought back by restoring its row here.
  // A phase is a requirement with a place in time. The tick turns a requirement into a phase;
  // the three fields after it only apply, and only show, when it is ticked. Both dates are optional.
  { id: 'phase', label: 'This is a phase of the project', kind: 'check', onlyFor: 'requirement', notFor: 'documentation', wide: true },
  { id: 'phaseNo', label: 'Phase number', kind: 'text', onlyFor: 'requirement', notFor: 'documentation', when: 'phase', wide: true },
  { id: 'phaseStart', label: 'Phase start date', kind: 'date', onlyFor: 'requirement', notFor: 'documentation', when: 'phase' },
  { id: 'phaseEnd', label: 'Phase end date', kind: 'date', onlyFor: 'requirement', notFor: 'documentation', when: 'phase' },
  { id: 'phaseHint', kind: 'hint', onlyFor: 'requirement', notFor: 'documentation', when: 'phase', wide: true,
    text: 'Keep in mind: once a phase is Done, its end date is shown as the day it finished. If it finished earlier or later than planned, change the end date to the real day. With no end date, the day it was marked Done is used.' },
  { id: 'notes', label: 'Notes', kind: 'textarea', wide: true },
  // Clickable links (a Drive folder, a Slack thread). Stored as one "Name | https://…" per line.
  { id: 'links', label: 'Links', kind: 'urls', wide: true },
];
const pad = n => String(n).padStart(2, '0');
// A tick from the Sheet may arrive as true or as the text "true".
export const flag = v => v === true || String(v).toLowerCase() === 'true';
const fromISO = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (iso, days) => { const d = fromISO(iso); d.setDate(d.getDate() + days); return toISO(d); };
// The Monday-to-Sunday week a date falls in, with its ISO week number (week 1 holds the year's first Thursday).
export function weekOf(iso) {
  const d = fromISO(iso), monday = addDays(iso, -((d.getDay() + 6) % 7));
  const thursday = fromISO(addDays(monday, 3)), jan4 = new Date(thursday.getFullYear(), 0, 4);
  const firstMonday = fromISO(addDays(toISO(jan4), -((jan4.getDay() + 6) % 7)));
  return { monday, year: thursday.getFullYear(), week: 1 + Math.round((fromISO(monday) - firstMonday) / 604800000) };
}
// Whole days from one date to another (negative when "to" is earlier).
export const daysBetween = (from, to) => Math.round((fromISO(to) - fromISO(from)) / 86400000);
// A span of calendar days in words: days up to two weeks, whole weeks beyond that.
export const spanText = days => (days > 14 ? `${Math.round(days / 7)} weeks` : `${days} day${days === 1 ? '' : 's'}`);
// Where a project stands against its dates. Returns null when it has no target date.
//   text: the countdown in words; late: the target has passed;
//   progress: how far today is between start and target, 0 to 1 (null without a usable start date).
export function projectTimeline(project, today = todayISO()) {
  const iso = v => (/^\d{4}-\d\d-\d\d$/.test(String(v || '')) ? String(v) : '');
  const start = iso(project.start), target = iso(project.target);
  if (!target) return null;
  const left = daysBetween(today, target);
  const text = left > 0 ? spanText(left) + ' left' : left === 0 ? 'Launch is today' : spanText(-left) + ' past the target';
  const total = start && start < target ? daysBetween(start, target) : 0;
  const progress = total ? Math.min(1, Math.max(0, daysBetween(start, today) / total)) : null;
  return { start, target, tentative: flag(project.tentative), left, late: left < 0, text, progress, notStarted: !!start && today < start };
}
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const isOverdue = (card, today = todayISO()) => !!card.due && card.status !== 'done' && card.due < today;
// How pressing a card's deadline is: 'overdue', 'today', 'soon' or ''. "Soon" means the deadline
// is at most two working days away, where Saturdays and Sundays are not counted: a card due on
// Monday is "soon" from the Thursday before. Done cards and cards with no date are never urgent.
export function dueState(card, today = todayISO()) {
  if (!card.due || card.status === 'done') return '';
  if (card.due < today) return 'overdue';
  if (card.due === today) return 'today';
  let working = 0;
  for (let d = addDays(today, 1); d <= card.due && working <= 2; d = addDays(d, 1)) {
    const weekday = fromISO(d).getDay();
    if (weekday !== 0 && weekday !== 6) working++;
  }
  return working <= 2 ? 'soon' : '';
}
// "tomorrow" or the weekday name, for a deadline a few days off.
export function dueDayName(iso, today = todayISO()) {
  return iso === addDays(today, 1) ? 'tomorrow' : fromISO(iso).toLocaleDateString('en-GB', { weekday: 'long' });
}
// Deadline columns for "group by deadline". Weeks run Monday to Sunday.
export const DEADLINE_BUCKETS = [
  { id: 'overdue', label: 'Overdue' }, { id: 'thisweek', label: 'Due this week' }, { id: 'nextweek', label: 'Due next week' },
  { id: 'later', label: 'Later' }, { id: 'none', label: 'No deadline' }, { id: 'done', label: 'Done' },
];
export function deadlineBucket(card, today = todayISO()) {
  if (card.status === 'done') return 'done';
  if (!card.due) return 'none';
  if (card.due < today) return 'overdue';
  const [y, m, d] = today.split('-').map(Number);
  const now = new Date(y, m - 1, d), toSunday = (7 - now.getDay()) % 7;
  const iso = days => { const e = new Date(y, m - 1, d + days); return `${e.getFullYear()}-${pad(e.getMonth() + 1)}-${pad(e.getDate())}`; };
  if (card.due <= iso(toSunday)) return 'thisweek';
  if (card.due <= iso(toSunday + 7)) return 'nextweek';
  return 'later';
}
// Health of a set of cards, read from their deadlines and priorities.
export function summarise(cards) {
  const today = todayISO();
  // phases: how many phases the project has; phasesDoneTo: the day its latest finished phase was finished.
  const s = { requirement: 0, task: 0, openTasks: 0, overdue: 0, nextDue: '', phases: 0, phasesDoneTo: '', phaseList: [] };
  // taskDues: open tasks with a due date that sit outside every phase, for the Calendar's Tasks switch.
  // A task is inside a phase when it is linked to one, or is a part of a task that is.
  s.taskDues = [];
  const byId = new Map(cards.map(c => [c.id, c]));
  const inPhase = (c, seen) => (c.requirements || []).some(id => {
    const up = byId.get(id);
    if (!up) return false;
    if (isPhase(up)) return true;
    if (up.type !== 'task' || seen.has(id)) return false;
    seen.add(id);
    return inPhase(up, seen);
  });
  for (const c of cards) {
    if (isPhase(c)) { s.phases++; s.phaseList.push({ id: c.id, type: 'requirement', phase: true, phaseNo: c.phaseNo, title: c.title, status: c.status, phaseStart: c.phaseStart || '', phaseEnd: c.phaseEnd || '', completedAt: c.completedAt || '' }); if (c.status === 'done' && phaseFinished(c, today) > s.phasesDoneTo) s.phasesDoneTo = phaseFinished(c, today); }
    if (!isDocumentation(c)) s[c.type] = (s[c.type] || 0) + 1;
    if (c.type === 'task' && c.status !== 'done' && c.due && !inPhase(c, new Set([c.id]))) s.taskDues.push({ due: c.due, title: c.title });
    if (c.type === 'task' && c.status !== 'done') s.openTasks++;
    if (c.status === 'done') continue;
    if (isOverdue(c, today)) s.overdue++;
    if (c.due && c.due >= today && (!s.nextDue || c.due < s.nextDue)) s.nextDue = c.due;
  }
  return s;
}
// "25/12/2026" -> "2026-12-25". Returns '' for empty input and null for anything that is not a real date.
export function parseDate(text) {
  text = String(text || '').trim();
  if (!text) return '';
  const m = text.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (!m) return null;
  const d = +m[1], mo = +m[2], y = +m[3], date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}
// Every project gets one Documentation card: a requirement in every respect except that it
// stands for a company process, cannot be deleted, and is left out of the requirement count.
// The day a finished phase counts as finished: its end date if set and not in the future, else the day it was marked Done.
export const phaseFinished = (c, today = todayISO()) => (/^\d{4}-\d\d-\d\d$/.test(String(c.phaseEnd || '')) && c.phaseEnd <= today ? c.phaseEnd : c.completedAt || today);
const phaseOrder = cards => cards.filter(c => isPhase(c)).sort((a, b) => (Number(a.phaseNo) || 0) - (Number(b.phaseNo) || 0) || String(a.title).localeCompare(String(b.title)));
// Skipped phases: a phase is skipped when it is still open while a later-numbered phase is Done.
// (Only Done counts: a later phase that has merely started may be running alongside on purpose.)
// Returns a Map from the skipped phase's id to the number of the first later phase that is Done.
export function skippedPhases(cards) {
  const list = phaseOrder(cards), out = new Map();
  for (let i = 0; i < list.length; i++) {
    if (list[i].status === 'done') continue;
    const later = list.slice(i + 1).find(c => c.status === 'done' && (Number(c.phaseNo) || 0) > (Number(list[i].phaseNo) || 0));
    if (later) out.set(list[i].id, later.phaseNo);
  }
  return out;
}
// The one rule for how much of a project's bar is drawn solid, used by the Calendar page:
// with phases, up to the day the last phase finished in unbroken order was finished (so the
// solid stretch stops at the first phase still open); with no phases, up to today.
// (The project strip follows the same rule: its finished phases are solid, or it fills to today.)
export function finishedUpTo(summary, today = todayISO()) {
  if (!summary || !(summary.phases > 0)) return today;
  if (!summary.phaseList) return summary.phasesDoneTo || '';
  let upTo = '';
  for (const c of phaseOrder(summary.phaseList)) {
    if (c.status !== 'done') break;
    if (phaseFinished(c, today) > upTo) upTo = phaseFinished(c, today);
  }
  return upTo;
}
export const isPhase = card => card.type === 'requirement' && card.kind !== 'documentation' && flag(card.phase);
// Lays a project's phases out in time, for the strip at the top of the project.
//   - Phases run in phase-number order. A phase with no start date starts where the one before it ends.
//   - A finished phase (status Done) ends on the day it was marked Done.
//   - A phase with no end date is an estimate: a run of such phases shares the time up to the
//     next fixed date (the next phase's start date, or the launch) equally. An estimate never
//     ends before today, because an unfinished phase cannot have finished in the past.
//   - Phases whose dates overlap are put on separate lanes, so nothing is drawn over anything else.
// Returns { items: [{ card, from, to, lane, done, estimated, late }], lanes }, dates as YYYY-MM-DD.
export function layoutPhases(cards, start, target, today = todayISO()) {
  const iso = v => (/^\d{4}-\d\d-\d\d$/.test(String(v || '')) ? String(v) : '');
  const list = cards.filter(isPhase).sort((a, b) => (Number(a.phaseNo) || 0) - (Number(b.phaseNo) || 0) || String(a.title).localeCompare(String(b.title)));
  const later = (a, b) => (a > b ? a : b);
  // A finished phase ends on its own end date when it has one (so history can be filled in by
  // typing dates), otherwise on the day it was marked Done. An end date still in the future
  // cannot be when it finished, so that falls back to the Done day too.
  const fixedEnd = c => (c.status !== 'done' ? iso(c.phaseEnd) : phaseFinished(c, today));
  const items = [];
  // cursor: where the next open phase starts. doneTo: where the last finished phase ended, which
  // is where the next finished phase starts. Keeping them apart means a finished phase is always
  // drawn in the past, and a phase still open is drawn from today, even when a later phase was
  // finished first.
  let cursor = start, doneTo = start;
  for (let i = 0; i < list.length; i++) {
    const c = list[i], done = c.status === 'done';
    let from, to, estimated = false;
    if (done) {
      to = fixedEnd(c);
      from = iso(c.phaseStart) || doneTo;
      if (from > to) from = to;
      if (to > doneTo) doneTo = to;
    } else {
      from = iso(c.phaseStart) || cursor;
      to = iso(c.phaseEnd);
      if (!to) {
        estimated = true;
        // Count the open phases sharing this stretch: this one, then each following open phase with
        // no dates of its own. The stretch runs to the next fixed date ahead, or to the launch.
        const base = later(from, today);
        let n = 1, horizon = target;
        for (let j = i + 1; j < list.length; j++) {
          const d = list[j];
          if (d.status === 'done') continue;
          if (iso(d.phaseStart)) { if (iso(d.phaseStart) > base) { horizon = iso(d.phaseStart); break; } continue; }
          if (iso(d.phaseEnd)) { if (iso(d.phaseEnd) > base) { horizon = iso(d.phaseEnd); n++; break; } continue; }
          n++;
        }
        const room = daysBetween(base, horizon);
        to = room > 0 ? addDays(base, Math.max(1, Math.round(room / n))) : base;
      }
      if (to < from) to = from;
    }
    items.push({ card: c, from, to, done, estimated, late: !done && !estimated && to < today });
    if (to > cursor) cursor = to;
  }
  const ends = [];
  for (const it of items) {
    let lane = ends.findIndex(e => e <= it.from);
    if (lane < 0) lane = ends.length;
    ends[lane] = it.to;
    it.lane = lane;
  }
  return { items, lanes: ends.length };
}
export const isDocumentation = card => card.type === 'requirement' && card.kind === 'documentation';
// Links text <-> list. Only https:// addresses are kept, so a link can never run anything.
export function parseLinks(text) {
  return String(text || '').split('\n').map(line => {
    const i = line.lastIndexOf('|');
    const url = (i >= 0 ? line.slice(i + 1) : line).trim(), label = i >= 0 ? line.slice(0, i).trim() : '';
    return { label, url };
  }).filter(l => /^https:\/\/\S+$/.test(l.url));
}
export const formatLinks = links => links.map(l => (l.label ? l.label.replace(/[|\n]/g, ' ').trim() + ' | ' : '') + l.url).join('\n');
export const labelOf = (options, id) => (options.find(o => o.id === id) || {}).label || '';
export function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${pad(d)}/${pad(m)}/${y}`;
}
