// Plain-text outputs meant to be copied out of the tool.
import { ASSIGNEES, STATUSES, PRIORITIES, labelOf, formatDate, isOverdue, todayISO } from './schema.js';

// Remaining to-dos: every task that is not Done, earliest deadline first (tasks with
// no deadline come last). A project's list is grouped by assignee; a person's list
// (by = 'project') covers all their projects and is grouped by project.
export function todoText(heading, cards, by = 'assignee') {
  const open = cards.filter(c => c.type === 'task' && c.status !== 'done');
  const lines = [`${heading}: remaining to-dos as of ${formatDate(todayISO())}`, ''];
  if (!open.length) return lines.concat('No open tasks.').join('\n');
  const groupOf = c => (by === 'project' ? c.projectName : c.assignee) || '';
  const known = by === 'project' ? [] : ASSIGNEES.map(a => a.id);
  const rest = [...new Set(open.map(groupOf).filter(g => g && !known.includes(g)))].sort((a, b) => a.localeCompare(b));
  for (const name of [...known, ...rest, '']) {
    const mine = open.filter(c => groupOf(c) === name)
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title));
    if (!mine.length) continue;
    lines.push(`${name || (by === 'project' ? 'No project' : 'Unassigned')} (${mine.length})`);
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
