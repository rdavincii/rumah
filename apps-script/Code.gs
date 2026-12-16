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
};

/** Preferred column order when a tab is created. New fields are appended automatically. */
var HEADERS = {
  members: ['id', 'name', 'color'],
  locations: ['id', 'name'],
  items: ['id', 'name', 'brand', 'category', 'locationId', 'unit', 'qty', 'lowThreshold', 'useStep', 'lifetimeDays',
    'bufferDays', 'expiryDate', 'barcode', 'imageUrl', 'defaultStore', 'defaultPrice', 'notes', 'snoozeUntil',
    'archived', 'createdAt', 'ownerId', 'usageMode', 'openedAt', 'paoMonths', 'routine', 'usesPerUnit'],
  events: ['id', 'itemId', 'type', 'qty', 'memberId', 'at'],
  purchases: ['id', 'date', 'name', 'category', 'qty', 'unitPrice', 'total', 'store', 'itemId', 'receiptId', 'memberId'],
  receipts: ['id', 'date', 'store', 'total', 'itemCount', 'memberId'],
  shopping: ['id', 'itemId', 'text', 'qty', 'store', 'addedBy', 'checked', 'createdAt'],
  chores: ['id', 'name', 'area', 'frequencyDays', 'assigneeId', 'rotate', 'lastDone', 'nextDue', 'notes', 'archived'],
  choreLog: ['id', 'choreId', 'memberId', 'at'],
};

/** Columns stored as numbers / booleans. Everything else is forced to plain text so
 *  Sheets never turns dates, ids or barcodes into Date objects or scientific notation. */
var NUMERIC = ['qty', 'lowThreshold', 'useStep', 'lifetimeDays', 'bufferDays', 'defaultPrice', 'unitPrice', 'total',
  'itemCount', 'frequencyDays', 'paoMonths', 'usesPerUnit'];
var BOOLEAN = ['archived', 'checked', 'rotate'];

// ---------------------------------------------------------------- HTTP

