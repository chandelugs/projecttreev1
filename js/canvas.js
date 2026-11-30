import { store } from './store.js';
import { FIELDS, CARD_TYPES, STATUSES, PRIORITIES, labelOf, formatDate } from './schema.js';
import { el, toast, cardEditor, reducedMotion, loaderAfter } from './ui.js';

const MIN_K = 0.15, MAX_K = 2.5;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function mountCanvas(root, projectId) {
  let alive = true;
  const cards = new Map();   // id -> card data (shared)
  const nodes = new Map();   // id -> element
  let view = { camera: null, positions: {} }; // per-user
  const cam = { x: 0, y: 0, k: 1 };
  let anim = 0, saveTimer = 0;

  const title = el('h1', { class: 'topbar-title', text: '' });
  const readout = el('span', { class: 'zoom-readout', 'aria-live': 'off' });
  const world = el('div', { class: 'world' });
  const empty = el('div', { class: 'canvas-empty', hidden: true, text: 'This canvas is empty. Add a requirement or a task to begin.' });
  const viewport = el('div', { class: 'viewport' }, world, empty,
    el('div', { class: 'canvas-hint', text: 'Drag to pan · Ctrl-scroll or pinch to zoom · double-click a card to edit' }));
  const btn = (text, onclick, cls = '', label) => el('button', { class: 'btn ' + cls, type: 'button', text, onclick, 'aria-label': label || text });
  const screen = el('div', { class: 'screen' },
    el('div', { class: 'topbar' },
      btn('← Projects', () => { location.hash = 'projects'; }, 'btn-quiet', 'Back to projects'),
      title,
      el('div', { class: 'topbar-group' },
        btn('Add requirement', () => addCard('requirement'), 'btn-primary'),
        btn('Add task', () => addCard('task'))),
      el('div', { class: 'topbar-group' },
        btn('−', () => zoomBy(1 / 1.25), 'btn-icon', 'Zoom out'), readout,
        btn('+', () => zoomBy(1.25), 'btn-icon', 'Zoom in'),
        btn('Fit', () => flyTo(fitView()), '', 'Zoom to fit all cards'))),
    viewport);
  root.replaceChildren(screen);

  /* ---------- camera ---------- */
  function applyCamera() {
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})`;
    readout.textContent = Math.round(cam.k * 100) + '%';
  }
  function stopAnim() { cancelAnimationFrame(anim); anim = 0; }
  function flyTo(target) {
    stopAnim();
    if (reducedMotion()) { Object.assign(cam, target); applyCamera(); queueSave(); return; }
    const from = { ...cam }, start = performance.now();
    const step = now => {
      const t = Math.min(1, (now - start) / 700), e = easeInOut(t);
      cam.x = from.x + (target.x - from.x) * e;
      cam.y = from.y + (target.y - from.y) * e;
      cam.k = from.k + (target.k - from.k) * e;
      applyCamera();
      if (t < 1 && alive) anim = requestAnimationFrame(step); else { anim = 0; queueSave(); }
    };
    anim = requestAnimationFrame(step);
  }
  function fitView() {
    const r = viewport.getBoundingClientRect();
    if (!nodes.size) return { x: r.width / 2, y: r.height / 2, k: 1 };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [id, node] of nodes) {
      const p = view.positions[id];
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x + node.offsetWidth); y1 = Math.max(y1, p.y + node.offsetHeight);
    }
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
    saveTimer = setTimeout(() => { view.camera = { ...cam }; store.saveView(projectId, view); }, 400);
  }

  /* ---------- cards ---------- */
  function renderCard(card) {
    let node = nodes.get(card.id);
    if (!node) {
      node = el('div', { class: 'card', 'data-id': card.id });
      nodes.set(card.id, node);
      world.append(node);
    }
    node.dataset.type = card.type;
    node.dataset.status = card.status;
    const meta = el('div', { class: 'card-meta' }, el('span', { class: 'pill', text: labelOf(STATUSES, card.status) }));
    if (card.assignee) meta.append(el('b', { text: card.assignee }));
    if (card.due) meta.append(el('span', { text: 'Due ' + formatDate(card.due) }));
    if (card.priority) meta.append(el('span', { text: labelOf(PRIORITIES, card.priority) + ' priority' }));
    node.replaceChildren(el('div', { class: 'card-body' },
      el('div', { class: 'card-top' },
        el('span', { class: 'card-type', text: labelOf(CARD_TYPES, card.type) }),
        el('button', { class: 'card-edit', type: 'button', text: 'Edit', 'aria-label': 'Edit ' + card.title, onclick: () => editCard(card.id) })),
      el('div', { class: 'card-title', text: card.title }), meta));
    placeCard(card.id);
    return node;
  }
  function placeCard(id) {
    const p = view.positions[id];
    nodes.get(id).style.transform = `translate(${p.x}px, ${p.y}px)`;
  }
  function freeSpot() {
    const r = viewport.getBoundingClientRect();
    const n = nodes.size % 8;
    return { x: (r.width / 2 - cam.x) / cam.k - 120 + n * 24, y: (r.height / 2 - cam.y) / cam.k - 60 + n * 24 };
  }
  async function addCard(type) {
    const draft = {};
    for (const f of FIELDS) draft[f.id] = f.default ?? '';
    draft.type = type;
    const result = await cardEditor(draft, true);
    if (!result || !alive) return;
    const saved = await store.saveCard(projectId, result.card);
    cards.set(saved.id, saved);
    view.positions[saved.id] = freeSpot();
    const node = renderCard(saved);
    node.classList.add('entering');
    node.addEventListener('animationend', () => node.classList.remove('entering'), { once: true });
    empty.hidden = true;
    queueSave();
    toast(labelOf(CARD_TYPES, saved.type) + ' added');
  }
  async function editCard(id) {
    const card = cards.get(id);
    if (!card) return;
    const result = await cardEditor(card, false);
    if (!result || !alive) return;
    if (result.action === 'delete') {
      await store.deleteCard(projectId, id);
      cards.delete(id); nodes.get(id).remove(); nodes.delete(id); delete view.positions[id];
      empty.hidden = nodes.size > 0;
      toast('Card deleted');
      return;
    }
    const saved = await store.saveCard(projectId, result.card);
    cards.set(id, saved);
    renderCard(saved);
    toast('Card saved');
  }

  /* ---------- gestures ---------- */
  const pointers = new Map();
  let gesture = null, lastTap = { id: null, time: 0 };
  const startPan = e => ({ kind: 'pan', sx: e.clientX, sy: e.clientY, ox: cam.x, oy: cam.y });
  function startPinch() {
    const [a, b] = [...pointers.values()];
    return { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: cam.k };
  }
  viewport.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    viewport.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stopAnim();
    if (gesture && gesture.kind === 'card') nodes.get(gesture.id)?.classList.remove('dragging');
    if (pointers.size === 2) { gesture = startPinch(); return; }
    const cardEl = e.target.closest('.card');
    if (cardEl) {
      const id = cardEl.dataset.id, p = view.positions[id];
      gesture = { kind: 'card', id, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y, moved: false };
    } else {
      gesture = startPan(e);
      viewport.classList.add('panning');
    }
  });
  viewport.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId) || !gesture) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.kind === 'pinch' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, gesture.k * Math.hypot(a.x - b.x, a.y - b.y) / gesture.dist);
    } else if (gesture.kind === 'pan') {
      cam.x = gesture.ox + e.clientX - gesture.sx; cam.y = gesture.oy + e.clientY - gesture.sy;
      applyCamera();
    } else if (gesture.kind === 'card') {
      const dx = e.clientX - gesture.sx, dy = e.clientY - gesture.sy;
      if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
      if (!gesture.moved) { gesture.moved = true; nodes.get(gesture.id).classList.add('dragging'); }
      view.positions[gesture.id] = { x: gesture.ox + dx / cam.k, y: gesture.oy + dy / cam.k };
      placeCard(gesture.id);
    }
  });
  const endPointer = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    const g = gesture;
    if (!g) return;
    if (g.kind === 'pinch') {
      const rest = [...pointers.values()][0];
      gesture = rest ? { kind: 'pan', sx: rest.x, sy: rest.y, ox: cam.x, oy: cam.y } : null;
      return;
    }
    gesture = null;
    viewport.classList.remove('panning');
    if (g.kind === 'card') {
      nodes.get(g.id)?.classList.remove('dragging');
      if (g.moved) { lastTap = { id: null, time: 0 }; queueSave(); return; }
      const now = performance.now();
      if (e.type === 'pointerup' && lastTap.id === g.id && now - lastTap.time < 400) { lastTap = { id: null, time: 0 }; editCard(g.id); }
      else lastTap = { id: g.id, time: now };
    } else queueSave();
  };
  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);
  viewport.addEventListener('wheel', e => {
    e.preventDefault();
    stopAnim();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, cam.k * Math.exp(-e.deltaY * 0.01));
    else { cam.x -= e.deltaX; cam.y -= e.deltaY; applyCamera(); queueSave(); }
  }, { passive: false });

  /* ---------- load ---------- */
  (async () => {
    const clear = loaderAfter(viewport, () => el('div', { class: 'canvas-empty', text: 'Loading canvas…' }));
    const [project, list, savedView] = await Promise.all([store.getProject(projectId), store.listCards(projectId), store.getView(projectId)]);
    clear();
    if (!alive) return;
    if (!project) { location.hash = 'projects'; return; }
    title.textContent = project.name;
    view = savedView;
    list.forEach((card, i) => {
      cards.set(card.id, card);
      if (!view.positions[card.id]) view.positions[card.id] = { x: (i % 4) * 290, y: Math.floor(i / 4) * 180 };
      renderCard(card);
    });
    empty.hidden = list.length > 0;
    Object.assign(cam, view.camera || fitView());
    applyCamera();
  })();

  return () => {
    alive = false; stopAnim();
    clearTimeout(saveTimer);
    if (cards.size || view.camera) { view.camera = { ...cam }; store.saveView(projectId, view); }
  };
}
