/**
 * Rumah - Google Apps Script backend.
 *
 * Paste this whole file into Extensions > Apps Script of your Rumah Google
 * Sheet, set the Script Properties (see README), run `setup` once, then
 * Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 *
 * Every request must include the household passcode. The Gemini API key
 * stays here in Script Properties and is never sent to the browser.
 */

var SHEETS = {
  members: 'Members',
  locations: 'Locations',
  items: 'Items',
  events: 'Events',
  purchases: 'Purchases',
  receipts: 'Receipts',
  shopping: 'ShoppingList',
  chores: 'Chores',
  choreLog: 'ChoreLog',
  // Food & money (from Daywell)
  expenses: 'Expenses',
  meals: 'Meals',
  weights: 'Weights',
  foods: 'Foods',
  budgets: 'Budgets',
  foodProfiles: 'FoodProfiles',
  bills: 'Bills',
  incomes: 'Incomes',
  // Photos sent with the iPhone Shortcut that wait to be checked in the app (receipts).
  inbox: 'Inbox',
  // Habits, journal, workouts (from Daymark). user_id = member id.
  profiles: 'Profiles',
  habits: 'Habits',
  habit_completions: 'HabitCompletions',
  plans: 'Plans',
  gratitude_entries: 'Gratitude',
  journal_entries: 'Journal',
  daily_checkins: 'Checkins',
  xp_events: 'XpEvents',
  achievements: 'Achievements',
  workout_routines: 'WorkoutRoutines',
  workout_sessions: 'WorkoutSessions',
};

/** Preferred column order when a tab is created. New fields are appended automatically. */
var HEADERS = {
  members: ['id', 'name', 'color'],
  locations: ['id', 'name'],
  items: ['id', 'name', 'brand', 'category', 'locationId', 'unit', 'qty', 'lowThreshold', 'useStep', 'lifetimeDays',
    'bufferDays', 'expiryDate', 'barcode', 'imageUrl', 'defaultStore', 'defaultPrice', 'notes', 'snoozeUntil',
    'archived', 'createdAt', 'ownerId', 'usageMode', 'openedAt', 'paoMonths', 'routine', 'usesPerUnit', 'portionName', 'routineDays',
    'unitKcal', 'unitProteinG', 'unitCarbsG', 'unitFatG', 'nutritionBasis', 'packG', 'servingG',
    'skipTripAt', 'countUses', 'usesPerPack', 'needsDetails', 'receiptNames', 'size'],
  events: ['id', 'itemId', 'type', 'qty', 'memberId', 'at'],
  purchases: ['id', 'date', 'name', 'category', 'qty', 'unitPrice', 'total', 'store', 'itemId', 'receiptId', 'memberId', 'paymentMethod', 'account'],
  receipts: ['id', 'date', 'store', 'total', 'itemCount', 'memberId', 'storeRead', 'fileId'],
  shopping: ['id', 'itemId', 'text', 'qty', 'store', 'addedBy', 'checked', 'createdAt'],
  chores: ['id', 'name', 'area', 'frequencyDays', 'assigneeId', 'rotate', 'lastDone', 'nextDue', 'notes', 'archived'],
  choreLog: ['id', 'choreId', 'memberId', 'at'],
  expenses: ['id', 'ts', 'item', 'merchant', 'category', 'amountSen', 'currency', 'scope', 'memberId', 'notes', 'source',
    'transcript', 'receiptId', 'paymentMethod', 'account', 'location', 'lines'],
  bills: ['id', 'name', 'amountSen', 'category', 'merchant', 'paymentMethod', 'frequency', 'nextDue', 'lastPaid', 'dueDay', 'active',
    'scope', 'memberId', 'notes', 'createdAt'],
  incomes: ['id', 'ts', 'source', 'amountSen', 'paymentMethod', 'scope', 'memberId', 'notes', 'account', 'location'],
  inbox: ['id', 'memberId', 'ts', 'kind', 'store', 'total', 'date', 'fileId'],
  meals: ['id', 'memberId', 'ts', 'mealType', 'foodName', 'servingLabel', 'quantity', 'unit', 'portion', 'kcal', 'proteinG',
    'carbsG', 'fatG', 'nutritionSource', 'confidence', 'note', 'expenseId', 'itemId', 'eventId', 'source', 'transcript', 'components', 'photoUrl',
    'needsReview', 'priceSen'],
  weights: ['id', 'memberId', 'ts', 'weightKg'],
  foods: ['id', 'memberId', 'key', 'name', 'aliases', 'serving', 'kcal', 'proteinG', 'carbsG', 'fatG', 'kcalLow', 'kcalHigh',
    'drink', 'note', 'source', 'servingG', 'pieceG', 'mine', 'ingredients', 'barcode'],
  budgets: ['id', 'memberId', 'category', 'period', 'limitSen'],
  foodProfiles: ['id', 'kcalTarget', 'proteinTarget', 'carbsTarget', 'fatTarget', 'currentWeightKg', 'targetWeightKg',
    'targetWeightDate', 'weightGoal', 'age', 'heightCm', 'gender', 'activityLevel', 'voiceLang', 'aiEnabled', 'keepMealPhotos', 'moneyPrefs'],
  profiles: ['id', 'display_name', 'tz_mode', 'timezone', 'week_start', 'theme', 'date_format', 'time_format',
    'gamification_enabled', 'weekly_goal_days', 'reminders', 'prompts', 'onboarding', 'journal_lock', 'created_at', 'updated_at', 'deleted_at', 'version'],
  habits: ['id', 'user_id', 'name', 'description', 'category', 'icon', 'color', 'frequency_type', 'weekdays', 'weekly_target',
    'target_value', 'target_unit', 'reminder_time', 'start_date', 'archived_at', 'sort_order', 'created_at', 'updated_at', 'deleted_at', 'version', 'item_id'],
  habit_completions: ['id', 'user_id', 'habit_id', 'local_date', 'status', 'value', 'note', 'created_at', 'updated_at', 'deleted_at', 'version'],
  plans: ['id', 'user_id', 'title', 'notes', 'kind', 'plan_date', 'all_day', 'start_time', 'end_time', 'priority', 'category',
    'status', 'completed_at', 'recurrence', 'recurrence_until', 'series_id', 'created_at', 'updated_at', 'deleted_at', 'version'],
  gratitude_entries: ['id', 'user_id', 'local_date', 'grateful_1', 'grateful_2', 'grateful_3', 'person', 'happy_moment', 'learned',
    'achievement', 'free_text', 'created_at', 'updated_at', 'deleted_at', 'version'],
  journal_entries: ['id', 'user_id', 'local_date', 'title', 'body', 'mood', 'created_at', 'updated_at', 'deleted_at', 'version'],
  daily_checkins: ['id', 'user_id', 'local_date', 'morning_mood', 'morning_priority', 'morning_meaningful', 'morning_remember',
    'morning_completed_at', 'evening_mood', 'evening_went_well', 'evening_improve', 'evening_tomorrow', 'evening_completed_at',
    'created_at', 'updated_at', 'deleted_at', 'version'],
  xp_events: ['id', 'user_id', 'event_key', 'kind', 'xp', 'local_date', 'created_at', 'updated_at', 'version'],
  achievements: ['id', 'user_id', 'key', 'earned_on', 'created_at', 'updated_at', 'version'],
  workout_routines: ['id', 'user_id', 'name', 'active', 'days', 'created_at', 'updated_at', 'deleted_at', 'version'],
  workout_sessions: ['id', 'user_id', 'local_date', 'title', 'routine_id', 'day_key', 'log', 'note', 'duration_min', 'finished_at',
    'created_at', 'updated_at', 'deleted_at', 'version'],
};

/** Columns stored as numbers / booleans. Everything else is forced to plain text so
 *  Sheets never turns dates, ids or barcodes into Date objects or scientific notation. */
var NUMERIC = ['qty', 'lowThreshold', 'useStep', 'lifetimeDays', 'bufferDays', 'defaultPrice', 'unitPrice', 'total',
  'itemCount', 'frequencyDays', 'paoMonths', 'usesPerUnit', 'dueDay', 'unitKcal', 'unitProteinG', 'unitCarbsG', 'unitFatG', 'packG',
  // food & money
  'ts', 'amountSen', 'quantity', 'kcal', 'proteinG', 'carbsG', 'fatG', 'weightKg', 'kcalLow', 'kcalHigh', 'servingG', 'pieceG',
  'limitSen', 'kcalTarget', 'proteinTarget', 'carbsTarget', 'fatTarget', 'currentWeightKg', 'targetWeightKg', 'age', 'heightCm',
  // habits & journal
  'version', 'week_start', 'weekly_goal_days', 'weekly_target', 'target_value', 'sort_order', 'value', 'priority', 'mood',
  'morning_mood', 'evening_mood', 'xp', 'duration_min',
  // change stamp (ms) used for incremental sync
  '_u'];
var BOOLEAN = ['archived', 'checked', 'rotate', 'drink', 'mine', 'aiEnabled', 'keepMealPhotos', 'gamification_enabled', 'all_day', 'active', 'needsReview'];

/**
 * Hidden tab that remembers which changes were already applied (by the id the app gives each one).
 * A phone re-sends a batch when the reply got lost on a weak signal; without this, "used 1" would
 * be taken off the stock twice.
 */
var APPLIED_SHEET = 'Applied';
/** Ids older than this are forgotten. */
var APPLIED_KEEP_MS = 14 * 86400000;
/**
 * The field every new row of a table has. A change that only patches a few fields of a row that was
 * deleted on another phone must not bring back a half-empty row, so it is skipped.
 */
var CREATE_FIELD = { items: 'name', events: 'itemId', purchases: 'name', chores: 'name', choreLog: 'choreId', meals: 'foodName', receipts: 'date', inbox: 'fileId' };

/** Hidden tab that remembers deleted rows, so phones can catch up incrementally. */
var DELETED_SHEET = 'Deleted';
/** Deletes older than this are forgotten; a phone that was away longer reloads everything. */
var DELETED_KEEP_MS = 30 * 86400000;

// ---------------------------------------------------------------- HTTP

function doGet() {
  return json_({ ok: true, app: 'Rumah', message: 'Rumah API is running. Connect from the Rumah app.' });
}

