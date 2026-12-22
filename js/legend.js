// The Legend panel: a quick reference that slides in from the right and stays open while you work.
import { LEGEND } from './legendinfo.js';
import { drawCard } from './card.js';
import { el } from './ui.js';

let panel = null;

function sample(kind) {
  if (kind === 'linked') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'legend-line'); svg.setAttribute('viewBox', '0 0 120 28'); svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', '6'); line.setAttribute('y1', '22'); line.setAttribute('x2', '114'); line.setAttribute('y2', '6');
    svg.append(line);
    return svg;
  }
  if (kind === 'template') return el('span', { class: 'private-badge', text: 'Template' });
  if (kind === 'private') return el('span', { class: 'private-badge', text: 'Private' });
  if (kind === 'critical') return el('span', { class: 'critical-badge', text: 'Critical' });
  if (kind === 'idle') return el('div', { class: 'project-open no-tasks legend-row' }, el('span', { class: 'project-name', text: 'Project name' }), el('span', { class: 'project-meta', text: '2 requirements · 0 tasks' }));
  return null;
}

function build() {
  const body = el('div', { class: 'legend-body' });
  for (const g of LEGEND) {
    const section = el('section', { class: 'legend-group' }, el('h3', { class: 'section-title', text: g.group }));
    for (const e of g.entries) {
      const entry = el('div', { class: 'legend-entry' }, el('p', { class: 'legend-caption' }, el('b', { text: e.term }), ' ' + e.caption));
      if (e.card) {
        const card = el('div', { class: 'card' + (e.sample === 'selected' ? ' selected' : '') });
        drawCard(card, e.card, { meName: '', ...(e.opts || {}) });
        entry.append(card);
      } else {
        const node = sample(e.sample);
        if (node) entry.append(node);
      }
      section.append(entry);
    }
    body.append(section);
  }
  return el('aside', { class: 'legend-panel', id: 'legend-panel', 'aria-label': 'Legend' },
    el('div', { class: 'legend-head' }, el('h2', { text: 'Legend' }),
      el('button', { class: 'btn', type: 'button', text: 'Close', 'aria-label': 'Close legend', onclick: closeLegend })),
    body);
}

export function closeLegend() {
  if (!panel) return;
  const old = panel; panel = null;
  old.classList.remove('show');
  setTimeout(() => old.remove(), 320);
}
export function toggleLegend() {
  if (panel) return closeLegend();
  panel = build();
  document.body.append(panel);
  requestAnimationFrame(() => panel && panel.classList.add('show'));
}
export const legendOpen = () => !!panel;
