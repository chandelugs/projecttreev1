/**
 * Project Tree — server side. Lives in the Apps Script project bound to the
 * team's Google Sheet. The Sheet is the database:
 *   Projects  one row per project
 *   Cards     one row per requirement or task (this tab doubles as a table view)
 *   Views     each person's own card positions and zoom, per project
 *   People    who has opened the app; tick canCreate or admin to grant rights, and pick each
 *             person's name so the app knows which assignee they are
 *   Log       one row per change to a card or project, added automatically
 * Deploy as a web app: Execute as "Me", access "Anyone within <your domain>".
 */
const TABS = {
  Projects: ['id', 'name', 'description', 'archived', 'critical', 'createdAt', 'createdBy'],
  Cards: ['id', 'projectId', 'type', 'title', 'requirements', 'status', 'assignee', 'due', 'priority', 'notes', 'links', 'kind', 'completedAt', 'updatedAt', 'updatedBy'],
  Views: ['email', 'projectId', 'view', 'updatedAt'],
  People: ['email', 'canCreate', 'admin', 'firstSeen', 'name'],
  Log: ['when', 'who', 'projectId', 'project', 'cardId', 'card', 'action', 'field', 'from', 'to', 'privateTo'],
};
const CARD_TYPES = ['requirement', 'task'];
// The assignee names. Keep in step with ASSIGNEES in js/schema.js.
const TEAM = ['Chan Leong', 'Cindy', 'Reynard', 'Jie Lin', 'Ronan', 'Alexis'];

function doGet() {
  return HtmlService.createHtmlOutput(page_())
    .setTitle('Project Tree')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// The page itself. If the script property UI_URL is set (Project Settings → Script
// properties), the page is fetched from that address, so interface updates published
// there go live without re-pasting. If it is unset or the fetch fails, the pasted
// "index" file is used. Fetched pages are kept for five minutes.
function page_() {
  try {
    const url = String(PropertiesService.getScriptProperties().getProperty('UI_URL') || '').trim();
    if (url) {
      const cache = CacheService.getScriptCache();
      const hit = cache.get('ui');
      if (hit) return hit;
      const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      const html = res.getContentText();
      if (res.getResponseCode() === 200 && html.indexOf('id="app"') > 0) {
        if (html.length < 95000) cache.put('ui', html, 300);
        return html;
      }
    }
  } catch (e) {}
  return HtmlService.createHtmlOutputFromFile('index').getContent();
}

// Run this from the editor (choose checkPageUpdate, then Run) to see whether the
// self-updating page is working. The answer appears in the Execution log.
function checkPageUpdate() {
  const url = String(PropertiesService.getScriptProperties().getProperty('UI_URL') || '').trim();
  if (!url) { Logger.log('UI_URL is not set, so the pasted "index" file is being used.'); return; }
  CacheService.getScriptCache().remove('ui');
  try {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    const html = res.getContentText();
    Logger.log('Fetched ' + url + ' -> HTTP ' + res.getResponseCode() + ', ' + html.length + ' characters. ' +
      (res.getResponseCode() === 200 && html.indexOf('id="app"') > 0 ? 'OK: the web app will serve this page.' : 'NOT usable: the pasted "index" file is being used instead.'));
  } catch (e) {
    Logger.log('Could not fetch the page: ' + e.message);
  }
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

/* ---------- change record ---------- */
const LOG_LABELS = {
  status: { todo: 'To do', doing: 'Doing', done: 'Done', flagged: 'Flagged' },
  priority: { low: 'Low', medium: 'Medium', high: 'High' },
};
const LOG_FIELDS = { project: 'Project', title: 'Title', status: 'Status', assignee: 'Assignee', due: 'Due date', priority: 'Priority', notes: 'Notes', links: 'Links',
  requirements: 'Linked to', private: 'Private', name: 'Project name', description: 'Description', notionId: 'Project ID', archived: 'Archived', critical: 'Critical' };
function bool_(v) { return v === true || String(v).toLowerCase() === 'true'; }
// A value as a person would read it: labels for statuses, DD/MM/YYYY for dates, Yes/No for ticks.
function show_(field, v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  v = String(v);
  if (LOG_LABELS[field] && LOG_LABELS[field][v]) return LOG_LABELS[field][v];
  if (field === 'due' && /^\d{4}-\d\d-\d\d$/.test(v)) return v.slice(8) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4);
  return v.length > 500 ? v.slice(0, 500) + '…' : v;
}
// Appends rows to the Log tab. A failure here never blocks the save it describes.
function log_(me, entries) {
  if (!entries.length) return;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sh = ss.getSheetByName('Log');
    if (!sh) { sh = ss.insertSheet('Log'); sh.appendRow(TABS.Log); }
    protectLog_(sh);
    const now = new Date(), width = TABS.Log.length;
    if (sh.getLastColumn() < width) sh.getRange(1, width).setValue(TABS.Log[width - 1]);
    // Rows about a private project carry its owner, so they stay private even after it is deleted.
    const owners = {};
    table_('Projects').rows.forEach(function (p) { if (p.privateTo) owners[p.id] = String(p.privateTo).toLowerCase(); });
    const rows = entries.map(function (e) {
      return [now, me.email, e.projectId || '', e.project || '', e.cardId || '', e.card || '', e.action, LOG_FIELDS[e.field] || e.field || '', e.from || '', e.to || '', owners[e.projectId] || ''];
    });
    const start = sh.getLastRow() + 1;
    sh.getRange(start, 2, rows.length, width - 1).setNumberFormat('@'); // plain text: nothing is reformatted or run as a formula
    sh.getRange(start, 1, rows.length, width).setValues(rows);
  } catch (e) {}
}