function doPost(e) {
  var raw = (e && e.postData && e.postData.contents) || '{}';
  try {
    var body = JSON.parse(raw);
    // The iPhone Shortcut ("Log to Rumah") signs in with a per-person share token, not the passcode,
    // and gets one short line of plain text back to show as a notification.
    if (body && body.action === 'shareMeal') return text_(shareMeal_(body));
    if (!checkPasscode_(body.passcode)) {
      return json_({ ok: false, code: 'AUTH', error: 'Wrong household passcode.' });
    }
    // The app sends a second "backup" request when the first is slow; it skips the slow provider.
    AI_SKIP_ = Array.isArray(body.aiSkip) ? body.aiSkip.map(String) : [];
    switch (body.action) {
      case 'ping':
        return json_({
          ok: true,
          sheetName: SpreadsheetApp.getActive().getName(),
          // hasGemini = "AI scanning is available" (Gemini / Gemma and/or a free backup).
          hasGemini: !!(prop_('GEMINI_API_KEY') || prop_('GITHUB_MODELS_TOKEN') || prop_('GROQ_API_KEY') || prop_('OPENROUTER_API_KEY')),
          hasGeminiKey: !!prop_('GEMINI_API_KEY'),
          hasGemma: !!prop_('GEMINI_API_KEY'),
          hasGithub: !!prop_('GITHUB_MODELS_TOKEN'),
          hasGroq: !!prop_('GROQ_API_KEY'),
          hasOpenRouter: !!prop_('OPENROUTER_API_KEY'),
        });
      case 'pull': {
        // Read under the lock when it is free, so a pull never sees a table half-way through a write.
        // If another request holds it for long, read anyway rather than fail.
        var readLock = LockService.getScriptLock();
        var gotLock = readLock.tryLock(8000);
        try {
          return json_(Object.assign({ ok: true }, readChanges_(body.since)));
        } finally {
          if (gotLock) readLock.releaseLock();
        }
      }
      case 'push': {
        var lock = LockService.getScriptLock();
        lock.waitLock(30000);
        try {
          applyOps_(body.ops || []);
          SpreadsheetApp.flush();
          return json_(Object.assign({ ok: true }, readChanges_(body.since)));
        } finally {
          lock.releaseLock();
        }
      }
      case 'ai':
        if (!body.prompt || !body.schema) throw new Error('ai needs a prompt and a schema.');
        return json_({ ok: true, result: gemini_(String(body.prompt).slice(0, 20000), body.image || null, body.mimeType, body.schema, body.level || 'low') });
      case 'parseReceipt':
        return json_({ ok: true, receipt: parseReceipt_(body.image, body.mimeType) });
      case 'identifyProduct':
        return json_({ ok: true, product: identifyProduct_(body.image, body.mimeType) });
      case 'transcribe':
        return json_(Object.assign({ ok: true }, transcribe_(body.audio, body.mimeType, body.prompt)));
      case 'uploadPhoto':
        return json_(Object.assign({ ok: true }, uploadPhoto_(body.image, body.mimeType, body.name)));
      // A receipt photo: kept without a link, so only sharedPhoto can open it. Its own action, because an
      // older script would share it.
      case 'keepPhoto':
        return json_({ ok: true, fileId: uploadPhoto_(body.image, body.mimeType, body.name, true).fileId });
      case 'sharedPhoto':
        return json_(Object.assign({ ok: true }, sharedPhoto_(body.id)));
      case 'searchProductPhotos':
        return json_({ ok: true, photos: searchProductPhotos_(String(body.query || '')) });
      case 'getNotify':
        return json_({ ok: true, notify: notifySettings_() });
      case 'setNotify':
        return json_({ ok: true, notify: setNotify_(body.notify || {}) });
      case 'testNotify':
        return json_(Object.assign({ ok: true }, sendReminders_(true, body.endpoint)));
      case 'savePushDevice':
        return json_({ ok: true, id: savePushDevice_(body.subscription, body.memberId, body.label), notify: notifySettings_() });
      case 'removePushDevice':
        removePushDevice_(body.endpoint || body.id || '');
        return json_({ ok: true, notify: notifySettings_() });
      case 'saveForecast':
        saveForecast_(body.rows || []);
        return json_({ ok: true });
      case 'setShareToken':
        return json_(Object.assign({ ok: true }, setShareToken_(body.memberId, body.token)));
      case 'shareStatus':
        return json_(Object.assign({ ok: true }, shareStatus_(body.memberId)));
      default:
        return json_({ ok: false, error: 'Unknown action: ' + body.action });
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function text_(s) {
  return ContentService.createTextOutput(String(s)).setMimeType(ContentService.MimeType.TEXT);
}

function prop_(key) {
  return PropertiesService.getScriptProperties().getProperty(key);
}

function checkPasscode_(given) {
  var expected = prop_('PASSCODE');
  if (!expected) throw new Error('PASSCODE is not set in Script Properties.');
  given = String(given || '');
  if (given.length !== expected.length) return false;
  var diff = 0;
  for (var i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------- Sheets I/O

function getSheet_(table, create) {
  var name = SHEETS[table];
  if (!name) throw new Error('Unknown table: ' + table);
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(name);
  if (!sh && create) {
    sh = ss.insertSheet(name);
    var headers = HEADERS[table] || ['id'];
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    for (var c = 0; c < headers.length; c++) formatColumn_(sh, c + 1, headers[c]);
  }
  return sh;
}

function formatColumn_(sh, col, name) {
  if (NUMERIC.indexOf(name) >= 0 || BOOLEAN.indexOf(name) >= 0) return;
  sh.getRange(1, col, sh.getMaxRows(), 1).setNumberFormat('@');
}

function cellOut_(v, tz) {
  if (v instanceof Date) {
    // Safety net in case a cell was auto-converted to a date.
    var hasTime = v.getHours() || v.getMinutes() || v.getSeconds();
    return hasTime ? v.toISOString() : Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  }
  return v;
}

/** All rows of a table, or (with `since`) only rows whose change stamp is newer. */
function readTable_(table, since) {
  var sh = getSheet_(table, false);
  if (!sh) return [];
  var lastRow = sh.getLastRow();
  var lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  var values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var uCol = headers.indexOf('_u');
  if (since && uCol < 0) return [];
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    if (since && !(Number(values[r][uCol]) > since)) continue;
    var row = {};
    var empty = true;
    for (var c = 0; c < headers.length; c++) {
      var key = headers[c];
      if (!key) continue;
      var v = values[r][c];
      if (v === '' || v === null) continue;
      row[key] = cellOut_(v, tz);
      empty = false;
    }
    if (!empty && row.id) rows.push(row);
  }
  return rows;
}

function readAll_() {
  var out = {};
  for (var t in SHEETS) out[t] = readTable_(t);
  return out;
}

/**
 * What a phone needs to catch up. Without `since` (or if it is older than the
 * delete log) everything is returned with full: true. Otherwise only rows
 * changed after `since`, plus ids deleted after it. Tables that haven't
 * changed since then are skipped without being read.
 */
function readChanges_(since) {
  var now = Date.now();
  since = Number(since) || 0;
  if (!since || since < now - DELETED_KEEP_MS + 86400000) return { tables: readAll_(), deleted: [], now: now, full: true };
  var stamps = tableStamps_();
  var out = {};
  for (var t in SHEETS) {
    if (stamps[t] !== undefined && stamps[t] <= since) continue;
    var rows = readTable_(t, since);
    if (rows.length) out[t] = rows;
  }
  return { tables: out, deleted: readDeleted_(since), now: now, full: false };
}

/** Last change time per table, kept in Script Properties so unchanged tabs can be skipped. */
function tableStamps_() {
  try { return JSON.parse(prop_('TABLE_STAMPS') || '{}'); } catch (e) { return {}; }
}

function touchTables_(tables, when) {
  var props = PropertiesService.getScriptProperties();
  var stamps = tableStamps_();
  tables.forEach(function (t) { stamps[t] = when; });
  props.setProperty('TABLE_STAMPS', JSON.stringify(stamps));
}

function deletedSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(DELETED_SHEET);
  if (!sh) {
    sh = ss.insertSheet(DELETED_SHEET);
    sh.getRange(1, 1, 1, 3).setValues([['table', 'id', '_u']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), 2).setNumberFormat('@');
    sh.hideSheet();
  }
  return sh;
}

function readDeleted_(since) {
  var sh = SpreadsheetApp.getActive().getSheetByName(DELETED_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var values = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    if (Number(values[i][2]) > since) out.push({ table: String(values[i][0]), id: String(values[i][1]) });
  }
  return out;
}

function appliedSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(APPLIED_SHEET);
  if (!sh) {
    sh = ss.insertSheet(APPLIED_SHEET);
    sh.getRange(1, 1, 1, 2).setValues([['oid', '_u']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), 1).setNumberFormat('@');
    sh.hideSheet();
  }
  return sh;
}

/** Ids of changes already applied, as a lookup. */
function readApplied_() {
  var seen = {};
  var sh = SpreadsheetApp.getActive().getSheetByName(APPLIED_SHEET);
  if (!sh || sh.getLastRow() < 2) return seen;
  var values = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < values.length; i++) if (values[i][0] !== '') seen[String(values[i][0])] = true;
  return seen;
}

function logApplied_(ids, when) {
  if (!ids.length) return;
  var sh = appliedSheet_();
  sh.getRange(sh.getLastRow() + 1, 1, ids.length, 2).setValues(ids.map(function (id) { return [id, when]; }));
  // Forget old ids now and then so the tab stays small.
  if (sh.getLastRow() > 6000) {
    var values = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
    var keep = values.filter(function (r) { return Number(r[1]) > when - APPLIED_KEEP_MS; });
    if (keep.length) sh.getRange(2, 1, keep.length, 2).setValues(keep);
    if (values.length > keep.length) sh.getRange(2 + keep.length, 1, values.length - keep.length, 2).clearContent();
  }
}

function logDeletes_(list, when) {
  if (!list.length) return;
  var sh = deletedSheet_();
  sh.getRange(sh.getLastRow() + 1, 1, list.length, 3).setValues(list.map(function (d) { return [d.table, d.id, when]; }));
  // Forget old deletes now and then so the tab stays small.
  if (sh.getLastRow() > 3000) {
    var values = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues();
    var keep = values.filter(function (r) { return Number(r[2]) > when - DELETED_KEEP_MS; });
    if (keep.length) sh.getRange(2, 1, keep.length, 3).setValues(keep);
    if (values.length > keep.length) sh.getRange(2 + keep.length, 1, values.length - keep.length, 3).clearContent();
  }
}

/**
 * Simple trigger: when someone edits a tab by hand, stamp the row so phones
 * pick the change up on their next sync. (Deleting rows by hand is picked up
 * by the full reload every 12 hours.)
 */
function onEdit(e) {
  try {
    var sh = e.range.getSheet();
    var table = null;
    for (var t in SHEETS) if (SHEETS[t] === sh.getName()) table = t;
    if (!table || e.range.getLastRow() < 2) return;
    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var uCol = headers.indexOf('_u');
    if (uCol < 0) {
      uCol = headers.length;
      sh.getRange(1, uCol + 1).setValue('_u').setFontWeight('bold');
    }
    if (e.range.getColumn() === uCol + 1 && e.range.getNumColumns() === 1) return;
    var first = Math.max(2, e.range.getRow());
    var n = e.range.getLastRow() - first + 1;
    var now = Date.now();
    var stamps = [];
    for (var i = 0; i < n; i++) stamps.push([now]);
    sh.getRange(first, uCol + 1, n, 1).setValues(stamps);
    touchTables_([table], now);
  } catch (err) {
    // Never block typing in the Sheet.
  }
}

function cellIn_(key, v) {
  if (v === undefined || v === null) return '';
  if (NUMERIC.indexOf(key) >= 0) {
    if (v === '') return '';
    var n = Number(v);
    return isFinite(n) ? n : '';
  }
  if (BOOLEAN.indexOf(key) >= 0) return v === true || v === 'true' || v === 'TRUE';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/**
 * Apply ops in memory per table, then write back only the changed rows. Every
 * changed row gets a `_u` stamp (ms) and deletes are logged, which is what
 * lets phones sync incrementally.
 */
function applyOps_(ops) {
  var stamp = Date.now();
  var removed = [];
  var touched = [];
  var byTable = {};
  // Changes this Sheet has already applied (the phone sent them again): skip them.
  var seen = ops.some(function (op) { return op && op.oid; }) ? readApplied_() : {};
  var done = [];
  ops.forEach(function (op) {
    if (!SHEETS[op.table]) throw new Error('Unknown table: ' + op.table);
    if (op.oid && seen[String(op.oid)]) return;
    if (op.oid) seen[String(op.oid)] = true; // also drops a repeat inside one batch
    (byTable[op.table] = byTable[op.table] || []).push(op);
  });

  try {
    applyByTable_(byTable, stamp, removed, touched, done);
  } finally {
    // Also when a later tab failed: what was written is remembered, so the retry does not repeat it.
    logApplied_(done, stamp);
    logDeletes_(removed.filter(function (d) { return touched.indexOf(d.table) >= 0; }), stamp);
    if (touched.length) touchTables_(touched, stamp);
  }
}

function applyByTable_(byTable, stamp, removed, touched, done) {
  for (var table in byTable) {
    var sh = getSheet_(table, true);
    if (sh.getLastRow() === 0) {
      var hdr = HEADERS[table] || ['id'];
      sh.getRange(1, 1, 1, hdr.length).setValues([hdr]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    var lastRow = sh.getLastRow();
    var lastCol = Math.max(sh.getLastColumn(), 1);
    var all = sh.getRange(1, 1, Math.max(lastRow, 1), lastCol).getValues();
    var headers = all[0].map(String);
    var data = all.slice(1);
    var originalRows = data.length;
    var idCol = headers.indexOf('id');
    if (idCol < 0) throw new Error('Sheet ' + SHEETS[table] + ' has no "id" column.');

    var index = {};
    data.forEach(function (row, i) {
      if (row[idCol] !== '') index[String(row[idCol])] = i;
    });

    var colOf = function (key) {
      var c = headers.indexOf(key);
      if (c < 0) {
        headers.push(key);
        c = headers.length - 1;
        data.forEach(function (row) { if (row) row.push(''); }); // (a deleted row is null until the rewrite)
        sh.getRange(1, c + 1).setValue(key).setFontWeight('bold');
        formatColumn_(sh, c + 1, key);
      }
      return c;
    };

    var deleted = false;
    var dirty = {};
    var uCol = colOf('_u');
    byTable[table].forEach(function (op) {
      if (op.t === 'upsert') {
        var id = String(op.row.id);
        var i = index[id];
        if (i === undefined) {
          // A patch for a row that is gone (deleted elsewhere): don't create a half-empty row.
          var need = CREATE_FIELD[table];
          if (need && (op.row[need] === undefined || op.row[need] === null || op.row[need] === '')) return;
          var fresh = headers.map(function () { return ''; });
          data.push(fresh);
          i = data.length - 1;
          index[id] = i;
        }
        for (var key in op.row) {
          if (key === '_u') continue;
          var c = colOf(key);
          while (data[i].length < headers.length) data[i].push('');
          data[i][c] = cellIn_(key, op.row[key]);
        }
        while (data[i].length < headers.length) data[i].push('');
        data[i][uCol] = stamp;
        dirty[i] = true;
      } else if (op.t === 'inc') {
        var j = index[String(op.id)];
        if (j === undefined) return;
        var fc = colOf(op.field);
        while (data[j].length < headers.length) data[j].push('');
        var cur = Number(data[j][fc]) || 0;
        data[j][fc] = Math.round((cur + Number(op.delta || 0)) * 10000) / 10000;
        data[j][uCol] = stamp;
        dirty[j] = true;
      } else if (op.t === 'delete') {
        var k = index[String(op.id)];
        removed.push({ table: table, id: String(op.id) });
        if (k === undefined) return;
        data[k] = null;
        delete index[String(op.id)];
        deleted = true;
      }
    });
    var ids = byTable[table].map(function (op) { return op.oid; }).filter(function (x) { return !!x; }).map(String);
    var finish = function () {
      touched.push(table);
      for (var n = 0; n < ids.length; n++) done.push(ids[n]);
    };

    if (deleted) {
      // Rows shift up: rewrite the table. Write the new rows first and only then clear what is left
      // over at the bottom, so a failed write can never leave the tab empty.
      data = data.filter(function (row) { return row !== null; });
      data.forEach(function (row) { while (row.length < headers.length) row.push(''); });
      if (data.length > 0) sh.getRange(2, 1, data.length, headers.length).setValues(data);
      if (originalRows > data.length) sh.getRange(2 + data.length, 1, originalRows - data.length, headers.length).clearContent();
      finish();
      continue;
    }

    // Otherwise write only the rows that changed, in as few calls as possible.
    var idx = Object.keys(dirty).map(Number).sort(function (a, b) { return a - b; });
    if (!idx.length) { finish(); continue; }
    var runs = [];
    idx.forEach(function (n) {
      var last = runs[runs.length - 1];
      if (last && n === last[1] + 1) last[1] = n;
      else runs.push([n, n]);
    });
    if (runs.length > 8) runs = [[idx[0], idx[idx.length - 1]]]; // one block from first to last change
    runs.forEach(function (run) {
      var block = data.slice(run[0], run[1] + 1);
      block.forEach(function (row) { while (row.length < headers.length) row.push(''); });
      sh.getRange(run[0] + 2, 1, block.length, headers.length).setValues(block);
    });
    finish();
  }
}

// ---------------------------------------------------------------- Gemini

var DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';

function modelVersion_(id) {
  var m = String(id).match(/^gemini-([\d.]+)/);
  return m ? parseFloat(m[1]) : 0;
}

/**
 * Flash models to try, best first: GEMINI_MODEL (if set to a current 3.x+
 * model), then every available Flash model ranked newest / non-lite /
 * non-preview first. The ranking is cached for 6 hours.
 * Old values such as gemini-2.5-flash are ignored because Google retired them.
 */
function modelCandidates_(key) {
  var cache = CacheService.getScriptCache();
  var ranked = null;
  try { ranked = JSON.parse(cache.get('gemini_models') || 'null'); } catch (e) {}
  if (!ranked) {
    ranked = rankGeminiModels_(key);
    if (ranked.length) cache.put('gemini_models', JSON.stringify(ranked), 21600);
  }
  var list = [];
  var configured = prop_('GEMINI_MODEL');
  if (configured && modelVersion_(configured) >= 3) list.push(configured);
  ranked.concat([DEFAULT_GEMINI_MODEL]).forEach(function (m) { if (list.indexOf(m) < 0) list.push(m); });
  return list;
}

/** Thinking settings: Gemini 3+ uses thinkingLevel; 2.5 uses thinkingBudget. */
function thinkingFor_(model, level) {
  return modelVersion_(model) >= 3 ? { thinkingLevel: level } : { thinkingBudget: 0 };
}

/** Default time limits for one AI request (backend side; the app also has its own timeout). */
var AI_BUDGET_MS = 50000;
/** Text-only tasks (nutrition suggestions, meal builder): fast models first, about 20 s at most. */
var AI_TEXT_BUDGET_MS = 20000;
/** Photo scans (meal, receipt, product): about 25 s at most. */
var AI_VISION_BUDGET_MS = 25000;
/** Providers to skip for this request (set per request in doPost, e.g. ['Gemini']). */
var AI_SKIP_ = [];
/** A model that takes longer than this is treated as busy for 10 minutes, so later requests skip it. */
var AI_SLOW_MS = 20000;
var GOOGLE_AI_URL = 'https://generativelanguage.googleapis.com/v1beta';
var DEFAULT_GEMINI_LITE = 'gemini-3.5-flash-lite';

function elapsed_(req) {
  return Date.now() - req.started;
}

/** Milliseconds this request may still use. */
function timeLeft_(req) {
  return (req.deadline || AI_BUDGET_MS) - elapsed_(req);
}

/**
 * Which providers to try, in order, and the latest moment (ms since the request started) each may
 * still start. Pure, so it can be tested. `have` says which keys exist: { gemini, groq, openrouter, github }.
 *  - Text: Groq (about 1 s) -> Gemini Flash-Lite -> OpenRouter free -> Gemini Flash -> Gemma -> GitHub.
 *  - Photos: Gemini Flash-Lite (about 4 s) -> Gemini Flash -> OpenRouter free vision -> Groq two-step
 *    -> Gemma -> GitHub.
 * Apps Script cannot cancel a fetch that is under way, so the "timeouts" are start limits plus
 * marking slow models busy: a model that was slow once is skipped for the next 10 minutes.
 */
function aiPlan_(hasImage, have) {
  var plan = hasImage
    ? [['Gemini Lite', 'gemini', 0], ['Gemini', 'gemini', 10000], ['OpenRouter', 'openrouter', 16000],
       ['Groq', 'groq', 19000], ['Gemma', 'gemini', 21000], ['GitHub Models', 'github', 22000]]
    : [['Groq', 'groq', 0], ['Gemini Lite', 'gemini', 8000], ['OpenRouter', 'openrouter', 12000],
       ['Gemini', 'gemini', 15000], ['Gemma', 'gemini', 17000], ['GitHub Models', 'github', 18000]];
  return plan
    .filter(function (p) { return !!(have && have[p[1]]); })
    .map(function (p) { return { name: p[0], before: p[2] }; });
}

/** True if a provider is skipped by a request's aiSkip list ('Gemini' also skips 'Gemini Lite'). */
function aiSkipped_(name, skip) {
  return (skip || []).some(function (s) { return s && (name === s || name.indexOf(s + ' ') === 0); });
}

/**
 * Calls the AI with an optional image + prompt and returns JSON shaped like `schema`.
 * `level` is the Gemini thinking level ('minimal' for quick reads, 'low' for receipts and meals).
 * Free and resilient: providers are tried in the order of aiPlan_ until one gives valid JSON.
 * Busy or slow models are skipped for a few minutes, and fallbacks that would start too late are
 * skipped, so text answers come back in a few seconds and photo scans in under about 25 s.
 */
function gemini_(prompt, imageBase64, mimeType, schema, level) {
  var key = prop_('GEMINI_API_KEY');
  var ghToken = prop_('GITHUB_MODELS_TOKEN');
  var groqKey = prop_('GROQ_API_KEY');
  var orKey = prop_('OPENROUTER_API_KEY');
  if (!key && !ghToken && !groqKey && !orKey) {
    throw new Error('No AI key yet. Add GEMINI_API_KEY (or a free GROQ_API_KEY / OPENROUTER_API_KEY) in Script Properties.');
  }
  var vision = !!imageBase64;
  var req = {
    prompt: prompt,
    image: imageBase64 || null,
    mime: mimeType || 'image/jpeg',
    schema: schema,
    level: level || 'low',
    started: Date.now(),
    deadline: vision ? AI_VISION_BUDGET_MS : AI_TEXT_BUDGET_MS,
    slowMs: vision ? 12000 : 8000,
  };
  var runners = {
    'Gemini Lite': function () { return geminiTier_(key, req, 'lite'); },
    'Gemini': function () { return geminiTier_(key, req, 'full'); },
    'Gemma': function () { return gemma_(key, req); },
    'GitHub Models': function () { return githubModels_(ghToken, req); },
    'OpenRouter': function () { return openrouter_(orKey, req); },
    'Groq': function () { return groqReq_(groqKey, req); },
  };
  var plan = aiPlan_(vision, { gemini: !!key, groq: !!groqKey, openrouter: !!orKey, github: !!ghToken });
  var errors = [];
  for (var i = 0; i < plan.length; i++) {
    var s = plan[i];
    if (aiSkipped_(s.name, AI_SKIP_)) {
      errors.push(s.name + ': skipped for this backup request');
      continue;
    }
    if (s.before && elapsed_(req) > s.before) {
      errors.push(s.name + ': skipped, out of time');
      continue;
    }
    var t0 = Date.now();
    try {
      var out = runners[s.name]();
      CacheService.getScriptCache().put('ai_last_timing', s.name + ' ' + (Date.now() - t0) + ' ms, total ' + elapsed_(req) + ' ms', 21600);
      return out;
    } catch (e) {
      errors.push(String((e && e.message) || e).slice(0, 240) + ' [' + ((Date.now() - t0) / 1000).toFixed(1) + ' s]');
    }
  }
  var tip = groqKey || orKey ? '' : ' Tip: add a free GROQ_API_KEY or OPENROUTER_API_KEY in Script Properties as a backup.';
  throw new Error('The AI is busy right now. Please try again in a minute.' + tip + ' (' + errors.join(' | ') + ')');
}

/** One generateContent call on the Gemini API (Gemini or Gemma). Never throws; returns { code, text }. */
function googleGenerate_(key, model, req, gen, text) {
  var parts = (req.image ? [{ inline_data: { mime_type: req.mime, data: req.image } }] : []).concat([{ text: text || req.prompt }]);
  try {
    var res = UrlFetchApp.fetch(GOOGLE_AI_URL + '/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': key },
      payload: JSON.stringify({ contents: [{ parts: parts }], generationConfig: gen }),
      muteHttpExceptions: true,
    });
    return { code: res.getResponseCode(), text: res.getContentText() };
  } catch (e) {
    // Network error or Apps Script fetch timeout: treat like a busy model.
    return { code: 504, text: String((e && e.message) || e) };
  }
}

/** The answer text of a generateContent reply (skipping thought-summary parts). */
function googleText_(body) {
  try {
    var data = JSON.parse(body);
    var parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    var part = parts.filter(function (p) { return p.text && !p.thought; }).pop();
    return part ? part.text : '';
  } catch (e) {
    return '';
  }
}

function isBusyCode_(code) {
  return code === 429 || code === 500 || code === 502 || code === 503 || code === 504;
}

function isGoneReply_(code, text) {
  return code === 404 || (code === 400 && /not found|deprecat|retired|no longer|decommission|not supported for generateContent/i.test(text));
}

/** Flash-Lite models (fast, big free quota) or full Flash models, best first. */
function geminiTierModels_(key, tier) {
  var all = modelCandidates_(key);
  var lite = all.filter(function (m) { return /lite/.test(m); });
  if (tier === 'lite') return lite.length ? lite : [DEFAULT_GEMINI_LITE];
  return all.filter(function (m) { return !/lite/.test(m); });
}

/**
 * Gemini with a response schema. 'lite' = Flash-Lite (seconds), 'full' = Flash with minimal thinking
 * (Flash with more thinking has taken minutes when Google is busy). At most 2 Lite / 1 Flash model.
 */
function geminiTier_(key, req, tier) {
  var cache = CacheService.getScriptCache();
  var pool = geminiTierModels_(key, tier);
  var fresh = req.ignoreBusy ? pool : pool.filter(function (m) { return !cache.get('gemini_busy_' + m); });
  if (!fresh.length) throw new Error('Gemini ' + (tier === 'lite' ? 'Flash-Lite' : 'Flash') + ': busy a moment ago.');
  var list = fresh.slice(0, tier === 'lite' ? 2 : 1);
  var lastError = 'Gemini: no model available';
  for (var i = 0; i < list.length; i++) {
    if (i > 0 && timeLeft_(req) < 10000) break; // leave time for the backups
    var model = list[i];
    var level = tier === 'full' || !req.image ? 'minimal' : req.level;
    var gen = {
      temperature: 0.1,
      // Thinking counts too, and a photo with many foods or lines gives a long answer.
      maxOutputTokens: 8192,
      responseMimeType: 'application/json',
      responseSchema: req.schema,
      thinkingConfig: thinkingFor_(model, level),
    };
    var t0 = Date.now();
    var r = googleGenerate_(key, model, req, gen);
    if (r.code === 400 && /thinking/i.test(r.text)) {
      delete gen.thinkingConfig; // this model doesn't accept the setting; use its default
      r = googleGenerate_(key, model, req, gen);
    }
    if (Date.now() - t0 > (req.slowMs || AI_SLOW_MS)) cache.put('gemini_busy_' + model, '1', 600); // too slow: skip it for a while
    if (r.code === 200) {
      var parsed = parseLoose_(googleText_(r.text));
      if (parsed && typeof parsed === 'object') {
        cache.put('gemini_last_model', model, 21600);
        cache.put('ai_last_model', model, 21600);
        return parsed;
      }
      lastError = 'Gemini returned no readable result (' + model + ').';
      continue;
    }
    lastError = 'Gemini error ' + r.code + ' (' + model + '): ' + r.text.slice(0, 200);
    if (isBusyCode_(r.code)) cache.put('gemini_busy_' + model, '1', 600);
    else if (isGoneReply_(r.code, r.text)) cache.remove('gemini_models');
    else break; // e.g. bad key or a photo it refused: let the next provider try
  }
  throw new Error(lastError);
}

// ---------------------------------------------------------------- Gemma (same free key)

var GEMMA_DEFAULTS = ['gemma-3-27b-it', 'gemma-3-12b-it'];

/**
 * Gemma models on the Gemini API key, best first (newest version, then largest). For photos only
 * vision-capable ones (Gemma 3n and 1B are text-only). The list is cached for 6 hours.
 */
function gemmaModels_(key, vision) {
  var cache = CacheService.getScriptCache();
  var list = null;
  try { list = JSON.parse(cache.get('gemma_models') || 'null'); } catch (e) {}
  if (!list) {
    list = [];
    try {
      var res = UrlFetchApp.fetch(GOOGLE_AI_URL + '/models?pageSize=200', { headers: { 'x-goog-api-key': key }, muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        list = (JSON.parse(res.getContentText()).models || [])
          .map(function (m) { return { id: String(m.name).replace('models/', ''), methods: m.supportedGenerationMethods || [] }; })
          .filter(function (m) { return /^gemma-/.test(m.id) && /-it\b/.test(m.id) && m.methods.indexOf('generateContent') >= 0; })
          .map(function (m) {
            var v = parseFloat((m.id.match(/^gemma-(\d+(?:\.\d+)?)/) || [])[1]) || 0;
            var size = parseFloat((m.id.replace(/^gemma-[\d.]+n?/, '').match(/(\d+(?:\.\d+)?)b/) || [])[1]) || 0;
            var textOnly = /^gemma-[\d.]+n-/.test(m.id) || /-1b-/.test(m.id);
            return { id: m.id, score: v * 1000 + size, vision: !textOnly };
          })
          .sort(function (a, b) { return b.score - a.score; });
        if (list.length) cache.put('gemma_models', JSON.stringify(list), 21600);
      }
    } catch (e) {}
  }
  var ids = list.filter(function (m) { return !vision || m.vision; }).map(function (m) { return m.id; });
  return ids.length ? ids : GEMMA_DEFAULTS.slice();
}

/** Gemma: no schema / system / thinking settings, so JSON is asked for in the prompt and parsed leniently. */
function gemma_(key, req) {
  var cache = CacheService.getScriptCache();
  var all = gemmaModels_(key, !!req.image);
  var fresh = req.ignoreBusy ? all : all.filter(function (m) { return !cache.get('gemini_busy_' + m); });
  if (!fresh.length) throw new Error('Gemma: busy a moment ago.');
  var text = req.prompt + jsonInstruction_(req.schema);
  var lastError = 'Gemma: no model available';
  var list = fresh.slice(0, 2);
  for (var i = 0; i < list.length; i++) {
    if (i > 0 && timeLeft_(req) < 8000) break;
    var model = list[i];
    var t0 = Date.now();
    var r = googleGenerate_(key, model, req, { temperature: 0.1, maxOutputTokens: 4096 }, text);
    if (Date.now() - t0 > (req.slowMs || AI_SLOW_MS)) cache.put('gemini_busy_' + model, '1', 600); // too slow: skip it for a while
    if (r.code === 200) {
      var obj = parseLoose_(googleText_(r.text));
      if (obj && typeof obj === 'object') {
        cache.put('ai_last_model', model, 21600);
        return coerceToSchema_(unwrapForSchema_(obj, req.schema), req.schema);
      }
      lastError = 'Gemma returned no readable JSON (' + model + ').';
      continue;
    }
    lastError = 'Gemma error ' + r.code + ' (' + model + '): ' + r.text.slice(0, 200);
    if (isBusyCode_(r.code)) cache.put('gemini_busy_' + model, '1', 600);
    else if (isGoneReply_(r.code, r.text)) cache.remove('gemma_models');
    else break;
  }
  throw new Error(lastError);
}

// ---------------------------------------------------------------- GitHub Models (free backup AI)

var GITHUB_MODELS_URL = 'https://models.github.ai/inference/chat/completions';

/** One GitHub Models chat call. Never throws; returns { code, body }. */
function githubFetch_(url, token, payload) {
  try {
    var res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + String(token).trim(), Accept: 'application/json' },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
      followRedirects: false,
    });
    return { code: res.getResponseCode(), body: res.getContentText() };
  } catch (e) {
    return { code: 0, body: String((e && e.message) || e) };
  }
}

