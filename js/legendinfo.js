// What the legend shows. Each entry is a real card drawn from example data (or a small sample)
// with a short caption. "covers" lists what the entry explains; the build checks that every
// card type, status and marker is covered by at least one entry, so the legend cannot fall
// behind the cards. When a card gains a new look, add an entry here in the same change.
import { todayISO, addDays } from './schema.js';

// A date that is always "due soon": the next weekday after today.
function nextWorkingDay() {
  let d = addDays(todayISO(), 1);
  while ([0, 6].includes(new Date(d + 'T00:00:00').getDay())) d = addDays(d, 1);
  return d;
}
const base = { title: 'Example card', status: 'todo', assignee: '', due: '', priority: '', notes: '', links: '', requirements: [] };
const task = extra => ({ ...base, type: 'task', ...extra });
const requirement = extra => ({ ...base, type: 'requirement', ...extra });

export const LEGEND = [
  { group: 'Card types', entries: [
    { term: 'Requirement', caption: 'Something the project must achieve.', covers: ['type:requirement'],
      card: requirement({ title: 'Colour range confirmed', status: 'doing', assignee: 'Cindy' }) },
    { term: 'Task', caption: 'A piece of work, usually linked to a requirement.', covers: ['type:task'],
      card: task({ title: 'Shortlist six colourways', status: 'doing', assignee: 'Cindy', due: addDays(todayISO(), 9) }) },
    { term: 'Phase', caption: 'A requirement with a place in time. It carries its phase number and dates, and appears on the timeline at the top of its project. Mark it Done when the phase is finished.', covers: ['kind:phase', 'mark:phase'],
      card: requirement({ title: 'Sampling and validation', phase: true, phaseNo: '5', phaseStart: '2027-02-01', phaseEnd: '2027-03-15' }) },
    { term: 'Skipped phase', caption: 'A later phase is marked Done while this one is still open. It is a warning only: finish this phase, or mark it Done if it was skipped on purpose.', covers: ['mark:phase-skipped'],
      card: requirement({ title: 'Design development', phase: true, phaseNo: '4' }), opts: { skippedBy: '5' } },
    { term: 'Documentation', caption: 'One per project, added automatically. It cannot be deleted. Keep the Drive folder and Slack thread here.', covers: ['kind:documentation', 'mark:links'],
      card: requirement({ kind: 'documentation', title: 'Documentation', links: 'Drive folder | https://drive.google.com/\nSlack thread | https://slack.com/' }) },
  ] },
  { group: 'Status, shown by the edge colour', entries: [
    { term: 'To do', caption: 'Not started.', covers: ['status:todo'], card: task({ title: 'Request leather swatches', status: 'todo' }) },
    { term: 'Doing', caption: 'In progress.', covers: ['status:doing'], card: task({ title: 'Model buckle v2', status: 'doing' }) },
    { term: 'Done', caption: 'Finished. The date it was marked Done is recorded.', covers: ['status:done'], card: task({ title: 'Approve stitch sample', status: 'done' }) },
    { term: 'Flagged', caption: 'Needs attention or is blocked.', covers: ['status:flagged'], card: task({ title: 'Tannery delayed', status: 'flagged' }) },
  ] },
  { group: 'Markers on a card', entries: [
    { term: 'Overdue', caption: 'The due date has passed and the card is not Done. Solid label, tinted card.', covers: ['mark:overdue'],
      card: task({ title: 'Send drawings to vendor', assignee: 'Reynard', due: addDays(todayISO(), -3) }) },
    { term: 'Due today', caption: 'Solid label, tinted card.', covers: ['mark:due-today'],
      card: task({ title: 'Reply to tannery quote', assignee: 'Alexis', due: todayISO() }) },
    { term: 'Due soon', caption: 'Due within two working days. Weekends are not counted, so a Monday deadline shows from the Thursday before. Outlined label.', covers: ['mark:due-soon'],
      card: task({ title: 'Check clasp samples', assignee: 'Ronan', due: nextWorkingDay() }) },
    { term: 'Not yet seen', caption: 'Given to someone who has not opened it yet. Only that person can clear it, by opening or changing the task. They see “New for you”. The Assigned line says when it was given and by whom.', covers: ['mark:not-yet-seen', 'mark:assigned-date'],
      card: task({ title: 'Photograph samples', assignee: 'Jie Lin', unseen: true, assignedAt: todayISO(), assignedBy: 'Chan Leong' }) },
    { term: 'Notes', caption: 'Shown in full under the card details.', covers: ['mark:notes'],
      card: task({ title: 'Edge paint trial', notes: 'Second coat cracked on the first sample. Trying a thinner mix.' }) },
  ] },
  { group: 'On a person’s canvas', entries: [
    { term: 'No project yet', caption: 'A task captured before it belongs to a project. Only its assignee, whoever added it and admins can see it. Give it a project in its edit dialog.', covers: ['mark:no-project'],
      card: task({ title: 'Ask vendor about lead time', status: 'todo', assignee: 'Alexis', projectId: '' }), opts: { showProject: true } },
    { term: 'Project name', caption: 'Each task is labelled with its project. Press the name to open that project with the task selected.', covers: ['sample:project-label'],
      card: task({ title: 'Shortlist six colourways', status: 'doing', projectId: 'example', projectName: 'CNY Collection' }), opts: { showProject: true } },
  ] },
  { group: 'Tasks broken into parts', entries: [
    { term: 'Parts open', caption: 'This task has smaller tasks linked to it, and some are not Done. It reads “All parts done” once they are.', covers: ['mark:parts'],
      card: task({ title: 'Stitch sample', status: 'doing', assignee: 'Jie Lin' }), opts: { parts: { open: 2, total: 5 } } },
    { term: 'Part of', caption: 'This task is a part of a bigger task. Link it in its edit dialog under “Linked to”.', covers: ['mark:part-of'],
      card: task({ title: 'Cut leather blanks', assignee: 'Jie Lin' }), opts: { partOf: ['Stitch sample'] } },
  ] },
  { group: 'Between cards', entries: [
    { term: 'Linked', caption: 'A line joins a task to each requirement it serves, and each part to the task it belongs to.', covers: ['sample:linked'], sample: 'linked' },
    { term: 'Floater', caption: 'A task with no line. It is not linked to any requirement or bigger task.', covers: ['sample:floater'], sample: 'floater' },
    { term: 'Selected', caption: 'Click a card, or drag a box with Select area. Drag any selected card to move them all.', covers: ['sample:selected'], sample: 'selected',
      card: task({ title: 'Selected card' }) },
  ] },
  { group: 'On the Project Tree page', entries: [
    { term: 'Critical', caption: 'Marked by an admin and listed first.', covers: ['sample:critical'], sample: 'critical' },
    { term: 'Private', caption: 'Visible only to the admin who made it private. Nobody else sees the project, its cards, or its changes.', covers: ['sample:private'], sample: 'private' },
    { term: 'Template', caption: 'A project kept as a pattern. Its cards can be copied into new or existing projects. Templates are listed apart from real projects.', covers: ['sample:template'], sample: 'template' },
    { term: 'Red outline', caption: 'The project has no tasks, or every task is Done.', covers: ['sample:idle'], sample: 'idle' },
  ] },
];