// The Log is the permanent record. Once only, mark the tab as protected so the Sheet warns
// before anyone edits it by hand. (A warning, not a lock: the script itself must keep writing.)
function protectLog_(sh) {
  try {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty('logProtected')) return;
    sh.protect().setDescription('Change record written by Project Tree. Editing it by hand alters the permanent record.').setWarningOnly(true);
    props.setProperty('logProtected', 'yes');
  } catch (e) {}
}
// today plus n days, as yyyy-MM-dd.
function dayOffset_(n) {
  const p = today_().split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
}

// One person's history, newest first, in 30-day pages.
//   mode 'by': every change that person made.
//   mode 'to': changes other people made to tasks now assigned to that person.
// A person sees only their own history and only the latest 30 days; an admin can see anyone's
// and page further back (page 1 = the 30 days before that, and so on). Nothing is ever removed
// from the Log itself.
function personHistory(name, mode, page) {
  const me = me_();
  name = String(name || '');
  need_(TEAM.indexOf(name) >= 0, 'Unknown person.');
  need_(me.admin || me.name === name, 'You can only see your own history.');
  page = me.admin ? Math.max(0, Math.floor(Number(page) || 0)) : 0;
  const end = dayOffset_(-30 * page), start = dayOffset_(-30 * (page + 1) + 1);
  const theirs = {}, names = {};
  table_('People').rows.forEach(function (r) {
    const e = String(r.email).toLowerCase();
    names[e] = String(r.name || '');
    if (r.name === name) theirs[e] = true;
  });
  const where = {}, mine = {};
  table_('Cards').rows.forEach(function (c) {
    where[c.id] = c.projectId;
    if (c.type === 'task' && c.assignee === name) mine[c.id] = true;
  });
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Log');
  const out = { rows: [], from: start, to: end, page: page, canOlder: me.admin, hasOlder: false };
  if (!sh) return out;
  const values = sh.getDataRange().getValues(), h = values[0].map(String), zone = tz_();
  const at = function (v, k) { const x = v[h.indexOf(k)]; return x === undefined || x === null ? '' : x; };
  const stampOf = function (v) {
    const w = at(v, 'when');
    return Object.prototype.toString.call(w) === '[object Date]' ? Utilities.formatDate(w, zone, "yyyy-MM-dd'T'HH:mm") : String(w);
  };
  // Rows are in time order, so read from the newest and stop at the start of the window.
  for (let i = values.length - 1; i >= 1 && out.rows.length < 500; i--) {
    const v = values[i], stamp = stampOf(v), day = stamp.slice(0, 10);
    if (day > end) continue;
    if (day < start) { out.hasOlder = true; break; }
    const owner = String(at(v, 'privateTo')).toLowerCase();
    if (owner && owner !== me.email) continue;
    const who = String(at(v, 'who')).toLowerCase(), cardId = String(at(v, 'cardId')), projectId = String(at(v, 'projectId'));
    if (mode === 'to' ? !(mine[cardId] && !theirs[who]) : !theirs[who]) continue;
    out.rows.push({ when: stamp, who: names[who] || who, projectId: projectId, project: String(at(v, 'project')), cardId: cardId, card: String(at(v, 'card')),
      action: String(at(v, 'action')), field: String(at(v, 'field')), from: String(at(v, 'from')), to: String(at(v, 'to')),
      exists: !!cardId && where[cardId] === projectId });
  }
  return out;
}

