/**
 * Project Tree — server side. Lives in the Apps Script project bound to the
 * team's Google Sheet. The Sheet is the database:
 *   Projects  one row per project
 *   Cards     one row per requirement or task (this tab doubles as a table view)
 *   Views     each person's own card positions and zoom, per project
 *   People    who has opened the app; tick canCreate or admin to grant rights
 * Deploy as a web app: Execute as "Me", access "Anyone within <your domain>".
 */
const TABS = {
  Projects: ['id', 'name', 'createdAt', 'createdBy'],
  Cards: ['id', 'projectId', 'type', 'title', 'requirements', 'status', 'assignee', 'due', 'priority', 'updatedAt', 'updatedBy'],
  Views: ['email', 'projectId', 'view', 'updatedAt'],
  People: ['email', 'canCreate', 'admin', 'firstSeen'],
};
const CARD_TYPES = ['requirement', 'task'];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Project Tree')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------- sheet helpers ---------- */
function tz_() { return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(); }
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }
function cell_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  if (typeof v === 'boolean') return v;
  return String(v);
}
// Stops text such as "=SUM(...)" being run as a formula by the Sheet.
function safe_(v) { return typeof v === 'string' && /^[=+@]/.test(v) ? "'" + v : v; }
function table_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(TABS[name]); }
  const values = sh.getDataRange().getValues();
  const headers = values[0].map(String);
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const o = { _row: i + 1 };
    headers.forEach(function (h, j) { o[h] = cell_(values[i][j]); });
    rows.push(o);
  }
  return { sh: sh, headers: headers, rows: rows };
}
// Writes an object as a row. A key with no column yet gets a new column, so new
// card fields added in the app appear in the Sheet without any setup.
function write_(t, obj) {
  Object.keys(obj).forEach(function (k) {
    if (k === '_row' || t.headers.indexOf(k) >= 0 || !/^[A-Za-z]\w{0,30}$/.test(k)) return;
    t.headers.push(k);
    t.sh.getRange(1, t.headers.length).setValue(k);
  });
  const row = t.headers.map(function (h) { return obj[h] === undefined || obj[h] === null ? '' : safe_(obj[h]); });
  if (obj._row) t.sh.getRange(obj._row, 1, 1, row.length).setValues([row]);
  else t.sh.appendRow(row);
}
function deleteRows_(t, test) {
  t.rows.filter(test).map(function (r) { return r._row; }).sort(function (a, b) { return b - a; })
    .forEach(function (r) { t.sh.deleteRow(r); });
}
function locked_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ---------- people and permissions ---------- */
function me_() {
  const email = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!email) throw new Error('Sign in with your company Google account to use Project Tree.');
  const owner = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  const t = table_('People');
  let row = t.rows.filter(function (r) { return String(r.email).toLowerCase() === email; })[0];
  if (!row) {
    row = { email: email, canCreate: email === owner, admin: email === owner, firstSeen: new Date() };
    locked_(function () {
      write_(t, row);
      try { t.sh.getRange(t.sh.getLastRow(), 2, 1, 2).insertCheckboxes(); } catch (e) {}
    });
  }
  const admin = email === owner || row.admin === true;
  return { email: email, admin: admin, canCreate: admin || row.canCreate === true };
}
function need_(ok, message) { if (!ok) throw new Error(message); }

/* ---------- cards ---------- */
function toCard_(r) {
  const c = {};
  Object.keys(r).forEach(function (k) { if (k !== '_row') c[k] = r[k]; });
  c.requirements = r.requirements ? String(r.requirements).split(',').filter(String) : [];
  return c;
}
function summarise_(cards, today) {
  const s = { requirement: 0, task: 0, overdue: 0, highOpen: 0, nextDue: '' };
  cards.forEach(function (c) {
    s[c.type] = (s[c.type] || 0) + 1;
    if (c.status === 'done') return;
    if (c.due && c.due < today) s.overdue++;
    if (c.priority === 'high') s.highOpen++;
    if (c.due && c.due >= today && (!s.nextDue || c.due < s.nextDue)) s.nextDue = c.due;
  });
  return s;
}

/* ---------- API called by the page ---------- */
function boot() {
  const me = me_();
  const cards = table_('Cards').rows, today = today_();
  const projects = table_('Projects').rows.map(function (p) {
    return { id: p.id, name: p.name, summary: summarise_(cards.filter(function (c) { return c.projectId === p.id; }), today) };
  });
  return { me: me, projects: projects };
}

