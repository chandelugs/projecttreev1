// Draws the inside of a card. The canvas and the legend both use this, so the legend always
// shows cards exactly as they really look.
// Every visual marker a card can carry goes through the mark helper below. The build reads those
// names and refuses to finish unless the legend (js/legendinfo.js) explains each one.
import { CARD_TYPES, STATUSES, labelOf, formatDate, dueState, dueDayName, isDocumentation, isPhase, parseLinks, flag } from './schema.js';
import { el } from './ui.js';

const mark = (name, node) => { node.dataset.mark = name; return node; };

// opts.partOf lists the titles of the bigger tasks this one is a part of; opts.parts is
// { open, total } for the tasks that are parts of this one.
// opts: showProject (label the card with its project instead of its type), onProject (called when
// that project label is pressed), meName (the signed-in
// person's assignee name), onEdit (omit for a card that cannot be edited), resizable.
export function drawCard(node, card, opts = {}) {
  node.dataset.type = card.type;
  node.dataset.status = card.status;
  const phase = isPhase(card);
  node.dataset.kind = isDocumentation(card) ? 'documentation' : phase ? 'phase' : '';
  const meta = el('div', { class: 'card-meta' }, el('span', { class: 'pill', text: labelOf(STATUSES, card.status) }));
  if (card.assignee) meta.append(el('b', { text: card.assignee }));
  // Deadline urgency, strongest first: overdue and due today get a solid label and a tinted
  // card; due within two working days gets an outlined label; anything later is plain text.
  const due = dueState(card);
  node.dataset.due = due;
  if (card.due) {
    if (due === 'overdue') meta.append(mark('overdue', el('span', { class: 'due-chip due-solid', text: 'Overdue · ' + formatDate(card.due) })));
    else if (due === 'today') meta.append(mark('due-today', el('span', { class: 'due-chip due-solid', text: 'Due today' })));
    else if (due === 'soon') meta.append(mark('due-soon', el('span', { class: 'due-chip', text: 'Due ' + dueDayName(card.due) + ' · ' + formatDate(card.due) })));
    else meta.append(el('span', { text: 'Due ' + formatDate(card.due) }));
  }
  if (card.type === 'task' && card.assignee && card.assignedAt) meta.append(mark('assigned-date', el('span', { text: 'Assigned ' + formatDate(card.assignedAt) + (card.assignedBy ? ' by ' + card.assignedBy : '') })));
  const unseen = card.type === 'task' && flag(card.unseen);
  node.dataset.unseen = unseen ? 'yes' : '';
  const newBadge = unseen ? mark('not-yet-seen', el('div', { class: 'card-new', text: card.assignee === opts.meName ? 'New for you' : 'Not yet seen by ' + card.assignee })) : null;
  const partOf = opts.partOf && opts.partOf.length ? mark('part-of', el('div', { class: 'card-partof', text: 'Part of: ' + opts.partOf.join(', ') })) : null;
  if (opts.parts && opts.parts.total) {
    const p = opts.parts;
    meta.append(mark('parts', el('span', { class: 'parts-count' + (p.open ? ' parts-open' : ''), text: p.open ? `${p.open} of ${p.total} parts open` : `All ${p.total} parts done` })));
  }
  const links = parseLinks(card.links);
  const linkList = links.length ? mark('links', el('div', { class: 'card-links' }, ...links.map(l =>
    el('a', { class: 'card-link', href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.label || l.url.slice(8, 48) })))) : null;
  // On a person's canvas the label is the project's name, and pressing it opens that project.
  const typeLabel = opts.showProject && !card.projectId
    ? mark('no-project', el('span', { class: 'card-type card-noproject', text: 'No project yet' }))
    : opts.showProject
    ? (opts.onProject ? el('button', { class: 'card-type card-project', type: 'button', text: card.projectName || '', 'aria-label': 'Open project ' + (card.projectName || ''), onclick: opts.onProject })
      : el('span', { class: 'card-type card-project', text: card.projectName || '' }))
    : phase ? mark('phase', el('span', { class: 'card-type', text: 'Phase' + (card.phaseNo ? ' ' + card.phaseNo : '') }))
    : el('span', { class: 'card-type', text: isDocumentation(card) ? 'Documentation' : labelOf(CARD_TYPES, card.type) });
  // A phase states its dates, or says that they are not fixed.
  const phaseDates = !phase || opts.showProject ? null : el('div', { class: 'card-phase-dates', text: card.phaseStart && card.phaseEnd ? formatDate(card.phaseStart) + ' to ' + formatDate(card.phaseEnd)
    : card.phaseStart ? 'Starts ' + formatDate(card.phaseStart) + ' · end not fixed' : card.phaseEnd ? 'Ends ' + formatDate(card.phaseEnd) : 'Dates not fixed' });
  // opts.skippedBy is the number of a later phase that is Done while this phase is still open.
  const skipped = phase && opts.skippedBy ? mark('phase-skipped', el('div', { class: 'card-skipped', text: `Phase ${opts.skippedBy} is Done but this is still open` })) : null;
  const body = el('div', { class: 'card-body' },
    el('div', { class: 'card-top' },
      typeLabel,
      opts.onEdit ? el('button', { class: 'card-edit', type: 'button', text: 'Edit', 'aria-label': 'Edit ' + card.title, onclick: opts.onEdit }) : null),
    newBadge, partOf, el('div', { class: 'card-title', text: card.title }), phaseDates, skipped, meta,
    card.notes ? mark('notes', el('div', { class: 'card-notes', text: card.notes })) : null, linkList);
  node.replaceChildren(body);
  if (opts.resizable) node.append(el('div', { class: 'card-resize', title: 'Drag to resize' }));
}