function githubParse_(body) {
  try { return parseLoose_(JSON.parse(body).choices[0].message.content || ''); } catch (e) { return null; }
}

/** GitHub Models (OpenAI format). Needs GITHUB_MODELS_TOKEN: a fine-grained PAT with Models: read. */
function githubModels_(token, req) {
  var cache = CacheService.getScriptCache();
  var models = [];
  [prop_('GITHUB_MODEL'), 'openai/gpt-4.1-mini', 'openai/gpt-4o-mini'].forEach(function (m) {
    if (m && models.indexOf(m) < 0) models.push(m);
  });
  var fresh = req.ignoreBusy ? models : models.filter(function (m) { return !cache.get('gh_busy_' + m); });
  if (!fresh.length) throw new Error('GitHub Models: rate limited a moment ago.');
  var text = req.prompt + jsonInstruction_(req.schema);
  var content = req.image
    ? [{ type: 'text', text: text }, { type: 'image_url', image_url: { url: 'data:' + req.mime + ';base64,' + req.image } }]
    : text;
  var lastError = 'GitHub Models: no model available';
  var list = fresh.slice(0, 2);
  for (var i = 0; i < list.length; i++) {
    if (i > 0 && timeLeft_(req) < 8000) break;
    var m = list[i];
    var payload = {
      model: m,
      temperature: 0.1,
      max_tokens: 4096,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You are a careful assistant that replies with one JSON object only.' },
        { role: 'user', content: content },
      ],
    };
    var r = githubFetch_(GITHUB_MODELS_URL, token, payload);
    var obj = r.code === 200 ? githubParse_(r.body) : null;
    var code = r.code;
    var body = r.body;
    if (obj && typeof obj === 'object') {
      cache.put('ai_last_model', 'github:' + m, 21600);
      return coerceToSchema_(unwrapForSchema_(obj, req.schema), req.schema);
    }
    if (code === 200) {
      lastError = (i > 0 ? lastError + ' | ' : '') + 'GitHub Models (' + m + ') gave an unreadable reply: ' + body.slice(0, 300);
      continue;
    }
    lastError = (i > 0 ? lastError + ' | ' : '') + 'GitHub Models error ' + code + ' (' + m + '): ' + body.slice(0, 300);
    if (code === 401) {
      throw new Error('GitHub Models token was rejected (401). Check GITHUB_MODELS_TOKEN: a fine-grained token with Models: read.');
    }
    if (code === 429) cache.put('gh_busy_' + m, '1', 600);
    else if (code >= 500) cache.put('gh_busy_' + m, '1', 300);
  }
  throw new Error(lastError);
}

// ---------------------------------------------------------------- OpenRouter free models (free backup AI)

var OPENROUTER_URL = 'https://openrouter.ai/api/v1';

/**
 * Free (":free", $0) OpenRouter models, best first. For photos only ones that take images.
 * The list comes from OpenRouter (it changes often) and is cached for 6 hours.
 */