/* ---------- people and permissions ---------- */
function me_() {
  const email = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!email) throw new Error('Sign in with your company Google account to use Project Tree.');
  const owner = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  const t = table_('People');
  // First run after this version: add the "name" column, with a dropdown of the team's names.
  if (t.headers.indexOf('name') < 0) locked_(function () {
    t.headers.push('name');
    t.sh.getRange(1, t.headers.length).setValue('name');
    try {
      const rule = SpreadsheetApp.newDataValidation().requireValueInList(TEAM, true).setAllowInvalid(false).build();
      t.sh.getRange(2, t.headers.length, 200, 1).setDataValidation(rule);
    } catch (e) {}
  });
  let row = t.rows.filter(function (r) { return String(r.email).toLowerCase() === email; })[0];
  if (!row) {
    row = { email: email, canCreate: email === owner, admin: email === owner, firstSeen: new Date() };
    locked_(function () {
      write_(t, row);
      try { t.sh.getRange(t.sh.getLastRow(), 2, 1, 2).insertCheckboxes(); } catch (e) {}
    });
  }
  const admin = email === owner || row.admin === true;
  // name links this Google account to an assignee; it is blank until an admin picks one in the Sheet.
  const name = TEAM.indexOf(String(row.name || '')) >= 0 ? String(row.name) : '';
  return { email: email, name: name, admin: admin, canCreate: admin || row.canCreate === true };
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
  // phases: how many phases the project has; phasesDoneTo: the day its latest finished phase was finished.
  // phaseList: what the Calendar page needs to draw each phase, and nothing more.
  const s = { requirement: 0, task: 0, openTasks: 0, overdue: 0, highOpen: 0, nextDue: '', phases: 0, phasesDoneTo: '', phaseList: [] };
  // taskDues: open tasks with a due date that sit outside every phase, for the Calendar's Tasks switch.
  // A task is inside a phase when it is linked to one, or is a part of a task that is.
  s.taskDues = [];
  const byId = {}, phaseIds = {};
  cards.forEach(function (c) { byId[c.id] = c; if (c.type === 'requirement' && c.kind !== 'documentation' && bool_(c.phase)) phaseIds[c.id] = true; });
  const inPhase = function (c, seen) {
    // Rows come straight from the Sheet here, where the links are one comma-separated cell.
    return String(c.requirements || '').split(',').filter(String).some(function (id) {
      if (phaseIds[id]) return true;
      const up = byId[id];
      if (!up || up.type !== 'task' || seen[id]) return false;
      seen[id] = true;
      return inPhase(up, seen);
    });
  };
  cards.forEach(function (c) {
    if (c.type === 'task' && c.status !== 'done' && c.due) { const seen = {}; seen[c.id] = true; if (!inPhase(c, seen)) s.taskDues.push({ due: String(c.due), title: c.title }); }
    if (c.type === 'requirement' && c.kind !== 'documentation' && bool_(c.phase)) {
      s.phases++;
      s.phaseList.push({ id: c.id, type: 'requirement', phase: true, phaseNo: c.phaseNo, title: c.title, status: c.status,
        phaseStart: c.phaseStart || '', phaseEnd: c.phaseEnd || '', completedAt: c.completedAt || '' });
      // The day it finished: its own end date if set and not in the future, else the day it was marked Done.
      const at = c.phaseEnd && String(c.phaseEnd) <= today ? String(c.phaseEnd) : String(c.completedAt || today);
      if (c.status === 'done' && at > s.phasesDoneTo) s.phasesDoneTo = at;
    }
    if (!(c.type === 'requirement' && c.kind === 'documentation')) s[c.type] = (s[c.type] || 0) + 1;
    if (c.type === 'task' && c.status !== 'done') s.openTasks++;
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
  const projects = table_('Projects').rows.filter(function (p) { return canSee_(me, p); }).map(function (p) {
    // Every project detail in the Sheet is passed through, so new details need no change here.
    const out = {};
    Object.keys(p).forEach(function (k) { if (['_row', 'createdAt', 'createdBy', 'privateTo', 'layout'].indexOf(k) < 0) out[k] = p[k]; });
    out.template = bool_(p.template);
    out.archived = archived_(p);
    out.private = !!p.privateTo;
    out.summary = summarise_(cards.filter(function (c) { return c.projectId === p.id; }), today);
    return out;
  });
  // How many tasks each person has been given but has not yet seen (active projects only).
  const active = {}, unseen = {};
  projects.forEach(function (p) { if (!p.archived && !p.template) active[p.id] = true; });
  cards.forEach(function (c) {
    if (c.type !== 'task' || !c.assignee || !bool_(c.unseen)) return;
    if (c.projectId ? active[c.projectId] : seesUnfiled_(me, c)) unseen[c.assignee] = (unseen[c.assignee] || 0) + 1;
  });
  return { me: me, projects: projects, unseen: unseen, api: 12 };
}

// templateId: start the new project with a copy of that template's cards.
// asTemplate: the new project is itself a template (kept out of the normal list and personal pages).
function createProject(name, isPrivate, templateId, asTemplate) {
  const me = me_();
  need_(me.admin, 'Only an admin can create projects.');
  name = String(name || '').trim();
  need_(name, 'Give the project a name.');
  return locked_(function () {
    const source = templateId ? template_(me, templateId) : null;
    const p = { id: Utilities.getUuid().slice(0, 8), name: name, createdAt: new Date(), createdBy: me.email, privateTo: isPrivate ? me.email : '', template: asTemplate ? true : '' };
    write_(table_('Projects'), p);
    const doc = documentationCard_(p.id, me);
    write_(table_('Cards'), doc);
    log_(me, [{ projectId: p.id, project: p.name, action: 'Project created' },
      { projectId: p.id, project: p.name, cardId: doc.id, card: doc.title, action: 'Card added', to: 'documentation · To do' }]);
    if (source) copyCards_(me, source, p);
    return { id: p.id, name: p.name, private: !!p.privateTo, template: !!asTemplate };
  });
}

// Every project carries one Documentation card: a requirement marked kind = documentation.
function documentationCard_(pid, me) {
  return { id: Utilities.getUuid().slice(0, 8), projectId: pid, type: 'requirement', kind: 'documentation', title: 'Documentation',
    requirements: '', status: 'todo', updatedAt: new Date(), updatedBy: me.email };
}
// Keeps only "Name | https://…" lines, so a stored link can never be anything but a web address.
function cleanLinks_(text) {
  return String(text || '').split('\n').map(function (line) {
    const i = line.lastIndexOf('|');
    const url = (i >= 0 ? line.slice(i + 1) : line).trim(), label = i >= 0 ? line.slice(0, i).trim() : '';
    return /^https:\/\/\S+$/.test(url) ? (label ? label + ' | ' : '') + url : '';
  }).filter(String).join('\n');
}

// One-time: run from the editor (choose backfillDocumentation, then Run). Gives every project,
// archived ones included, its Documentation card. A requirement already titled "Documentation"
// is converted in place and otherwise left as it is; projects without one get a new card.
function backfillDocumentation() {
  const me = me_();
  need_(me.admin, 'Only an admin can run this.');
  return locked_(function () {
    let converted = 0, added = 0, already = 0;
    const entries = [];
    table_('Projects').rows.forEach(function (p) {
      const t = table_('Cards');
      const mine = t.rows.filter(function (r) { return r.projectId === p.id && r.type === 'requirement'; });
      if (mine.some(function (r) { return r.kind === 'documentation'; })) { already++; return; }
      const match = mine.filter(function (r) { return String(r.title).trim().toLowerCase() === 'documentation'; })[0];
      if (match) {
        setCell_(t, match._row, 'kind', 'documentation');
        converted++;
        entries.push({ projectId: p.id, project: p.name, cardId: match.id, card: match.title, action: 'Card changed', field: 'kind', from: 'requirement', to: 'documentation' });
      } else {
        const doc = documentationCard_(p.id, me);
        write_(t, doc);
        added++;
        entries.push({ projectId: p.id, project: p.name, cardId: doc.id, card: doc.title, action: 'Card added', to: 'documentation · To do' });
      }
    });
    log_(me, entries);
    const message = 'Documentation cards: ' + added + ' added, ' + converted + ' converted, ' + already + ' already in place.';
    Logger.log(message);
    return message;
  });
}
// Sets one cell by column name, adding the column if the Sheet does not have it yet.
function setCell_(t, rowNumber, key, value) {
  let col = t.headers.indexOf(key);
  if (col < 0) { t.headers.push(key); col = t.headers.length - 1; t.sh.getRange(1, col + 1).setValue(key); }
  t.sh.getRange(rowNumber, col + 1).setValue(value);
}

/* ---------- private projects ---------- */
// A private project is visible to one person only: the admin who made it private. Everyone
// else, other admins included, is treated as if it did not exist. Every function that reads or
// changes a project or its cards goes through these.
function canSee_(me, p) { return !p.privateTo || String(p.privateTo).toLowerCase() === me.email; }
function hidden_(me) {
  const h = {};
  table_('Projects').rows.forEach(function (p) { if (!canSee_(me, p)) h[p.id] = true; });
  return h;
}
function project_(me, pid) {
  const p = table_('Projects').rows.filter(function (r) { return r.id === pid; })[0];
  need_(p && canSee_(me, p), 'That project no longer exists.');
  return p;
}

/* ---------- templates ---------- */
// A template is an ordinary project marked template = TRUE. Its cards are copied into another
// project on request. A copy keeps titles, types, notes, links and how the cards are linked
// to each other. It never copies status, assignee, dates or "not yet seen" marks: assigning is
// a deliberate act. Phases stay phases and keep their numbers, without dates.
// The template's Documentation card is not copied; anything linked to it is
// linked to the target project's own Documentation card.
function template_(me, id) {
  const p = project_(me, id);
  need_(bool_(p.template), 'That is not a template.');
  return p;
}
function copyCards_(me, source, target) {
  const t = table_('Cards');
  const from = t.rows.filter(function (r) { return r.projectId === source.id; });
  const targetDoc = t.rows.filter(function (r) { return r.projectId === target.id && r.kind === 'documentation'; })[0];
  const map = {};
  from.forEach(function (r) { map[r.id] = r.kind === 'documentation' ? (targetDoc ? targetDoc.id : '') : Utilities.getUuid().slice(0, 8); });
  ['kind', 'links', 'notes', 'fromTemplate', 'issuer', 'phase', 'phaseNo'].forEach(function (k) { if (t.headers.indexOf(k) < 0) { t.headers.push(k); t.sh.getRange(1, t.headers.length).setValue(k); } });
  const now = new Date(), rows = [];
  from.forEach(function (r) {
    if (r.kind === 'documentation') return;
    const o = { id: map[r.id], projectId: target.id, type: r.type, title: r.title, status: 'todo', notes: r.notes || '', links: r.links || '',
      requirements: String(r.requirements || '').split(',').map(function (x) { return map[x] || ''; }).filter(String).join(','),
      fromTemplate: source.id, issuer: me.email, updatedAt: now, updatedBy: me.email,
      // A phase stays a phase, with its number. Its dates are never copied.
      phase: bool_(r.phase) ? true : '', phaseNo: r.phaseNo || '' };
    rows.push(t.headers.map(function (h) { return o[h] === undefined ? '' : safe_(o[h]); }));
  });
  if (rows.length) t.sh.getRange(t.sh.getLastRow() + 1, 1, rows.length, t.headers.length).setValues(rows);
  // Arrangement: the person applying the template sees its cards the way they arranged them on the
  // template, and that arrangement becomes the project's default for everyone else. When adding
  // to a project that already has cards, the block is placed to the right of what is there.
  const mine = view_(me, source.id).positions || {}, existing = view_(me, target.id);
  let layout = {};
  try { layout = JSON.parse(target.layout || '{}'); } catch (e) {}
  let minX = Infinity, maxX = -Infinity;
  Object.keys(mine).forEach(function (id) { if (map[id]) minX = Math.min(minX, mine[id].x); });
  Object.keys(existing.positions || {}).forEach(function (id) { maxX = Math.max(maxX, existing.positions[id].x); });
  Object.keys(layout).forEach(function (id) { maxX = Math.max(maxX, layout[id].x); });
  const dx = maxX === -Infinity || minX === Infinity ? 0 : maxX + 420 - minX;
  from.forEach(function (r) {
    if (!mine[r.id] || !map[r.id]) return;
    // The Documentation card is not copied, but in a project nobody has arranged yet it takes
    // the place it had on the template, so the block does not land on it.
    if (r.kind === 'documentation') { if (dx || layout[map[r.id]]) return; }
    layout[map[r.id]] = { x: Math.round(mine[r.id].x + dx), y: Math.round(mine[r.id].y) };
  });
  const pt = table_('Projects'), row = pt.rows.filter(function (r) { return r.id === target.id; })[0];
  if (row) setCell_(pt, row._row, 'layout', JSON.stringify(layout));
  log_(me, [{ projectId: target.id, project: target.name, action: 'Template applied', to: source.name + ' · ' + rows.length + ' card' + (rows.length === 1 ? '' : 's') }]);
  return rows.length;
}

// Adds a template's cards to an existing project.
function applyTemplate(pid, templateId) {
  const me = me_();
  need_(me.canCreate, 'You do not have permission to add cards. Ask an admin.');
  return locked_(function () {
    const target = project_(me, pid), source = template_(me, templateId);
    need_(target.id !== source.id, 'A template cannot be added to itself.');
    return { added: copyCards_(me, source, target), template: source.name };
  });
}

// Makes a new template from an existing project's cards.
function saveAsTemplate(pid, name) {
  const me = me_();
  need_(me.admin, 'Only an admin can create templates.');
  name = String(name || '').trim();
  need_(name, 'Give the template a name.');
  return locked_(function () {
    const source = project_(me, pid);
    const p = { id: Utilities.getUuid().slice(0, 8), name: name, createdAt: new Date(), createdBy: me.email, privateTo: '', template: true };
    write_(table_('Projects'), p);
    write_(table_('Cards'), documentationCard_(p.id, me));
    log_(me, [{ projectId: p.id, project: p.name, action: 'Project created', to: 'template, from ' + source.name }]);
    const added = copyCards_(me, source, p);
    return { id: p.id, name: p.name, added: added };
  });
}

/* ---------- tasks with no project yet ---------- */
// A task can be captured before it belongs to any project: its projectId is empty. Until it is
// filed into a project it is visible only to its assignee, to whoever issued it, and to admins.
function seesUnfiled_(me, r) {
  return me.admin || (!!me.name && me.name === r.assignee) || String(r.issuer || '').toLowerCase() === me.email;
}

function archived_(p) { return p.archived === true || String(p.archived).toLowerCase() === 'true'; }

// patch may carry name, description (or any other project detail) and archived.
function updateProject(id, patch) {
  const me = me_();
  need_(me.admin, 'Only an admin can change projects.');
  patch = patch || {};
  return locked_(function () {
    const t = table_('Projects');
    const p = t.rows.filter(function (r) { return r.id === id; })[0];
    need_(p && canSee_(me, p), 'That project no longer exists.');
    const changes = [], oldName = p.name;
    Object.keys(patch).forEach(function (k) {
      if (['id', '_row', 'createdAt', 'createdBy', 'summary'].indexOf(k) >= 0) return;
      if (k === 'private') {
        // Making a project private hands it to whoever does so; making it public again clears that.
        const was = !!p.privateTo;
        p.privateTo = patch[k] ? me.email : '';
        if (was !== !!p.privateTo) changes.push({ projectId: p.id, project: oldName, action: 'Project changed', field: k, from: was ? 'Yes' : 'No', to: p.privateTo ? 'Yes' : 'No' });
        return;
      }
      if (k === 'template' || k === 'layout') return;
      const tick = k === 'archived' || k === 'critical';
      const before = show_(k, tick ? bool_(p[k]) : p[k]);
      p[k] = tick ? !!patch[k] : String(patch[k]).trim();
      if (show_(k, p[k]) !== before) changes.push({ projectId: p.id, project: oldName, action: 'Project changed', field: k, from: before, to: show_(k, p[k]) });
    });
    need_(p.name, 'Give the project a name.');
    delete p.createdAt; // leave the original timestamp cell as it is
    const keep = t.headers.indexOf('createdAt');
    const row = t.headers.map(function (h, i) { return i === keep ? null : (p[h] === undefined ? '' : p[h]); });
    Object.keys(p).forEach(function (k) { if (k !== '_row' && t.headers.indexOf(k) < 0 && /^[A-Za-z]\w{0,30}$/.test(k)) { t.headers.push(k); t.sh.getRange(1, t.headers.length).setValue(k); row.push(p[k]); } });
    // Project details are stored as plain text, so an ID such as "0042" keeps its zeros and nothing runs as a formula.
    row.forEach(function (v, i) {
      if (v === null) return;
      const cell = t.sh.getRange(p._row, i + 1);
      if (typeof v === 'string') cell.setNumberFormat('@');
      cell.setValue(v);
    });
    log_(me, changes);
    return true;
  });
}

function deleteProject(id) {
  const me = me_();
  need_(me.admin, 'Only an admin can delete projects.');
  return locked_(function () {
    const projects = table_('Projects');
    const gone = projects.rows.filter(function (r) { return r.id === id; })[0];
    need_(!gone || canSee_(me, gone), 'That project no longer exists.');
    if (gone) log_(me, [{ projectId: id, project: gone.name, action: 'Project deleted' }]);
    deleteRows_(projects, function (r) { return r.id === id; });
    deleteRows_(table_('Cards'), function (r) { return r.projectId === id; });
    deleteRows_(table_('Views'), function (r) { return r.projectId === id; });
    return true;
  });
}

function loadProject(pid) {
  const me = me_();
  const p = project_(me, pid);
  const cards = table_('Cards').rows.filter(function (r) { return r.projectId === pid; }).map(toCard_);
  let layout = {};
  try { layout = JSON.parse(p.layout || '{}'); } catch (e) {}
  return { project: { id: p.id, name: p.name, private: !!p.privateTo, template: bool_(p.template), layout: layout }, cards: cards, view: view_(me, pid) };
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
  const projects = table_('Projects').rows.filter(function (p) { return !archived_(p) && !bool_(p.template) && canSee_(me, p); }).map(function (p) { return { id: p.id, name: p.name }; });
  const names = {};
  projects.forEach(function (p) { names[p.id] = p.name; });
  // A task linked to a bigger task is a part of it. The person's canvas does not load the other
  // cards, so each task is sent with what it is part of and how many of its own parts are open.
  const all = table_('Cards').rows, taskTitle = {}, partsOf = {};
  all.forEach(function (r) { if (r.type === 'task') taskTitle[r.id] = r.title; });
  all.forEach(function (r) {
    if (r.type !== 'task') return;
    String(r.requirements || '').split(',').filter(String).forEach(function (pid) {
      if (taskTitle[pid] === undefined) return;
      const p = partsOf[pid] || (partsOf[pid] = { open: 0, total: 0 });
      p.total++;
      if (r.status !== 'done') p.open++;
    });
  });
  const cards = all
    .filter(function (r) { return r.type === 'task' && r.assignee === name && (r.projectId ? names[r.projectId] : seesUnfiled_(me, r)); })
    .map(function (r) {
      const c = toCard_(r);
      c.projectName = r.projectId ? names[r.projectId] : '';
      c.partOf = c.requirements.filter(function (id) { return taskTitle[id] !== undefined; }).map(function (id) { return taskTitle[id]; });
      c.parts = partsOf[r.id] || null;
      return c;
    });
  return { project: { id: '@' + name, name: name }, cards: cards, projects: projects, view: view_(me, '@' + name) };
}

function saveCard(pid, card) {
  const me = me_();
  card = card || {};
  return locked_(function () {
    // An empty project id means a task with no project yet.
    pid = String(pid || '');
    const unfiled = pid === '';
    const project = unfiled ? { id: '', name: 'No project' } : project_(me, pid);
    const t = table_('Cards');
    const existing = card.id ? t.rows.filter(function (r) { return r.id === card.id && String(r.projectId || '') === pid; })[0] : null;
    if (!existing) need_(me.canCreate, 'You do not have permission to add cards. Ask an admin.');
    if (unfiled && existing) need_(seesUnfiled_(me, existing), 'That task no longer exists.');
    // Moving: a task can be given a project, moved to another one, or taken out to "no project".
    // Links only exist inside a project, so its own links are replaced by whatever is chosen in
    // the new one, and tasks that were parts of it in the old project are unlinked there.
    const moving = !!existing && card.moveTo !== undefined && card.moveTo !== null && String(card.moveTo) !== pid;
    const target = !moving ? null : (String(card.moveTo) ? project_(me, String(card.moveTo)) : { id: '', name: 'No project' });
    if (moving) need_(existing.type === 'task' && existing.kind !== 'documentation', 'Only tasks can be moved to another project.');
    // For an existing card the incoming object may hold only the fields that changed: start from
    // what is saved and lay the changes over it, so nobody else's edits to other fields are lost.
    const row = {};
    if (existing) Object.keys(existing).forEach(function (k) { if (k !== '_row') row[k] = existing[k]; });
    Object.keys(card).forEach(function (k) { if (['_row', 'projectName', 'partOf', 'parts', 'moveTo', 'unfiled', 'issuer'].indexOf(k) < 0) row[k] = card[k]; });
    need_(String(row.title || '').trim(), 'Give the card a title.');
    if (!existing) need_(CARD_TYPES.indexOf(card.type) >= 0, 'Unknown card type.');
    if (unfiled && !existing) {
      need_(card.type === 'task', 'Only tasks can exist without a project.');
      need_(TEAM.indexOf(String(row.assignee || '')) >= 0, 'A task with no project needs an assignee.');
    }
    row.issuer = existing ? existing.issuer || '' : me.email;
    row.id = existing ? existing.id : (/^[a-z0-9]{8,16}$/.test(String(card.id || '')) ? card.id : Utilities.getUuid().slice(0, 8));
    row.type = existing ? existing.type : card.type;
    row.kind = existing ? existing.kind || '' : '';   // only the server creates Documentation cards
    row.links = cleanLinks_(row.links);
    row.projectId = target ? target.id : pid;
    if (target && card.requirements === undefined) row.requirements = '';
    if (target && !target.id) need_(TEAM.indexOf(String(row.assignee || '')) >= 0, 'A task with no project needs an assignee.');
    if (row.type !== 'task' || row.projectId === '') row.requirements = '';
    else if (Object.prototype.toString.call(row.requirements) === '[object Array]') row.requirements = row.requirements.join(',');
    else row.requirements = String(row.requirements || '');
    // Record the day a card first reaches Done; clear it if the card is reopened.
    row.completedAt = row.status === 'done' ? ((existing && existing.status === 'done' && existing.completedAt) || today_()) : '';
    // Awareness mark. A task given to someone else is "not yet seen" until that person opens or
    // changes it themselves; time never clears it. Only the server sets or clears the mark.
    let seenNow = false;
    if (row.type === 'task') {
      const was = existing ? String(existing.assignee || '') : '', now = String(row.assignee || '');
      if (!existing || was !== now) {
        row.unseen = now && now !== me.name ? true : '';
        row.assignedAt = now ? today_() : '';
        row.assignedBy = now ? (me.name || me.email) : '';
      } else {
        row.unseen = bool_(existing.unseen) ? true : '';
        row.assignedAt = existing.assignedAt || '';
        row.assignedBy = existing.assignedBy || '';
        if (row.unseen && me.name && me.name === now) { row.unseen = ''; seenNow = true; }
      }
    } else { row.unseen = ''; row.assignedAt = ''; row.assignedBy = ''; }
    row.updatedAt = new Date();
    row.updatedBy = me.email;
    if (existing) row._row = existing._row;
    write_(t, row);
    // Change record: one row for a new card, or one row per field that changed.
    const titles = {};
    t.rows.forEach(function (r) { titles[r.id] = r.title; });
    const read = function (k, v) {
      if (k !== 'requirements') return show_(k, v);
      return String(v || '').split(',').filter(String).map(function (x) { return titles[x] || x; }).join('; ');
    };
    const base = { projectId: row.projectId, project: target ? target.name : project.name, cardId: row.id, card: row.title };
    const entries = [];
    if (!existing) {
      const parts = [row.type, read('status', row.status), row.assignee, row.due ? 'due ' + read('due', row.due) : '', row.priority ? read('priority', row.priority) + ' priority' : '', row.requirements ? 'linked to ' + read('requirements', row.requirements) : ''];
      entries.push({ projectId: base.projectId, project: base.project, cardId: row.id, card: row.title, action: 'Card added', to: parts.filter(String).join(' · ') });
    } else {
      Object.keys(row).forEach(function (k) {
        if (['_row', 'id', 'projectId', 'type', 'kind', 'updatedAt', 'updatedBy', 'completedAt', 'unseen', 'assignedAt', 'assignedBy', 'issuer'].indexOf(k) >= 0) return;
        const from = read(k, existing[k]), to = read(k, row[k]);
        if (from !== to) entries.push({ projectId: base.projectId, project: base.project, cardId: base.cardId, card: base.card, action: 'Card changed', field: k, from: from, to: to });
      });
    }
    if (target) {
      entries.push({ projectId: base.projectId, project: base.project, cardId: base.cardId, card: base.card, action: 'Card changed', field: 'project', from: project.name, to: target.name });
      // Parts left behind in the old project lose their link to this task and stay there.
      if (pid) t.rows.forEach(function (r) {
        if (r.projectId !== pid || r.id === row.id || !r.requirements) return;
        const kept = String(r.requirements).split(',').filter(function (x) { return x && x !== row.id; });
        if (kept.join(',') === r.requirements) return;
        r.requirements = kept.join(','); write_(t, r);
        entries.push({ projectId: pid, project: project.name, cardId: r.id, card: r.title, action: 'Card changed', field: 'requirements', from: 'linked to ' + row.title, to: 'unlinked (task moved to ' + target.name + ')' });
      });
    }
    if (seenNow) entries.push({ projectId: base.projectId, project: base.project, cardId: base.cardId, card: base.card, action: 'Card seen' });
    log_(me, entries);
    const out = toCard_(row);
    out.updatedAt = cell_(row.updatedAt);
    out.projectName = target ? (target.id ? target.name : '') : (unfiled ? '' : project.name);
    return out;
  });
}

// Admin-only report: every finished task and the day it was marked Done.
// Tasks finished before completion dates were recorded fall back to their last edit.
function completedTasks() {
  const me = me_();
  need_(me.admin, 'Only an admin can see completed tasks.');
  const names = {};
  table_('Projects').rows.forEach(function (p) { if (canSee_(me, p) && !bool_(p.template)) names[p.id] = p.name; });
  return table_('Cards').rows
    .filter(function (r) { return r.type === 'task' && r.status === 'done' && (!r.projectId || names[r.projectId]); })
    .map(function (r) {
      return { id: r.id, title: r.title, assignee: r.assignee || '', projectName: r.projectId ? names[r.projectId] : 'No project',
        completedAt: r.completedAt || r.updatedAt || '', approx: !r.completedAt };
    });
}

// Clears the "not yet seen" mark on the given tasks. Only the person a task is assigned to
// can do this, which is why each account must be linked to a name. items: [{ pid, id }].
function markSeen(items) {
  const me = me_();
  need_(me.name, 'Your account is not linked to a team name yet. Ask an admin to set it.');
  return locked_(function () {
    const hidden = hidden_(me);
    const t = table_('Cards'), names = {}, entries = [];
    table_('Projects').rows.forEach(function (p) { names[p.id] = p.name; });
    (items || []).forEach(function (it) {
      const r = t.rows.filter(function (x) { return x.id === it.id && String(x.projectId || '') === String(it.pid || ''); })[0];
      if (r && hidden[r.projectId]) return;
      if (!r || r.assignee !== me.name || !bool_(r.unseen)) return;
      setCell_(t, r._row, 'unseen', '');
      entries.push({ projectId: r.projectId, project: names[r.projectId] || '', cardId: r.id, card: r.title, action: 'Card seen' });
    });
    log_(me, entries);
    return entries.length;
  });
}

// Puts the "not yet seen" mark back on tasks. Allowed for the task's own assignee (to undo a
// mistaken click) and for an admin (to raise a task for attention again). items: [{ pid, id }].
function markUnseen(items) {
  const me = me_();
  return locked_(function () {
    const hidden = hidden_(me);
    const t = table_('Cards'), names = {}, entries = [];
    table_('Projects').rows.forEach(function (p) { names[p.id] = p.name; });
    (items || []).forEach(function (it) {
      const r = t.rows.filter(function (x) { return x.id === it.id && String(x.projectId || '') === String(it.pid || ''); })[0];
      if (r && hidden[r.projectId]) return;
      if (!r || r.type !== 'task' || !r.assignee || bool_(r.unseen)) return;
      need_(me.admin || (me.name && me.name === r.assignee), 'Only the assignee or an admin can mark a task as not yet seen.');
      setCell_(t, r._row, 'unseen', true);
      entries.push({ projectId: r.projectId, project: names[r.projectId] || '', cardId: r.id, card: r.title, action: 'Card marked not yet seen' });
    });
    log_(me, entries);
    return entries.length;
  });
}

// One-time, optional: run from the editor to mark your own open tasks as "not yet seen" as well.
// (markExistingTasksUnseen leaves the tasks of whoever runs it alone.)
function markMyTasksUnseen() {
  const me = me_();
  need_(me.name, 'Set your name in the People tab first.');
  return locked_(function () {
    const t = table_('Cards');
    let marked = 0;
    t.rows.forEach(function (r) {
      if (r.type !== 'task' || r.assignee !== me.name || r.status === 'done' || bool_(r.unseen)) return;
      setCell_(t, r._row, 'unseen', true);
      marked++;
    });
    const message = marked + ' of your task' + (marked === 1 ? '' : 's') + ' marked as not yet seen.';
    Logger.log(message);
    return message;
  });
}

// One-time: run from the editor (choose markExistingTasksUnseen, then Run). Marks every task that
// already has an assignee as "not yet seen", so tasks handed out before the mark existed are
// covered too. Skipped: tasks that are Done, and tasks assigned to the person running this.
function markExistingTasksUnseen() {
  const me = me_();
  need_(me.admin, 'Only an admin can run this.');
  return locked_(function () {
    const t = table_('Cards');
    let marked = 0;
    t.rows.forEach(function (r) {
      if (r.type !== 'task' || !r.assignee || r.status === 'done' || r.assignee === me.name || bool_(r.unseen)) return;
      setCell_(t, r._row, 'unseen', true);
      marked++;
    });
    const message = marked + ' task' + (marked === 1 ? '' : 's') + ' marked as not yet seen.' + (me.name ? '' : ' Your own account has no name set, so your own tasks were marked too.');
    Logger.log(message);
    return message;
  });
}

// Admin-only: every Log row for the seven days starting on the given Monday (yyyy-MM-dd).
function weekChanges(start) {
  const me = me_();
  need_(me.admin, 'Only an admin can see weekly changes.');
  start = String(start || '');
  need_(/^\d{4}-\d\d-\d\d$/.test(start), 'Unknown week.');
  const p = start.split('-').map(Number);
  const end = new Date(Date.UTC(p[0], p[1] - 1, p[2] + 6)).toISOString().slice(0, 10);
  return table_('Log').rows.filter(function (r) { return r.when >= start && r.when <= end && (!r.privateTo || String(r.privateTo).toLowerCase() === me.email); }).map(function (r) {
    const o = {};
    Object.keys(r).forEach(function (k) { if (k !== '_row') o[k] = r[k]; });
    return o;
  });
}

// The newest saved copy of one card, or null if it has been deleted. Used when an edit
// dialog opens, so the form starts from current values.
function getCard(pid, id) {
  const me = me_();
  pid = String(pid || '');
  if (pid && hidden_(me)[pid]) return null;
  const r = table_('Cards').rows.filter(function (x) { return x.id === id && String(x.projectId || '') === pid; })[0];
  if (r && !pid && !seesUnfiled_(me, r)) return null;
  return r ? toCard_(r) : null;
}

function deleteCard(pid, id) {
  const me = me_();
  need_(me.canCreate, 'You do not have permission to delete cards. Ask an admin.');
  return locked_(function () {
    let t = table_('Cards');
    pid = String(pid || '');
    const project = pid ? project_(me, pid) : { name: 'No project' };
    const gone = t.rows.filter(function (r) { return r.id === id && String(r.projectId || '') === pid; })[0];
    if (!pid && gone) need_(seesUnfiled_(me, gone), 'That task no longer exists.');
    need_(!(gone && gone.kind === 'documentation'), 'The Documentation card cannot be deleted.');
    const entries = gone ? [{ projectId: pid, project: project.name, cardId: id, card: gone.title, action: 'Card deleted', from: gone.type }] : [];
    // Unlink it from any task first; those tasks stay on the canvas as floaters.
    t.rows.forEach(function (r) {
      if (!pid || r.projectId !== pid || !r.requirements) return;
      const kept = String(r.requirements).split(',').filter(function (x) { return x && x !== id; });
      if (kept.join(',') !== r.requirements) {
        r.requirements = kept.join(','); write_(t, r);
        if (gone) entries.push({ projectId: pid, project: project.name, cardId: r.id, card: r.title, action: 'Card changed', field: 'requirements', from: 'linked to ' + gone.title, to: 'unlinked (requirement deleted)' });
      }
    });
    log_(me, entries);
    t = table_('Cards');
    deleteRows_(t, function (r) { return r.id === id && String(r.projectId || '') === pid; });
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
