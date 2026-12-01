// Plain-text outputs meant to be copied out of the tool.
import { ASSIGNEES, STATUSES, PRIORITIES, labelOf, formatDate, isOverdue, todayISO } from './schema.js';

// Remaining to-dos for one project: every task that is not Done, grouped by
// assignee, earliest deadline first (tasks with no deadline come last).
export function todoText(projectName, cards) {
  const open = cards.filter(c => c.type === 'task' && c.status !== 'done');
  const lines = [`${projectName}: remaining to-dos as of ${formatDate(todayISO())}`, ''];
  if (!open.length) return lines.concat('No open tasks.').join('\n');
  const known = ASSIGNEES.map(a => a.id);
  const names = [...known, ...new Set(open.map(c => c.assignee).filter(a => a && !known.includes(a))), ''];
  for (const name of names) {
    const mine = open.filter(c => (c.assignee || '') === name)
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title));
    if (!mine.length) continue;
    lines.push(`${name || 'Unassigned'} (${mine.length})`);
    for (const c of mine) {
      const facts = [];
      if (c.due) facts.push(isOverdue(c) ? `OVERDUE, was due ${formatDate(c.due)}` : `due ${formatDate(c.due)}`);
      if (c.priority) facts.push(`${labelOf(PRIORITIES, c.priority)} priority`);
      facts.push(labelOf(STATUSES, c.status));
      lines.push(`- ${c.title} (${facts.join(', ')})`);
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}
