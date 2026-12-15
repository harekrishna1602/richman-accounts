/**
 * Richman Accounts — Google Apps Script Backend (v1.6.0 — In-Place Settings + Void/Cancelled Support)
 *
 * Key v1.6.0 Upgrades:
 * 1. In-place Settings key upsert — updates keys row-by-row instead of clearing the sheet,
 *    preventing data loss if a partial payload arrives on a flaky mobile connection.
 * 2. Adds voidReason and origTotalBeforeVoid columns to Invoices for Cancelled/Void serial tracking.
 * 3. Keeps IST (Asia/Kolkata) date normalization, N/A (Domestic) e-FIRA status,
 *    Bank UTR / RBI Purpose Code / Gross & Fee INR columns, and FY Google Drive archiving.
 */

var IST_TZ = 'Asia/Kolkata';
var ROOT_DRIVE_FOLDER = 'Richman Accounts';

var DEFAULT_SCHEMAS = {
  Invoices: [
    'invoiceNo', 'issueDate', 'dueDate', 'clientName', 'clientEmail', 'clientCountry',
    'currency', 'subtotal', 'discount', 'total', 'paidAmount', 'status', 'lang',
    'itemsJson', 'pdfUrl', 'pdfFileId', 'voidReason', 'origTotalBeforeVoid', 'updatedAt'
  ],
  Clients: [
    'id', 'name', 'company', 'email', 'phone', 'address', 'country', 'currency', 'notes', 'updatedAt'
  ],
  Payments_Received: [
    'id', 'date', 'invoiceNo', 'clientName', 'currency', 'amountForeign',
    'gatewayFeeForeign', 'inrCredited', 'fxRate', 'gateway', 'efiraStatus',
    'efiraNo', 'efiraUrl', 'efiraFileId', 'notes',
    'bankUtr', 'purposeCode', 'grossInrEquiv', 'feeInrEquiv', 'updatedAt'
  ],
  Expenses: [
    'id', 'date', 'category', 'vendor', 'amountInr', 'paymentMode', 'notes', 'receiptUrl', 'updatedAt'
  ],
  Settings: [
    'key', 'value', 'updatedAt'
  ]
};