function openrouterModels_(vision) {
  var cache = CacheService.getScriptCache();
  var list = null;
  try { list = JSON.parse(cache.get('openrouter_models') || 'null'); } catch (e) {}
  if (!list) {
    list = [];
    try {
      var res = UrlFetchApp.fetch(OPENROUTER_URL + '/models', { muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        list = (JSON.parse(res.getContentText()).data || [])
          .filter(function (m) {
            var p = m.pricing || {};
            return /:free$/.test(m.id) && Number(p.prompt || 0) === 0 && Number(p.completion || 0) === 0;
          })
          .map(function (m) {
            var inputs = (m.architecture && m.architecture.input_modalities) || [];
            var id = m.id;
            var score = 0;
            if (/gemini|gemma|qwen.*vl|qwen3|llama-4|mistral-small|pixtral|gpt-oss|deepseek|kimi/i.test(id)) score += 50;
            var size = parseFloat((id.match(/(\d+(?:\.\d+)?)b\b/i) || [])[1]) || 20;
            score += Math.min(size, 120) / 4;
            return { id: id, vision: inputs.indexOf('image') >= 0, score: score };
          })
          .sort(function (a, b) { return b.score - a.score; });
        if (list.length) cache.put('openrouter_models', JSON.stringify(list), 21600);
      }
    } catch (e) {}
  }
  var ids = [];
  var add = function (m) { if (m && ids.indexOf(m) < 0) ids.push(m); };
  add(prop_(vision ? 'OPENROUTER_VISION_MODEL' : 'OPENROUTER_MODEL'));
  list.filter(function (m) { return !vision || m.vision; }).forEach(function (m) { add(m.id); });
  return ids;
}

/** OpenRouter (OpenAI format), free models only. Needs OPENROUTER_API_KEY (free, no card). */
function openrouter_(key, req) {
  var cache = CacheService.getScriptCache();
  var all = openrouterModels_(!!req.image);
  if (!all.length) throw new Error('OpenRouter: no free ' + (req.image ? 'vision ' : '') + 'model is available right now.');
  var fresh = req.ignoreBusy ? all : all.filter(function (m) { return !cache.get('or_busy_' + m); });
  if (!fresh.length) throw new Error('OpenRouter: busy a moment ago.');
  var text = req.prompt + jsonInstruction_(req.schema);
  var content = req.image
    ? [{ type: 'text', text: text }, { type: 'image_url', image_url: { url: 'data:' + req.mime + ';base64,' + req.image } }]
    : text;
  var lastError = 'OpenRouter: no model available';
  var list = fresh.slice(0, req.image ? 2 : 3);
  for (var i = 0; i < list.length; i++) {
    if (i > 0 && timeLeft_(req) < 8000) break;
    var m = list[i];
    var t0 = Date.now();
    var code = 0;
    var body = '';
    try {
      var res = UrlFetchApp.fetch(OPENROUTER_URL + '/chat/completions', {
        method: 'post',
        contentType: 'application/json',
        headers: {
          Authorization: 'Bearer ' + String(key).trim(),
          'HTTP-Referer': prop_('APP_URL') || 'https://rdavincii.github.io/rumah/',
          'X-Title': 'Rumah',
        },
        payload: JSON.stringify({
          model: m,
          temperature: 0.1,
          max_tokens: 4096,
          messages: [
            { role: 'system', content: 'You are a careful assistant that replies with one JSON object only.' },
            { role: 'user', content: content },
          ],
        }),
        muteHttpExceptions: true,
      });
      code = res.getResponseCode();
      body = res.getContentText();
    } catch (e) {
      code = 504;
      body = String((e && e.message) || e);
    }
    if (Date.now() - t0 > (req.slowMs || AI_SLOW_MS)) cache.put('or_busy_' + m, '1', 600);
    if (code === 200) {
      var obj = null;
      try { obj = parseLoose_(JSON.parse(body).choices[0].message.content || ''); } catch (e) { obj = null; }
      if (obj && typeof obj === 'object') {
        cache.put('ai_last_model', 'openrouter:' + m, 21600);
        return coerceToSchema_(unwrapForSchema_(obj, req.schema), req.schema);
      }
      lastError = 'OpenRouter (' + m + ') gave an unreadable reply: ' + body.slice(0, 200);
      cache.put('or_busy_' + m, '1', 600);
      continue;
    }
    lastError = 'OpenRouter error ' + code + ' (' + m + '): ' + body.slice(0, 200);
    if (code === 401) throw new Error('OpenRouter key was rejected (401). Check OPENROUTER_API_KEY.');
    if (code === 404) cache.remove('openrouter_models');
    cache.put('or_busy_' + m, '1', code === 429 ? 600 : 300);
  }
  throw new Error(lastError);
}

// ---------------------------------------------------------------- Groq (free backup AI)

var GROQ_URL = 'https://api.groq.com/openai/v1';
var GROQ_VISION_DEFAULTS = ['meta-llama/llama-4-scout-17b-16e-instruct', 'meta-llama/llama-4-maverick-17b-128e-instruct'];
var GROQ_TEXT_DEFAULTS = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'];

/** Groq models to try, best first. Vision models for photos, text models otherwise. Cached 6 hours. */
function groqModels_(key, vision) {
  var cache = CacheService.getScriptCache();
  var ids = null;
  try { ids = JSON.parse(cache.get('groq_models') || 'null'); } catch (e) {}
  if (!ids) {
    try {
      var res = UrlFetchApp.fetch(GROQ_URL + '/models', { headers: { Authorization: 'Bearer ' + key }, muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        ids = (JSON.parse(res.getContentText()).data || [])
          .filter(function (m) { return m && m.id && m.active !== false; })
          .map(function (m) { return String(m.id); })
          .filter(function (id) { return !/guard|whisper|tts|playai|orpheus|compound|safeguard/i.test(id); });
        if (ids.length) cache.put('groq_models', JSON.stringify(ids), 21600);
      }
    } catch (e) {}
  }
  var list = [];
  var add = function (m) { if (m && list.indexOf(m) < 0) list.push(m); };
  var isVision = function (id) { return /llama-4|vision|[-/]vl|vl-|scout|maverick/i.test(id); };
  // Defaults that Groq no longer lists (decommissioned) are dropped once the list is known.
  if (vision) {
    add(prop_('GROQ_MODEL'));
    if (ids) {
      GROQ_VISION_DEFAULTS.forEach(function (m) { if (ids.indexOf(m) >= 0) add(m); });
      ids.filter(isVision).forEach(add);
    } else {
      GROQ_VISION_DEFAULTS.forEach(add);
    }
  } else {
    add(prop_('GROQ_TEXT_MODEL'));
    if (ids) {
      GROQ_TEXT_DEFAULTS.forEach(function (m) { if (ids.indexOf(m) >= 0) add(m); });
      ids.filter(isVision).forEach(add);
    } else {
      GROQ_TEXT_DEFAULTS.forEach(add);
    }
  }
  return list;
}

/** UrlFetchApp options for one Groq JSON-mode chat call. */
function groqRequest_(key, model, messages) {
  var payload = {
    model: model,
    temperature: 0.1,
    max_completion_tokens: 4096,
    response_format: { type: 'json_object' },
    messages: messages,
  };
  if (/gpt-oss/.test(model)) payload.reasoning_effort = 'low';
  return {
    url: GROQ_URL + '/chat/completions',
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + key },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };
}

/**
 * Reads one Groq reply. Returns { obj } on success or { error }; marks busy / gone models.
 * Throws only when the key is rejected.
 */
function groqReply_(m, code, body) {
  var cache = CacheService.getScriptCache();
  var obj = null;
  if (code === 200) {
    try { obj = parseLoose_(JSON.parse(body).choices[0].message.content || ''); } catch (e) { obj = null; }
    if (obj && typeof obj === 'object') return { obj: obj };
    return { error: 'Groq (' + m + ') returned unreadable JSON' };
  }
  if (code === 400 && /json_validate_failed/.test(body)) {
    // JSON mode rejected the reply, but it is often usable once the fences are stripped.
    try { obj = parseLoose_(JSON.parse(body).error.failed_generation || ''); } catch (e) { obj = null; }
    if (obj && typeof obj === 'object') return { obj: obj };
  }
  var err = 'Groq error ' + code + ' (' + m + '): ' + String(body).slice(0, 200);
  if (code === 401 || code === 403) throw new Error('Groq key was rejected. Check GROQ_API_KEY. (' + err + ')');
  if (code === 429 || code >= 500) cache.put('groq_busy_' + m, '1', 300);
  else if (code === 404 || /decommission|not found|does not exist/i.test(body)) cache.remove('groq_models');
  return { error: err };
}

/**
 * One Groq chat completion in JSON mode, trying up to `maxTries` models. Returns { obj, model }.
 * Busy models are skipped for 5 minutes. `req` gives the time budget (another try only starts
 * while at least 5 s are left).
 */
function groqChat_(key, models, messages, req, maxTries) {
  var cache = CacheService.getScriptCache();
  var fresh = models.filter(function (m) { return !cache.get('groq_busy_' + m); });
  var list = (fresh.length ? fresh : models).slice(0, maxTries || 3);
  var lastError = 'Groq: no model available';
  for (var i = 0; i < list.length; i++) {
    if (i > 0 && timeLeft_(req) < 5000) break;
    var m = list[i];
    var res;
    try {
      res = UrlFetchApp.fetch(GROQ_URL + '/chat/completions', groqRequest_(key, m, messages));
    } catch (e) {
      lastError = 'Groq (' + m + '): ' + String((e && e.message) || e);
      continue;
    }
    var r = groqReply_(m, res.getResponseCode(), res.getContentText());
    if (r.obj) return { obj: r.obj, model: m };
    lastError = r.error;
  }
  throw new Error(lastError);
}

/**
 * Text on Groq, fastest path: the two best fresh text models are asked at the same time
 * (UrlFetchApp.fetchAll) and the first valid answer in priority order wins. Both are ~1 s models,
 * so waiting for both costs little. Falls back to one-by-one tries if the race gives nothing.
 */
function groqRace_(key, req, messages) {
  var cache = CacheService.getScriptCache();
  var models = groqModels_(key, false);
  var fresh = models.filter(function (m) { return !cache.get('groq_busy_' + m); });
  var pair = fresh.slice(0, 2);
  var errors = [];
  if (pair.length === 2) {
    var replies = null;
    try {
      replies = UrlFetchApp.fetchAll(pair.map(function (m) { return groqRequest_(key, m, messages); }));
    } catch (e) {
      errors.push('Groq race: ' + String((e && e.message) || e).slice(0, 120));
    }
    if (replies) {
      for (var i = 0; i < pair.length; i++) {
        var r = groqReply_(pair[i], replies[i].getResponseCode(), replies[i].getContentText());
        if (r.obj) return { obj: r.obj, model: pair[i] };
        errors.push(r.error);
      }
    }
    if (timeLeft_(req) < 5000) throw new Error(errors.join(' | '));
    var rest = models.filter(function (m) { return pair.indexOf(m) < 0; });
    if (!rest.length) throw new Error(errors.join(' | '));
    return groqChat_(key, rest, messages, req, 2);
  }
  return groqChat_(key, models, messages, req, 3);
}

/** Calls Groq's free OpenAI-compatible API and returns JSON shaped like `schema`. */
function groq_(prompt, imageBase64, mimeType, schema) {
  var key = prop_('GROQ_API_KEY');
  if (!key) throw new Error('GROQ_API_KEY is not set in Script Properties.');
  return groqReq_(key, {
    prompt: prompt, image: imageBase64 || null, mime: mimeType || 'image/jpeg', schema: schema, started: Date.now(),
    deadline: imageBase64 ? AI_VISION_BUDGET_MS : AI_TEXT_BUDGET_MS,
  });
}

function groqReq_(key, req) {
  var cache = CacheService.getScriptCache();
  var shape = function (obj) { return coerceToSchema_(unwrapForSchema_(obj, req.schema), req.schema); };
  if (!req.image) {
    var t = groqRace_(key, req, [{ role: 'user', content: req.prompt + jsonInstruction_(req.schema) }]);
    cache.put('ai_last_model', 'groq:' + t.model, 21600);
    return shape(t.obj);
  }
  // Never answer a photo with a text-only model: it would make the foods up.
  if (!groqModels_(key, true).length) throw new Error('Groq: no vision model is available right now, so it cannot read photos.');
  try {
    return groqTwoStep_(key, req);
  } catch (e) {
    if (/rejected/.test(String(e && e.message)) || timeLeft_(req) < 6000) throw e;
    // Two-step failed (e.g. text models busy): one direct vision answer.
    var dataUrl = 'data:' + req.mime + ';base64,' + req.image;
    var v = groqChat_(key, groqModels_(key, true), [{
      role: 'user',
      content: [{ type: 'text', text: req.prompt + jsonInstruction_(req.schema) }, { type: 'image_url', image_url: { url: dataUrl } }],
    }], req, 1);
    cache.put('ai_last_model', 'groq:' + v.model, 21600);
    return shape(v.obj);
  }
}

/**
 * Photos on Groq in two steps, because its vision models are weak at nutrition and numbers:
 * A) a vision model only describes what it sees (foods, portions, visible text);
 * B) a strong text model does the actual task from that description.
 */
function groqTwoStep_(key, req) {
  var look =
    'You are the eyes for another assistant that cannot see this photo. Its task is:\n"""\n' +
    String(req.prompt).slice(0, 3000) + '\n"""\n\n' +
    'Do NOT do the task yourself. Describe exactly what is visible so the task can be done from your words alone. ' +
    'Reply with one JSON object: {"kind": "meal" | "receipt" | "product" | "document" | "other", "summary": "one sentence", ' +
    '"items": [{"name": "specific name (the Malaysian name if it is a local dish, e.g. nasi lemak, roti canai, teh tarik)", ' +
    '"amount": "count and portion size, e.g. 1 plate about 250 g rice, 2 pieces, 1 glass about 300 ml", ' +
    '"details": "cooking style, sauce, gravy, oil, sugar or milk cues, colour"}], ' +
    '"visibleText": "every readable word and number, line by line (for a receipt: every line with its price)"}. ' +
    'Judge portion sizes from the plate, bowl, cutlery and hands. List side items separately (sambal, egg, peanuts, anchovies, cucumber, gravy). ' +
    'Do not invent things you cannot see.';
  var dataUrl = 'data:' + req.mime + ';base64,' + req.image;
  var a = groqChat_(key, groqModels_(key, true), [{
    role: 'user',
    content: [{ type: 'text', text: look }, { type: 'image_url', image_url: { url: dataUrl } }],
  }], req, 2);
  if (timeLeft_(req) < 3000) throw new Error('Groq ran out of time after looking at the photo.');
  var write = req.prompt +
    '\n\nYou cannot see the photo, but a vision model looked at it carefully and reported this (JSON):\n' +
    JSON.stringify(a.obj).slice(0, 8000) +
    '\n\nDo the task above from this report. Estimate any calories and nutrition yourself from the foods and portion sizes described, ' +
    'using realistic Malaysian values; copy names, text and prices from the report exactly.' +
    jsonInstruction_(req.schema);
  var visionIds = groqModels_(key, true);
  var textModels = groqModels_(key, false).filter(function (m) { return visionIds.indexOf(m) < 0; });
  var b = groqChat_(key, textModels.length ? textModels : groqModels_(key, false), [{ role: 'user', content: write }], req, 2);
  CacheService.getScriptCache().put('ai_last_model', 'groq:' + a.model + ' > ' + b.model, 21600);
  return coerceToSchema_(unwrapForSchema_(b.obj, req.schema), req.schema);
}

/** Prompt suffix asking for schema-shaped JSON, for models without schema support. */
function jsonInstruction_(schema) {
  return '\n\nReply with only one JSON object and nothing else (no markdown, no explanation). Use exactly this shape ' +
    '(numbers as plain numbers without "RM" or units, unknown text as ""):\n' + schemaHint_(schema);
}

/** A reply that was cut off: keeps everything up to the last finished value and closes what is still open. */
function closeJson_(s) {
  var stack = [];
  var inStr = false;
  var esc = false;
  var cut = -1;
  var open = [];
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') { stack.pop(); cut = i + 1; open = stack.slice(); }
    else if (c === ',') { cut = i; open = stack.slice(); }
    if (i > 0 && !stack.length) break;
  }
  if (cut < 1) return null;
  try { return JSON.parse(s.slice(0, cut) + open.reverse().join('')); } catch (e) { return null; }
}

/**
 * Lenient JSON: strips ``` fences and, failing that, takes the first complete {...} block. An answer that
 * was cut off is closed first: its first inner {...} alone would look like a whole, very wrong answer.
 */
function parseLoose_(text) {
  if (text === null || text === undefined) return null;
  var s = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) {}
  var start = s.indexOf('{');
  var first = start;
  while (start >= 0) {
    var depth = 0;
    var inStr = false;
    var esc = false;
    for (var i = start; i < s.length; i++) {
      var c = s.charAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try { return JSON.parse(s.slice(start, i + 1)); } catch (e) { break; }
      }
    }
    if (start === first && i >= s.length) {
      var closed = closeJson_(s.slice(start));
      if (closed) return closed;
    }
    start = s.indexOf('{', start + 1);
  }
  return null;
}

/**
 * Run from the editor: times every AI provider in the order the app uses them (text, then a photo)
 * and then one real end-to-end request, so you can see which path answers and how fast.
 */
