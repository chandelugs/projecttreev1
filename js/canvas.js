import { store } from './store.js';
import { FIELDS, projectTimeline, layoutPhases, skippedPhases, daysBetween, CARD_TYPES, STATUSES, DEADLINE_BUCKETS, deadlineBucket, labelOf, formatDate, isOverdue, isDocumentation, parseLinks, flag, todayISO, slug } from './schema.js';
import { el, toast, cardEditor, projectEditor, textDialog, confirmDialog, chooseDialog, reducedMotion, loaderAfter, run } from './ui.js';
import { todoText } from './report.js';
import { drawCard } from './card.js';
import { toggleLegend, legendOpen, closeLegend } from './legend.js';
import { versionText, openChangelog } from './about.js';
import { openHistory } from './history.js';
import { nav } from './nav.js';

const MIN_W = 180, MAX_W = 640;
// How far a part is set in under the task it belongs to when tidied.
const PART_INDENT = 32;
// How often an open canvas fetches other people's changes.
const REFRESH_MS = 30000;
const MIN_K = 0.15, MAX_K = 2.5, COL_GAP = 60, ROW_GAP = 20, COL_W = 270, LABEL_H = 52;
const SVGNS = 'http://www.w3.org/2000/svg';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// source is { kind: 'project', id } or { kind: 'assignee', name }. The assignee canvas
// shows one person's tasks from every project and keeps its own saved view.
// Earlier arrangements of each canvas, newest last, so a layout can be stepped back. Kept while
// the page stays open (moving between screens keeps it; reloading the page clears it).
const UNDO_DEPTH = 30;
const undoStacks = new Map();
// Set when a task's project label is pressed on a person's canvas: the project canvas that
// opens next selects that card and moves the camera to it.
let focusOnOpen = null;

