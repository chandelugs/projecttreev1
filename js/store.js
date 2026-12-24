// Data layer. Every screen talks to this async API only. Two backends sit behind it:
//  - remote: the team's Google Sheet, reached through Apps Script (appsscript/Code.gs)
//  - local:  this browser's storage, used for previews and development
// Shared data (projects, cards) and per-user data (views) are kept apart on purpose.
import { summarise, todayISO, flag } from './schema.js';

const remote = typeof google !== 'undefined' && !!(google.script && google.script.run);

/* ---------- remote: Apps Script ---------- */
const newId = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
// Refreshing or closing the page cuts off any request in flight; that is not an error worth showing.
let leaving = false;
if (remote) for (const type of ['pagehide', 'beforeunload']) window.addEventListener(type, () => { leaving = true; });
// Calls that are safe to repeat.
const RETRY = ['boot', 'loadProject', 'loadAssignee', 'completedTasks', 'saveView', 'getCard', 'personHistory', 'weekChanges'];
const callOnce = (fn, args) => new Promise((resolve, reject) =>
  google.script.run
    .withSuccessHandler(resolve)
    .withFailureHandler(e => { if (!leaving) reject(new Error(String((e && e.message) || e).replace(/^Error:\s*/, ''))); })[fn](...args));
// A dropped connection ("NetworkError ... HTTP 0") is retried once before it is reported.
const call = (fn, ...args) => callOnce(fn, args).catch(e => {
  if (!RETRY.includes(fn) || !/NetworkError|HTTP 0/i.test(e.message)) throw e;
  return new Promise(r => setTimeout(r, 800)).then(() => callOnce(fn, args));
});
let bootCache = null;
// Last answers from the server, so screens can draw at once and refresh behind.
const cache = { projects: null, loads: {} };
const touchCards = (pid, fn) => {
  for (const key of Object.keys(cache.loads)) if (key[0] === '@') delete cache.loads[key];
  if (cache.loads[pid]) cache.loads[pid].cards = fn(cache.loads[pid].cards);
};
const remoteStore = {
  remote: true, viewSaveDelay: 1500, me: { email: '', admin: false, canCreate: false },
  // api 2 and up: the server accepts a save holding only the changed fields, and offers getCard.
  // api 3 and up: accounts are linked to names, tasks carry a "not yet seen" mark, weekly changes.
  api: 1,
  // unseen: assignee name -> number of tasks given to them that they have not yet seen.
  unseen: {},
  async init() { bootCache = await call('boot'); this.me = bootCache.me; this.api = bootCache.api || 1; this.unseen = bootCache.unseen || {}; },
  async listProjects() {
    const data = bootCache || await call('boot');
    bootCache = null;
    cache.projects = data.projects;
    this.unseen = data.unseen || {};
    return data.projects;
  },
  peekProjects() { return cache.projects; },
  peek(key) { return cache.loads[key] ? JSON.parse(JSON.stringify(cache.loads[key])) : null; },
  newId,
  // api 10 and up: templates. templateId starts the project with a copy of that template's cards;
  // asTemplate makes the new project a template itself.
  async createProject(name, isPrivate, templateId, asTemplate) { return call('createProject', name, !!isPrivate, templateId || '', !!asTemplate); },
  async applyTemplate(pid, templateId) { delete cache.loads[pid]; return call('applyTemplate', pid, templateId); },
  async saveAsTemplate(pid, name) { return call('saveAsTemplate', pid, name); },
  async updateProject(id, patch) {
    const done = await call('updateProject', id, patch);
    // Keep the last known copies in step, so other screens show the change at once.
    if (cache.projects) cache.projects = cache.projects.map(p => (p.id === id ? { ...p, ...patch } : p));
    if (cache.loads[id] && patch.name) cache.loads[id].project.name = patch.name;
    return done;
  },
  async deleteProject(id) { delete cache.loads[id]; return call('deleteProject', id); },
  async loadProject(pid) { return (cache.loads[pid] = await call('loadProject', pid)); },
  async loadAssignee(name) { return (cache.loads['@' + name] = await call('loadAssignee', name)); },
  async saveCard(pid, card) {
    const { projectName, partOf, parts, unfiled, ...rest } = card;
    // A task being filed into a project: drop that project's cached copy so it is fetched fresh.
    if (rest.moveTo !== undefined) { delete cache.loads[rest.moveTo]; delete cache.loads[pid]; }
    touchCards(pid, cards => (cards.some(c => c.id === rest.id) ? cards.map(c => (c.id === rest.id ? { ...c, ...rest } : c)) : cards.concat({ ...rest })));
    return call('saveCard', pid, rest);
  },
  async markSeen(items) {
    if (this.api < 3 || !items.length) return 0;
    for (const it of items) for (const key of Object.keys(cache.loads)) {
      const c = cache.loads[key].cards.find(x => x.id === it.id);
      if (c) c.unseen = '';
    }
    return call('markSeen', items);
  },
  // api 5 and up: per-person history read from the Log.
  async history(name, mode, page) { return call('personHistory', name, mode, page); },
  // api 4 and up: a mark can be put back by the assignee or an admin.
  async markUnseen(items) {
    for (const it of items) for (const key of Object.keys(cache.loads)) {
      const c = cache.loads[key].cards.find(x => x.id === it.id);
      if (c) c.unseen = true;
    }
    return call('markUnseen', items);
  },
  async weekChanges(monday) { return this.api >= 3 ? call('weekChanges', monday) : []; },
  // The newest saved copy of one card; null if it no longer exists.
  async getCard(pid, id) { return this.api >= 2 ? call('getCard', pid, id) : undefined; },
  async deleteCard(pid, id) { touchCards(pid, cards => cards.filter(c => c.id !== id)); return call('deleteCard', pid, id); },
  async completedTasks() { return call('completedTasks'); },
  async saveView(key, view) { if (cache.loads[key]) cache.loads[key].view = JSON.parse(JSON.stringify(view)); return call('saveView', key, view); },
};