function checkAi() {
  var cache = CacheService.getScriptCache();
  ['gemini_models', 'gemma_models', 'groq_models', 'openrouter_models'].forEach(function (k) { cache.remove(k); });
  var key = prop_('GEMINI_API_KEY');
  var gh = prop_('GITHUB_MODELS_TOKEN');
  var groqKey = prop_('GROQ_API_KEY');
  var orKey = prop_('OPENROUTER_API_KEY');
  var have = { gemini: !!key, groq: !!groqKey, openrouter: !!orKey, github: !!gh };
  var keys = { 'Gemini Lite': key, 'Gemini': key, 'Gemma': key, 'GitHub Models': gh, 'OpenRouter': orKey, 'Groq': groqKey };
  var setup = {
    'Gemini Lite': 'add GEMINI_API_KEY from https://aistudio.google.com/apikey',
    'Gemini': 'add GEMINI_API_KEY from https://aistudio.google.com/apikey',
    'Gemma': 'uses GEMINI_API_KEY',
    'GitHub Models': 'optional: GITHUB_MODELS_TOKEN (fine-grained PAT, Models: read)',
    'OpenRouter': 'add a free OPENROUTER_API_KEY from https://openrouter.ai/settings/keys',
    'Groq': 'add a free GROQ_API_KEY from https://console.groq.com/keys (fastest for text)',
  };
  var describe = function (vision) {
    return aiPlan_(vision, have).map(function (p) { return p.name + (p.before ? ' (if started by ' + p.before / 1000 + ' s)' : ''); }).join(' -> ');
  };
  var runnersFor = function (mk) {
    return {
      'Gemini Lite': function () { Logger.log('    models: ' + geminiTierModels_(key, 'lite').slice(0, 2).join(', ')); return geminiTier_(key, mk(), 'lite'); },
      'Gemini': function () { Logger.log('    models: ' + geminiTierModels_(key, 'full').slice(0, 1).join(', ')); return geminiTier_(key, mk(), 'full'); },
      'Gemma': function () { Logger.log('    models: ' + gemmaModels_(key, !!mk().image).slice(0, 2).join(', ')); return gemma_(key, mk()); },
      'GitHub Models': function () { return githubModels_(gh, mk()); },
      'OpenRouter': function () { Logger.log('    models: ' + openrouterModels_(!!mk().image).slice(0, 3).join(', ')); return openrouter_(orKey, mk()); },
      'Groq': function () {
        var r = mk();
        Logger.log('    models: ' + groqModels_(groqKey, !!r.image).slice(0, 3).join(', ') + (r.image ? ' | then text: ' + groqModels_(groqKey, false).slice(0, 2).join(', ') : ' (top 2 raced)'));
        return groqReq_(groqKey, r);
      },
    };
  };
  var timeEach = function (title, vision, mk) {
    Logger.log(title + ' order: ' + describe(vision));
    var runners = runnersFor(mk);
    Object.keys(keys).forEach(function (name) {
      if (!keys[name]) Logger.log('  ' + name + ': not set up (' + setup[name] + ').');
    });
    aiPlan_(vision, have).forEach(function (p) {
      var started = Date.now();
      cache.remove('ai_last_model');
      try {
        var r = runners[p.name]();
        Logger.log('  ' + p.name + ': OK in ' + ((Date.now() - started) / 1000).toFixed(1) + ' s using ' + cache.get('ai_last_model') + ': ' + JSON.stringify(r).slice(0, 200));
      } catch (e) {
        Logger.log('  ' + p.name + ': FAILED after ' + ((Date.now() - started) / 1000).toFixed(1) + ' s: ' + String((e && e.message) || e).slice(0, 300));
      }
    });
  };
  var endToEnd = function (title, fn) {
    var started = Date.now();
    cache.remove('ai_last_model');
    try {
      fn();
      Logger.log(title + ' end-to-end: OK in ' + ((Date.now() - started) / 1000).toFixed(1) + ' s via ' + cache.get('ai_last_model') + ' (' + cache.get('ai_last_timing') + ')');
    } catch (e) {
      Logger.log(title + ' end-to-end: FAILED after ' + ((Date.now() - started) / 1000).toFixed(1) + ' s: ' + String((e && e.message) || e).slice(0, 400));
    }
  };

  // Text (item nutrition, meal refine, ...): each provider on its own (busy marks ignored), then the real path.
  var schema = { type: 'OBJECT', properties: { kcal: { type: 'NUMBER' }, basis: { type: 'STRING' } }, required: ['kcal', 'basis'] };
  var prompt = 'Estimate the calories in one 600 g pack of Gardenia Original Classic bread. Reply as JSON.';
  var mk = function () {
    return { prompt: prompt, image: null, mime: 'image/jpeg', schema: schema, level: 'minimal', started: Date.now(), deadline: AI_TEXT_BUDGET_MS, slowMs: 8000, ignoreBusy: true };
  };
  timeEach('Text', false, mk);
  if (gh) {
    try {
      var c = UrlFetchApp.fetch('https://models.github.ai/catalog/models', {
        headers: { Authorization: 'Bearer ' + String(gh).trim(), Accept: 'application/json' }, muteHttpExceptions: true,
      });
      Logger.log('  GitHub token check: ' + c.getResponseCode() + ' ' + c.getContentText().slice(0, 120));
    } catch (e) {}
  }
  endToEnd('Text', function () { return gemini_(prompt, null, null, schema, 'low'); });

  // Photo test: the newest picture in the Rumah Photos folder (photos need vision models).
  var photo = null;
  try {
    var files = photoFolder_().getFiles();
    var newest = 0;
    while (files.hasNext()) {
      var f = files.next();
      if (!/^image\//.test(f.getMimeType()) || f.getSize() > 3000000) continue;
      var t0 = f.getLastUpdated().getTime();
      if (t0 > newest) { newest = t0; photo = f; }
    }
  } catch (e) {}
  if (!photo) return Logger.log('Photo test: no photo in the Rumah Photos folder yet; skipped.');
  Logger.log('Photo test using ' + photo.getName() + ':');
  var img = Utilities.base64Encode(photo.getBlob().getBytes());
  var pSchema = { type: 'OBJECT', properties: { what: { type: 'STRING' } }, required: ['what'] };
  var pPrompt = 'In a few words, what is in this photo?';
  var mkP = function () {
    return { prompt: pPrompt, image: img, mime: photo.getMimeType(), schema: pSchema, level: 'low', started: Date.now(), deadline: AI_VISION_BUDGET_MS, slowMs: 12000, ignoreBusy: true };
  };
  timeEach('Photo', true, mkP);
  endToEnd('Photo', function () { return gemini_(pPrompt, img, photo.getMimeType(), pSchema, 'low'); });
}

/** Turns a Gemini responseSchema into a short JSON example for models without schema support. */
function schemaHint_(s) {
  if (!s) return '{}';
  var t = String(s.type || '').toUpperCase();
  if (s.enum) return s.enum.map(function (v) { return JSON.stringify(v); }).join(' | ');
  if (t === 'OBJECT') {
    var props = s.properties || {};
    var req = s.required || [];
    return '{' + Object.keys(props).map(function (k) {
      return JSON.stringify(k) + ': ' + schemaHint_(props[k]) + (req.indexOf(k) < 0 ? ' (optional)' : '');
    }).join(', ') + '}';
  }
  if (t === 'ARRAY') return '[' + schemaHint_(s.items) + ', ...]';
  if (t === 'NUMBER') return 'number';
  if (t === 'INTEGER') return 'integer';
  if (t === 'BOOLEAN') return 'true or false';
  return '"text"';
}

/** If the model wrapped the answer (e.g. {"receipt": {...}}), unwrap it. */
function unwrapForSchema_(v, s) {
  if (!s || String(s.type).toUpperCase() !== 'OBJECT' || !v || typeof v !== 'object' || Array.isArray(v)) return v;
  var props = Object.keys(s.properties || {});
  var hit = props.some(function (k) { return k in v; });
  if (hit) return v;
  var keys = Object.keys(v);
  if (keys.length === 1 && v[keys[0]] && typeof v[keys[0]] === 'object' && !Array.isArray(v[keys[0]])) return v[keys[0]];
  return v;
}

/** Makes loosely typed JSON match the schema (e.g. "RM 12.50" -> 12.5). */
function coerceToSchema_(v, s) {
  if (!s) return v;
  var t = String(s.type || '').toUpperCase();
  if (t === 'NUMBER' || t === 'INTEGER') {
    if (typeof v === 'number') return v;
    if (v === null || v === undefined || v === '') return v;
    var n = parseFloat(String(v).replace(/,/g, '').replace(/[^\d.\-]/g, ''));
    return isNaN(n) ? null : (t === 'INTEGER' ? Math.round(n) : n);
  }
  if (t === 'BOOLEAN') return v === true || v === 'true' || v === 1;
  if (t === 'STRING') return v === null || v === undefined ? v : String(v);
  if (t === 'ARRAY') {
    if (!Array.isArray(v)) return v === null || v === undefined ? [] : [coerceToSchema_(v, s.items)];
    return v.map(function (x) { return coerceToSchema_(x, s.items); });
  }
  if (t === 'OBJECT' && v && typeof v === 'object') {
    var props = s.properties || {};
    Object.keys(props).forEach(function (k) { if (k in v) v[k] = coerceToSchema_(v[k], props[k]); });
    return v;
  }
  return v;
}

// ---------------------------------------------------------------- Voice (Groq Whisper)

var WHISPER_PROMPT = 'Malaysian food log in English and Malay (Manglish). nasi lemak, roti canai, teh tarik, ' +
  'mee goreng, nasi goreng, ayam goreng, kuey teow, char kuey teow, milo ais, kopi o, teh o ais limau, ' +
  'satu, dua, tiga, pinggan, gelas, mangkuk, kurang manis, tak nak gula, RM5, ringgit, sen.';
var WHISPER_MAX_BYTES = 10 * 1024 * 1024;

/** Speech to text with Groq Whisper (free tier). audioBase64 is the raw clip; returns { text, model }. */
function transcribe_(audioBase64, mimeType, extraPrompt) {
  var key = prop_('GROQ_API_KEY');
  if (!key) throw new Error('GROQ_API_KEY is not set in Script Properties.');
  if (!audioBase64) throw new Error('transcribe needs audio.');
  var bytes = Utilities.base64Decode(String(audioBase64).replace(/^data:[^,]*,/, ''));
  if (!bytes.length) throw new Error('The recording was empty.');
  if (bytes.length > WHISPER_MAX_BYTES) throw new Error('The recording is too long. Keep it under a minute.');
  var mime = String(mimeType || 'audio/mp4').split(';')[0].trim().toLowerCase();
  var ext = /webm/.test(mime) ? 'webm' : /ogg|opus/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : /mpeg|mp3/.test(mime) ? 'mp3' : 'm4a';
  var prompt = (WHISPER_PROMPT + (extraPrompt ? ' ' + String(extraPrompt) : '')).slice(0, 800);
  var models = [];
  [prop_('GROQ_WHISPER_MODEL'), 'whisper-large-v3', 'whisper-large-v3-turbo'].forEach(function (m) {
    if (m && models.indexOf(m) < 0) models.push(m);
  });
  var lastError = 'Transcription failed.';
  for (var i = 0; i < models.length; i++) {
    // Mixed Malay/English: let Whisper detect the language; only force Malay if it heard nothing.
    var langs = [null, 'ms'];
    for (var j = 0; j < langs.length; j++) {
      var payload = {
        file: Utilities.newBlob(bytes, mime, 'audio.' + ext),
        model: models[i],
        response_format: 'json',
        temperature: '0',
        prompt: prompt,
      };
      if (langs[j]) payload.language = langs[j];
      var res;
      try {
        res = UrlFetchApp.fetch(GROQ_URL + '/audio/transcriptions', {
          method: 'post',
          headers: { Authorization: 'Bearer ' + key },
          payload: payload, // contains a blob, so this is sent as multipart/form-data
          muteHttpExceptions: true,
        });
      } catch (e) {
        lastError = String((e && e.message) || e);
        break;
      }
      var code = res.getResponseCode();
      var body = res.getContentText();
      if (code === 200) {
        var text = '';
        try { text = String(JSON.parse(body).text || '').trim(); } catch (e) { text = ''; }
        if (text) return { text: text, model: models[i], language: langs[j] || 'auto' };
        lastError = 'Whisper heard nothing.';
        if (j === langs.length - 1) return { text: '', model: models[i], language: langs[j] };
        continue; // retry once with the language forced
      }
      lastError = 'Groq Whisper ' + code + ': ' + body.slice(0, 300);
      if (code === 401 || code === 403) throw new Error('Groq key was rejected. Check GROQ_API_KEY. (' + lastError + ')');
      if (code === 400 && !/model/i.test(body)) throw new Error(lastError);
      break; // 404 / 429 / 5xx: try the next model
    }
  }
  throw new Error(lastError);
}

/** Run from the editor to check the free Groq backup works and which model it uses. */
function checkGroq() {
  var key = prop_('GROQ_API_KEY');
  if (!key) return Logger.log('GROQ_API_KEY is not set. Get a free key at https://console.groq.com/keys and add it in Script Properties.');
  CacheService.getScriptCache().remove('groq_models');
  Logger.log('Vision models: ' + groqModels_(key, true).join(', '));
  Logger.log('Text models: ' + groqModels_(key, false).join(', '));
  var t = Date.now();
  try {
    var r = groq_('Name three common Malaysian groceries.', null, null, {
      type: 'OBJECT', properties: { words: { type: 'STRING' } }, required: ['words'],
    });
    Logger.log('Test call OK in ' + ((Date.now() - t) / 1000).toFixed(1) + ' s using ' +
      CacheService.getScriptCache().get('ai_last_model') + ': ' + JSON.stringify(r));
  } catch (e) {
    Logger.log('Test call failed after ' + ((Date.now() - t) / 1000).toFixed(1) + ' s: ' + e.message);
  }
}

/** All available Flash models that support generateContent, best first. */
function rankGeminiModels_(key) {
  var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
    headers: { 'x-goog-api-key': key },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) return [];
  return (JSON.parse(res.getContentText()).models || [])
    .filter(function (m) {
      var id = String(m.name).replace('models/', '');
      return /^gemini-[\d.]+-flash/.test(id) &&
        (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0 &&
        !/image|tts|audio|live|embed|thinking/.test(id);
    })
    .map(function (m) {
      var id = String(m.name).replace('models/', '');
      var score = modelVersion_(id) * 100;
      if (/lite/.test(id)) score -= 20;
      if (/preview|exp/.test(id)) score -= 40;
      if (/-\d{2,}/.test(id.replace(/^gemini-[\d.]+/, ''))) score -= 1; // dated snapshot: prefer the alias
      return { id: id, score: score };
    })
    .sort(function (a, b) { return b.score - a.score; })
    .map(function (m) { return m.id; });
}

/** Newest available Flash model (kept for checkGemini). */
function pickGeminiModel_(key, exclude) {
  var list = rankGeminiModels_(key).filter(function (m) { return m !== exclude; });
  return list.length ? list[0] : null;
}

function parseReceipt_(imageBase64, mimeType) {
  if (!imageBase64) throw new Error('No image received.');
  var prompt =
    'You read shopping receipts from Malaysian shops (e.g. Lotus\'s, AEON, Mydin, 99 Speedmart, Jaya Grocer, ' +
    'Watsons, Guardian). Extract the store name, purchase date (YYYY-MM-DD), time (HH:MM, 24 hour) if printed, ' +
    'grand total in RM, and every purchased line item. For each item give a clean, readable product name (expand ' +
    'abbreviations, always keep the brand and the pack size or weight exactly, e.g. "DUTCH LADY F/CRM 1L" -> ' +
    '"Dutch Lady Full Cream Milk 1L", "6X30G" stays "6 x 30g"), rawName (the line text exactly as printed, ' +
    'without the price), quantity, unit price and line total in RM. If a barcode, EAN or article code is printed ' +
    'for the line, give it as barcode (digits only), else leave it out. Give every discount, promo, member price ' +
    'or "less" line as its own line straight after the item it belongs to, with a negative total and ' +
    'discount: true; do not merge it into the item. Skip subtotal, tax, rounding, payment and ' +
    'change lines. If a value is unreadable, make your best estimate. For each item also give a category: use ' +
    '"Groceries" for anything taken home to keep or use up later (food and drinks to store, toiletries, skincare, ' +
    'cleaning and household supplies). Use "Food & Drinks" for ready-to-eat takeaway or restaurant food and drinks, ' +
    'and otherwise one of: Transport, Shopping, Bills & Utilities, Healthcare, Entertainment, Subscriptions, ' +
    'Education, Travel, Other.';
  return gemini_(prompt, imageBase64, mimeType, {
    type: 'OBJECT',
    properties: {
      store: { type: 'STRING' },
      date: { type: 'STRING' },
      time: { type: 'STRING' },
      total: { type: 'NUMBER' },
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            name: { type: 'STRING' },
            qty: { type: 'NUMBER' },
            unitPrice: { type: 'NUMBER' },
            total: { type: 'NUMBER' },
            category: { type: 'STRING' },
            rawName: { type: 'STRING' },
            barcode: { type: 'STRING' },
            discount: { type: 'BOOLEAN' },
          },
          required: ['name', 'qty', 'unitPrice', 'total'],
        },
      },
    },
    required: ['items'],
  }, 'low');
}

/** Identify a product from a photo of its packaging (for barcodes the free databases don't know). */
function identifyProduct_(imageBase64, mimeType) {
  if (!imageBase64) throw new Error('No image received.');
  var prompt =
    'This is a photo of a household product bought in Malaysia (groceries, skincare, bath, cleaning, etc.). ' +
    'Read the packaging and return: name (short product name as a shopper would say it, without the brand, ' +
    'e.g. "Gentle Cleanser"), brand (e.g. "Cosmoderm"), size (e.g. "100ml", "500g", or empty), and category ' +
    'as exactly one of: pantry, fresh, frozen, beverages, snacks, cleaning, laundry, bath, skincare, household, other.';
  return gemini_(prompt, imageBase64, mimeType, {
    type: 'OBJECT',
    properties: {
      name: { type: 'STRING' },
      brand: { type: 'STRING' },
      size: { type: 'STRING' },
      category: { type: 'STRING' },
    },
    required: ['name', 'category'],
  }, 'minimal');
}

/** Run from the editor to check Gemini works, which model is used and how fast it is. */
function checkGemini() {
  var key = prop_('GEMINI_API_KEY');
  if (!key) return Logger.log('GEMINI_API_KEY is not set.');
  var configured = prop_('GEMINI_MODEL');
  if (configured && modelVersion_(configured) < 3) {
    Logger.log('GEMINI_MODEL = ' + configured + ' is retired and will be ignored. You can delete it in Script Properties.');
  }
  var cache = CacheService.getScriptCache();
  cache.remove('gemini_models');
  var list = modelCandidates_(key);
  Logger.log('Models to try, in order: ' + list.slice(0, 4).join(', '));
  var t = Date.now();
  try {
    var r = gemini_('Name three common Malaysian groceries.', null, null, {
      type: 'OBJECT', properties: { words: { type: 'STRING' } }, required: ['words'],
    }, 'minimal');
    Logger.log('Test call OK in ' + ((Date.now() - t) / 1000).toFixed(1) + ' s using ' +
      cache.get('ai_last_model') + ': ' + JSON.stringify(r) + ' (run checkAi to test every provider)');
  } catch (e) {
    Logger.log('Test call failed after ' + ((Date.now() - t) / 1000).toFixed(1) + ' s: ' + e.message);
  }
}

// ---------------------------------------------------------------- Photos

/** Save an item photo in the "Rumah Photos" Drive folder and return a viewable image URL. */
function uploadPhoto_(imageBase64, mimeType, name, keepPrivate) {
  if (!imageBase64) throw new Error('No photo received.');
  var folder = photoFolder_();
  var safe = String(name || 'item').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60).trim() || 'item';
  var blob = Utilities.newBlob(Utilities.base64Decode(imageBase64), mimeType || 'image/jpeg',
    safe + ' ' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd-HHmmss') + '.jpg');
  var file = folder.createFile(blob);
  if (!keepPrivate) {
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (e) {
      // Some Workspace accounts block link sharing; the photo then only shows for people signed in with access.
    }
  }
  return { fileId: file.getId(), url: 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w800' };
}

function photoFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('PHOTO_FOLDER_ID');
  if (id) {
    try {
      return DriveApp.getFolderById(id);
    } catch (e) {
      // Folder deleted: make a new one.
    }
  }
  var folder = DriveApp.createFolder('Rumah Photos');
  props.setProperty('PHOTO_FOLDER_ID', folder.getId());
  return folder;
}

