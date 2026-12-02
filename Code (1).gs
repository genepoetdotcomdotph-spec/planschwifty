/**
 * PlanBill — PlanSwift-style takeoff + weekly progress billing
 * Backend: Google Apps Script + Google Sheets (+ Drive for the PDF)
 *
 * Setup: New Apps Script project → paste Code.gs + Index.html →
 * Deploy → Web app (Execute as: Me, Access: Anyone) → open URL.
 * The Sheet and Drive folder are created automatically on first run.
 */

const APP_NAME = 'PlanBill';
const SHEET_PROP = 'PLANBILL_SHEET_ID';
const FOLDER_PROP = 'PLANBILL_FOLDER_ID';

const TABS = {
  Plans:    ['planId','name','fileId','pxPerM','page','created'],
  Items:    ['itemId','planId','type','name','bomCode','unit','qty','unitPrice','depth','color','geometry','created'],
  Progress: ['progressId','itemId','weekEnding','qtyDone','remarks','timestamp']
};

/* ---------- entry points ----------
 * 1) Open the web-app URL directly  → serves Index.html (if you added it to the project)
 * 2) GitHub Pages front end → POSTs { action, args } JSON here and gets JSON back
 */
function doGet(e) {
  if (e && e.parameter && e.parameter.action) {
    return handleApi_(e.parameter.action, e.parameter.args ? JSON.parse(e.parameter.args) : []);
  }
  try {
    return HtmlService.createHtmlOutputFromFile('Index')
      .setTitle(APP_NAME)
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  } catch (err) {
    return json_({ ok: true, app: APP_NAME, msg: 'API is live. Paste this URL into the GitHub Pages app (Connect button).' });
  }
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) { return json_({ ok: false, error: 'Bad JSON' }); }
  return handleApi_(body.action, body.args || []);
}

function handleApi_(action, args) {
  const allowed = { listPlans, savePlan, getPlanFile, updatePlanScale, deletePlan, listItems, saveItem, deleteItem, listProgress, saveProgressBatch, getDatabaseUrl };
  if (!allowed[action]) return json_({ ok: false, error: 'Unknown action: ' + action });
  try { return json_({ ok: true, data: allowed[action].apply(null, args) }); }
  catch (err) { return json_({ ok: false, error: String(err && err.message || err) }); }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- storage helpers ---------- */
function getSS_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty(SHEET_PROP);
  let ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create(APP_NAME + ' Database');
    props.setProperty(SHEET_PROP, ss.getId());
  }
  Object.keys(TABS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.appendRow(TABS[name]);
      sh.setFrozenRows(1);
    }
  });
  const def = ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1) ss.deleteSheet(def);
  return ss;
}

function getFolder_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty(FOLDER_PROP);
  let f = null;
  if (id) { try { f = DriveApp.getFolderById(id); } catch (e) { f = null; } }
  if (!f) {
    f = DriveApp.createFolder(APP_NAME + ' Plans');
    props.setProperty(FOLDER_PROP, f.getId());
  }
  return f;
}

function readTab_(name) {
  const sh = getSS_().getSheetByName(name);
  const rows = sh.getDataRange().getValues();
  const head = rows.shift();
  return rows.filter(r => r[0] !== '').map(r => {
    const o = {};
    head.forEach((h, i) => o[h] = r[i]);
    return o;
  });
}

function findRow_(sh, id) {
  const col = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 1).getValues();
  for (let i = 0; i < col.length; i++) if (String(col[i][0]) === String(id)) return i + 2;
  return -1;
}

function uid_(p) { return p + '_' + Utilities.getUuid().slice(0, 8); }

/* ---------- API: plans ---------- */
function listPlans() {
  return readTab_('Plans').map(p => ({ ...p, created: String(p.created) }));
}

function savePlan(payload) {
  // payload: { name, base64, mimeType }
  const folder = getFolder_();
  const blob = Utilities.newBlob(Utilities.base64Decode(payload.base64), payload.mimeType || 'application/pdf', payload.name);
  const file = folder.createFile(blob);
  const plan = { planId: uid_('PLN'), name: payload.name, fileId: file.getId(), pxPerM: '', page: 1, created: new Date() };
  getSS_().getSheetByName('Plans').appendRow(TABS.Plans.map(k => plan[k]));
  plan.created = String(plan.created);
  return plan;
}