function doGet() {
  return json_({ ok: true, app: 'Rumah', message: 'Rumah API is running. Connect from the Rumah app.' });
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!checkPasscode_(body.passcode)) {
      return json_({ ok: false, code: 'AUTH', error: 'Wrong household passcode.' });
    }
    switch (body.action) {
      case 'ping':
        return json_({
          ok: true,
          sheetName: SpreadsheetApp.getActive().getName(),
          hasGemini: !!prop_('GEMINI_API_KEY'),
        });
      case 'pull':
        return json_({ ok: true, tables: readAll_() });
      case 'push': {
        var lock = LockService.getScriptLock();
        lock.waitLock(30000);
        try {
          applyOps_(body.ops || []);
        } finally {
          lock.releaseLock();
        }
        return json_({ ok: true, tables: readAll_() });
      }
      case 'parseReceipt':
        return json_({ ok: true, receipt: parseReceipt_(body.image, body.mimeType) });
      case 'identifyProduct':
        return json_({ ok: true, product: identifyProduct_(body.image, body.mimeType) });
      case 'uploadPhoto':
        return json_(Object.assign({ ok: true }, uploadPhoto_(body.image, body.mimeType, body.name)));
      case 'getNotify':
        return json_({ ok: true, notify: notifySettings_() });
      case 'setNotify':
        return json_({ ok: true, notify: setNotify_(body.notify || {}) });
      case 'testNotify':
        return json_({ ok: true, sent: sendReminders_(true) });
      case 'saveForecast':
        saveForecast_(body.rows || []);
        return json_({ ok: true });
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

function readTable_(table) {
  var sh = getSheet_(table, false);
  if (!sh) return [];
  var lastRow = sh.getLastRow();
  var lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  var values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  var rows = [];
  for (var r = 1; r < values.length; r++) {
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

/** Apply ops in memory per table, then write each changed table back in one call. */
function applyOps_(ops) {
  var byTable = {};
  ops.forEach(function (op) {
    if (!SHEETS[op.table]) throw new Error('Unknown table: ' + op.table);
    (byTable[op.table] = byTable[op.table] || []).push(op);
  });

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
        data.forEach(function (row) { row.push(''); });
        sh.getRange(1, c + 1).setValue(key).setFontWeight('bold');
        formatColumn_(sh, c + 1, key);
      }
      return c;
    };

    var deleted = false;
    byTable[table].forEach(function (op) {
      if (op.t === 'upsert') {
        var id = String(op.row.id);
        var i = index[id];
        if (i === undefined) {
          var fresh = headers.map(function () { return ''; });
          data.push(fresh);
          i = data.length - 1;
          index[id] = i;
        }
        for (var key in op.row) {
          var c = colOf(key);
          while (data[i].length < headers.length) data[i].push('');
          data[i][c] = cellIn_(key, op.row[key]);
        }
      } else if (op.t === 'inc') {
        var j = index[String(op.id)];
        if (j === undefined) return;
        var fc = colOf(op.field);
        var cur = Number(data[j][fc]) || 0;
        data[j][fc] = Math.round((cur + Number(op.delta || 0)) * 10000) / 10000;
      } else if (op.t === 'delete') {
        var k = index[String(op.id)];
        if (k === undefined) return;
        data[k] = null;
        delete index[String(op.id)];
        deleted = true;
      }
    });

    if (deleted) data = data.filter(function (row) { return row !== null; });
    data.forEach(function (row) { while (row.length < headers.length) row.push(''); });

    if (originalRows > 0) sh.getRange(2, 1, originalRows, headers.length).clearContent();
    if (data.length > 0) sh.getRange(2, 1, data.length, headers.length).setValues(data);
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

/**
 * Calls Gemini with an image + prompt and returns the parsed JSON reply.
 * `level` is the thinking level ('minimal' for quick reads, 'low' for receipts).
 *
 * Resilient to Google-side problems: if a model is overloaded (503), rate
 * limited (429), erroring (500/504) or retired (404), it moves on to the next
 * best Flash model. Busy models are skipped for 10 minutes so later requests
 * go straight to one that works.
 */
function gemini_(prompt, imageBase64, mimeType, schema, level) {
  var key = prop_('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY is not set in Script Properties.');
  var cache = CacheService.getScriptCache();
  var all = modelCandidates_(key);
  var fresh = all.filter(function (m) { return !cache.get('gemini_busy_' + m); });
  var candidates = (fresh.length ? fresh : all).slice(0, 4);
  var started = Date.now();
  var lastError = '';

  var call = function (m, withThinking) {
    var gen = { temperature: 0.1, responseMimeType: 'application/json', responseSchema: schema };
    if (withThinking) gen.thinkingConfig = thinkingFor_(m, level || 'low');
    return UrlFetchApp.fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent',
      {
        method: 'post',
        contentType: 'application/json',
        headers: { 'x-goog-api-key': key },
        payload: JSON.stringify({
          contents: [{ parts: (imageBase64 ? [{ inline_data: { mime_type: mimeType || 'image/jpeg', data: imageBase64 } }] : []).concat([{ text: prompt }]) }],
          generationConfig: gen,
        }),
        muteHttpExceptions: true,
      },
    );
  };

  for (var i = 0; i < candidates.length; i++) {
    if (i > 0 && Date.now() - started > 45000) break; // stay well inside the app's time limit
    var model = candidates[i];
    var res = call(model, true);
    var code = res.getResponseCode();
    var text = res.getContentText();
    if (code === 400 && /thinking/i.test(text)) {
      res = call(model, false); // this model doesn't accept the setting; use its default
      code = res.getResponseCode();
      text = res.getContentText();
    }
    if (code === 200) {
      var data = JSON.parse(text);
      var parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      // Skip any thought-summary parts; the answer is the last text part.
      var part = parts.filter(function (p) { return p.text && !p.thought; }).pop();
      if (!part || !part.text) throw new Error('Gemini returned no result. Try a clearer photo.');
      cache.put('gemini_last_model', model, 21600);
      return JSON.parse(part.text);
    }
    lastError = 'Gemini error ' + code + ' (' + model + '): ' + text.slice(0, 200);
    var busy = code === 429 || code === 500 || code === 503 || code === 504;
    var gone = code === 404 || (code === 400 && /not found|deprecat|retired|no longer|not supported/i.test(text));
    if (busy) cache.put('gemini_busy_' + model, '1', 600);
    else if (gone) cache.remove('gemini_models');
    else throw new Error(lastError); // e.g. bad key or bad image: another model won't help
  }
  throw new Error('Gemini is busy right now. Please try again in a minute. (' + lastError + ')');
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
    'Watsons, Guardian). Extract the store name, purchase date (YYYY-MM-DD), grand total in RM, and every ' +
    'purchased line item. For each item give a clean, readable product name (expand abbreviations, keep brand ' +
    'and size, e.g. "DUTCH LADY F/CRM 1L" -> "Dutch Lady Full Cream Milk 1L"), quantity, unit price and line ' +
    'total in RM. Merge discount lines into the item they apply to. Skip subtotal, tax, rounding, payment and ' +
    'change lines. If a value is unreadable, make your best estimate.';
  return gemini_(prompt, imageBase64, mimeType, {
    type: 'OBJECT',
    properties: {
      store: { type: 'STRING' },
      date: { type: 'STRING' },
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
      cache.get('gemini_last_model') + ': ' + JSON.stringify(r));
  } catch (e) {
    Logger.log('Test call failed after ' + ((Date.now() - t) / 1000).toFixed(1) + ' s: ' + e.message);
  }
}

// ---------------------------------------------------------------- Photos

/** Save an item photo in the "Rumah Photos" Drive folder and return a viewable image URL. */
function uploadPhoto_(imageBase64, mimeType, name) {
  if (!imageBase64) throw new Error('No photo received.');
  var folder = photoFolder_();
  var safe = String(name || 'item').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60).trim() || 'item';
  var blob = Utilities.newBlob(Utilities.base64Decode(imageBase64), mimeType || 'image/jpeg',
    safe + ' ' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd-HHmmss') + '.jpg');
  var file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    // Some Workspace accounts block link sharing; the photo then only shows for people signed in with access.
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

// ---------------------------------------------------------------- Notifications (ntfy)

var FORECAST_SHEET = 'Forecast';
var FORECAST_HEADERS = ['id', 'name', 'owner', 'buyBy', 'runOut', 'expiry', 'openExpiry', 'restock', 'status', 'onList'];

function notifySettings_() {
  var props = PropertiesService.getScriptProperties();
  var topic = props.getProperty('NTFY_TOPIC');
  if (!topic) {
    // Random, hard-to-guess topic: on ntfy.sh anyone who knows the name can read it.
    topic = 'rumah-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    props.setProperty('NTFY_TOPIC', topic);
  }
  return {
    topic: topic,
    enabled: props.getProperty('NOTIFY_ENABLED') === 'true',
    hour: Number(props.getProperty('NOTIFY_HOUR') || 8),
    server: props.getProperty('NTFY_SERVER') || 'https://ntfy.sh',
  };
}

function setNotify_(patch) {
  var props = PropertiesService.getScriptProperties();
  if (patch.enabled !== undefined) props.setProperty('NOTIFY_ENABLED', patch.enabled ? 'true' : 'false');
  if (patch.hour !== undefined) props.setProperty('NOTIFY_HOUR', String(Math.max(0, Math.min(23, Math.round(Number(patch.hour) || 0)))));
  if (patch.topic) props.setProperty('NTFY_TOPIC', String(patch.topic).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64));
  var s = notifySettings_();
  installReminderTrigger_(s.enabled, s.hour);
  return s;
}

function installReminderTrigger_(enabled, hour) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendDailyReminders') ScriptApp.deleteTrigger(t);
  });
  if (!enabled) return;
  ScriptApp.newTrigger('sendDailyReminders')
    .timeBased()
    .everyDays(1)
    .atHour(hour)
    .inTimezone(SpreadsheetApp.getActive().getSpreadsheetTimeZone())
    .create();
}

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

