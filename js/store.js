// Data layer. Every screen talks to this async API only. Two backends sit behind it:
//  - remote: the team's Google Sheet, reached through Apps Script (appsscript/Code.gs)
//  - local:  this browser's storage, used for previews and development
// Shared data (projects, cards) and per-user data (views) are kept apart on purpose.
import { summarise } from './schema.js';

const remote = typeof google !== 'undefined' && !!(google.script && google.script.run);

/* ---------- remote: Apps Script ---------- */
const call = (fn, ...args) => new Promise((resolve, reject) =>
  google.script.run
    .withSuccessHandler(resolve)
    .withFailureHandler(e => reject(new Error(String((e && e.message) || e).replace(/^Error:\s*/, ''))))[fn](...args));
let bootCache = null;
const remoteStore = {
  remote: true, viewSaveDelay: 1500, me: { email: '', admin: false, canCreate: false },
  async init() { bootCache = await call('boot'); this.me = bootCache.me; },
  async listProjects() {
    const data = bootCache || await call('boot');
    bootCache = null;
    return data.projects;
  },
  async createProject(name) { return call('createProject', name); },
  async deleteProject(id) { return call('deleteProject', id); },
  async loadProject(pid) { return call('loadProject', pid); },
  async loadAssignee(name) { return call('loadAssignee', name); },
  async saveCard(pid, card) { const { projectName, ...rest } = card; return call('saveCard', pid, rest); },
  async deleteCard(pid, id) { return call('deleteCard', pid, id); },
  async saveView(pid, view) { return call('saveView', pid, view); },
};

/* ---------- local: browser storage ---------- */
const KEY = 'projecttree.v4';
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
      c('r1', 'requirement', 'Colour range confirmed', 'doing', 'Cindy', '2026-12-18', 'high'),
      c('r2', 'requirement', 'Buckle drawing approved', 'todo', 'Reynard', '2027-01-08', 'medium'),
      c('t1', 'task', 'Request leather swatches from tannery', 'done', 'Alexis', '2026-11-20', 'medium', ['r1']),
      c('t2', 'task', 'Shortlist six colourways', 'doing', 'Cindy', '2026-12-03', 'high', ['r1']),
      c('t3', 'task', 'Model buckle v2 with revised tang', 'todo', 'Reynard', '2026-12-22', 'medium', ['r2']),
      c('t4', 'task', 'Stitch sample in 20 mm lug width', 'flagged', 'Jie Lin', '2026-11-27', 'high', ['r1', 'r2']),
      c('t5', 'task', 'Photograph samples for management review', 'todo', 'Cindy', '', ''),
    ] },
    views: { [pid]: { camera: null, positions: {
      r1: { x: 0, y: 0 }, r2: { x: 620, y: 0 },
      t1: { x: -20, y: 190 }, t2: { x: 240, y: 190 }, t3: { x: 620, y: 190 }, t4: { x: 330, y: 380 }, t5: { x: 940, y: 300 },
    } } },
  };
}
const localStore = {
  remote: false, viewSaveDelay: 400, me: { email: '', admin: true, canCreate: true },
  async init() { db = load(); if (!db) { db = seed(); persist(); } },
  async listProjects() { return db.projects.map(p => ({ ...p, summary: summarise(db.cards[p.id] || []) })); },
  async createProject(name) {
    const p = { id: uid(), name, createdAt: Date.now() };
    db.projects.push(p); db.cards[p.id] = []; persist();
    return p;
  },
  async deleteProject(id) {
    db.projects = db.projects.filter(p => p.id !== id);
    delete db.cards[id]; delete db.views[id]; persist();
    return true;
  },
  async loadProject(pid) {
    const project = db.projects.find(p => p.id === pid);
    if (!project) throw new Error('That project no longer exists.');
    const cards = (db.cards[pid] || []).map(c => ({ ...c, projectId: pid }));
    return JSON.parse(JSON.stringify({ project, cards, view: db.views[pid] || { camera: null, positions: {} } }));
  },
  // One person's tasks from every project.
  async loadAssignee(name) {
    const cards = [];
    for (const p of db.projects) for (const c of db.cards[p.id] || []) if (c.type === 'task' && c.assignee === name) cards.push({ ...c, projectId: p.id, projectName: p.name });
    const projects = db.projects.map(p => ({ id: p.id, name: p.name }));
    return JSON.parse(JSON.stringify({ project: { id: '@' + name, name }, cards, projects, view: db.views['@' + name] || { camera: null, positions: {} } }));
  },
  async saveCard(pid, { projectName, ...card }) {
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
    return true;
  },
  async saveView(pid, view) { db.views[pid] = JSON.parse(JSON.stringify(view)); persist(); return true; },
};

export const store = remote ? remoteStore : localStore;