function getPlanFile(fileId) {
  const file = DriveApp.getFileById(fileId);
  return { base64: Utilities.base64Encode(file.getBlob().getBytes()), name: file.getName() };
}

function updatePlanScale(planId, pxPerM, page) {
  const sh = getSS_().getSheetByName('Plans');
  const r = findRow_(sh, planId);
  if (r < 0) throw new Error('Plan not found');
  sh.getRange(r, 4).setValue(pxPerM);
  sh.getRange(r, 5).setValue(page || 1);
  return true;
}

function deletePlan(planId) {
  const ss = getSS_();
  const sh = ss.getSheetByName('Plans');
  const r = findRow_(sh, planId);
  if (r > 0) {
    const fileId = sh.getRange(r, 3).getValue();
    try { DriveApp.getFileById(fileId).setTrashed(true); } catch (e) {}
    sh.deleteRow(r);
  }
  // cascade items + progress
  const items = readTab_('Items').filter(i => i.planId === planId);
  items.forEach(i => deleteItem(i.itemId));
  return true;
}

/* ---------- API: takeoff items ---------- */
function listItems(planId) {
  return readTab_('Items').filter(i => i.planId === planId).map(i => ({
    ...i, geometry: safeJson_(i.geometry), created: String(i.created)
  }));
}

function saveItem(item) {
  const sh = getSS_().getSheetByName('Items');
  if (!item.itemId) item.itemId = uid_('ITM');
  item.created = item.created || new Date();
  const row = TABS.Items.map(k => k === 'geometry' ? JSON.stringify(item.geometry || null) : (item[k] == null ? '' : item[k]));
  const r = findRow_(sh, item.itemId);
  if (r > 0) sh.getRange(r, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  item.created = String(item.created);
  return item;
}

function deleteItem(itemId) {
  const ss = getSS_();
  const sh = ss.getSheetByName('Items');
  const r = findRow_(sh, itemId);
  if (r > 0) sh.deleteRow(r);
  const ps = ss.getSheetByName('Progress');
  const vals = ps.getDataRange().getValues();
  for (let i = vals.length - 1; i >= 1; i--) if (String(vals[i][1]) === String(itemId)) ps.deleteRow(i + 1);
  return true;
}

/* ---------- API: weekly progress ---------- */
function listProgress(planId) {
  const ids = new Set(readTab_('Items').filter(i => i.planId === planId).map(i => i.itemId));
  return readTab_('Progress').filter(p => ids.has(p.itemId)).map(p => ({
    ...p, weekEnding: toISO_(p.weekEnding), timestamp: String(p.timestamp)
  }));
}

function saveProgressBatch(entries) {
  // entries: [{itemId, weekEnding:'YYYY-MM-DD', qtyDone, remarks}]
  const sh = getSS_().getSheetByName('Progress');
  const vals = sh.getDataRange().getValues();
  const index = {};
  for (let i = 1; i < vals.length; i++) index[vals[i][1] + '|' + toISO_(vals[i][2])] = i + 1;
  const out = [];
  entries.forEach(e => {
    const key = e.itemId + '|' + e.weekEnding;
    const row = [e.progressId || uid_('PRG'), e.itemId, e.weekEnding, Number(e.qtyDone) || 0, e.remarks || '', new Date()];
    if (index[key]) { row[0] = vals[index[key] - 1][0]; sh.getRange(index[key], 1, 1, row.length).setValues([row]); }
    else sh.appendRow(row);
    out.push({ progressId: row[0], itemId: e.itemId, weekEnding: e.weekEnding, qtyDone: row[3], remarks: row[4] });
  });
  return out;
}

/* ---------- utils ---------- */
function safeJson_(s) { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch (e) { return null; } }
function toISO_(d) {
  if (d instanceof Date) return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(d || '').slice(0, 10);
}
function getDatabaseUrl() { return getSS_().getUrl(); }