/** Time-trigger entry point (installed from the app's Settings > Notifications). */
function sendDailyReminders() {
  if (notifySettings_().enabled) sendReminders_(false);
}

/** Build today's reminder and push it. Returns a short description of what was sent ('' if nothing). */
function sendReminders_(test) {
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

  var rows = readForecast_();
  var buy = [];
  var expiring = [];
  rows.forEach(function (r) {
    if (r.expiry && r.expiry <= in3) expiring.push(r.name + who(r.owner) + (r.expiry < today ? ' expired' : ' expires ' + short(r.expiry)));
    else if (r.openExpiry && r.openExpiry <= in14) expiring.push(r.name + who(r.owner) + (r.openExpiry < today ? ' past its use-by after opening' : ' use by ' + short(r.openExpiry)));
    if (r.restock || (r.buyBy && r.buyBy <= today)) {
      buy.push(r.name + who(r.owner) + (r.status === 'out' ? ' (out)' : r.runOut && r.runOut >= today ? ' - runs out ' + short(r.runOut) : ''));
    }
  });

  var chores = readTable_('chores').filter(function (c) {
    return !(c.archived === true || c.archived === 'TRUE') && c.nextDue && String(c.nextDue).slice(0, 10) <= today;
  }).map(function (c) {
    return c.name + who(c.assigneeId) + (String(c.nextDue).slice(0, 10) < today ? ' (overdue)' : '');
  });

  var lines = [];
  if (buy.length) lines.push('Buy: ' + buy.join(', '));
  if (expiring.length) lines.push('Expiring: ' + expiring.join('; '));
  if (chores.length) lines.push('Chores: ' + chores.join(', '));

  var parts = [];
  if (buy.length) parts.push(buy.length + ' to buy');
  if (expiring.length) parts.push(expiring.length + ' expiring');
  if (chores.length) parts.push(chores.length + (chores.length === 1 ? ' chore' : ' chores'));

  if (!lines.length) {
    if (!test) return '';
    lines.push('Notifications are working. Nothing is due today.');
  }
  if (test && !rows.length) lines.push('(Open Rumah once so it can upload your forecast.)');
  var title = (test ? 'Rumah test: ' : 'Rumah: ') + (parts.length ? parts.join(', ') : 'all good');
  pushNtfy_(title, lines.join('\n'));
  return title;
}