function doGet(e) {
  return jsonOut_({
    ok: true,
    app: 'Richman Accounts Backend',
    version: '1.6.3',
    timezone: IST_TZ
  });
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var req = JSON.parse(raw);
    var action = String(req.action || '').trim();

    if (action === 'ping') {
      return jsonOut_({ ok: true, version: '1.6.3', timezone: IST_TZ });
    }
    if (action === 'pullAll' || action === 'getAll' || action === 'syncAll') {
      return jsonOut_(handlePullAll_());
    }
    if (action === 'saveSettings') {
      return jsonOut_(handleSaveSettingsInPlace_(req.settings || req.data || req));
    }
    if (action === 'saveInvoice') {
      return jsonOut_(handleUpsertRow_('Invoices', 'invoiceNo', req.invoice || req.record || req.data || req));
    }
    if (action === 'saveClient') {
      return jsonOut_(handleUpsertRow_('Clients', 'id', req.client || req.record || req.data || req));
    }
    if (action === 'savePayment') {
      return jsonOut_(handleSavePayment_(req.payment || req.record || req.data || req));
    }
    if (action === 'saveExpense') {
      return jsonOut_(handleUpsertRow_('Expenses', 'id', req.expense || req.record || req.data || req));
    }
    if (action === 'deleteRecord' || action === 'deleteRow') {
      return jsonOut_(handleDeleteRow_(req.sheet, req.keyField || 'id', req.keyValue || req.id));
    }
    if (action === 'uploadPdf' || action === 'uploadInvoicePdf') {
      return jsonOut_(handleDriveUpload_(req, 'Invoices'));
    }
    if (action === 'uploadEfira') {
      return jsonOut_(handleDriveUpload_(req, 'e-FIRA'));
    }

    return jsonOut_({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/* ==================== CORE HANDLERS ==================== */

function handlePullAll_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var invoices = readSheetAsObjects_(ensureSheet_(ss, 'Invoices'));
  var clients = readSheetAsObjects_(ensureSheet_(ss, 'Clients'));
  var payments = readSheetAsObjects_(ensureSheet_(ss, 'Payments_Received'));
  var expenses = readSheetAsObjects_(ensureSheet_(ss, 'Expenses'));
  var settingsRows = readSheetAsObjects_(ensureSheet_(ss, 'Settings'));

  payments.forEach(function (p) {
    p.efiraStatus = normalizeEfiraStatus_(p);
    if (!p.purposeCode && isDomesticInr_(p)) {
      p.purposeCode = 'N/A';
    }
  });

  var settings = {};
  settingsRows.forEach(function (r) {
    if (r.key) settings[r.key] = r.value;
  });

  return {
    ok: true,
    version: '1.6.3',
    invoices: invoices,
    clients: clients,
    payments: payments,
    expenses: expenses,
    settings: settings
  };
}

/**
 * In-place Settings upsert (v1.6.0):
 * Updates existing key rows in place and appends only newly introduced keys.
 * Never calls clearContents() so untouched keys remain safe on partial syncs.
 */
function handleSaveSettingsInPlace_(settingsObj) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {}

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ensureSheet_(ss, 'Settings');
    var lastRow = sheet.getLastRow();
    var rows = [];
    var keyToIdx = {};

    if (lastRow > 1) {
      var existing = sheet.getRange(2, 1, lastRow - 1, 3).getValues();
      for (var i = 0; i < existing.length; i++) {
        var k = String(existing[i][0] || '').trim();
        var v = existing[i][1];
        var ts = existing[i][2];
        if (ts instanceof Date) {
          ts = Utilities.formatDate(ts, IST_TZ, "yyyy-MM-dd'T'HH:mm:ss'+05:30'");
        }
        rows.push([k, v, ts]);
        if (k && keyToIdx[k] === undefined) keyToIdx[k] = rows.length - 1;
      }
    }

    var nowIso = Utilities.formatDate(new Date(), IST_TZ, "yyyy-MM-dd'T'HH:mm:ss'+05:30'");
    var ignoreKeys = { action: true, token: true };
    var updatedCount = 0;

    Object.keys(settingsObj || {}).forEach(function (k) {
      if (ignoreKeys[k] || !k) return;
      var val = settingsObj[k];
      var strVal = (typeof val === 'object' && val !== null) ? JSON.stringify(val) : String(val === undefined ? '' : val);

      if (keyToIdx[k] !== undefined) {
        rows[keyToIdx[k]] = [k, strVal, nowIso];
      } else {
        keyToIdx[k] = rows.length;
        rows.push([k, strVal, nowIso]);
      }
      updatedCount++;
    });

    // Single batch write preserves all untouched keys without calling clearContents()
    if (rows.length > 0) {
      sheet.getRange(2, 1, rows.length, 3).setValues(rows);
    }

    return { ok: true, count: updatedCount, mode: 'batch-in-place' };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function handleSavePayment_(rawPay) {
  var p = Object.assign({}, rawPay || {});
  delete p.action;
  if (!p.id) p.id = 'PAY_' + Date.now();

  p.date = formatIstDate_(p.date || new Date());
  p.efiraStatus = normalizeEfiraStatus_(p);
  if (!p.purposeCode && isDomesticInr_(p)) {
    p.purposeCode = 'N/A';
  }

  var grossF = Number(p.amountForeign || 0) || 0;
  var feeF = Number(p.gatewayFeeForeign || 0) || 0;
  var netInr = Number(p.inrCredited || 0) || 0;
  if (isDomesticInr_(p)) {
    p.fxRate = 1;
    p.feeInrEquiv = feeF;
    p.grossInrEquiv = netInr + feeF;
  } else {
    var netF = Math.max(0, grossF - feeF);
    var fx = Number(p.fxRate || 0) || (netF > 0 && netInr > 0 ? (netInr / netF) : 0);
    p.fxRate = fx ? Math.round(fx * 10000) / 10000 : '';
    var feeInr = (feeF > 0 && fx > 0) ? Math.round(feeF * fx * 100) / 100 : 0;
    p.feeInrEquiv = p.feeInrEquiv !== undefined && p.feeInrEquiv !== '' ? p.feeInrEquiv : feeInr;
    p.grossInrEquiv = p.grossInrEquiv !== undefined && p.grossInrEquiv !== '' ? p.grossInrEquiv : Math.round((netInr + feeInr) * 100) / 100;
  }

  return handleUpsertRow_('Payments_Received', 'id', p);
}

function handleUpsertRow_(sheetName, keyField, rawObj) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureSheet_(ss, sheetName);
  var obj = Object.assign({}, rawObj || {});
  delete obj.action;

  ['date', 'issueDate', 'dueDate', 'payDate'].forEach(function (df) {
    if (obj[df]) obj[df] = formatIstDate_(obj[df]);
  });
  obj.updatedAt = Utilities.formatDate(new Date(), IST_TZ, "yyyy-MM-dd'T'HH:mm:ss'+05:30'");

  if (!obj[keyField]) {
    obj[keyField] = sheetName.substring(0, 3).toUpperCase() + '_' + Date.now();
  }

  var headers = ensureColumns_(sheet, Object.keys(obj));
  var keyIdx = headers.indexOf(keyField);
  var lastRow = sheet.getLastRow();
  var targetRow = -1;

  if (lastRow > 1 && keyIdx >= 0) {
    var keyColVals = sheet.getRange(2, keyIdx + 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < keyColVals.length; i++) {
      if (String(keyColVals[i][0]).trim() === String(obj[keyField]).trim()) {
        targetRow = i + 2;
        break;
      }
    }
  }

  var existingRow = targetRow > 0
    ? sheet.getRange(targetRow, 1, 1, headers.length).getValues()[0]
    : new Array(headers.length).fill('');

  var rowValues = headers.map(function (h, idx) {
    if (obj[h] === undefined) return existingRow[idx];
    var v = obj[h];
    if (typeof v === 'object' && v !== null) return JSON.stringify(v);
    return v;
  });

  if (targetRow > 0) {
    sheet.getRange(targetRow, 1, 1, headers.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }

  return { ok: true, id: obj[keyField], updated: targetRow > 0 };
}

function handleDeleteRow_(sheetName, keyField, keyValue) {
  if (!sheetName || !keyValue) return { ok: false, error: 'Missing sheet or keyValue' };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, deleted: false };

  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  var keyIdx = headers.indexOf(keyField);
  if (keyIdx < 0) return { ok: false, error: 'Key column not found: ' + keyField };

  var vals = sheet.getRange(2, keyIdx + 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0]).trim() === String(keyValue).trim()) {
      sheet.deleteRow(i + 2);
      return { ok: true, deleted: true };
    }
  }
  return { ok: true, deleted: false };
}

