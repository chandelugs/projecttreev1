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
export const FIELDS = [
  { id: 'title', label: 'Title', kind: 'text', required: true, wide: true },
  { id: 'type', label: 'Type', kind: 'select', options: CARD_TYPES, default: 'task', fixed: true },
  // A task may link to one or more requirements, or to none (a floater).
  { id: 'requirements', label: 'Linked requirements', kind: 'links', onlyFor: 'task', wide: true },
  { id: 'status', label: 'Status', kind: 'select', options: STATUSES, default: 'todo' },
  { id: 'assignee', label: 'Assignee', kind: 'text' },
  { id: 'due', label: 'Due date', kind: 'date' },
  { id: 'priority', label: 'Priority', kind: 'select', options: PRIORITIES, default: 'medium' },
];
const pad = n => String(n).padStart(2, '0');
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const isOverdue = (card, today = todayISO()) => !!card.due && card.status !== 'done' && card.due < today;
// Health of a set of cards, read from their deadlines and priorities.
export function summarise(cards) {
  const today = todayISO();
  const s = { requirement: 0, task: 0, overdue: 0, highOpen: 0, nextDue: '' };
  for (const c of cards) {
    s[c.type] = (s[c.type] || 0) + 1;
    if (c.status === 'done') continue;
    if (isOverdue(c, today)) s.overdue++;
    if (c.priority === 'high') s.highOpen++;
    if (c.due && c.due >= today && (!s.nextDue || c.due < s.nextDue)) s.nextDue = c.due;
  }
  return s;
}
export const labelOf = (options, id) => (options.find(o => o.id === id) || {}).label || '';
export function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
}