function createProject(name) {
  const me = me_();
  need_(me.admin, 'Only an admin can create projects.');
  name = String(name || '').trim();
  need_(name, 'Give the project a name.');
  return locked_(function () {
    const p = { id: Utilities.getUuid().slice(0, 8), name: name, createdAt: new Date(), createdBy: me.email };
    write_(table_('Projects'), p);
    return { id: p.id, name: p.name };
  });
}

function deleteProject(id) {
  need_(me_().admin, 'Only an admin can delete projects.');
  return locked_(function () {
    deleteRows_(table_('Projects'), function (r) { return r.id === id; });
    deleteRows_(table_('Cards'), function (r) { return r.projectId === id; });
    deleteRows_(table_('Views'), function (r) { return r.projectId === id; });
    return true;
  });
}

function loadProject(pid) {
  const me = me_();
  const p = table_('Projects').rows.filter(function (r) { return r.id === pid; })[0];
  need_(p, 'That project no longer exists.');
  const cards = table_('Cards').rows.filter(function (r) { return r.projectId === pid; }).map(toCard_);
  return { project: { id: p.id, name: p.name }, cards: cards, view: view_(me, pid) };
}

function view_(me, key) {
  const v = table_('Views').rows.filter(function (r) { return r.email === me.email && r.projectId === key; })[0];
  let view = { camera: null, positions: {} };
  if (v) { try { view = JSON.parse(v.view); } catch (e) {} }
  return view;
}

// One person's tasks from every project. Its saved view is filed under "@name".
function loadAssignee(name) {
  const me = me_();
  name = String(name || '');
  const projects = table_('Projects').rows.map(function (p) { return { id: p.id, name: p.name }; });
  const names = {};
  projects.forEach(function (p) { names[p.id] = p.name; });
  const cards = table_('Cards').rows
    .filter(function (r) { return r.type === 'task' && r.assignee === name && names[r.projectId]; })
    .map(function (r) { const c = toCard_(r); c.projectName = names[r.projectId]; return c; });
  return { project: { id: '@' + name, name: name }, cards: cards, projects: projects, view: view_(me, '@' + name) };
}

function saveCard(pid, card) {
  const me = me_();
  card = card || {};
  need_(String(card.title || '').trim(), 'Give the card a title.');
  need_(CARD_TYPES.indexOf(card.type) >= 0, 'Unknown card type.');
  return locked_(function () {
    need_(table_('Projects').rows.some(function (r) { return r.id === pid; }), 'That project no longer exists.');
    const t = table_('Cards');
    const existing = card.id ? t.rows.filter(function (r) { return r.id === card.id && r.projectId === pid; })[0] : null;
    if (!existing) need_(me.canCreate, 'You do not have permission to add cards. Ask an admin.');
    const row = {};
    Object.keys(card).forEach(function (k) { if (k !== '_row' && k !== 'projectName') row[k] = card[k]; });
    row.id = existing ? existing.id : Utilities.getUuid().slice(0, 8);
    row.type = existing ? existing.type : card.type;
    row.projectId = pid;
    row.requirements = (card.type === 'task' && card.requirements ? card.requirements : []).join(',');
    row.updatedAt = new Date();
    row.updatedBy = me.email;
    if (existing) row._row = existing._row;
    write_(t, row);
    const out = toCard_(row);
    out.updatedAt = cell_(row.updatedAt);
    return out;
  });
}

function deleteCard(pid, id) {
  need_(me_().canCreate, 'You do not have permission to delete cards. Ask an admin.');
  return locked_(function () {
    let t = table_('Cards');
    // Unlink it from any task first; those tasks stay on the canvas as floaters.
    t.rows.forEach(function (r) {
      if (r.projectId !== pid || !r.requirements) return;
      const kept = String(r.requirements).split(',').filter(function (x) { return x && x !== id; });
      if (kept.join(',') !== r.requirements) { r.requirements = kept.join(','); write_(t, r); }
    });
    t = table_('Cards');
    deleteRows_(t, function (r) { return r.id === id && r.projectId === pid; });
    return true;
  });
}

function saveView(pid, view) {
  const me = me_();
  return locked_(function () {
    const t = table_('Views');
    const existing = t.rows.filter(function (r) { return r.email === me.email && r.projectId === pid; })[0];
    const row = { email: me.email, projectId: pid, view: JSON.stringify(view || {}), updatedAt: new Date() };
    if (existing) row._row = existing._row;
    write_(t, row);
    return true;
  });
}