/* ==================== GOOGLE DRIVE FY ARCHIVER ==================== */

function handleDriveUpload_(req, subFolderName) {
  var b64 = req.base64 || req.fileBase64 || '';
  if (!b64) return { ok: false, error: 'Empty file payload' };

  var fileName = String(req.fileName || ('Richman_' + Date.now() + '.pdf')).replace(/[\/\\:*?"<>|]/g, '_');
  var mimeType = req.mimeType || 'application/pdf';
  var fyLabel = req.fy || getIndianFyLabel_(req.date || req.issueDate || new Date());

  var root = getOrCreateFolder_(DriveApp.getRootFolder(), ROOT_DRIVE_FOLDER);
  var fyFolder = getOrCreateFolder_(root, fyLabel);
  var targetFolder = getOrCreateFolder_(fyFolder, subFolderName);

  var existing = targetFolder.getFilesByName(fileName);
  while (existing.hasNext()) {
    existing.next().setTrashed(true);
  }

  var bytes = Utilities.base64Decode(b64);
  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var file = targetFolder.createFile(blob);

  return {
    ok: true,
    fileId: file.getId(),
    url: file.getUrl(),
    folder: ROOT_DRIVE_FOLDER + '/' + fyLabel + '/' + subFolderName
  };
}

function getOrCreateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

/* ==================== UTILITY HELPERS ==================== */

function ensureSheet_(ss, name) {
  var sheet = ss.getSheetByName(name);
  var defaultCols = DEFAULT_SCHEMAS[name] || ['id', 'updatedAt'];
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, defaultCols.length).setValues([defaultCols]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, defaultCols.length).setValues([defaultCols]);
    sheet.setFrozenRows(1);
  } else {
    ensureColumns_(sheet, defaultCols);
  }
  return sheet;
}