// ---------------------------------------------------------------- iPhone Shortcut ("Log to Rumah")
//
// iOS has no Web Share Target for home screen apps, so a free Apple Shortcut in the share sheet
// POSTs { action: 'shareMeal', token, image (base64 JPEG), time } here. The AI says what the photo is:
//   a meal    -> logged in Meals straight away, marked "check it"
//   a receipt -> kept in the Inbox tab; the app shows it under Money, reads every line and asks to check it
//   not sure  -> kept in the Inbox too, and the app looks again
// The token is per person, made in the app (Settings > Send photos to Rumah) and only its SHA-256 hash
// is kept, in Script Properties (SHARE_TOKENS). It can only send photos in: it never reads anything
// back, and never unlocks the passcode or any AI key.

var SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{24,128}$/;
var SHARE_MAX_BASE64 = 14 * 1024 * 1024;

function shareTokens_() {
  try { return JSON.parse(prop_('SHARE_TOKENS') || '{}') || {}; } catch (e) { return {}; }
}

function shareTokenHash_(token) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'rumah-share:' + String(token), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

/** Save (or with an empty token, remove) a person's share token. Called by the app with the passcode. */
function setShareToken_(memberId, token) {
  memberId = String(memberId || '').trim();
  if (!memberId) throw new Error('Pick who you are in Settings first.');
  token = String(token || '').trim();
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var all = shareTokens_();
    if (!token) delete all[memberId];
    else {
      if (!SHARE_TOKEN_RE.test(token)) throw new Error('That share token is not valid. Make a new one.');
      all[memberId] = { h: shareTokenHash_(token), at: Date.now() };
    }
    PropertiesService.getScriptProperties().setProperty('SHARE_TOKENS', JSON.stringify(all));
  } finally {
    lock.releaseLock();
  }
  return shareStatus_(memberId);
}

function shareStatus_(memberId) {
  var t = shareTokens_()[String(memberId || '')];
  // receipts: this script takes receipts too, so the app need not ask for a newer one.
  return { hasToken: !!t, createdAt: t ? t.at : null, receipts: true };
}

/** The member a token belongs to, or null. */
function shareTokenMember_(token) {
  token = String(token || '').trim();
  if (!SHARE_TOKEN_RE.test(token)) return null;
  var h = shareTokenHash_(token);
  var all = shareTokens_();
  for (var id in all) if (all[id] && all[id].h === h) return id;
  return null;
}

/** Same split as the app (mealTypeAtHour in src/lib/food/stockMeals.ts). */
function mealTypeAtHour_(h) {
  return h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 20 ? 'Snack' : 'Dinner';
}

/**
 * Meal type from the time the Shortcut sends. Uses the clock time written in the text (the phone's
 * local time, e.g. "2026-12-20T13:05:00+08:00" or "20 Dec 2026 at 1:05 PM"), else `fallbackHour`.
 */
function mealTypeFromTime_(time, fallbackHour) {
  var m = /(\d{1,2}):(\d{2})(?::\d{2})?(?:\.\d+)?\s*([ap])?\.?\s*m?\b/i.exec(String(time || ''));
  var h = m ? Number(m[1]) : NaN;
  if (m && m[3]) h = (h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  if (!(h >= 0 && h <= 23)) h = Number(fallbackHour);
  if (!(h >= 0 && h <= 23)) h = 12;
  return mealTypeAtHour_(h);
}

/** When the meal was eaten: the sent time if it parses and is recent, else now. */
function tsFromTime_(time, now) {
  var t = time ? Date.parse(String(time)) : NaN;
  return isFinite(t) && t > now - 7 * 86400000 && t < now + 3600000 ? t : now;
}

/** Strip a data: prefix and line breaks (Shortcuts' Base64 Encode can wrap lines). */
function cleanBase64_(s) {
  s = String(s || '');
  var comma = s.indexOf(',');
  if (s.slice(0, 5) === 'data:' && comma > 0) s = s.slice(comma + 1);
  return s.replace(/\s+/g, '');
}

var SHARE_SCAN_PROMPT =
  'Look at this photo. kind = "receipt" if it is a receipt, bill or invoice from a shop, restaurant or app (on paper or as a screenshot), "meal" if there is any food or drink in it (on a plate, packed, wrapped, half eaten or in a shop), and "none" only when nothing in it can be eaten or drunk. ' +
  'For a receipt give only store = the shop name, total = the final amount paid in RM and date = YYYY-MM-DD, each only if it can be read, and leave items empty. ' +
  'For a meal, treat everything in the photo as ONE meal. mealName = one short name for the whole meal as a Malaysian would say it (e.g. "Nasi lemak ayam goreng with teh tarik", "Roti canai x2 with dhal"). ' +
  'items = each distinct food or drink as its own line (e.g. "Nasi lemak rice with sambal", "Fried chicken drumstick", "Teh tarik"); servings = how many of that item; ' +
  'kcal, proteinG, carbsG and fatG = totals for the WHOLE amount shown, not per 100 g. ' +
  'Know Malaysian, mamak and hawker food: nasi lemak, nasi kandar, nasi campur / economy rice (estimate each dish on the plate), nasi goreng, roti canai, roti telur, thosai, murtabak, mee goreng mamak, maggi goreng, char kuey teow, laksa, mee rebus, satay, ' +
  'kuih (karipap, kuih lapis, onde-onde, seri muka, pisang goreng), teh tarik, kopi O, Milo ais, sirap bandung. ' +
  'Judge portions from the plate (a standard plate is about 25 cm), bowl, cutlery and hands; a plate of rice is usually 200 to 300 g cooked. Count frying oil, santan, sambal and gravy; ' +
  'assume teh tarik, kopi and Milo are sweetened unless they look plain. Keep kcal consistent with the macros (4 kcal per g of protein and carbs, 9 per g of fat). ' +
  'If unsure about an item, give your best realistic estimate rather than leaving it out. For none, items can be empty.';

var SHARE_SCAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    kind: { type: 'STRING', enum: ['meal', 'receipt', 'none'] },
    store: { type: 'STRING' },
    total: { type: 'NUMBER' },
    date: { type: 'STRING' },
    mealName: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' }, servings: { type: 'NUMBER' }, kcal: { type: 'NUMBER' },
          proteinG: { type: 'NUMBER' }, carbsG: { type: 'NUMBER' }, fatG: { type: 'NUMBER' },
        },
        required: ['name', 'kcal'],
      },
    },
  },
  required: ['kind', 'mealName', 'items'],
  propertyOrdering: ['kind', 'store', 'total', 'date', 'mealName', 'items'],
};

/** AI reply -> { kind, mealName, items } or { kind: 'receipt', store, total, date }. Tolerates junk, never throws. */
function parseShareScan_(input) {
  var o = input && typeof input === 'object' ? input : {};
  var num = function (v, max) { return typeof v === 'number' && isFinite(v) && v >= 0 && v <= max ? v : null; };
  var r1 = function (v) { return v == null ? null : Math.round(v * 10) / 10; };
  // The foods decide, not the label: weaker readers write "Meal", "food" or nothing at all there.
  if (/receipt|\bbill\b|invoice|resit/i.test(String(o.kind || ''))) {
    var total = num(o.total, 1000000);
    return {
      kind: 'receipt', mealName: '', items: [],
      store: typeof o.store === 'string' ? o.store.replace(/\s+/g, ' ').trim().slice(0, 60) : '',
      total: total ? Math.round(total * 100) / 100 : null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(o.date || '')) ? o.date : '',
    };
  }
  var items = [];
  (Array.isArray(o.items) ? o.items : []).forEach(function (x) {
    if (items.length >= 10 || !x || typeof x.name !== 'string') return;
    var name = x.name.trim().slice(0, 80);
    if (!name || items.some(function (i) { return i.name.toLowerCase() === name.toLowerCase(); })) return;
    var kcal = num(x.kcal, 3000);
    items.push({
      name: name,
      kcal: kcal == null ? null : Math.round(kcal),
      proteinG: r1(num(x.proteinG, 300)),
      carbsG: r1(num(x.carbsG, 500)),
      fatG: r1(num(x.fatG, 300)),
    });
  });
  var mealName = typeof o.mealName === 'string' ? o.mealName.trim().slice(0, 80) : '';
  var kind = items.length && (o.kind !== 'none' || items.some(function (i) { return i.kcal; })) ? 'meal' : 'none';
  return { kind: kind, mealName: mealName || items.map(function (i) { return i.name; }).join(', ').slice(0, 80), items: items };
}

/**
 * The Meals row for a photo of food. `scan` is parseShareScan_ output;
 * ctx = { id, memberId, ts, mealType, photoUrl }. Always needsReview, source 'shortcut'.
 */
function shareMealRow_(scan, ctx) {
  var row = {
    id: ctx.id, memberId: ctx.memberId, ts: ctx.ts, mealType: ctx.mealType,
    servingLabel: '1 meal', quantity: 1, unit: 'serving', portion: 'regular',
    source: 'shortcut', needsReview: true,
  };
  if (ctx.photoUrl) row.photoUrl = ctx.photoUrl;
  var sum = function (k, dp) {
    var vals = scan.items.map(function (i) { return i[k]; }).filter(function (v) { return v != null; });
    if (!vals.length) return null;
    var f = Math.pow(10, dp);
    return Math.round(vals.reduce(function (a, b) { return a + b; }, 0) * f) / f;
  };
  var kcal = sum('kcal', 0);
  row.foodName = scan.mealName || 'Meal';
  row.components = scan.items;
  if (kcal != null) row.kcal = kcal;
  ['proteinG', 'carbsG', 'fatG'].forEach(function (k) { var v = sum(k, 1); if (v != null) row[k] = v; });
  row.nutritionSource = kcal == null ? 'unknown' : 'ai';
  row.confidence = kcal == null ? 'none' : 'low';
  row.note = 'AI guess from your photo, sent from the Shortcut. Check it and save.';
  return row;
}

/**
 * The Inbox row for a photo that is not logged yet: a receipt, or one the AI could not place (`scan` null
 * when it was busy). ctx = { id, memberId, ts, fileId }.
 */
function shareWaitingRow_(scan, ctx) {
  var receipt = !!scan && scan.kind === 'receipt';
  var row = { id: ctx.id, memberId: ctx.memberId, ts: ctx.ts, kind: receipt ? 'receipt' : 'photo', fileId: ctx.fileId };
  if (receipt && scan.store) row.store = scan.store;
  if (receipt && scan.total) row.total = scan.total;
  if (receipt && scan.date) row.date = scan.date;
  return row;
}

/** One short line for the Shortcut to show, for a logged meal. */
function shareReply_(row) {
  return 'Logged ' + row.foodName + (row.kcal != null ? ', ' + row.kcal + ' kcal' : '. Add the calories in Rumah.');
}

/** The same for a photo that waits in the app. */
function shareWaitingReply_(row, busy) {
  if (row.kind === 'receipt') {
    return 'Receipt' + (row.store ? ' from ' + row.store : '') + (row.total ? ', RM ' + row.total.toFixed(2) : '') + '. Open Rumah, Money to check and save it.';
  }
  return (busy ? 'Photo kept, the AI is busy.' : 'Photo kept, but it is not clear what it shows.') + ' Open Rumah, Money to read it again.';
}

/** Write one row from the Shortcut, waiting for its turn. False when the Sheet did not take it. */
function saveShared_(table, row) {
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      applyOps_([{ t: 'upsert', table: table, row: row }]);
    } finally {
      lock.releaseLock();
    }
    return true;
  } catch (e) {
    return false;
  }
}

/** Handles a Shortcut request. Never throws: always returns text for the notification. */
function shareMeal_(body) {
  var memberId;
  try {
    memberId = shareTokenMember_(body.token);
  } catch (e) {
    return 'Rumah could not check the token. Try again in a minute.';
  }
  if (!memberId) return 'Rumah did not accept this Shortcut. Make a new token in Rumah, Settings, Send photos to Rumah, and paste it into the Shortcut.';
  var image = cleanBase64_(body.image);
  if (!image) return 'No photo came through. Share a photo from Photos and try again.';
  if (image.length > SHARE_MAX_BASE64) return 'That photo is too big. Add a Resize Image step (1024) to the Shortcut.';
  var mime = /^image\/(jpeg|png|heic|heif|webp)$/.test(String(body.mimeType || '')) ? String(body.mimeType) : 'image/jpeg';
  var ts = tsFromTime_(body.time, Date.now());

  var scan = null;
  AI_SKIP_ = [];
  try {
    scan = parseShareScan_(gemini_(SHARE_SCAN_PROMPT, image, mime, SHARE_SCAN_SCHEMA, 'low'));
  } catch (e) {
    // Busy: the photo is kept and the app reads it later.
  }

  if (!scan || scan.kind !== 'meal') {
    // A receipt can show a name or a card number, so its photo stays private in the Drive folder.
    var fileId;
    try {
      fileId = uploadPhoto_(image, mime, scan && scan.kind === 'receipt' ? 'Receipt' : 'Photo', true).fileId;
    } catch (e) {
      return 'Rumah could not keep this photo right now. Try again in a minute.';
    }
    var waiting = shareWaitingRow_(scan, { id: Utilities.getUuid(), memberId: memberId, ts: ts, fileId: fileId });
    return saveShared_('inbox', waiting) ? shareWaitingReply_(waiting, !scan) : 'Rumah could not save this photo right now. Try again in a minute.';
  }

  var tz = 'Asia/Kuala_Lumpur';
  try { tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone() || tz; } catch (e) { /* keep default */ }
  var mealType = mealTypeFromTime_(body.time, Number(Utilities.formatDate(new Date(ts), tz, 'H')));
  var photoUrl = '';
  try {
    photoUrl = uploadPhoto_(image, mime, 'Meal').url;
  } catch (e) {
    // Drive hiccup: still log the meal, without the photo.
  }
  var row = shareMealRow_(scan, { id: Utilities.getUuid(), memberId: memberId, ts: ts, mealType: mealType, photoUrl: photoUrl });
  if (!saveShared_('meals', row)) return 'Rumah could not save this meal right now. Try again in a minute.';
  return shareReply_(row) + (photoUrl ? '' : ' (The photo could not be kept.)');
}

/**
 * The photo of a row in the Inbox, for the app (which has the passcode). Only files in Rumah's own photo
 * folder are handed out, so a made-up row can never open another file in the owner's Drive.
 */
function sharedPhoto_(id) {
  var mine = function (r) { return String(r.id) === String(id || '') && r.fileId; };
  var row = readTable_('inbox').filter(mine)[0] || readTable_('receipts').filter(mine)[0];
  if (!row) throw new Error('This photo is not here any more.');
  var file = null;
  try {
    var found = DriveApp.getFileById(String(row.fileId));
    var home = photoFolder_().getId();
    var parents = found.getParents();
    while (parents.hasNext()) if (parents.next().getId() === home) file = found;
  } catch (e) {
    // Deleted from Drive.
  }
  if (!file) throw new Error('This photo is no longer in the Rumah Photos folder in Google Drive.');
  var blob = file.getBlob();
  return { image: Utilities.base64Encode(blob.getBytes()), mimeType: blob.getContentType() || 'image/jpeg' };
}

// ---------------------------------------------------------------- Notifications (Web Push)
//
// Rumah sends its own push notifications to iPhones (iOS 16.4+, app added to the Home Screen)
// and other browsers using the standard Web Push protocol: VAPID (RFC 8292) to identify this
// script, aes128gcm payload encryption (RFC 8291). Apps Script has no elliptic-curve crypto, so
// P-256 and AES-GCM are implemented below with BigInt. Randomness comes from Utilities.getUuid()
// (Java's SecureRandom).

var FORECAST_SHEET = 'Forecast';
var FORECAST_HEADERS = ['id', 'name', 'owner', 'buyBy', 'runOut', 'expiry', 'openExpiry', 'restock', 'status', 'onList'];
var DEVICES_SHEET = 'PushDevices';
var DEVICES_HEADERS = ['id', 'endpoint', 'p256dh', 'auth', 'memberId', 'label', 'createdAt', 'lastSent'];

function notifySettings_() {
  var props = PropertiesService.getScriptProperties();
  return {
    enabled: props.getProperty('NOTIFY_ENABLED') === 'true',
    hour: Number(props.getProperty('NOTIFY_HOUR') || 8),
    kinds: notifyKinds_(),
    publicKey: vapidKeys_().publicKey,
    devices: readDevices_().map(function (d) { return { id: d.id, memberId: d.memberId, label: d.label, createdAt: d.createdAt }; }),
  };
}

/** What the daily reminder includes: things to buy (shopping), chores due, expiring items. */
var NOTIFY_KINDS = ['shopping', 'chores', 'expiring', 'personal', 'bills'];

function notifyKinds_() {
  var v = PropertiesService.getScriptProperties().getProperty('NOTIFY_KINDS');
  if (v === null) return NOTIFY_KINDS.slice();
  return v.split(',').filter(function (k) { return NOTIFY_KINDS.indexOf(k) >= 0; });
}