function pushNtfy_(title, message) {
  var s = notifySettings_();
  var headers = { Title: title.replace(/[^\x20-\x7E]/g, ''), Tags: 'house', Priority: 'default' };
  var appUrl = prop_('APP_URL') || 'https://rdavincii.github.io/rumah/';
  if (appUrl) headers.Click = appUrl;
  var res = UrlFetchApp.fetch(s.server.replace(/\/+$/, '') + '/' + encodeURIComponent(s.topic), {
    method: 'post',
    contentType: 'text/plain; charset=utf-8',
    payload: message,
    headers: headers,
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) throw new Error('ntfy error ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
}

/**
 * Run once from the editor after pasting a new version of this file, so
 * Google asks for the new permissions (Drive for photos, triggers for
 * daily reminders, external requests for ntfy/Gemini).
 */
function authorize() {
  DriveApp.getRootFolder();
  ScriptApp.getProjectTriggers();
  UrlFetchApp.getRequest('https://ntfy.sh');
  Logger.log('Permissions OK. Now Deploy > Manage deployments > Edit > Version: New version > Deploy.');
}

// ---------------------------------------------------------------- Setup & self-test

/** Run once from the editor: creates all tabs with headers and checks properties. */
function setup() {
  for (var t in SHEETS) getSheet_(t, true);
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