function ensureColumns_(sheet, neededCols) {
  var lastCol = Math.max(1, sheet.getLastColumn());
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });
  var added = false;
  (neededCols || []).forEach(function (col) {
    if (col && headers.indexOf(col) < 0) {
      headers.push(col);
      added = true;
    }
  });
  if (added) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return headers;
}

function readSheetAsObjects_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];

  var data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = data[0].map(function (h) { return String(h || '').trim(); });
  var out = [];

  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    var obj = {};
    var nonEmpty = false;
    for (var c = 0; c < headers.length; c++) {
      var h = headers[c];
      if (!h) continue;
      var val = row[c];
      if (val instanceof Date) {
        val = (h === 'updatedAt')
          ? Utilities.formatDate(val, IST_TZ, "yyyy-MM-dd'T'HH:mm:ss'+05:30'")
          : Utilities.formatDate(val, IST_TZ, 'yyyy-MM-dd');
      }
      if (val !== '' && val !== null && val !== undefined) nonEmpty = true;
      obj[h] = val;
    }
    if (nonEmpty) out.push(obj);
  }
  return out;
}

function formatIstDate_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, IST_TZ, 'yyyy-MM-dd');
  }
  var s = String(val).trim();
  var m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  var parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, IST_TZ, 'yyyy-MM-dd');
  }
  return s;
}

function getIndianFyLabel_(dateVal) {
  var iso = formatIstDate_(dateVal);
  var m = iso.match(/^(\d{4})-(\d{2})/);
  var y, mo;
  if (m) {
    y = parseInt(m[1], 10);
    mo = parseInt(m[2], 10);
  } else {
    var nowStr = Utilities.formatDate(new Date(), IST_TZ, 'yyyy-MM');
    var p = nowStr.split('-');
    y = parseInt(p[0], 10);
    mo = parseInt(p[1], 10);
  }
  var startY = mo >= 4 ? y : (y - 1);
  var endShort = String((startY + 1) % 100);
  if (endShort.length < 2) endShort = '0' + endShort;
  return 'FY ' + startY + '-' + endShort;
}

function isDomesticInr_(p) {
  if (!p) return false;
  var curr = String(p.currency || p.curr || '').trim().toUpperCase();
  if (curr === 'INR' || curr === '₹') return true;
  var gw = String(p.gateway || p.method || '').toLowerCase();
  return !curr && /(upi|indian bank|neft|imps|rtgs)/i.test(gw);
}

function normalizeEfiraStatus_(p) {
  if (isDomesticInr_(p)) return 'N/A (Domestic)';
  var st = String(p.efiraStatus || '').trim();
  if (p.efiraUrl || p.efiraFileId || /attached|done|uploaded/i.test(st)) {
    return 'Attached';
  }
  return 'Pending';
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