function setNotify_(patch) {
  var props = PropertiesService.getScriptProperties();
  if (patch.enabled !== undefined) props.setProperty('NOTIFY_ENABLED', patch.enabled ? 'true' : 'false');
  if (patch.hour !== undefined) props.setProperty('NOTIFY_HOUR', String(Math.max(0, Math.min(23, Math.round(Number(patch.hour) || 0)))));
  if (patch.kinds !== undefined) {
    var kinds = (Array.isArray(patch.kinds) ? patch.kinds : []).filter(function (k) { return NOTIFY_KINDS.indexOf(k) >= 0; });
    props.setProperty('NOTIFY_KINDS', kinds.join(','));
  }
  var s = notifySettings_();
  installReminderTrigger_(s.enabled, s.hour);
  return s;
}

function installReminderTrigger_(enabled, hour) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendDailyReminders' || t.getHandlerFunction() === 'sendMemberReminders') ScriptApp.deleteTrigger(t);
  });
  if (!enabled) return;
  ScriptApp.newTrigger('sendMemberReminders').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('sendDailyReminders')
    .timeBased()
    .everyDays(1)
    .atHour(hour)
    .inTimezone(SpreadsheetApp.getActive().getSpreadsheetTimeZone())
    .create();
}

// ---- Devices (one row per phone / browser that turned notifications on)

function devicesSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(DEVICES_SHEET);
  if (!sh) {
    sh = ss.insertSheet(DEVICES_SHEET);
    sh.getRange(1, 1, 1, DEVICES_HEADERS.length).setValues([DEVICES_HEADERS]);
    sh.getRange(1, 1, sh.getMaxRows(), DEVICES_HEADERS.length).setNumberFormat('@');
    sh.hideSheet();
  }
  return sh;
}

function readDevices_() {
  var sh = devicesSheet_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, DEVICES_HEADERS.length).getDisplayValues().map(function (row, i) {
    var o = { row: i + 2 };
    DEVICES_HEADERS.forEach(function (k, j) { o[k] = row[j]; });
    return o;
  }).filter(function (d) { return d.endpoint; });
}

function deviceId_(endpoint) {
  return b64u_(sha256_(utf8_(endpoint))).slice(0, 16);
}

function savePushDevice_(sub, memberId, label) {
  if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw new Error('Invalid push subscription.');
  if (!/^https:\/\//.test(sub.endpoint)) throw new Error('Invalid push endpoint.');
  var id = deviceId_(sub.endpoint);
  var row = [id, sub.endpoint, sub.keys.p256dh, sub.keys.auth, memberId || '', String(label || '').slice(0, 60), new Date().toISOString(), ''];
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = devicesSheet_();
    var existing = readDevices_().filter(function (d) { return d.id === id; })[0];
    if (existing) sh.getRange(existing.row, 1, 1, row.length).setValues([row]);
    else sh.appendRow(row);
  } finally {
    lock.releaseLock();
  }
  return id;
}

function removePushDevice_(endpointOrId) {
  var id = /^https:/.test(endpointOrId) ? deviceId_(endpointOrId) : endpointOrId;
  var sh = devicesSheet_();
  readDevices_().filter(function (d) { return d.id === id; }).reverse().forEach(function (d) { sh.deleteRow(d.row); });
}

// ---- Forecast snapshot uploaded by the app

/** Store the app's latest forecast so the daily trigger knows what's due (no need to recompute it here). */
function saveForecast_(rows) {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(FORECAST_SHEET);
  if (!sh) {
    sh = ss.insertSheet(FORECAST_SHEET);
    sh.hideSheet();
  }
  sh.clearContents();
  var values = [FORECAST_HEADERS].concat(rows.slice(0, 2000).map(function (r) {
    return FORECAST_HEADERS.map(function (k) {
      var v = r[k];
      return typeof v === 'boolean' ? (v ? 'TRUE' : '') : String(v == null ? '' : v);
    });
  }));
  sh.getRange(1, 1, values.length, FORECAST_HEADERS.length).setNumberFormat('@').setValues(values);
  PropertiesService.getScriptProperties().setProperty('FORECAST_AT', new Date().toISOString());
}

function readForecast_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(FORECAST_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var values = sh.getRange(1, 1, sh.getLastRow(), FORECAST_HEADERS.length).getDisplayValues();
  return values.slice(1).map(function (row) {
    var o = {};
    FORECAST_HEADERS.forEach(function (k, i) { o[k] = row[i]; });
    o.restock = o.restock === 'TRUE';
    o.onList = o.onList === 'TRUE';
    return o;
  });
}

// ---- Building and sending the reminder

/** Time-trigger entry point (installed from the app's Settings > Notifications). */
function sendDailyReminders() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('NOTIFY_ENABLED') !== 'true' || !readDevices_().length) return;
  sendReminders_(false);
}

/**
 * Build today's reminder and push it to every device (or only `onlyEndpoint`, for "Send a test").
 * Returns { title, sent, failed } ; title is '' when nothing was due.
 */
function sendReminders_(test, onlyEndpoint) {
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  var day = function (offset) { return Utilities.formatDate(new Date(Date.now() + offset * 86400000), tz, 'yyyy-MM-dd'); };
  var today = day(0);
  var in3 = day(3);
  var in14 = day(14);
  var members = {};
  readTable_('members').forEach(function (m) { members[m.id] = m.name; });
  var who = function (id) { return id && members[id] ? ' (' + members[id] + ')' : ''; };
  var short = function (iso) {
    if (iso === today) return 'today';
    if (iso === day(1)) return 'tomorrow';
    return Utilities.formatDate(new Date(iso + 'T12:00:00Z'), 'UTC', 'd MMM');
  };

  var kinds = notifyKinds_();
  var want = function (k) { return kinds.indexOf(k) >= 0; };
  var rows = readForecast_();
  var buy = [];
  var expiring = [];
  var buyIds = {};
  rows.forEach(function (r) {
    if (r.expiry && r.expiry <= in3) expiring.push(r.name + who(r.owner) + (r.expiry < today ? ' expired' : ' expires ' + short(r.expiry)));
    else if (r.openExpiry && r.openExpiry <= in14) expiring.push(r.name + who(r.owner) + (r.openExpiry < today ? ' past its use-by after opening' : ' use by ' + short(r.openExpiry)));
    if (r.restock || (r.buyBy && r.buyBy <= today)) {
      buyIds[r.id] = true;
      buy.push(r.name + who(r.owner) + (r.status === 'out' ? ' (out)' : r.runOut && r.runOut >= today ? ' - runs out ' + short(r.runOut) : ''));
    }
  });

  // Things added to the shopping list by hand (or items not in the forecast) and not ticked yet.
  readTable_('shopping').forEach(function (s) {
    if (s.checked === true || s.checked === 'TRUE' || (s.itemId && buyIds[s.itemId])) return;
    var label = s.text || (s.itemId ? (rows.filter(function (r) { return r.id === s.itemId; })[0] || {}).name : '');
    if (label) buy.push(label);
  });
  if (!want('shopping')) buy = [];
  if (!want('expiring')) expiring = [];

  var chores = !want('chores') ? [] : readTable_('chores').filter(function (c) {
    return !(c.archived === true || c.archived === 'TRUE') && c.nextDue && String(c.nextDue).slice(0, 10) <= today;
  }).map(function (c) {
    return c.name + who(c.assigneeId) + (String(c.nextDue).slice(0, 10) < today ? ' (overdue)' : '');
  });

  // Recurring bills and subscriptions due within 3 days (or overdue).
  var bills = !want('bills') ? [] : readTable_('bills').filter(function (b) {
    var active = !(b.active === false || b.active === 'FALSE');
    return active && b.nextDue && String(b.nextDue).slice(0, 10) <= in3;
  }).map(function (b) {
    var due = String(b.nextDue).slice(0, 10);
    var amt = Number(b.amountSen) > 0 ? ' RM' + (Number(b.amountSen) / 100).toFixed(2) : '';
    return b.name + amt + (due < today ? ' (overdue)' : ' due ' + short(due));
  });

  var lines = [];
  if (buy.length) lines.push('Buy: ' + buy.join(', '));
  if (expiring.length) lines.push('Expiring: ' + expiring.join('; '));
  if (chores.length) lines.push('Chores: ' + chores.join(', '));
  if (bills.length) lines.push('Bills: ' + bills.join(', '));

  var parts = [];
  if (buy.length) parts.push(buy.length + ' to buy');
  if (expiring.length) parts.push(expiring.length + ' expiring');
  if (chores.length) parts.push(chores.length + (chores.length === 1 ? ' chore' : ' chores'));
  if (bills.length) parts.push(bills.length + (bills.length === 1 ? ' bill due' : ' bills due'));

  if (!lines.length) {
    if (!test) return { title: '', sent: 0, failed: 0 };
    lines.push('Notifications are working. Nothing is due today.');
  }
  if (test && !rows.length) lines.push('(Open Rumah once so it can upload your forecast.)');
  var title = (test ? 'Test: ' : '') + (parts.length ? parts.join(', ') : 'All good');
  var url = buy.length ? '#/shopping' : chores.length && !expiring.length ? '#/chores' : bills.length && !expiring.length ? '#/spending' : '#/';
  var result = pushToDevices_({ title: title, body: lines.join('\n'), url: url, tag: test ? 'rumah-test' : 'rumah-daily' }, onlyEndpoint);
  result.title = title;
  return result;
}

/** Send one notification to all devices (or one). Removes devices the push service says are gone. */
function pushToDevices_(message, onlyEndpoint) {
  var devices = readDevices_();
  if (onlyEndpoint) devices = devices.filter(function (d) { return d.endpoint === onlyEndpoint; });
  if (!devices.length) throw new Error(onlyEndpoint ? 'This device isn\'t registered. Turn notifications off and on again.' : 'No devices have notifications turned on yet.');
  var payload = JSON.stringify(message);
  var sent = 0;
  var errors = [];
  var sh = devicesSheet_();
  devices.slice().reverse().forEach(function (d) {
    var res = webPush_(d, payload);
    if (res.code >= 200 && res.code < 300) {
      sent++;
      sh.getRange(d.row, DEVICES_HEADERS.indexOf('lastSent') + 1).setValue(new Date().toISOString());
    } else if (res.code === 404 || res.code === 410) {
      sh.deleteRow(d.row); // unsubscribed or expired
      errors.push((d.label || 'A device') + ' was no longer subscribed and was removed');
    } else {
      errors.push((d.label || 'device') + ': ' + res.code + ' ' + res.body.slice(0, 160));
    }
  });
  if (!sent && errors.length) throw new Error('Push failed. ' + errors.join('; '));
  return { sent: sent, failed: errors.length, errors: errors };
}

// ---- Personal reminders (hourly): each member's habits, check-ins, gratitude and timed to-dos

/** Hourly time-trigger entry point. Sends each member's own reminders to the devices registered to that member. */
function sendMemberReminders() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('NOTIFY_ENABLED') !== 'true' || notifyKinds_().indexOf('personal') < 0) return;
  var devices = readDevices_().filter(function (d) { return d.memberId; });
  if (!devices.length) return;
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  var now = new Date();
  var plan = memberReminders_(now, tz, Number(props.getProperty('NOTIFY_HOUR') || 8), devices.map(function (d) { return d.memberId; }));
  var cache = CacheService.getScriptCache();
  plan.forEach(function (m) {
    var key = 'mr_' + m.memberId + '_' + m.tag;
    if (cache.get(key)) return;
    try {
      pushToMember_(devices, m.memberId, { title: m.title, body: m.body, url: m.url, tag: m.tag });
      cache.put(key, '1', 7200);
    } catch (e) { /* one member's failure should not stop the others */ }
  });
}

function pushToMember_(devices, memberId, message) {
  var payload = JSON.stringify(message);
  var sh = devicesSheet_();
  devices.filter(function (d) { return d.memberId === memberId; }).slice().reverse().forEach(function (d) {
    var res = webPush_(d, payload);
    if (res.code >= 200 && res.code < 300) sh.getRange(d.row, DEVICES_HEADERS.indexOf('lastSent') + 1).setValue(new Date().toISOString());
    else if (res.code === 404 || res.code === 410) sh.deleteRow(d.row);
  });
}