export function mountCanvas(root, source) {
  const byAssignee = source.kind === 'assignee';
  const viewKey = byAssignee ? '@' + source.name : source.id;
  const load = () => (byAssignee ? store.loadAssignee(source.name) : store.loadProject(source.id));
  // Set if this project was opened from a task on someone's canvas; that canvas is the way back.
  // Opened from the calendar: offer the way back there.
  const fromCalendar = !byAssignee && nav.viaCalendar === source.id;
  nav.viaCalendar = '';
  const cameFrom = !byAssignee && focusOnOpen && focusOnOpen.projectId === source.id ? focusOnOpen.from || '' : '';
  let projects = [];
  let alive = true;
  // Saves run in the background; while any are in flight, refreshes are held back.
  let pending = 0, epoch = 0;
  function commit(promise, done, undo) {
    pending++; epoch++;
    promise.then(() => { pending--; if (alive) toast(done); },
      e => { pending--; if (alive) { undo(); toast('Not saved. ' + ((e && e.message) || 'Try again.')); } });
  }
  // cards: id -> card data (shared). nodes: id -> element. sizes: id -> {w,h}.
  // lines: "taskId|requirementId" -> <line>. view: this person's own layout.
  const cards = new Map();
  const nodes = new Map();
  const sizes = new Map();
  const lines = new Map();
  const selected = new Set();
  let view = { camera: null, positions: {}, labels: [], widths: {} };
  const cam = { x: 0, y: 0, k: 1 };
  let anim = 0, saveTimer = 0, selectMode = false;

  const title = el('h1', { class: 'topbar-title', text: '' });
  const readout = el('span', { class: 'zoom-readout' });
  const selCount = el('span', { class: 'sel-count', hidden: true });
  const links = document.createElementNS(SVGNS, 'svg');
  links.setAttribute('class', 'links');
  const labelLayer = el('div', {});
  const world = el('div', { class: 'world' }, links, labelLayer);
  const empty = el('div', { class: 'canvas-empty', hidden: true, text: byAssignee ? 'No tasks are assigned to ' + source.name + '.' : 'This canvas is empty.' });
  const areaBox = el('div', { class: 'area-box', hidden: true });
  const viewport = el('div', { class: 'viewport' }, world, empty, areaBox,
    el('div', { class: 'canvas-hint' },
      el('button', { class: 'version-link', type: 'button', text: versionText, 'aria-label': versionText + '. Open the changelog', onclick: () => openChangelog() }),
      ' · Drag to pan · Ctrl-scroll or pinch to zoom · click to select, Shift-click to add · double-click to edit · drag a card’s right edge to resize'));
  const btn = (text, onclick, cls = '', label) => el('button', { class: 'btn ' + cls, type: 'button', text, onclick, 'aria-label': label || text });
  const groupKeys = byAssignee ? ['status', 'deadline', 'project'] : ['status', 'type', 'deadline'];
  const groupSelect = el('select', { class: 'btn', id: 'group-by', 'aria-label': 'Group by' }, el('option', { value: '', text: 'Group by…' }),
    ...groupKeys.map(k => el('option', { value: k, text: k[0].toUpperCase() + k.slice(1) })));
  groupSelect.addEventListener('change', () => { const k = groupSelect.value; groupSelect.value = ''; if (k) commands.group(k); });
  // "Updated 20s ago", so it is clear how current the screen is. Turns red when a refresh
  // is overdue or has failed.
  let lastSync = 0, syncFailed = false;
  const syncStatus = el('span', { class: 'sync-status', role: 'status' });
  function showSync() {
    if (!lastSync) { syncStatus.textContent = ''; return; }
    const s = Math.round((Date.now() - lastSync) / 1000);
    const ago = s < 5 ? 'just now' : s < 60 ? s + 's ago' : Math.floor(s / 60) + ' min ago';
    const stale = syncFailed || s > REFRESH_MS / 1000 * 3;
    syncStatus.textContent = syncFailed ? 'Refresh failed · last updated ' + ago : (stale ? 'Last updated ' : 'Updated ') + ago;
    syncStatus.classList.toggle('stale', stale);
  }
  const unseenBtn = btn('', () => { const ids = unseenCards().map(c => c.id); commands.select(ids); flyTo(fitView(view.positions, ids)); }, 'unseen-count', 'Show the tasks not yet seen');
  // Two presses, like Delete, so a slip of the mouse cannot clear every mark at once.
  const seenAllBtn = btn('Mark all as seen', () => {
    if (seenAllBtn.dataset.armed !== 'yes') {
      seenAllBtn.dataset.armed = 'yes'; seenAllBtn.textContent = `Confirm: mark ${unseenCards().length} as seen`;
      setTimeout(() => { seenAllBtn.dataset.armed = ''; seenAllBtn.textContent = 'Mark all as seen'; }, 4000);
      return;
    }
    seenAllBtn.dataset.armed = ''; seenAllBtn.textContent = 'Mark all as seen';
    clearMarks(unseenCards()); toast('Marked as seen');
  });
  // Tasks captured here that have not been given a project yet.
  const unfiledCards = () => [...cards.values()].filter(c => c.type === 'task' && !c.projectId);
  const unfiledBtn = btn('', () => { const ids = unfiledCards().filter(isShown).map(c => c.id); commands.select(ids); flyTo(fitView(view.positions, ids)); }, 'unfiled-count', 'Show the tasks with no project yet');
  unseenBtn.hidden = seenAllBtn.hidden = unfiledBtn.hidden = true;
  const privateChip = el('span', { class: 'private-badge', text: 'Private', title: 'Only you can see this project', hidden: true });
  const templateChip = el('span', { class: 'private-badge', text: 'Template', title: 'A pattern whose cards can be copied into projects', hidden: true });
  // Where cards sit for someone who has not arranged this project yet (set when a template is applied).
  let defaultLayout = {};
  const undoBtn = btn('Undo', () => commands.undo(), '', 'Undo the last change to the arrangement (Ctrl+Z)');
  // Hide completed (a person's canvas only). If the cards are in a Group by or Sort arrangement,
  // that arrangement is redone without the hidden cards, so no gaps are left behind.
  const hideBtn = btn('Hide completed', () => {
    view.hideDone = !view.hideDone;
    for (const c of cards.values()) if (c.status === 'done') renderCard(c);
    showHide(); refreshSelection();
    const again = view.layout;
    if (again && again.kind === 'group') commands.group(again.key);
    else if (again && again.kind === 'sort') commands.sort();
    else { flyTo(fitView()); queueSave(); }
  }, '', 'Hide or show completed tasks');
  function showHide() {
    const n = [...cards.values()].filter(c => c.status === 'done').length;
    hideBtn.textContent = view.hideDone ? `Show completed (${n})` : `Hide completed (${n})`;
    hideBtn.setAttribute('aria-pressed', String(!!view.hideDone));
  }
  const selectBtn = btn('Select area', () => setSelectMode(!selectMode));
  selectBtn.setAttribute('aria-pressed', 'false');
  // The project's timeline: a thin strip above the bar, from the start date to the target launch
  // date, filled up to today. Shown only when the project has a target date.
  const timeline = el('div', { class: 'timeline', hidden: true });
  let timelineProject = null;
  function showTimeline(p = timelineProject) {
    timelineProject = p;
    const t = !byAssignee && p && !p.template ? projectTimeline(p) : null;
    // No target date yet: admins get a quiet reminder with a way to set one; everyone else sees nothing.
    const remind = !t && !byAssignee && p && !p.template && store.me.admin;
    timeline.hidden = !t && !remind;
    if (remind) {
      timeline.className = 'timeline';
      timeline.replaceChildren(el('span', { class: 'timeline-end', text: 'No target launch date yet.' }),
        el('button', { class: 'timeline-set', type: 'button', text: 'Set dates', onclick: () => editProject() }));
    }
    if (!t) return;
    const today = t.notStarted || t.late ? null : el('div', { class: 'timeline-today', style: `left:${(t.progress * 100).toFixed(2)}%`, title: 'Today' });
    let post = null;
    let bar = t.progress === null ? null : el('div', { class: 'timeline-bar', 'aria-hidden': 'true' },
      el('div', { class: 'timeline-fill', style: `width:${(t.progress * 100).toFixed(2)}%` }), today);
    // With phases, the strip is drawn from them: one block per phase between the start date and
    // the launch, on as many lanes as overlapping dates need. Each block opens its phase card.
    const plan = t.progress === null ? null : layoutPhases([...cards.values()], t.start, t.target);
    if (plan && plan.items.length) {
      const total = daysBetween(t.start, t.target), pct = iso => Math.min(100, Math.max(0, daysBetween(t.start, iso) / total * 100));
      // A phase that starts on or after the launch goes in a short block to the right of the
      // launch. That block is not to scale: it only shows that the phase exists and how it stands.
      const block = (it, style, cls = '') => {
        const c = it.card, state = it.done ? 'done' : it.late ? 'late' : it.estimated ? 'estimated' : 'fixed';
        const warn = skipped.has(c.id) ? ` Warning: phase ${skipped.get(c.id)} is Done but this is still open.` : '';
        const says = `Phase ${c.phaseNo}: ${c.title}. ${it.done ? 'Finished ' + formatDate(it.to) : formatDate(it.from) + ' to ' + formatDate(it.to) + (it.estimated ? ' (estimated)' : '') + (it.late ? ', past its end date' : '')}` + warn;
        return el('button', { class: `timeline-phase ${state} ${cls}`.trim(), type: 'button', title: says, 'aria-label': says, style,
          onclick: () => { if (cards.has(c.id)) { commands.select([c.id]); flyTo(fitView(view.positions, [c.id])); } } },
          skipped.has(c.id) ? el('span', { class: 'phase-warn', text: '!' }) : null,
          el('span', { class: 'timeline-phase-text', text: (it.done ? '✓ ' : '') + c.phaseNo + ' ' + c.title }));
      };
      const before = plan.items.filter(it => it.from < t.target && it.to > t.start), after = plan.items.filter(it => it.from >= t.target);
      const lanes = Math.max(1, ...before.map(it => it.lane + 1));
      bar = el('div', { class: 'timeline-phases', style: `height:${lanes * 20 - 2}px` }, ...before.map(it => {
        const left = pct(it.from), width = pct(it.to) - left;
        return block(it, `left:${left.toFixed(2)}%;width:${Math.max(width, 0.6).toFixed(2)}%;top:${it.lane * 20}px`);
      }), today);
      if (after.length) post = el('div', { class: 'timeline-post', title: 'After the launch (not to scale)' }, ...after.map(it => block(it, '', 'post')));
    }
    timeline.className = 'timeline' + (t.late ? ' late' : '') + (t.tentative ? ' tentative' : '');
    timeline.replaceChildren(...[
      t.start ? el('span', { class: 'timeline-end', text: (t.notStarted ? 'Starts ' : 'Started ') + formatDate(t.start) }) : null,
      bar || el('span', { class: 'spacer' }),
      t.tentative ? el('span', { class: 'timeline-tentative', title: 'The launch date is tentative' }) : null,
      post,
      el('span', { class: 'timeline-end', text: 'Launch ' + formatDate(t.target) + (t.tentative ? ' (tentative)' : '') }),
      el('strong', { class: 'timeline-left', text: t.text })].filter(Boolean));
  }
  async function loadTimeline() {
    const all = store.peekProjects() || await store.listProjects().catch(() => null);
    if (alive && all) showTimeline(all.find(x => x.id === source.id));
  }
  const screen = el('div', { class: 'screen' },
    timeline,
    el('div', { class: 'topbar' },
      btn('← Projects', () => { nav.go('projects'); }, 'btn-quiet', 'Back to projects'),
      fromCalendar ? btn('← Calendar', () => nav.go('calendar'), 'btn-quiet', 'Back to the calendar') : null,
      cameFrom ? btn(cameFrom === store.me.name ? '← My tasks' : '← ' + cameFrom + '’s tasks', () => nav.go('a-' + slug(cameFrom)), 'btn-quiet', 'Back to ' + (cameFrom === store.me.name ? 'my' : cameFrom + '’s') + ' tasks') : null,
      title, privateChip, templateChip,
      store.me.admin && !byAssignee ? btn('Edit project', () => editProject(), 'btn-quiet', 'Edit project details') : null,
      store.me.canCreate && !byAssignee ? el('div', { class: 'topbar-group' },
        btn('Add requirement', () => commands.add('requirement'), 'btn-primary'),
        btn('Add task', () => commands.add('task')),
        store.api >= 10 ? btn('Add from template', () => addFromTemplate(), '', 'Add a template’s cards to this project') : null) : null,
      store.me.canCreate && byAssignee && store.api >= 8 ? btn('Add task', () => commands.capture(), 'btn-primary', 'Add a task for ' + source.name) : null,
      btn('Copy to-dos', () => textDialog({ title: 'Remaining to-dos', text: todoText(title.textContent, [...cards.values()], byAssignee ? 'project' : 'assignee') }), '', 'Copy remaining to-dos as text'),
      byAssignee ? el('div', { class: 'topbar-group' }, unseenBtn, seenAllBtn, unfiledBtn, hideBtn,
        store.api >= 5 && (store.me.admin || store.me.name === source.name)
          ? btn(store.me.name === source.name ? 'My history' : source.name + '’s history', () => openHistory({ name: source.name, onJump: jumpTo }), '', 'Open the history of changes') : null) : null,
      el('div', { class: 'topbar-group' }, selectBtn, selCount),
      el('div', { class: 'topbar-group' },
        groupSelect,
        btn('Sort by deadline', () => commands.sort()),
        byAssignee ? null : btn('Tidy', () => commands.tidy(), '', 'Tidy cards under their requirements'),
        undoBtn),
      el('div', { class: 'topbar-group' },
        btn('−', () => zoomBy(1 / 1.25), 'btn-icon', 'Zoom out'), readout,
        btn('+', () => zoomBy(1.25), 'btn-icon', 'Zoom in'),
        btn('Fit', () => flyTo(fitView()), '', 'Zoom to fit all cards')),
      store.remote ? el('div', { class: 'topbar-group sync' }, syncStatus, btn('Refresh', () => refresh(true), '', 'Refresh now')) : null,
      btn('Legend', () => toggleLegend(), '', 'Show or hide the legend')),
    viewport);
  root.replaceChildren(screen);

  // Same dialog as on the projects page: name, category, owner, ID, description, and Archive.
  // Copies a template's cards into this project. Status, assignees and dates are never copied.
  async function addFromTemplate() {
    const all = await run(store.listProjects());
    if (!all || !alive) return;
    const templates = all.filter(p => p.template && !p.archived && p.id !== source.id);
    if (!templates.length) { toast('There are no templates yet. Create one on the Project Tree page.'); return; }
    const tid = await chooseDialog({ title: 'Add from template', confirmLabel: 'Add its cards',
      body: 'Its requirements and tasks are added beside what is here. They arrive as To do, unassigned and without dates.',
      options: templates.map(t => ({ id: t.id, label: `${t.name} (${(t.summary.requirement || 0) + (t.summary.task || 0)} cards)` })) });
    if (!tid || !alive) return;
    if ([...cards.values()].some(c => c.fromTemplate === tid)) {
      const again = await confirmDialog({ title: 'Add this template again?', body: 'Cards from this template are already in the project. Adding it again creates duplicates.', confirmLabel: 'Add again' });
      if (!again || !alive) return;
    }
    const done = await run(store.applyTemplate(source.id, tid));
    if (!done || !alive) return;
    // refresh() stands down while a dialog is still closing, so wait for it to go.
    for (let i = 0; i < 20 && document.querySelector('.backdrop'); i++) await new Promise(r => setTimeout(r, 60));
    if (!alive) return;
    await refresh(true);
    if (alive) { flyTo(fitView()); toast(`Added ${done.added} card${done.added === 1 ? '' : 's'} from ${done.template}`); }
  }
  async function editProject() {
    const all = store.peekProjects() || await run(store.listProjects());
    const p = all && all.find(x => x.id === source.id);
    if (!p || !alive) return;
    const result = await projectEditor(p, store.api, { saveAsTemplate: store.api >= 10 && !p.template });
    if (!result || !alive) return;
    if (result.action === 'template') {
      const made = await run(store.saveAsTemplate(p.id, p.name + ' template'));
      if (made) toast(`Template created with ${made.added} card${made.added === 1 ? '' : 's'}. Find it on the Project Tree page.`);
      return;
    }
    if (result.action === 'archive') {
      if (await run(store.updateProject(p.id, { archived: true }))) { toast('Project archived'); nav.go('projects'); }
      return;
    }
    if (await run(store.updateProject(p.id, result.project)) && alive) { title.textContent = result.project.name; if ('private' in result.project) privateChip.hidden = !result.project.private; showTimeline({ ...p, ...result.project }); toast('Project saved'); }
  }

  /* ---------- camera and animation (one requestAnimationFrame loop) ---------- */
  function applyCamera() {
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})`;
    readout.textContent = Math.round(cam.k * 100) + '%';
  }
  function stopAnim() { cancelAnimationFrame(anim); anim = 0; }
  // Eases the camera and/or card positions toward targets together.
  function animate({ camera, positions }, duration) {
    stopAnim();
    const ids = positions ? Object.keys(positions) : [];
    const finish = () => {
      for (const id of ids) { view.positions[id] = positions[id]; placeCard(id); }
      if (camera) Object.assign(cam, camera);
      applyCamera(); positionLinks(); queueSave();
    };
    if (reducedMotion()) return finish();
    const camFrom = { ...cam }, posFrom = {}, start = performance.now();
    for (const id of ids) posFrom[id] = { ...view.positions[id] };
    const lerp = (a, b, e) => a + (b - a) * e;
    const step = now => {
      if (!alive) return;
      const t = Math.min(1, (now - start) / duration), e = easeInOut(t);
      if (t >= 1) { anim = 0; return finish(); }
      for (const id of ids) {
        view.positions[id] = { x: lerp(posFrom[id].x, positions[id].x, e), y: lerp(posFrom[id].y, positions[id].y, e) };
        placeCard(id);
      }
      if (camera) { cam.x = lerp(camFrom.x, camera.x, e); cam.y = lerp(camFrom.y, camera.y, e); cam.k = lerp(camFrom.k, camera.k, e); applyCamera(); }
      if (ids.length) positionLinks();
      anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  const flyTo = target => animate({ camera: target }, 700);
  // Camera that frames every card, or only the given ones.
  function fitView(positions = view.positions, only = null) {
    const r = viewport.getBoundingClientRect();
    const ids = (only || [...nodes.keys()]).filter(id => nodes.has(id) && !nodes.get(id).hidden);
    if (!ids.length) return { x: r.width / 2, y: r.height / 2, k: 1 };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of ids) {
      const p = positions[id], s = sizes.get(id);
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x + s.w); y1 = Math.max(y1, p.y + s.h);
    }
    if (!only) for (const l of view.labels || []) { x0 = Math.min(x0, l.x); y0 = Math.min(y0, l.y - LABEL_H); }
    const pad = 64, w = x1 - x0, h = y1 - y0;
    const k = clamp(Math.min((r.width - pad * 2) / w, (r.height - pad * 2) / h), MIN_K, 1.25);
    return { k, x: r.width / 2 - (x0 + w / 2) * k, y: r.height / 2 - (y0 + h / 2) * k };
  }
  function zoomAt(clientX, clientY, k) {
    const r = viewport.getBoundingClientRect();
    const px = clientX - r.left, py = clientY - r.top;
    k = clamp(k, MIN_K, MAX_K);
    const wx = (px - cam.x) / cam.k, wy = (py - cam.y) / cam.k;
    cam.x = px - wx * k; cam.y = py - wy * k; cam.k = k;
    applyCamera(); queueSave();
  }
  function zoomBy(factor) {
    const r = viewport.getBoundingClientRect();
    const k = clamp(cam.k * factor, MIN_K, MAX_K);
    const cx = r.width / 2, cy = r.height / 2;
    const wx = (cx - cam.x) / cam.k, wy = (cy - cam.y) / cam.k;
    flyTo({ k, x: cx - wx * k, y: cy - wy * k });
  }
  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { view.camera = { ...cam }; store.saveView(viewKey, view).catch(() => {}); }, store.viewSaveDelay);
  }

  /* ---------- cards and links ---------- */
  // From a person's canvas: open the task's project, select the task there, and remember which
  // person's canvas to offer as the way back.
  function jumpTo(projectId, cardId) {
    focusOnOpen = { projectId, cardId, from: source.name };
    nav.go('p-' + projectId);
  }
  const openProjectOf = card => jumpTo(card.projectId, card.id);
  // On a person's canvas, completed tasks can be hidden. Hidden cards keep their saved place
  // but are left out of every layout, the zoom-to-fit and area selection.
  const isShown = c => !(byAssignee && view.hideDone && c.status === 'done');
  const shownCards = () => [...cards.values()].filter(isShown);
  function renderCard(card) {
    let node = nodes.get(card.id);
    if (!node) {
      node = el('div', { class: 'card', 'data-id': card.id });
      nodes.set(card.id, node);
      world.append(node);
    }
    node.style.width = view.widths[card.id] ? view.widths[card.id] + 'px' : '';
    drawCard(node, card, { showProject: byAssignee, meName: store.me.name, onEdit: () => editCard(card.id), resizable: true, ...partInfo(card),
      onProject: card.projectId ? () => openProjectOf(card) : null });
    placeCard(card.id);
    node.hidden = !isShown(card);
    if (!node.hidden || !sizes.has(card.id)) sizes.set(card.id, { w: node.offsetWidth, h: node.offsetHeight });
    return node;
  }
  // Column headings left by the last "group by"; cleared by tidy and sort.
  function setLabels(labels) {
    view.labels = labels;
    // A heading is as wide as its column and wraps; it is anchored by its bottom edge so a long
    // title grows upward, away from the cards.
    labelLayer.replaceChildren(...labels.map(l => el('div', { class: 'col-label', text: l.text,
      style: `width: ${l.w || COL_W}px; transform: translate(${l.x}px, ${l.y}px) translateY(-100%)` })));
  }
  function placeCard(id) {
    const p = view.positions[id];
    nodes.get(id).style.transform = `translate(${p.x}px, ${p.y}px)`;
  }
  function syncLinks() {
    if (timelineProject) showTimeline();
    const want = new Set();
    for (const c of cards.values()) {
      if (c.type !== 'task') continue;
      for (const r of c.requirements || []) if (cards.has(r)) want.add(c.id + '|' + r);
    }
    for (const [key, line] of lines) if (!want.has(key)) { line.remove(); lines.delete(key); }
    for (const key of want) if (!lines.has(key)) { const line = document.createElementNS(SVGNS, 'line'); links.append(line); lines.set(key, line); }
    positionLinks();
  }
  function positionLinks() {
    for (const [key, line] of lines) {
      const [a, b] = key.split('|');
      const pa = view.positions[a], pb = view.positions[b], sa = sizes.get(a), sb = sizes.get(b);
      line.setAttribute('x1', pa.x + sa.w / 2); line.setAttribute('y1', pa.y + sa.h / 2);
      line.setAttribute('x2', pb.x + sb.w / 2); line.setAttribute('y2', pb.y + sb.h / 2);
    }
  }
  const requirements = () => [...cards.values()].filter(c => c.type === 'requirement');
  const projectNameOf = pid => (projects.find(p => p.id === pid) || {}).name || '';
  // What a task could be linked to inside another project; used when a task captured on a
  // person's canvas is given its project.
  // "self" is the task being edited: it and everything beneath it are left out, so no loops.
  async function targetsIn(pid, self) {
    const d = await store.loadProject(pid);
    const below = new Set(self ? [self] : []), queue = self ? [self] : [];
    while (queue.length) { const top = queue.shift(); for (const c of d.cards) if (c.type === 'task' && (c.requirements || []).includes(top) && !below.has(c.id)) { below.add(c.id); queue.push(c.id); } }
    return [...d.cards.filter(c => c.type === 'requirement').map(r => ({ id: r.id, title: r.title, group: 'Requirements' })),
      ...d.cards.filter(c => c.type === 'task' && !below.has(c.id)).map(t => ({ id: t.id, title: t.title, group: 'Bigger tasks (this becomes a part of them)' }))];
  }
  const filing = { emptyLinks: 'Choose a project above to link this task inside it.', loadTargets: targetsIn };
  /* ---------- parts: a task linked to a bigger task is a part of it ---------- */
  const isTask = id => cards.has(id) && cards.get(id).type === 'task';
  const partsOfTask = id => [...cards.values()].filter(c => c.type === 'task' && (c.requirements || []).includes(id));
  // Everything beneath a task: its parts, their parts, and so on.
  function descendants(id) {
    const seen = new Set(), queue = [id];
    while (queue.length) for (const p of partsOfTask(queue.shift())) if (!seen.has(p.id)) { seen.add(p.id); queue.push(p.id); }
    return seen;
  }
  // What the given task may link to: any requirement, and any task except itself and its own
  // parts (so links can never form a loop).
  function linkTargets(card) {
    const below = card && card.id ? descendants(card.id) : new Set();
    return [...requirements().map(r => ({ id: r.id, title: r.title, group: 'Requirements' })),
      ...[...cards.values()].filter(c => c.type === 'task' && (!card || c.id !== card.id) && !below.has(c.id)).map(t => ({ id: t.id, title: t.title, group: 'Bigger tasks (this becomes a part of them)' }))];
  }
  // What a card shows about parts. On a person's canvas the other cards are not loaded, so the
  // server supplies these with each task.
  // Which phases are skipped (see skippedPhases). Worked out once per pass over the cards.
  let skipped = new Map();
  function partInfo(card) {
    if (card.type !== 'task') return skipped.has(card.id) ? { partOf: [], parts: null, skippedBy: skipped.get(card.id) } : { partOf: [], parts: null };
    if (byAssignee) return { partOf: card.partOf || [], parts: card.parts || null };
    const parts = partsOfTask(card.id);
    return { partOf: (card.requirements || []).filter(isTask).map(id => cards.get(id).title),
      parts: parts.length ? { open: parts.filter(p => p.status !== 'done').length, total: parts.length } : null };
  }
  // A change to one card can alter what another shows ("2 of 5 parts open", "Part of: …").
  // Redraw only the cards whose part information actually changed.
  const partSigs = new Map();
  function syncParts() {
    skipped = byAssignee ? new Map() : skippedPhases([...cards.values()]);
    for (const card of cards.values()) {
      const sig = JSON.stringify(partInfo(card));
      if (partSigs.get(card.id) !== sig) { const first = !partSigs.has(card.id); partSigs.set(card.id, sig); if (!first || sig !== '{"partOf":[],"parts":null}') renderCard(card); }
    }
    for (const id of [...partSigs.keys()]) if (!cards.has(id)) partSigs.delete(id);
  }
  function freeSpot() {
    const r = viewport.getBoundingClientRect();
    const n = nodes.size % 8;
    return { x: (r.width / 2 - cam.x) / cam.k - 120 + n * 24, y: (r.height / 2 - cam.y) / cam.k - 60 + n * 24 };
  }
  function removeCard(id) {
    cards.delete(id); nodes.get(id)?.remove(); nodes.delete(id); sizes.delete(id); delete view.positions[id]; delete view.widths[id]; selected.delete(id);
  }
  // Brings the canvas in line with the shared card list. Cards this user has not
  // placed yet (for example, ones a teammate just added) land in a row beneath the rest.
  function applyCards(list) {
    let x0 = 0, y1 = -40, slot = 0;
    if (nodes.size) {
      x0 = Infinity; y1 = -Infinity;
      for (const id of nodes.keys()) { x0 = Math.min(x0, view.positions[id].x); y1 = Math.max(y1, view.positions[id].y + sizes.get(id).h); }
    }
    const seen = new Set(), fromLayout = [], before = new Map();
    for (const card of list) {
      seen.add(card.id);
      before.set(card.id, cards.get(card.id));
      cards.set(card.id, card);
      if (!view.positions[card.id]) {
        if (defaultLayout[card.id]) fromLayout.push(card.id);
        else { view.positions[card.id] = { x: x0 + (slot % 4) * 300, y: y1 + 40 + Math.floor(slot / 4) * 190 }; slot++; }
      }
    }
    // Cards that arrive with an arrangement (from a template) keep it as a block. If the block
    // would land on cards already placed, the whole block moves to the right of them.
    if (fromLayout.length) {
      const W = 300, H = 190, placed = Object.keys(view.positions).filter(id => cards.has(id)).map(id => view.positions[id]);
      const hits = dx => fromLayout.some(id => placed.some(q => Math.abs(defaultLayout[id].x + dx - q.x) < W && Math.abs(defaultLayout[id].y - q.y) < H));
      let dx = 0;
      if (placed.length && hits(0)) dx = Math.max(...placed.map(q => q.x)) + 420 - Math.min(...fromLayout.map(id => defaultLayout[id].x));
      for (const id of fromLayout) view.positions[id] = { x: defaultLayout[id].x + dx, y: defaultLayout[id].y };
    }
    for (const card of list) {
      const prev = before.get(card.id);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(card)) renderCard(card);
    }
    for (const id of [...cards.keys()]) if (!seen.has(id)) removeCard(id);
    syncParts(); syncLinks(); refreshSelection(); showUnseen(); if (byAssignee) showHide();
    empty.hidden = nodes.size > 0;
  }
  // "3 not yet seen" on a person's canvas. Only that person can clear the marks; opening or
  // changing a task clears its mark, and "Mark all as seen" clears the rest.
  const unseenCards = () => [...cards.values()].filter(c => c.type === 'task' && flag(c.unseen));
  function showUnseen() {
    if (!byAssignee) return;
    const n = unseenCards().length;
    unseenBtn.hidden = n === 0;
    unseenBtn.textContent = n + ' not yet seen';
    seenAllBtn.hidden = n === 0 || store.me.name !== source.name;
    const u = unfiledCards().length;
    unfiledBtn.hidden = u === 0;
    unfiledBtn.textContent = u + ' with no project';
  }
  function clearMarks(list) {
    if (!list.length) return;
    for (const c of list) { const next = { ...c, unseen: '' }; cards.set(c.id, next); renderCard(next); }
    showUnseen();
    return store.markSeen(list.map(c => ({ pid: c.projectId, id: c.id }))).catch(() => {});
  }
  async function editCard(id) {
    let card = cards.get(id);
    if (!card) return;
    // The assignee opening their own task is what "seen" means.
    const mine = flag(card.unseen) && store.me.name && store.me.name === card.assignee;
    const marked = mine ? clearMarks([card]) : null;
    if (mine) card = cards.get(id);
    const latest = Promise.resolve(marked).then(() => store.getCard(card.projectId, id)).catch(() => undefined);
    // The assignee can put the mark back (a mistaken click), and an admin can raise it again
    // on anyone's task. Not offered where the mark is already showing.
    const canRemark = store.api >= 4 && card.type === 'task' && card.assignee && !flag(card.unseen) && (store.me.admin || store.me.name === card.assignee);
    const extra = canRemark ? { label: 'Mark as not yet seen', action: 'unseen' } : null;
    // A task with no project yet can be given one here; its links are then chosen inside that project.
    // On a person's canvas a task's project can be chosen or changed. (Older servers: only a
    // task with no project yet can be given one.)
    const noProject = byAssignee && card.type === 'task' && (store.api >= 9 || (!card.projectId && store.api >= 8));
    // Inside a project a task can be moved to another project too. The choice lists the projects
    // this person can see, leaving out archived ones and templates (but always the one it is in).
    let moveHere = !byAssignee && card.type === 'task' && store.api >= 9, others = [];
    if (moveHere) {
      const all = store.peekProjects() || await store.listProjects().catch(() => null);
      if (!alive) return;
      others = (all || []).filter(p => p.id === source.id || (!p.archived && !p.template)).map(p => ({ id: p.id, name: p.name }));
      if (!others.some(p => p.id === source.id)) others.unshift({ id: source.id, name: title.textContent || 'This project' });
      projects = others;
      moveHere = !!all;
    }
    const here = byAssignee ? card.projectId || '' : source.id;
    const result = await cardEditor(card, false, { requirements: noProject ? [] : linkTargets(card), canDelete: store.me.canCreate && !isDocumentation(card), hideLinks: byAssignee && !noProject, latest, extra,
      ...(noProject ? { emptyLinks: filing.emptyLinks, loadTargets: pid => targetsIn(pid, id), projectChoice: { options: projects, value: card.projectId || '' } } : {}),
      ...(moveHere ? { emptyLinks: filing.emptyLinks, loadTargets: pid => (pid === source.id ? Promise.resolve(linkTargets(card)) : targetsIn(pid, id)), projectChoice: { options: others, value: source.id } } : {}),
      project: byAssignee && card.projectId ? { name: card.projectName || 'its project', open: () => openProjectOf(card) } : null });
    if (!result || !alive) return;
    if (result.action === 'unseen') {
      const before = cards.get(id), next = { ...before, unseen: true };
      cards.set(id, next); renderCard(next); showUnseen();
      commit(store.markUnseen([{ pid: card.projectId, id }]), 'Marked as not yet seen', () => { cards.set(id, before); renderCard(before); showUnseen(); });
      return;
    }
    if (result.action === 'delete') {
      if (!await run(store.deleteCard(card.projectId, id)) || !alive) return;
      removeCard(id);
      for (const c of cards.values()) if (c.requirements) c.requirements = c.requirements.filter(r => r !== id);
      syncParts(); syncLinks(); refreshSelection();
      empty.hidden = nodes.size > 0;
      toast('Card deleted');
      return;
    }
    // Marking a task Done while some of its parts are still open: warn and name them. The parts
    // stay on the canvas either way; declining keeps every other edit and leaves the status alone.
    if (result.changed.status === 'done') {
      const open = byAssignee ? [] : partsOfTask(id).filter(p => p.status !== 'done').map(p => p.title);
      const count = byAssignee ? (card.parts ? card.parts.open : 0) : open.length;
      if (count) {
        const ok = await confirmDialog({ title: 'Mark as Done with parts still open?',
          body: (open.length ? 'Still open: ' + open.join(', ') + '. ' : `${count} of its parts ${count === 1 ? 'is' : 'are'} still open. `) + 'They will stay on the canvas as they are.', confirmLabel: 'Mark as Done' });
        if (!alive) return;
        if (!ok) { delete result.changed.status; result.card.status = result.base.status; }
      }
    }
    const saved = { ...result.card, projectId: card.projectId };
    if (card.kind) saved.kind = card.kind;
    if (card.projectName) saved.projectName = card.projectName;
    // Send only what this person changed, so edits others made to the rest of the card survive.
    // (An older server needs the whole card, as before.)
    // moveTo is undefined unless the project was changed; '' means "taken out to no project".
    const canMove = noProject || moveHere;
    const chosen = canMove ? result.projectId || '' : here;
    const moveTo = canMove && chosen !== here ? chosen : undefined;
    const moving = moveTo !== undefined;
    const partCount = byAssignee ? (card.parts ? card.parts.total : 0) : partsOfTask(id).length;
    if (moving && partCount) {
      const n = partCount;
      const ok = await confirmDialog({ title: 'Move this task without its parts?', body: `It has ${n} part${n === 1 ? '' : 's'} in ${byAssignee ? card.projectName || 'its project' : projectNameOf(source.id) || 'this project'}. ${n === 1 ? 'It' : 'They'} will stay there, no longer linked to it.`, confirmLabel: 'Move the task' });
      if (!alive || !ok) return;
    }
    if (moving) {
      saved.projectId = moveTo; saved.projectName = projectNameOf(moveTo);
      saved.requirements = moveTo ? result.links || [] : [];
      saved.partOf = []; saved.parts = null;
    } else if (noProject && !chosen) { delete result.changed.requirements; saved.requirements = []; }
    const changedKeys = Object.keys(result.changed);
    const payload = store.api >= 2 ? { id, type: card.type, ...result.changed } : saved;
    if (moving) { payload.moveTo = moveTo; payload.requirements = saved.requirements; }
    if (!changedKeys.length && !moving) {
      if (result.base !== card) { cards.set(id, saved); renderCard(saved); syncParts(); syncLinks(); }
      return;
    }
    const pos = view.positions[id];
    const undo = () => { view.positions[id] = view.positions[id] || pos; cards.set(id, card); renderCard(card); syncParts(); syncLinks(); empty.hidden = true; };
    if (byAssignee && saved.assignee !== source.name) {
      removeCard(id); refreshSelection(); empty.hidden = nodes.size > 0;
      commit(store.saveCard(card.projectId, payload), saved.assignee ? 'Reassigned to ' + saved.assignee : 'Unassigned', undo);
      return;
    }
    // Moved out of the project being shown: the card leaves this canvas, and its parts stay unlinked.
    if (moving && !byAssignee) {
      removeCard(id);
      for (const c of cards.values()) if (c.requirements) c.requirements = c.requirements.filter(r => r !== id);
      syncParts(); syncLinks(); refreshSelection(); empty.hidden = nodes.size > 0;
      const going = store.saveCard(source.id, payload);
      commit(going, moveTo ? 'Moved to ' + saved.projectName : 'Taken out of this project', () => { if (alive) refresh(true); });
      going.then(() => setTimeout(() => { if (alive) refresh(true); }, 500), () => {});
      return;
    }
    cards.set(id, saved);
    renderCard(saved); syncParts(); syncLinks(); if (byAssignee) showHide();
    // If saving just hid the card (marked Done while completed tasks are hidden), say where it went.
    const vanished = !isShown(saved) && isShown(card);
    const saving = store.saveCard(card.projectId, payload);
    commit(saving, vanished ? 'Marked done and hidden. Find it in the history.' : moving ? (moveTo ? 'Moved to ' + saved.projectName : 'Taken out of its project') : 'Card saved', undo);
    // A move changes what other cards here show ("Part of: …"), so fetch the page afresh once it is saved.
    // (Shortly after, because a refresh is held back while a dialog is still closing.)
    if (moving) saving.then(() => setTimeout(() => { if (alive) refresh(true); }, 500), () => {});
    if (byAssignee) showUnseen();
  }

  /* ---------- selection ---------- */
  function refreshSelection() {
    for (const [id, node] of nodes) node.classList.toggle('selected', selected.has(id));
    selCount.hidden = selected.size === 0;
    selCount.textContent = selected.size + ' selected';
  }
  function setSelectMode(on) {
    selectMode = on;
    selectBtn.setAttribute('aria-pressed', String(on));
    viewport.classList.toggle('selecting', on);
  }

  /* ---------- command layer: every button calls one of these ---------- */
  // Remembers the arrangement as it is now. Called just before anything rearranges cards:
  // group, sort, tidy, a drag, or a resize.
  if (!undoStacks.has(viewKey)) undoStacks.set(viewKey, []);
  const history = undoStacks.get(viewKey);
  function remember() {
    history.push(JSON.stringify({ positions: view.positions, labels: view.labels || [], widths: view.widths || {} }));
    if (history.length > UNDO_DEPTH) history.shift();
    undoBtn.disabled = false;
  }
  undoBtn.disabled = !history.length;
  function applyLayout(layout, message) {
    remember();
    setLabels(layout.labels || []);
    animate({ positions: layout.targets, camera: fitView({ ...view.positions, ...layout.targets }) }, 600);
    toast(message);
  }
  const byY = (a, b) => view.positions[a.id].y - view.positions[b.id].y;
  const byX = (a, b) => view.positions[a.id].x - view.positions[b.id].x;
  const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title);
  // columns: [{ label, cards }] -> a position for every card, plus a heading per column.
  function stack(columns, withLabels, indent = {}) {
    const targets = {}, labels = []; let x = 0;
    for (const column of columns) {
      if (!column.cards.length) continue;
      let y = 0;
      for (const c of column.cards) { targets[c.id] = { x: x + (indent[c.id] || 0), y }; y += sizes.get(c.id).h + ROW_GAP; }
      const width = Math.max(COL_W, ...column.cards.map(c => sizes.get(c.id).w + (indent[c.id] || 0)));
      if (withLabels) labels.push({ x, y: -14, w: width, text: `${column.label} · ${column.cards.length}` });
      x += width + COL_GAP;
    }
    return { targets, labels };
  }
  const groupings = () => ({
    status: { label: 'status', options: STATUSES, of: c => c.status },
    type: { label: 'type', options: CARD_TYPES, of: c => c.type },
    deadline: { label: 'deadline', options: DEADLINE_BUCKETS, of: c => deadlineBucket(c), sort: byDue },
    project: { label: 'project', options: projects.map(p => ({ id: p.id, label: p.name })).concat({ id: '', label: 'No project yet' }), of: c => c.projectId || '' },
  });
  const commands = {
    async add(type) {
      const reqs = requirements();
      const draft = {};
      for (const f of FIELDS) if (f.kind !== 'links' && f.kind !== 'hint') draft[f.id] = f.default ?? '';
      draft.type = type;
      // Whatever is selected is pre-ticked: select a big task, press Add task, and the new one is a part of it.
      if (type === 'task') draft.requirements = [...cards.values()].filter(c => selected.has(c.id)).map(c => c.id);
      const result = await cardEditor(draft, true, { requirements: type === 'task' ? linkTargets(null) : reqs });
      if (!result || !alive) return;
      const saved = { ...result.card, id: store.newId(), projectId: source.id };
      cards.set(saved.id, saved);
      view.positions[saved.id] = freeSpot();
      const node = renderCard(saved);
      node.classList.add('entering');
      node.addEventListener('animationend', () => node.classList.remove('entering'), { once: true });
      syncParts(); syncLinks();
      empty.hidden = true;
      queueSave();
      commit(store.saveCard(source.id, saved), labelOf(CARD_TYPES, saved.type) + ' added',
        () => { removeCard(saved.id); syncParts(); syncLinks(); refreshSelection(); empty.hidden = nodes.size > 0; });
    },
    // On a person's canvas: capture a task for that person. A project is optional; without one
    // the task is visible only to them, to whoever added it and to admins, until it is filed.
    async capture() {
      const draft = {};
      for (const f of FIELDS) if (f.kind !== 'links' && f.kind !== 'hint') draft[f.id] = f.default ?? '';
      draft.type = 'task'; draft.assignee = source.name; draft.requirements = [];
      const result = await cardEditor(draft, true, { requirements: [], ...filing, projectChoice: { options: projects, value: '' }, lockAssignee: true });
      if (!result || !alive) return;
      const pid = result.projectId || '';
      const saved = { ...result.card, id: store.newId(), projectId: pid, projectName: projectNameOf(pid),
        unseen: source.name === store.me.name ? '' : true, assignedAt: todayISO(), assignedBy: store.me.name || '' };
      if (!pid) saved.requirements = [];
      cards.set(saved.id, saved);
      view.positions[saved.id] = freeSpot();
      const node = renderCard(saved);
      node.classList.add('entering');
      node.addEventListener('animationend', () => node.classList.remove('entering'), { once: true });
      syncParts(); showUnseen(); showHide();
      empty.hidden = true;
      queueSave();
      commit(store.saveCard(pid, saved), pid ? 'Task added to ' + saved.projectName : 'Task added with no project yet',
        () => { removeCard(saved.id); refreshSelection(); showUnseen(); empty.hidden = nodes.size > 0; });
    },
    // One labelled column per value, in the order the options are defined.
    group(key) {
      const g = groupings()[key];
      const all = shownCards();
      if (!g || !all.length) return;
      view.layout = { kind: 'group', key };
      const known = new Set(g.options.map(o => o.id));
      const columns = g.options.map(o => ({ label: o.label, cards: all.filter(c => g.of(c) === o.id).sort(g.sort || byY) }));
      columns.push({ label: 'Other', cards: all.filter(c => !known.has(g.of(c))).sort(g.sort || byY) });
      applyLayout(stack(columns, true), 'Grouped by ' + g.label);
    },
    // Earliest deadline first, reading left to right then down; cards with no deadline come last.
    sort() {
      const ordered = shownCards().sort(byDue);
      if (!ordered.length) return;
      view.layout = { kind: 'sort' };
      const perRow = Math.max(1, Math.ceil(Math.sqrt(ordered.length * 1.6)));
      const targets = {}, step = Math.max(COL_W, ...ordered.map(c => sizes.get(c.id).w)) + 40; let y = 0;
      for (let i = 0; i < ordered.length; i += perRow) {
        const row = ordered.slice(i, i + perRow);
        row.forEach((c, j) => { targets[c.id] = { x: j * step, y }; });
        y += Math.max(...row.map(c => sizes.get(c.id).h)) + 40;
      }
      applyLayout({ targets }, 'Sorted by deadline');
    },
    // One column per requirement, with its tasks stacked beneath. A task linked to
    // several requirements sits under the first; floaters get a final column of their own.
    tidy() {
      const all = shownCards();
      if (!all.length) return;
      const tasks = all.filter(c => c.type === 'task'), placed = new Set(), indent = {};
      const hasTaskParent = t => (t.requirements || []).some(isTask);
      // Places the tasks linked to "id", each followed by its own parts one step further in.
      const walk = (id, depth, out, top) => {
        for (const t of tasks.filter(t => !placed.has(t.id) && (t.requirements || []).includes(id) && !(top && hasTaskParent(t))).sort(byY)) {
          placed.add(t.id); indent[t.id] = depth * PART_INDENT; out.push(t);
          walk(t.id, depth + 1, out, false);
        }
      };
      const columns = requirements().sort(byX).map(r => { const col = [r]; walk(r.id, 0, col, true); return { cards: col }; });
      // Last column: floaters, each with its parts beneath; then anything still unplaced.
      const rest = [];
      for (const t of tasks.filter(t => !placed.has(t.id) && !hasTaskParent(t)).sort(byY)) { placed.add(t.id); rest.push(t); walk(t.id, 1, rest, false); }
      for (const t of tasks.filter(t => !placed.has(t.id)).sort(byY)) { placed.add(t.id); rest.push(t); }
      columns.push({ cards: rest });
      applyLayout(stack(columns, false, indent), 'Tidied under requirements');
    },
    // Steps the arrangement back one change. Cards added since keep their place; cards
    // deleted since are skipped.
    undo() {
      if (!history.length) return;
      const past = JSON.parse(history.pop());
      undoBtn.disabled = !history.length;
      view.layout = null;
      const targets = {};
      for (const id of nodes.keys()) if (past.positions[id]) targets[id] = past.positions[id];
      for (const [id, node] of nodes) {
        const w = past.widths[id] || 0;
        if ((view.widths[id] || 0) === w) continue;
        if (w) view.widths[id] = w; else delete view.widths[id];
        node.style.width = w ? w + 'px' : '';
        sizes.set(id, { w: node.offsetWidth, h: node.offsetHeight });
      }
      setLabels(past.labels);
      animate({ positions: targets, camera: fitView({ ...view.positions, ...targets }) }, 600);
      toast('Arrangement restored');
    },
    select(ids, add = false) {
      if (!add) selected.clear();
      for (const id of ids) selected.add(id);
      refreshSelection();
    },
  };

  /* ---------- gestures ---------- */
  const pointers = new Map();
  let gesture = null, lastTap = { id: null, time: 0 };
  function startPinch() {
    const [a, b] = [...pointers.values()];
    return { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: cam.k };
  }
  function endDrag(g) {
    if (g && g.kind === 'card' && g.origins) for (const id of Object.keys(g.origins)) nodes.get(id)?.classList.remove('dragging');
    areaBox.hidden = true;
    viewport.classList.remove('panning');
  }
  viewport.addEventListener('pointerdown', e => {
    if (e.target.closest('button, a') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    viewport.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stopAnim();
    if (pointers.size === 2) { endDrag(gesture); gesture = startPinch(); return; }
    const base = { sx: e.clientX, sy: e.clientY, moved: false, shift: e.shiftKey };
    const cardEl = e.target.closest('.card');
    if (cardEl && e.target.closest('.card-resize')) { gesture = { ...base, kind: 'resize', id: cardEl.dataset.id, ow: sizes.get(cardEl.dataset.id).w }; cardEl.classList.add('resizing'); }
    else if (cardEl) gesture = { ...base, kind: 'card', id: cardEl.dataset.id, origins: null };
    else if (selectMode) gesture = { ...base, kind: 'area' };
    else { gesture = { ...base, kind: 'pan', ox: cam.x, oy: cam.y }; viewport.classList.add('panning'); }
  });
  viewport.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId) || !gesture) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture;
    if (g.kind === 'pinch') {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, g.k * Math.hypot(a.x - b.x, a.y - b.y) / g.dist);
      return;
    }
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    if (g.kind === 'resize') {
      // Width is set by hand; height follows the text, so notes always wrap in full.
      if (!g.moved) remember();
      g.moved = true;
      const node = nodes.get(g.id), w = Math.round(clamp(g.ow + dx / cam.k, MIN_W, MAX_W));
      node.style.width = w + 'px';
      view.widths[g.id] = w;
      sizes.set(g.id, { w: node.offsetWidth, h: node.offsetHeight });
      positionLinks();
    } else if (g.kind === 'pan') {
      g.moved = true;
      cam.x = g.ox + dx; cam.y = g.oy + dy;
      applyCamera();
    } else if (g.kind === 'card') {
      if (!g.moved) {
        g.moved = true;
        remember();
        if (!selected.has(g.id)) commands.select([g.id], g.shift);
        view.layout = null;
        g.origins = {};
        for (const id of selected) { g.origins[id] = { ...view.positions[id] }; nodes.get(id).classList.add('dragging'); }
      }
      for (const id of Object.keys(g.origins)) {
        view.positions[id] = { x: g.origins[id].x + dx / cam.k, y: g.origins[id].y + dy / cam.k };
        placeCard(id);
      }
      positionLinks();
    } else if (g.kind === 'area') {
      g.moved = true;
      const r = viewport.getBoundingClientRect();
      const x = Math.min(g.sx, e.clientX) - r.left, y = Math.min(g.sy, e.clientY) - r.top;
      areaBox.style.transform = `translate(${x}px, ${y}px) scale(${Math.abs(dx) / 100}, ${Math.abs(dy) / 100})`;
      areaBox.hidden = false;
    }
  });
  const endPointer = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    const g = gesture;
    if (!g) return;
    if (g.kind === 'pinch') {
      const rest = [...pointers.values()][0];
      gesture = rest ? { kind: 'pan', sx: rest.x, sy: rest.y, ox: cam.x, oy: cam.y, moved: true } : null;
      return;
    }
    gesture = null;
    endDrag(g);
    const up = e.type === 'pointerup';
    if (g.kind === 'resize') { nodes.get(g.id)?.classList.remove('resizing'); if (g.moved) queueSave(); return; }
    if (g.kind === 'card') {
      if (g.moved) { lastTap = { id: null, time: 0 }; queueSave(); return; }
      if (!up) return;
      const now = performance.now();
      if (lastTap.id === g.id && now - lastTap.time < 400) { lastTap = { id: null, time: 0 }; editCard(g.id); return; }
      lastTap = { id: g.id, time: now };
      if (g.shift) { selected.has(g.id) ? selected.delete(g.id) : selected.add(g.id); refreshSelection(); }
      else commands.select([g.id]);
    } else if (g.kind === 'area') {
      if (!g.moved) { if (up) commands.select([]); return; }
      const r = viewport.getBoundingClientRect();
      const toWorld = (cx, cy) => ({ x: (cx - r.left - cam.x) / cam.k, y: (cy - r.top - cam.y) / cam.k });
      const a = toWorld(Math.min(g.sx, e.clientX), Math.min(g.sy, e.clientY));
      const b = toWorld(Math.max(g.sx, e.clientX), Math.max(g.sy, e.clientY));
      const hit = [...nodes.keys()].filter(id => {
        if (nodes.get(id).hidden) return false;
        const p = view.positions[id], s = sizes.get(id);
        return p.x < b.x && p.x + s.w > a.x && p.y < b.y && p.y + s.h > a.y;
      });
      commands.select(hit, g.shift);
    } else if (g.moved) queueSave();
    else if (up) commands.select([]);
  };
  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);
  viewport.addEventListener('wheel', e => {
    e.preventDefault();
    stopAnim();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, cam.k * Math.exp(-e.deltaY * 0.01));
    else { cam.x -= e.deltaX; cam.y -= e.deltaY; applyCamera(); queueSave(); }
  }, { passive: false });
  const onKey = e => {
    if (document.querySelector('.backdrop')) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); commands.undo(); return; }
    if (e.key !== 'Escape') return;
    if (legendOpen()) { closeLegend(); return; }
    if (selected.size) commands.select([]); else if (selectMode) setSelectMode(false);
  };
  document.addEventListener('keydown', onKey);

  /* ---------- load ---------- */
  (async () => {
    const clear = loaderAfter(viewport, () => el('div', { class: 'canvas-empty', text: 'Loading canvas…' }));
    // Draw the last known state at once if there is one, then refresh from the server.
    const cached = store.peek(viewKey);
    if (cached) { clear(); show(cached); }
    const startEpoch = epoch;
    const data = cached ? await load().catch(() => null) : await run(load());
    clear();
    if (!alive) return;
    if (data) { lastSync = Date.now(); showSync(); }
    if (cached) { if (data && !pending && startEpoch === epoch && !gesture) { title.textContent = data.project.name; projects = data.projects || []; applyCards(data.cards); tryFocus(); } focusOnOpen = null; return; }
    if (!data) { nav.go('projects'); return; }
    show(data);
    focusOnOpen = null;
  })();
  // Selects and centres the card this canvas was opened for, once that card is on it. The first
  // draw may come from an older copy that does not have the card yet, so this is tried again
  // when the fresh data arrives.
  function tryFocus() {
    if (!focusOnOpen || byAssignee || focusOnOpen.projectId !== source.id || !cards.has(focusOnOpen.cardId)) return;
    commands.select([focusOnOpen.cardId]);
    flyTo(fitView(view.positions, [focusOnOpen.cardId]));
    focusOnOpen = null;
  }
  function show(data) {
    title.textContent = data.project.name;
    privateChip.hidden = !data.project.private;
    templateChip.hidden = !data.project.template;
    defaultLayout = data.project.layout || {};
    if (!byAssignee) loadTimeline();
    view = data.view;
    view.widths = view.widths || {};
    projects = data.projects || [];
    const fresh = !Object.keys(view.positions).length;
    for (const id of Object.keys(view.positions)) if (!data.cards.some(c => c.id === id)) delete view.positions[id];
    applyCards(data.cards);
    setLabels(view.labels || []);
    // First visit to a person's canvas: start grouped by status.
    if (byAssignee && fresh && data.cards.length) { const l = stack(STATUSES.map(o => ({ label: o.label, cards: data.cards.filter(c => c.status === o.id).sort(byDue) })), true); Object.assign(view.positions, l.targets); for (const id of nodes.keys()) placeCard(id); setLabels(l.labels); view.camera = null; }
    Object.assign(cam, view.camera || fitView());
    applyCamera();
    tryFocus();
    // Card heights shift once web fonts arrive; re-measure so links stay centred.
    document.fonts?.ready.then(() => {
      if (!alive) return;
      for (const [id, node] of nodes) sizes.set(id, { w: node.offsetWidth, h: node.offsetHeight });
      positionLinks();
    });
  }

  // The shared backend has no live push, so pick up teammates' changes periodically.
  // Automatic refreshes wait while the tab is hidden, a drag or animation is under way, a save is
  // in flight or a dialog is open. The Refresh button skips all but the last two.
  let refreshing = false;
  async function refresh(manual) {
    if (refreshing || pending || document.querySelector('.backdrop')) return;
    if (!manual && (document.hidden || gesture || anim)) return;
    refreshing = true;
    const startEpoch = epoch;
    try {
      const data = await (manual ? run(load()) : load());
      if (!alive) return;
      if (!data) { syncFailed = true; return; }
      if (!gesture && !pending && startEpoch === epoch && !document.querySelector('.backdrop')) {
        title.textContent = data.project.name; projects = data.projects || projects;
        defaultLayout = data.project.layout || defaultLayout;
        applyCards(data.cards);
      }
      lastSync = Date.now(); syncFailed = false;
    } catch { syncFailed = true; }
    finally { refreshing = false; showSync(); }
  }
  const poll = store.remote ? setInterval(() => refresh(false), REFRESH_MS) : 0;
  const ticker = store.remote ? setInterval(showSync, 5000) : 0;
  // Deadline labels depend on today's date, so redraw the cards when the day changes.
  let drawnOn = todayISO();
  const dayWatch = setInterval(() => {
    if (todayISO() === drawnOn || gesture) return;
    drawnOn = todayISO();
    for (const card of cards.values()) renderCard(card);
    positionLinks();
  }, 60000);
  // Coming back to the tab is when stale data is most likely, so refresh at once.
  const onVisible = () => { if (!document.hidden && store.remote) refresh(false); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onVisible);

  return () => {
    alive = false; stopAnim(); clearInterval(poll); clearInterval(ticker); clearInterval(dayWatch);
    document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible);
    document.removeEventListener('keydown', onKey);
    clearTimeout(saveTimer);
    if (cards.size || view.camera) { view.camera = { ...cam }; store.saveView(viewKey, view).catch(() => {}); }
  };
}