/* ---------- local: browser storage ---------- */
const KEY = 'projecttree.v8';
let db = null;
const uid = newId;
function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch {}
  return null;
}
function persist() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} }
function seed() {
  const pid = 'example';
  const c = (id, type, title, status, assignee, due, priority, requirements = []) => ({ id, type, title, status, assignee, due, priority, requirements, unseen: id === 't2' || id === 't5' ? true : '', assignedAt: type === 'task' && assignee ? '2026-12-01' : '', assignedBy: type === 'task' && assignee ? 'Chan Leong' : '', notes: id === 't4' ? 'Thread tension uneven on first sample. Waiting on a second hide before restitching.' : '', completedAt: status === 'done' ? '2026-11-19' : '' });
  return {
    projects: [{ id: pid, name: 'Example: new strap collection', description: 'Sample data to show how a canvas reads. Archive or delete it when you no longer need it.', createdAt: Date.now() }],
    cards: { [pid]: [
      { id: 'd1', type: 'requirement', kind: 'documentation', title: 'Documentation', status: 'doing', assignee: 'Chan Leong', due: '', priority: '', requirements: [], notes: '', links: 'Drive folder | https://drive.google.com/\nSlack thread | https://slack.com/', completedAt: '' },
      c('r1', 'requirement', 'Colour range confirmed', 'doing', 'Cindy', '2026-12-18', 'high'),
      c('r2', 'requirement', 'Buckle drawing approved', 'todo', 'Reynard', '2027-01-08', 'medium'),
      c('t1', 'task', 'Request leather swatches from tannery', 'done', 'Alexis', '2026-11-20', 'medium', ['r1']),
      c('t2', 'task', 'Shortlist six colourways', 'doing', 'Cindy', '2026-12-03', 'high', ['r1']),
      c('t3', 'task', 'Model buckle v2 with revised tang', 'todo', 'Reynard', '2026-12-22', 'medium', ['r2']),
      c('t4', 'task', 'Stitch sample in 20 mm lug width', 'flagged', 'Jie Lin', '2026-11-27', 'high', ['r1', 'r2']),
      c('t5', 'task', 'Photograph samples for management review', 'todo', 'Cindy', '', ''),
    ] },
    views: { [pid]: { camera: null, positions: {
      d1: { x: 940, y: 0 }, r1: { x: 0, y: 0 }, r2: { x: 620, y: 0 },
      t1: { x: -20, y: 190 }, t2: { x: 240, y: 190 }, t3: { x: 620, y: 190 }, t4: { x: 330, y: 380 }, t5: { x: 940, y: 300 },
    } } },
  };
}
// Local copy of the server's template rule: titles, types, notes, links and how cards link to each
// other are copied; status, assignee and dates are not. The applier's arrangement of the template
// becomes the project's default layout, placed to the right of anything already there.
function copyCardsLocal(source, target) {
  const from = db.cards[source.id] || [], list = db.cards[target.id] || (db.cards[target.id] = []);
  const doc = list.find(c => c.kind === 'documentation'), map = {};
  for (const c of from) map[c.id] = c.kind === 'documentation' ? (doc ? doc.id : '') : uid();
  let added = 0;
  for (const c of from) {
    if (c.kind === 'documentation') continue;
    list.push({ id: map[c.id], type: c.type, title: c.title, status: 'todo', assignee: '', due: '', notes: c.notes || '', links: c.links || '',
      requirements: (c.requirements || []).map(x => map[x]).filter(Boolean), fromTemplate: source.id, completedAt: '',
      phase: flag(c.phase), phaseNo: c.phaseNo || '', phaseStart: '', phaseEnd: '' });
    added++;
  }
  const mine = (db.views[source.id] || {}).positions || {}, there = (db.views[target.id] || {}).positions || {};
  const layout = target.layout || (target.layout = {});
  let minX = Infinity, maxX = -Infinity;
  for (const id of Object.keys(mine)) if (map[id]) minX = Math.min(minX, mine[id].x);
  for (const p of [...Object.values(there), ...Object.values(layout)]) maxX = Math.max(maxX, p.x);
  const dx = maxX === -Infinity || minX === Infinity ? 0 : maxX + 420 - minX;
  for (const c of from) {
    if (!mine[c.id] || !map[c.id]) continue;
    if (c.kind === 'documentation' && (dx || layout[map[c.id]])) continue;
    layout[map[c.id]] = { x: Math.round(mine[c.id].x + dx), y: Math.round(mine[c.id].y) };
  }
  return added;
}
const localStore = {
  remote: false, viewSaveDelay: 400, me: { email: '', name: 'Chan Leong', admin: true, canCreate: true }, api: 12, unseen: {},
  async weekChanges() { return []; },
  async history() { return { rows: [], from: todayISO(), to: todayISO(), page: 0, canOlder: false, hasOlder: false }; },
  async markUnseen(items) {
    for (const it of items) { const c = (db.cards[it.pid] || []).find(x => x.id === it.id); if (c && c.type === 'task' && c.assignee) c.unseen = true; }
    persist();
    return items.length;
  },
  async markSeen(items) {
    let n = 0;
    for (const it of items) { const c = (db.cards[it.pid] || []).find(x => x.id === it.id); if (c && c.assignee === this.me.name && c.unseen) { c.unseen = ''; n++; } }
    persist();
    return n;
  },
  async getCard() { return undefined; },
  async init() { db = load(); if (!db) { db = seed(); persist(); } },
  async listProjects() {
    this.unseen = {};
    for (const p of db.projects) if (!p.archived && !p.template) for (const c of db.cards[p.id] || []) if (c.type === 'task' && c.assignee && c.unseen) this.unseen[c.assignee] = (this.unseen[c.assignee] || 0) + 1;
    for (const c of db.cards[''] || []) if (c.assignee && c.unseen) this.unseen[c.assignee] = (this.unseen[c.assignee] || 0) + 1;
    return db.projects.map(p => ({ ...p, archived: !!p.archived, summary: summarise(db.cards[p.id] || []) }));
  },
  peekProjects() { return null; },
  peek() { return null; },
  newId,
  async updateProject(id, patch) {
    const p = db.projects.find(x => x.id === id);
    if (!p) throw new Error('That project no longer exists.');
    Object.assign(p, patch); persist();
    return { ...p };
  },
  async createProject(name, isPrivate, templateId, asTemplate) {
    const p = { id: uid(), name, private: !!isPrivate, template: !!asTemplate, createdAt: Date.now() };
    db.projects.push(p);
    db.cards[p.id] = [{ id: uid(), type: 'requirement', kind: 'documentation', title: 'Documentation', status: 'todo', assignee: '', due: '', priority: '', requirements: [], notes: '', links: '', completedAt: '' }];
    if (templateId) { const source = db.projects.find(x => x.id === templateId && x.template); if (source) copyCardsLocal(source, p); }
    persist();
    return p;
  },
  async applyTemplate(pid, templateId) {
    const target = db.projects.find(x => x.id === pid), source = db.projects.find(x => x.id === templateId && x.template);
    if (!target || !source) throw new Error('That template no longer exists.');
    const added = copyCardsLocal(source, target);
    persist();
    return { added, template: source.name };
  },
  async saveAsTemplate(pid, name) {
    const source = db.projects.find(x => x.id === pid);
    if (!source) throw new Error('That project no longer exists.');
    const p = await this.createProject(name, false, '', true);
    const added = copyCardsLocal(source, p);
    persist();
    return { id: p.id, name: p.name, added };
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
    for (const p of db.projects.filter(x => !x.archived && !x.template)) {
      const all = db.cards[p.id] || [], task = id => all.find(x => x.id === id && x.type === 'task');
      for (const c of all) {
        if (c.type !== 'task' || c.assignee !== name) continue;
        const mine = all.filter(x => x.type === 'task' && (x.requirements || []).includes(c.id));
        cards.push({ ...c, projectId: p.id, projectName: p.name, partOf: (c.requirements || []).filter(task).map(id => task(id).title),
          parts: mine.length ? { open: mine.filter(x => x.status !== 'done').length, total: mine.length } : null });
      }
    }
    // Tasks with no project yet live under the empty key.
    for (const c of db.cards[''] || []) if (c.assignee === name) cards.push({ ...c, projectId: '', projectName: '', partOf: [], parts: null });
    const projects = db.projects.filter(p => !p.archived && !p.template).map(p => ({ id: p.id, name: p.name }));
    return JSON.parse(JSON.stringify({ project: { id: '@' + name, name }, cards, projects, view: db.views['@' + name] || { camera: null, positions: {} } }));
  },
  async saveCard(pid, { projectName, partOf, parts, unfiled, moveTo, ...card }) {
    pid = pid || '';
    // Filing a task that had no project: move it into the chosen project's list.
    // Moving a task: into a project, to another project, or out to "no project" (the empty key).
    if (moveTo !== undefined && moveTo !== pid && (db.cards[pid] || []).some(c => c.id === card.id)) {
      const from = db.cards[pid], i = from.findIndex(c => c.id === card.id);
      const moved = { ...from[i], ...card, requirements: moveTo ? card.requirements || [] : [] };
      from.splice(i, 1);
      for (const c of from) if (c.requirements) c.requirements = c.requirements.filter(r => r !== moved.id);
      (db.cards[moveTo] || (db.cards[moveTo] = [])).push(moved);
      persist();
      return { ...moved, projectId: moveTo };
    }
    if (!pid && !(db.cards[''] || []).some(c => c.id === card.id)) card.issuer = this.me.name;
    const list = db.cards[pid] || (db.cards[pid] = []);
    if (!card.id) card = { ...card, id: uid() };
    const i = list.findIndex(c => c.id === card.id), before = list[i];
    if (before) card = { ...before, ...card };
    card.kind = before ? before.kind || '' : '';
    // Same awareness rule as the server: a task given to someone else is "not yet seen" until
    // that person opens or changes it.
    if (card.type === 'task') {
      const was = before ? before.assignee || '' : '', now = card.assignee || '';
      if (!before || was !== now) { card.unseen = now && now !== this.me.name ? true : ''; card.assignedAt = now ? todayISO() : ''; card.assignedBy = now ? this.me.name : ''; }
      else { card.unseen = before.unseen && now !== this.me.name ? true : ''; card.assignedAt = before.assignedAt || ''; card.assignedBy = before.assignedBy || ''; }
    }
    // Record the day a card first reaches Done; clear it if the card is reopened.
    card.completedAt = card.status === 'done' ? (before && before.status === 'done' && before.completedAt) || todayISO() : '';
    if (i >= 0) list[i] = { ...card }; else list.push({ ...card });
    persist();
    return { ...card };
  },
  async deleteCard(pid, id) {
    pid = pid || '';
    if ((db.cards[pid] || []).some(c => c.id === id && c.kind === 'documentation')) throw new Error('The Documentation card cannot be deleted.');
    db.cards[pid] = (db.cards[pid] || []).filter(c => c.id !== id);
    for (const c of db.cards[pid]) if (c.requirements) c.requirements = c.requirements.filter(r => r !== id);
    const v = db.views[pid]; if (v) delete v.positions[id];
    persist();
    return true;
  },
  async completedTasks() {
    const out = [];
    for (const p of db.projects) for (const c of db.cards[p.id] || []) {
      if (c.type === 'task' && c.status === 'done') out.push({ id: c.id, title: c.title, assignee: c.assignee || '', projectName: p.name, completedAt: c.completedAt || '', approx: !c.completedAt });
    }
    return out;
  },
  async saveView(pid, view) { db.views[pid] = JSON.parse(JSON.stringify(view)); persist(); return true; },
};

export const store = remote ? remoteStore : localStore;