function parseJson_(v, fallback) {
  if (v && typeof v === 'object') return v;
  try { return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
}

function hhmmToMin_(s) {
  var m = /^(\d{1,2}):(\d{2})/.exec(String(s || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

/**
 * Work out which personal reminders are due in the current hour for each member who has a device.
 * Returns [{ memberId, tag, title, body, url }]. Pure apart from reading the tables.
 */
function memberReminders_(now, tz, dailyHour, memberIds) {
  var today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var hour = Number(Utilities.formatDate(now, tz, 'H'));
  var weekday = Number(Utilities.formatDate(now, tz, 'u')) % 7; // 0 = Sunday
  var nowMin = hour * 60;
  var inHour = function (t) { var m = hhmmToMin_(t); return m >= 0 && Math.floor(m / 60) === hour; };
  var gone = function (r) { return !!(r.deleted_at || r.archived_at); };
  var wanted = {};
  memberIds.forEach(function (id) { wanted[id] = true; });

  var profiles = {};
  readTable_('profiles').forEach(function (p) { profiles[p.id] = p; });
  var habits = readTable_('habits').filter(function (h) { return wanted[h.user_id] && !gone(h); });
  var done = {};
  readTable_('habit_completions').forEach(function (c) {
    if (String(c.local_date).slice(0, 10) === today && (c.status === 'done' || c.status === 'skipped')) done[c.habit_id] = true;
  });
  var checkins = {};
  readTable_('daily_checkins').forEach(function (c) { if (String(c.local_date).slice(0, 10) === today) checkins[c.user_id] = c; });
  var grateful = {};
  readTable_('gratitude_entries').forEach(function (g) { if (String(g.local_date).slice(0, 10) === today) grateful[g.user_id] = true; });
  var plans = readTable_('plans').filter(function (p) {
    return wanted[p.user_id] && !gone(p) && p.status !== 'done' && String(p.plan_date).slice(0, 10) === today;
  });

  var scheduled = function (h) {
    if (h.start_date && String(h.start_date).slice(0, 10) > today) return false;
    if (h.frequency_type === 'weekdays') return parseJson_(h.weekdays, []).map(Number).indexOf(weekday) >= 0;
    return true;
  };

  var out = [];
  memberIds.filter(function (id, i) { return memberIds.indexOf(id) === i; }).forEach(function (id) {
    var p = profiles[id] || {};
    var r = parseJson_(p.reminders, {});
    var quiet = r.quiet || { enabled: true, start: '22:30', end: '07:00' };
    var qs = hhmmToMin_(quiet.start), qe = hhmmToMin_(quiet.end);
    var isQuiet = quiet.enabled !== false && qs >= 0 && qe >= 0 && qs !== qe &&
      (qs < qe ? nowMin >= qs && nowMin < qe : nowMin >= qs || nowMin < qe);
    var add = function (tag, title, body, url) { out.push({ memberId: id, tag: tag + '-' + today, title: title, body: body, url: url }); };

    var mine = habits.filter(function (h) { return h.user_id === id && scheduled(h) && !done[h.id]; });
    // Habits with their own reminder time (these ignore quiet hours: the member chose the time).
    mine.filter(function (h) { return inHour(h.reminder_time); }).forEach(function (h) {
      add('habit-' + h.id, 'Time for ' + h.name, 'Tap to tick it off.', '#/me');
    });
    // Timed to-dos and appointments.
    plans.filter(function (pl) { return pl.user_id === id && pl.start_time && inHour(pl.start_time); }).forEach(function (pl) {
      add('plan-' + pl.id, pl.title, 'At ' + String(pl.start_time).slice(0, 5), '#/chores');
    });
    if (isQuiet) return;
    if (r.habits && r.habits.enabled && inHour(r.habits.time) && mine.length) {
      add('habits', 'A gentle nudge', mine.length + (mine.length === 1 ? ' habit is' : ' habits are') + ' still open today: ' +
        mine.slice(0, 4).map(function (h) { return h.name; }).join(', '), '#/me');
    }
    var ci = checkins[id] || {};
    if (r.morning && r.morning.enabled && inHour(r.morning.time) && !ci.morning_mood) {
      add('morning', 'Plan your day', 'Take a minute to set your main priority for today.', '#/me/journal?checkin=morning');
    }
    if (r.evening && r.evening.enabled && inHour(r.evening.time) && !ci.evening_mood) {
      add('evening', 'Evening reflection', 'How did today go? A few words is plenty.', '#/me/journal?checkin=evening');
    }
    if (r.gratitude && r.gratitude.enabled && inHour(r.gratitude.time) && !grateful[id]) {
      add('gratitude', 'One good thing', 'What is something small you are grateful for today?', '#/me/journal');
    }
    // Untimed personal to-dos for today, at the household reminder hour.
    var todo = plans.filter(function (pl) { return pl.user_id === id && !pl.start_time; });
    if (hour === dailyHour && todo.length) {
      add('todo', todo.length + (todo.length === 1 ? ' to-do today' : ' to-dos today'),
        todo.slice(0, 5).map(function (pl) { return pl.title; }).join(', '), '#/chores');
    }
  });
  return out;
}

/** Encrypt and POST one Web Push message. Returns { code, body }. */
function webPush_(device, text) {
  var keys = vapidKeys_();
  var origin = device.endpoint.match(/^https:\/\/[^/]+/)[0];
  var jwt = vapidJwt_(origin, keys.d);
  var body = encryptPayload_(utf8_(text).slice(0, 3000), b64uDecode_(device.p256dh), b64uDecode_(device.auth));
  var res = UrlFetchApp.fetch(device.endpoint, {
    method: 'post',
    contentType: 'application/octet-stream',
    payload: toSigned_(body),
    headers: {
      TTL: '86400',
      Urgency: 'normal',
      'Content-Encoding': 'aes128gcm',
      Authorization: 'vapid t=' + jwt + ', k=' + keys.publicKey,
    },
    muteHttpExceptions: true,
  });
  return { code: res.getResponseCode(), body: res.getContentText() || '' };
}

/** This script's VAPID key pair, created on first use and kept in Script Properties. */
function vapidKeys_() {
  var props = PropertiesService.getScriptProperties();
  var priv = props.getProperty('VAPID_PRIVATE_KEY');
  var pub = props.getProperty('VAPID_PUBLIC_KEY');
  if (!priv || !pub) {
    var d = randomScalar_();
    pub = b64u_(ecPublicBytes_(d));
    priv = b64u_(bigToBytes_(d, 32));
    props.setProperty('VAPID_PRIVATE_KEY', priv);
    props.setProperty('VAPID_PUBLIC_KEY', pub);
  }
  return { d: bytesToBig_(b64uDecode_(priv)), publicKey: pub };
}

function vapidJwt_(audience, d) {
  var subject = prop_('VAPID_SUBJECT') || prop_('APP_URL') || 'https://rdavincii.github.io/rumah/';
  var header = b64u_(utf8_(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  var claims = b64u_(utf8_(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 3600, sub: subject })));
  var input = header + '.' + claims;
  return input + '.' + b64u_(ecdsaSign_(sha256_(utf8_(input)), d));
}

/** RFC 8291 aes128gcm body: header (salt, record size, sender key) + one encrypted record. */
function encryptPayload_(plain, uaPublic, authSecret) {
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('Bad device key.');
  var asPriv = randomScalar_();
  var asPublic = ecPublicBytes_(asPriv);
  var uaPoint = { x: bytesToBig_(uaPublic.slice(1, 33)), y: bytesToBig_(uaPublic.slice(33, 65)) };
  if (!ecOnCurve_(uaPoint)) throw new Error('Bad device key.');
  var shared = bigToBytes_(ecMul_(asPriv, uaPoint).x, 32);
  var salt = randomBytes_(16);
  var prkKey = hmac_(authSecret, shared);
  var ikm = hmac_(prkKey, concat_(utf8_('WebPush: info'), [0], uaPublic, asPublic, [1]));
  var prk = hmac_(salt, ikm);
  var cek = hmac_(prk, concat_(utf8_('Content-Encoding: aes128gcm'), [0, 1])).slice(0, 16);
  var nonce = hmac_(prk, concat_(utf8_('Content-Encoding: nonce'), [0, 1])).slice(0, 12);
  var record = aesGcmEncrypt_(cek, nonce, concat_(plain, [2]));
  var rs = 4096;
  return concat_(salt, [(rs >>> 24) & 255, (rs >>> 16) & 255, (rs >>> 8) & 255, rs & 255], [65], asPublic, record);
}

// ---- Bytes (unsigned 0-255 arrays internally; Apps Script's Utilities uses signed bytes)

function toSigned_(a) { return a.map(function (b) { return b > 127 ? b - 256 : b; }); }
function toUnsigned_(a) { var out = []; for (var i = 0; i < a.length; i++) out.push(a[i] & 255); return out; }
function utf8_(s) { return toUnsigned_(Utilities.newBlob(s).getBytes()); }
function concat_() { var out = []; for (var i = 0; i < arguments.length; i++) out = out.concat(Array.prototype.slice.call(arguments[i])); return out; }
function b64u_(bytes) { return Utilities.base64EncodeWebSafe(toSigned_(bytes)).replace(/=+$/, ''); }
function b64uDecode_(s) {
  s = String(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  while (s.length % 4) s += '=';
  return toUnsigned_(Utilities.base64DecodeWebSafe(s));
}
function sha256_(bytes) { return toUnsigned_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, toSigned_(bytes))); }
function hmac_(key, data) { return toUnsigned_(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, toSigned_(data), toSigned_(key))); }
function randomBytes_(n) {
  var out = [];
  while (out.length < n) out = out.concat(sha256_(utf8_(Utilities.getUuid() + Utilities.getUuid() + Date.now() + Math.random())));
  return out.slice(0, n);
}
function bytesToBig_(bytes) {
  var hex = bytes.map(function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
  return BigInt('0x' + (hex || '0'));
}
function bigToBytes_(n, len) {
  var hex = n.toString(16);
  while (hex.length < len * 2) hex = '0' + hex;
  var out = [];
  for (var i = 0; i < len; i++) out.push(parseInt(hex.substr(i * 2, 2), 16));
  return out;
}

// ---- P-256 (affine coordinates; fast enough for a few signatures a day)

var EC_ = null;
function ec_() {
  if (EC_) return EC_;
  if (typeof BigInt === 'undefined') throw new Error('Notifications need the V8 runtime (Project Settings > Enable Chrome V8 runtime).');
  EC_ = {
    p: BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
    n: BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
    b: BigInt('0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b'),
    G: {
      x: BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
      y: BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'),
    },
    zero: BigInt(0),
    one: BigInt(1),
    two: BigInt(2),
    three: BigInt(3),
  };
  return EC_;
}
function mod_(a, m) { var r = a % m; return r < ec_().zero ? r + m : r; }
function inv_(a, m) {
  var c = ec_();
  var lm = c.one, hm = c.zero, low = mod_(a, m), high = m;
  while (low > c.one) {
    var r = high / low;
    var nm = hm - lm * r, nw = high - low * r;
    hm = lm; high = low; lm = nm; low = nw;
  }
  return mod_(lm, m);
}
function ecOnCurve_(P) {
  var c = ec_();
  return mod_(P.y * P.y - (P.x * P.x * P.x - c.three * P.x + c.b), c.p) === c.zero;
}
function ecAdd_(P, Q) {
  var c = ec_();
  if (!P) return Q;
  if (!Q) return P;
  var l;
  if (P.x === Q.x) {
    if (mod_(P.y + Q.y, c.p) === c.zero) return null;
    l = mod_((c.three * P.x * P.x - c.three) * inv_(c.two * P.y, c.p), c.p);
  } else {
    l = mod_((Q.y - P.y) * inv_(Q.x - P.x, c.p), c.p);
  }
  var x = mod_(l * l - P.x - Q.x, c.p);
  return { x: x, y: mod_(l * (P.x - x) - P.y, c.p) };
}
function ecMul_(k, P) {
  var c = ec_();
  var R = null;
  var bits = k.toString(2);
  for (var i = 0; i < bits.length; i++) {
    R = ecAdd_(R, R);
    if (bits[i] === '1') R = ecAdd_(R, P);
  }
  return R;
}
function ecPublicBytes_(d) {
  var P = ecMul_(d, ec_().G);
  return concat_([4], bigToBytes_(P.x, 32), bigToBytes_(P.y, 32));
}
function randomScalar_() {
  var c = ec_();
  for (;;) {
    var k = bytesToBig_(randomBytes_(32));
    if (k > c.zero && k < c.n) return k;
  }
}
/** ECDSA P-256 signature over a SHA-256 digest, as raw r||s (the JWT ES256 format). */
function ecdsaSign_(digest, d) {
  var c = ec_();
  var z = bytesToBig_(digest);
  for (;;) {
    var k = randomScalar_();
    var r = mod_(ecMul_(k, c.G).x, c.n);
    if (r === c.zero) continue;
    var s = mod_(inv_(k, c.n) * (z + r * d), c.n);
    if (s === c.zero) continue;
    return concat_(bigToBytes_(r, 32), bigToBytes_(s, 32));
  }
}

// ---- AES-128-GCM (single message, no associated data)

var AES_ = null;
function aes_() {
  if (AES_) return AES_;
  var sbox = [], xtime = function (a) { return ((a << 1) ^ (a & 128 ? 0x1b : 0)) & 255; };
  // Build the S-box from the multiplicative inverse in GF(2^8).
  var p = 1, q = 1;
  do {
    p = p ^ xtime(p);
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255;
    if (q & 128) q ^= 0x09;
    var x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
    sbox[p] = (x ^ 0x63) & 255;
  } while (p !== 1);
  sbox[0] = 0x63;
  AES_ = { sbox: sbox, xtime: xtime };
  return AES_;
}
function aesExpand_(key) {
  var A = aes_(), w = key.slice(), rcon = 1;
  for (var i = 16; i < 176; i += 4) {
    var t = w.slice(i - 4, i);
    if (i % 16 === 0) {
      t = [A.sbox[t[1]] ^ rcon, A.sbox[t[2]], A.sbox[t[3]], A.sbox[t[0]]];
      rcon = A.xtime(rcon);
    }
    for (var j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j];
  }
  return w;
}
function aesBlock_(w, input) {
  var A = aes_(), s = input.slice(), r, i, c;
  for (i = 0; i < 16; i++) s[i] ^= w[i];
  for (r = 1; r <= 10; r++) {
    for (i = 0; i < 16; i++) s[i] = A.sbox[s[i]];
    s = [s[0], s[5], s[10], s[15], s[4], s[9], s[14], s[3], s[8], s[13], s[2], s[7], s[12], s[1], s[6], s[11]];
    if (r < 10) {
      for (c = 0; c < 16; c += 4) {
        var a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3], all = a0 ^ a1 ^ a2 ^ a3;
        s[c] ^= all ^ A.xtime(a0 ^ a1);
        s[c + 1] ^= all ^ A.xtime(a1 ^ a2);
        s[c + 2] ^= all ^ A.xtime(a2 ^ a3);
        s[c + 3] ^= all ^ A.xtime(a3 ^ a0);
      }
    }
    for (i = 0; i < 16; i++) s[i] ^= w[r * 16 + i];
  }
  return s;
}
function gfMul_(X, Y) {
  var c = ec_();
  var R = BigInt('0xe1000000000000000000000000000000');
  var Z = c.zero, V = Y;
  for (var i = 127; i >= 0; i--) {
    if ((X >> BigInt(i)) & c.one) Z ^= V;
    V = V & c.one ? (V >> c.one) ^ R : V >> c.one;
  }
  return Z;
}
function aesGcmEncrypt_(key, iv, plain) {
  var w = aesExpand_(key);
  var zero16 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  var H = bytesToBig_(aesBlock_(w, zero16));
  var counter = function (n) { return concat_(iv, [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]); };
  var out = [];
  for (var off = 0, n = 2; off < plain.length; off += 16, n++) {
    var ks = aesBlock_(w, counter(n));
    for (var i = 0; i < 16 && off + i < plain.length; i++) out.push(plain[off + i] ^ ks[i]);
  }
  var Y = ec_().zero;
  for (var o = 0; o < out.length; o += 16) {
    var block = out.slice(o, o + 16);
    while (block.length < 16) block.push(0);
    Y = gfMul_(Y ^ bytesToBig_(block), H);
  }
  var bitLen = out.length * 8;
  Y = gfMul_(Y ^ bytesToBig_(concat_([0, 0, 0, 0, 0, 0, 0, 0], bigToBytes_(BigInt(bitLen), 8))), H);
  var ek = aesBlock_(w, counter(1));
  var S = bigToBytes_(Y, 16);
  var tag = S.map(function (b, i) { return b ^ ek[i]; });
  return concat_(out, tag);
}

/**
 * Run once from the editor after pasting a new version of this file, so
 * Google asks for the new permissions (Drive for photos, triggers for
 * daily reminders, external requests for push notifications and Gemini).
 */
function authorize() {
  DriveApp.getRootFolder();
  ScriptApp.getProjectTriggers();
  UrlFetchApp.getRequest('https://web.push.apple.com');
  vapidKeys_();
  Logger.log('Permissions OK. Now Deploy > Manage deployments > Edit > Version: New version > Deploy.');
}

/**
 * Search Lotus's Malaysia and Open Food/Beauty/Products Facts for clean product pack photos.
 */
function searchProductPhotos_(query) {
  var q = String(query || '').trim();
  if (!q) return [];
  var out = [];
  var seen = {};
  function add(url, title, source) {
    if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
    if (seen[url]) return;
    seen[url] = true;
    out.push({ url: url, title: String(title || q).trim(), source: source });
  }
  // 1. Lotus's Malaysia & Malaysian supermarket white-background product packshots
  try {
    var bingQ = q + ' (site:lotuss.com.my OR site:jayagrocer.com OR site:mydin.my OR product white background)';
    var bingUrl = 'https://www.bing.com/images/search?q=' + encodeURIComponent(bingQ) + '&qft=+filterui:photo-photo&form=IRFLTR';
    var bRes = UrlFetchApp.fetch(bingUrl, {
      muteHttpExceptions: true,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' }
    });
    if (bRes.getResponseCode() === 200) {
      var bHtml = bRes.getContentText();
      var mRe = /murl&quot;:&quot;(https?:\/\/[^&"]+)&quot;.*?t&quot;:&quot;([^&"]*)/g;
      var bm;
      while ((bm = mRe.exec(bHtml)) && out.length < 10) {
        var imgUrl = bm[1];
        var rawTitle = bm[2].replace(/&#\d+;|&amp;|&quot;|\uE000|\uE001/g, '').trim();
        var srcName = /lotuss/i.test(imgUrl) ? "Lotus's" : /jayagrocer/i.test(imgUrl) ? 'Jaya Grocer' : 'Product DB';
        add(imgUrl, rawTitle || q, srcName);
      }
    }
  } catch (e) {}
  // 2. Open Food / Beauty / Products Facts
  var hosts = [
    { host: 'world.openfoodfacts.org', label: 'Open Food Facts' },
    { host: 'world.openbeautyfacts.org', label: 'Open Beauty Facts' },
    { host: 'world.openproductsfacts.org', label: 'Open Products Facts' }
  ];
  for (var i = 0; i < hosts.length && out.length < 12; i++) {
    try {
      var u = 'https://' + hosts[i].host + '/cgi/search.pl?search_terms=' + encodeURIComponent(q) +
        '&search_simple=1&action=process&json=1&page_size=6&fields=product_name,product_name_en,brands,image_front_url,image_url';
      var r = UrlFetchApp.fetch(u, { muteHttpExceptions: true });
      if (r.getResponseCode() !== 200) continue;
      var data = JSON.parse(r.getContentText());
      var prods = (data && data.products) || [];
      for (var j = 0; j < prods.length && out.length < 12; j++) {
        var p = prods[j];
        var img = p.image_front_url || p.image_url;
        var name = p.product_name_en || p.product_name || q;
        var brand = p.brands ? String(p.brands).split(',')[0].trim() : '';
        add(img, brand ? brand + ' ' + name : name, hosts[i].label);
      }
    } catch (e2) {}
  }
  return out;
}

// ---------------------------------------------------------------- Setup & self-test

/** Run once from the editor: creates all tabs with headers and checks properties. */
function setup() {
  for (var t in SHEETS) getSheet_(t, true);
  deletedSheet_();
  var ss = SpreadsheetApp.getActive();
  var blank = ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
  Logger.log('Tabs ready.');
  Logger.log('PASSCODE set: ' + !!prop_('PASSCODE'));
  Logger.log('GEMINI_API_KEY set: ' + !!prop_('GEMINI_API_KEY') + ' (optional, for receipt scanning)');
}

/** Run from the editor to check reading/writing works. Leaves no data behind. */
function selfTest() {
  var id = 'selftest-' + Date.now();
  applyOps_([{ t: 'upsert', table: 'locations', row: { id: id, name: 'Self-test' } }]);
  var found = readTable_('locations').filter(function (r) { return r.id === id; })[0];
  if (!found) throw new Error('Write/read failed');
  applyOps_([{ t: 'delete', table: 'locations', id: id }]);
  var gone = readTable_('locations').filter(function (r) { return r.id === id; }).length === 0;
  if (!gone) throw new Error('Delete failed');
  Logger.log('Self-test passed. PASSCODE set: ' + !!prop_('PASSCODE'));
}
