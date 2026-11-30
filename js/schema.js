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
  // Tasks must link to at least one requirement; a task may link to several.
  { id: 'requirements', label: 'Linked requirements', kind: 'links', onlyFor: 'task', wide: true },
  { id: 'status', label: 'Status', kind: 'select', options: STATUSES, default: 'todo' },
  { id: 'assignee', label: 'Assignee', kind: 'text' },
  { id: 'due', label: 'Due date', kind: 'date' },
  { id: 'priority', label: 'Priority', kind: 'select', options: PRIORITIES, default: 'medium' },
];
export const labelOf = (options, id) => (options.find(o => o.id === id) || {}).label || '';
export function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
}
