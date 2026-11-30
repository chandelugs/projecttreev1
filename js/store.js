// Data layer. Every screen talks to this async API only, so the browser-local
// storage below can be swapped for a shared team backend without touching the UI.
// Shared data (projects, cards) and per-user data (views) are kept apart on purpose.
const KEY = 'projecttree.v2';
let db = null;
const uid = () => Math.random().toString(36).slice(2, 10);

function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch {}
  return null;
}
function persist() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} }

function seed() {
  const pid = 'example';
  const c = (id, type, title, status, assignee, due, priority, requirements = []) => ({ id, type, title, status, assignee, due, priority, requirements });
  return {
    projects: [{ id: pid, name: 'Example: new strap collection', createdAt: Date.now() }],
    cards: { [pid]: [
      c('r1', 'requirement', 'Colour range confirmed', 'doing', 'CMF designer', '2026-12-18', 'high'),
      c('r2', 'requirement', 'Buckle drawing approved', 'todo', '3D designer', '2027-01-08', 'medium'),
      c('t1', 'task', 'Request leather swatches from tannery', 'done', 'Sourcing', '2026-12-04', 'medium', ['r1']),
      c('t2', 'task', 'Shortlist six colourways', 'doing', 'CMF designer', '2026-12-11', 'high', ['r1']),
      c('t3', 'task', 'Model buckle v2 with revised tang', 'todo', '3D designer', '2026-12-22', 'medium', ['r2']),
      c('t4', 'task', 'Stitch sample in 20 mm lug width', 'flagged', 'Leather designer', '2026-12-15', 'high', ['r1', 'r2']),
    ] },
    views: { [pid]: { camera: null, positions: {
      r1: { x: 0, y: 0 }, r2: { x: 620, y: 0 },
      t1: { x: -20, y: 190 }, t2: { x: 240, y: 190 }, t3: { x: 620, y: 190 }, t4: { x: 330, y: 380 },
    } } },
  };
}

export const store = {
  async init() { db = load(); if (!db) { db = seed(); persist(); } },
  async listProjects() {
    return db.projects.map(p => {
      const cards = db.cards[p.id] || [];
      const counts = {};
      for (const card of cards) counts[card.type] = (counts[card.type] || 0) + 1;
      return { ...p, counts };
    });
  },
  async getProject(id) { return db.projects.find(p => p.id === id) || null; },
  async createProject(name) {
    const p = { id: uid(), name, createdAt: Date.now() };
    db.projects.push(p); db.cards[p.id] = []; persist();
    return p;
  },
  async deleteProject(id) {
    db.projects = db.projects.filter(p => p.id !== id);
    delete db.cards[id]; delete db.views[id]; persist();
  },
  async listCards(pid) { return (db.cards[pid] || []).map(c => ({ ...c })); },
  async saveCard(pid, card) {
    const list = db.cards[pid] || (db.cards[pid] = []);
    if (!card.id) { card = { ...card, id: uid() }; list.push(card); }
    else { const i = list.findIndex(c => c.id === card.id); if (i >= 0) list[i] = { ...card }; else list.push({ ...card }); }
    persist();
    return { ...card };
  },
  async deleteCard(pid, id) {
    db.cards[pid] = (db.cards[pid] || []).filter(c => c.id !== id);
    for (const c of db.cards[pid]) if (c.requirements) c.requirements = c.requirements.filter(r => r !== id);
    const v = db.views[pid]; if (v) delete v.positions[id];
    persist();
  },
  async getView(pid) {
    const v = db.views[pid] || { camera: null, positions: {} };
    return JSON.parse(JSON.stringify(v));
  },
  async saveView(pid, view) { db.views[pid] = JSON.parse(JSON.stringify(view)); persist(); },
};
