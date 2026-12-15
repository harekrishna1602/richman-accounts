/**
 * Richman Accounts by Studio Mogli — Universal Google Sheet & Drive Sync Bridge (v2.2.0)
 *
 * UPGRADE NOTES (v2.2.0 / Phase 1):
 * - Forces Asia/Kolkata (IST) timezone on all date reads and FY calculations.
 * - Auto-marks domestic INR payments as efiraStatus = 'N/A (Domestic)' and purposeCode = 'N/A'.
 * - Non-destructively appends bankUtr & purposeCode columns to Payments_Received on existing sheets.
 * - Batched in-place saveSettings (single write, zero clearContents risk).
 *
 * UPGRADE NOTES (v2.1.0):
 * - ScriptLock + ScriptProperties prevents duplicate "Richman Accounts" Drive folders.
 * - Automatically protects all 5 tabs (Invoices, Payments_Received, Clients, Expenses, Settings)
 *   so shared teammates cannot accidentally break headers or edit rows manually.
 * - Supports automatic Invoice PDF saving & replacement inside FY XX-XX / Invoices.
 */

var IST_TZ = 'Asia/Kolkata';

var SHEET_SCHEMAS = {
  Invoices: [
    'invoiceId', 'voucherNo', 'docType', 'issueDate', 'dueDate', 'fy',
    'clientId', 'clientName', 'clientCompany', 'country', 'lang', 'currency',
    'subtotal', 'discountPct', 'taxPct', 'total', 'advancePct',
    'paidAmount', 'balanceDue', 'status', 'pdfLink', 'payloadJson', 'updatedAt'
  ],
  Payments_Received: [
    'paymentId', 'fy', 'paymentDate', 'invoiceId', 'voucherNo', 'clientName',
    'country', 'currency', 'amountForeign', 'gatewayFeeForeign', 'inrCredited',
    'gateway', 'efiraNo', 'efiraLink', 'efiraStatus', 'notes', 'createdAt',
    'bankUtr', 'purposeCode'
  ],
  Clients: [
    'clientId', 'name', 'company', 'phone', 'email', 'address', 'country',
    'taxId', 'defaultCurrency', 'defaultLang', 'notes', 'updatedAt'
  ],
  Expenses: [
    'expenseId', 'date', 'fy', 'category', 'vendor', 'amountInr',
    'notes', 'receiptLink', 'createdAt'
  ],
  Settings: [
    'key', 'value', 'updatedAt'
  ]
};

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'ping';
    if (action === 'syncAll') {
      ensureAllSheets_();
      return jsonOut_({ ok: true, data: readAllData_() });
    }
    var info = ensureAllSheets_();
    return jsonOut_({
      ok: true,
      app: 'Richman Accounts Sync Bridge',
      version: '2.2.0',
      timezone: IST_TZ,
      spreadsheetName: info.name,
      spreadsheetUrl: info.url
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var gotLock = false;
  try {
    gotLock = lock.tryLock(25000);
    if (!gotLock) {
      return jsonOut_({ ok: false, error: 'Sync busy with another request. Please try again in 2 seconds.' });
    }

    ensureAllSheets_();
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var req = JSON.parse(raw);
    var action = req.action || 'ping';
    var requestedFolderId = extractFolderId_(req.driveFolderId || '');
    var driveFolderId = requestedFolderId || getCachedRootFolderId_();

    if (requestedFolderId) {
      saveRootFolderId_(requestedFolderId);
    }

    switch (action) {
      case 'ping':
      case 'setup': {
        var rootFolder = getOrCreateRootFolder_(driveFolderId);
        saveRootFolderId_(rootFolder.getId());
        var lockInfo = protectAllSheets_(Boolean(req.warningOnly));
        return jsonOut_({
          ok: true,
          version: '2.2.0',
      timezone: IST_TZ,
          spreadsheetName: SpreadsheetApp.getActiveSpreadsheet().getName(),
          driveFolderId: rootFolder.getId(),
          driveFolderUrl: rootFolder.getUrl(),
          protectedTabs: lockInfo.protectedCount,
          counts: getCounts_()
        });
      }

      case 'lockSheets': {
        var resLock = protectAllSheets_(Boolean(req.warningOnly));
        return jsonOut_({
          ok: true,
          protectedTabs: resLock.protectedCount,
          mode: resLock.mode
        });
      }

      case 'syncAll':
        return jsonOut_({ ok: true, data: readAllData_() });

      case 'saveInvoice': {
        var inv = req.invoice || {};
        if (!inv.invoiceId) inv.invoiceId = 'INV_' + new Date().getTime();
        inv.fy = inv.fy || computeFY_(inv.issueDate);
        inv.updatedAt = new Date().toISOString();

        if (req.pdfFile && req.pdfFile.base64) {
          var invFolder = getFySubfolder_(driveFolderId, inv.fy, 'Invoices');
          var safeInvName = (req.pdfFile.name || (String(inv.voucherNo || inv.invoiceId).replace(/[^a-zA-Z0-9_-]/g, '_') + '.pdf'));
          inv.pdfLink = saveOrReplaceBase64File_(invFolder, safeInvName, req.pdfFile.mimeType || 'application/pdf', req.pdfFile.base64);
        }

        upsertRow_('Invoices', 'invoiceId', inv);
        return jsonOut_({ ok: true, invoice: inv });
      }

      case 'uploadInvoicePdf': {
        var pdfFile = req.pdfFile;
        if (!pdfFile || !pdfFile.base64) {
          return jsonOut_({ ok: false, error: 'No PDF content provided' });
        }
        var fyVal = req.fy || computeFY_(req.issueDate || '');
        var targetFolder = getFySubfolder_(driveFolderId, fyVal, 'Invoices');
        var fileName = pdfFile.name || (String(req.voucherNo || req.invoiceId || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '_') + '.pdf');
        var pdfUrl = saveOrReplaceBase64File_(targetFolder, fileName, 'application/pdf', pdfFile.base64);

        var updatedInvoice = null;
        if (req.invoiceId) {
          var foundInv = findRowObj_('Invoices', 'invoiceId', req.invoiceId);
          if (foundInv) {
            foundInv.pdfLink = pdfUrl;
            foundInv.updatedAt = new Date().toISOString();
            upsertRow_('Invoices', 'invoiceId', foundInv);
            updatedInvoice = foundInv;
          }
        }
        return jsonOut_({ ok: true, pdfLink: pdfUrl, invoice: updatedInvoice });
      }

      case 'voidInvoice': {
        var voidId = req.invoiceId;
        var existingInv = findRowObj_('Invoices', 'invoiceId', voidId);
        if (!existingInv) return jsonOut_({ ok: false, error: 'Invoice not found' });
        existingInv.status = 'Void';
        existingInv.balanceDue = 0;
        existingInv.updatedAt = new Date().toISOString();
        upsertRow_('Invoices', 'invoiceId', existingInv);
        return jsonOut_({ ok: true, invoice: existingInv });
      }

      case 'deleteInvoice': {
        var delInvId = req.invoiceId;
        var deleted = deleteRowByKey_('Invoices', 'invoiceId', delInvId);
        if (req.deleteLinkedPayments) {
          deleteRowsWhere_('Payments_Received', 'invoiceId', delInvId);
        }
        return jsonOut_({ ok: true, deleted: deleted });
      }

      case 'recordPayment': {
        var pay = req.payment || {};
        if (!pay.paymentId) pay.paymentId = 'PAY_' + new Date().getTime();
        pay.fy = pay.fy || computeFY_(pay.paymentDate);
        pay.createdAt = pay.createdAt || new Date().toISOString();

        if (req.efiraFile && req.efiraFile.base64) {
          var firaFolder = getFySubfolder_(driveFolderId, pay.fy, 'e-FIRA');
          var safePrefix = (pay.voucherNo || pay.paymentId).replace(/[^a-zA-Z0-9_-]/g, '_');
          var fName = req.efiraFile.name || ('eFIRA_' + safePrefix + '.pdf');
          pay.efiraLink = saveOrReplaceBase64File_(firaFolder, fName, req.efiraFile.mimeType || 'application/pdf', req.efiraFile.base64);
        }

        if (isDomesticInr_(pay)) {
          pay.efiraStatus = (pay.efiraLink || pay.efiraNo) ? 'Attached' : 'N/A (Domestic)';
          if (!pay.purposeCode) pay.purposeCode = 'N/A';
        } else {
          pay.efiraStatus = (pay.efiraLink || pay.efiraNo) ? 'Attached' : 'Pending';
        }
        upsertRow_('Payments_Received', 'paymentId', pay);

        var updatedInv = null;
        if (pay.invoiceId) {
          updatedInv = recalculateInvoicePayments_(pay.invoiceId);
        }
        return jsonOut_({ ok: true, payment: pay, invoice: updatedInv });
      }

      case 'uploadEfira': {
        var pObj = findRowObj_('Payments_Received', 'paymentId', req.paymentId);
        if (!pObj) return jsonOut_({ ok: false, error: 'Payment record not found' });

        if (req.efiraNo !== undefined) pObj.efiraNo = req.efiraNo;
        if (req.efiraFile && req.efiraFile.base64) {
          var fyStr = pObj.fy || computeFY_(pObj.paymentDate);
          var fFolder = getFySubfolder_(driveFolderId, fyStr, 'e-FIRA');
          var fname = req.efiraFile.name || ('eFIRA_' + pObj.paymentId + '.pdf');
          pObj.efiraLink = saveOrReplaceBase64File_(fFolder, fname, req.efiraFile.mimeType || 'application/pdf', req.efiraFile.base64);
        }
        pObj.efiraStatus = (pObj.efiraLink || pObj.efiraNo) ? 'Attached' : (isDomesticInr_(pObj) ? 'N/A (Domestic)' : 'Pending');
        upsertRow_('Payments_Received', 'paymentId', pObj);
        return jsonOut_({ ok: true, payment: pObj });
      }

      case 'deletePayment': {
        var existingPay = findRowObj_('Payments_Received', 'paymentId', req.paymentId);
        var invIdToRecalc = existingPay ? existingPay.invoiceId : null;
        var delPay = deleteRowByKey_('Payments_Received', 'paymentId', req.paymentId);
        var recalcInv = invIdToRecalc ? recalculateInvoicePayments_(invIdToRecalc) : null;
        return jsonOut_({ ok: true, deleted: delPay, invoice: recalcInv });
      }

      case 'saveClient': {
        var cli = req.client || {};
        if (!cli.clientId) cli.clientId = 'CLI_' + new Date().getTime();
        cli.updatedAt = new Date().toISOString();
        upsertRow_('Clients', 'clientId', cli);
        return jsonOut_({ ok: true, client: cli });
      }

      case 'deleteClient': {
        var delCli = deleteRowByKey_('Clients', 'clientId', req.clientId);
        return jsonOut_({ ok: true, deleted: delCli });
      }

      case 'saveExpense': {
        var exp = req.expense || {};
        if (!exp.expenseId) exp.expenseId = 'EXP_' + new Date().getTime();
        exp.fy = exp.fy || computeFY_(exp.date);
        exp.createdAt = exp.createdAt || new Date().toISOString();

        if (req.receiptFile && req.receiptFile.base64) {
          var expFolder = getFySubfolder_(driveFolderId, exp.fy, 'Expenses');
          var rName = req.receiptFile.name || ('Receipt_' + exp.expenseId + '.pdf');
          exp.receiptLink = saveOrReplaceBase64File_(expFolder, rName, req.receiptFile.mimeType || 'application/pdf', req.receiptFile.base64);
        }

        upsertRow_('Expenses', 'expenseId', exp);
        return jsonOut_({ ok: true, expense: exp });
      }

      case 'deleteExpense': {
        var delExp = deleteRowByKey_('Expenses', 'expenseId', req.expenseId);
        return jsonOut_({ ok: true, deleted: delExp });
      }

      case 'saveSettings': {
        var map = req.settings || {};
        var savedCount = saveSettingsBatch_(map);
        return jsonOut_({ ok: true, count: savedCount, mode: 'batch-in-place' });
      }

      default:
        return jsonOut_({ ok: false, error: 'Unknown action: ' + action });
    }
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    if (gotLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

/* ==================== SHEET PROTECTION ==================== */

function protectAllSheets_(warningOnly) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var count = 0;
  var mode = warningOnly ? 'warning-only' : 'owner-only-locked';
  var me = Session.getEffectiveUser();

  Object.keys(SHEET_SCHEMAS).forEach(function(name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) return;
    try {
      var existing = sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET);
      existing.forEach(function(p) {
        if (p.canEdit()) p.remove();
      });

      var prot = sheet.protect().setDescription('Richman Accounts Managed Tab — edit through the app only');
      if (warningOnly) {
        prot.setWarningOnly(true);
      } else {
        prot.addEditor(me);
        prot.removeEditors(prot.getEditors());
        if (prot.canDomainEdit()) prot.setDomainEdit(false);
      }
      count++;
    } catch (err) {
      // Ignore protection failure on restricted workspaces
    }
  });
  return { protectedCount: count, mode: mode };
}

/* ==================== HELPERS ==================== */

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function ensureAllSheets_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEET_SCHEMAS).forEach(function(name) {
    var sheet = ss.getSheetByName(name);
    var headers = SHEET_SCHEMAS[name];
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length)
        .setBackground('#111111')
        .setFontColor('#ffffff')
        .setFontWeight('bold');
      sheet.setFrozenRows(1);
    } else {
      var curLastCol = Math.max(1, sheet.getLastColumn());
      if (curLastCol < headers.length) {
        var curHdr = sheet.getRange(1, 1, 1, curLastCol).getValues()[0].map(function(h) { return String(h || '').trim(); });
        for (var ci = curLastCol; ci < headers.length; ci++) {
          if (curHdr.indexOf(headers[ci]) < 0) {
            sheet.getRange(1, ci + 1).setValue(headers[ci])
              .setBackground('#111111')
              .setFontColor('#ffffff')
              .setFontWeight('bold');
          }
        }
      }
    }
  });
  return { name: ss.getName(), url: ss.getUrl() };
}

function readAllData_() {
  return {
    invoices: readTabAsObjects_('Invoices'),
    payments: readTabAsObjects_('Payments_Received'),
    clients: readTabAsObjects_('Clients'),
    expenses: readTabAsObjects_('Expenses'),
    settings: readSettingsMap_()
  };
}

function getCounts_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var out = {};
  Object.keys(SHEET_SCHEMAS).forEach(function(name) {
    var s = ss.getSheetByName(name);
    out[name] = s ? Math.max(0, s.getLastRow() - 1) : 0;
  });
  return out;
}

function readTabAsObjects_(tabName) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var headers = SHEET_SCHEMAS[tabName];
  var readCols = Math.min(headers.length, Math.max(1, sheet.getLastColumn()));
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, readCols).getValues();
  return values.map(function(row) {
    var obj = {};
    headers.forEach(function(h, idx) {
      var v = idx < row.length ? row[idx] : '';
      if (v instanceof Date) {
        obj[h] = (h === 'createdAt' || h === 'updatedAt')
          ? Utilities.formatDate(v, IST_TZ, "yyyy-MM-dd'T'HH:mm:ss'+05:30'")
          : Utilities.formatDate(v, IST_TZ, 'yyyy-MM-dd');
      } else {
        obj[h] = v !== undefined && v !== null ? v : '';
      }
    });
    if (tabName === 'Payments_Received' && isDomesticInr_(obj)) {
      if (!obj.efiraLink && !obj.efiraNo && obj.efiraStatus !== 'Attached') {
        obj.efiraStatus = 'N/A (Domestic)';
      }
      if (!obj.purposeCode) obj.purposeCode = 'N/A';
    }
    return obj;
  });
}

function findRowObj_(tabName, keyCol, keyVal) {
  var all = readTabAsObjects_(tabName);
  for (var i = 0; i < all.length; i++) {
    if (String(all[i][keyCol]) === String(keyVal)) return all[i];
  }
  return null;
}

function upsertRow_(tabName, keyCol, obj) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);
  var headers = SHEET_SCHEMAS[tabName];
  var keyIdx = headers.indexOf(keyCol);
  var rowVals = headers.map(function(h) {
    return obj[h] !== undefined && obj[h] !== null ? obj[h] : '';
  });

  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var keys = sheet.getRange(2, keyIdx + 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0]) === String(obj[keyCol])) {
        sheet.getRange(i + 2, 1, 1, headers.length).setValues([rowVals]);
        return;
      }
    }
  }
  sheet.appendRow(rowVals);
}

function deleteRowByKey_(tabName, keyCol, keyVal) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 2) return false;
  var headers = SHEET_SCHEMAS[tabName];
  var keyIdx = headers.indexOf(keyCol);
  var keys = sheet.getRange(2, keyIdx + 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = keys.length - 1; i >= 0; i--) {
    if (String(keys[i][0]) === String(keyVal)) {
      sheet.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

function deleteRowsWhere_(tabName, colName, targetVal) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  var headers = SHEET_SCHEMAS[tabName];
  var idx = headers.indexOf(colName);
  var vals = sheet.getRange(2, idx + 1, sheet.getLastRow() - 1, 1).getValues();
  var count = 0;
  for (var i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0]) === String(targetVal)) {
      sheet.deleteRow(i + 2);
      count++;
    }
  }
  return count;
}

function recalculateInvoicePayments_(invoiceId) {
  var inv = findRowObj_('Invoices', 'invoiceId', invoiceId);
  if (!inv) return null;
  if (inv.status === 'Void') return inv;

  var payments = readTabAsObjects_('Payments_Received');
  var totalPaid = 0;
  payments.forEach(function(p) {
    if (String(p.invoiceId) === String(invoiceId)) {
      totalPaid += Number(p.amountForeign || 0);
    }
  });

  var total = Number(inv.total || 0);
  var balance = Math.max(0, Number((total - totalPaid).toFixed(2)));
  inv.paidAmount = Number(totalPaid.toFixed(2));
  inv.balanceDue = balance;
  if (total > 0 && balance <= 0.01) {
    inv.status = 'Paid';
  } else if (totalPaid > 0) {
    inv.status = 'Partially Paid';
  } else {
    inv.status = 'Unpaid';
  }
  inv.updatedAt = new Date().toISOString();
  upsertRow_('Invoices', 'invoiceId', inv);
  return inv;
}

function readSettingsMap_() {
  var rows = readTabAsObjects_('Settings');
  var map = {};
  rows.forEach(function(r) { map[r.key] = r.value; });
  return map;
}

function getSetting_(key) {
  var map = readSettingsMap_();
  return map[key] || '';
}

function setSetting_(key, value) {
  upsertRow_('Settings', 'key', {
    key: key,
    value: value,
    updatedAt: Utilities.formatDate(new Date(), IST_TZ, "yyyy-MM-dd'T'HH:mm:ss'+05:30'")
  });
}

function saveSettingsBatch_(map) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Settings');
  if (!sheet) {
    ensureAllSheets_();
    sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Settings');
  }
  var lastRow = sheet.getLastRow();
  var rows = [];
  var keyToIdx = {};

  if (lastRow >= 2) {
    var existing = sheet.getRange(2, 1, lastRow - 1, 3).getValues();
    for (var i = 0; i < existing.length; i++) {
      var k = String(existing[i][0] || '').trim();
      var v = existing[i][1];
      var ts = existing[i][2];
      if (ts instanceof Date) ts = Utilities.formatDate(ts, IST_TZ, "yyyy-MM-dd'T'HH:mm:ss'+05:30'");
      rows.push([k, v, ts]);
      if (k && keyToIdx[k] === undefined) keyToIdx[k] = rows.length - 1;
    }
  }

  var nowIso = Utilities.formatDate(new Date(), IST_TZ, "yyyy-MM-dd'T'HH:mm:ss'+05:30'");
  var count = 0;
  Object.keys(map || {}).forEach(function(k) {
    if (!k) return;
    var strVal = typeof map[k] === 'string' ? map[k] : JSON.stringify(map[k]);
    if (keyToIdx[k] !== undefined) {
      rows[keyToIdx[k]] = [k, strVal, nowIso];
    } else {
      keyToIdx[k] = rows.length;
      rows.push([k, strVal, nowIso]);
    }
    count++;
  });

  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, 3).setValues(rows);
  }
  return count;
}

function isDomesticInr_(p) {
  if (!p) return false;
  var cur = String(p.currency || '').trim().toUpperCase();
  if (cur === 'INR' || cur === '₹') return true;
  var gw = String(p.gateway || '').toLowerCase();
  return !cur && /(upi|indian bank|bank transfer \(inr\)|neft|imps|rtgs)/i.test(gw);
}

function getCachedRootFolderId_() {
  var propId = PropertiesService.getScriptProperties().getProperty('RA_ROOT_FOLDER_ID');
  if (propId) return propId;
  return getSetting_('driveFolderId') || '';
}

function saveRootFolderId_(folderId) {
  if (!folderId) return;
  PropertiesService.getScriptProperties().setProperty('RA_ROOT_FOLDER_ID', folderId);
  setSetting_('driveFolderId', folderId);
}

function computeFY_(dateStr) {
  var y, m;
  var iso = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})/);
  if (iso) {
    y = parseInt(iso[1], 10);
    m = parseInt(iso[2], 10);
  } else {
    var d = dateStr ? new Date(dateStr) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    var parts = Utilities.formatDate(d, IST_TZ, 'yyyy-MM').split('-');
    y = parseInt(parts[0], 10);
    m = parseInt(parts[1], 10);
  }
  var startYear = m >= 4 ? y : y - 1;
  var endShort = String(startYear + 1).slice(-2);
  return 'FY ' + startYear + '-' + endShort;
}

function extractFolderId_(input) {
  if (!input) return '';
  var str = String(input).trim();
  var match = str.match(/folders\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) return match[1];
  var idMatch = str.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch && idMatch[1]) return idMatch[1];
  return str;
}

function getOrCreateRootFolder_(folderId) {
  var candidates = [folderId, getCachedRootFolderId_()];
  for (var i = 0; i < candidates.length; i++) {
    var cid = candidates[i];
    if (cid) {
      try {
        var f = DriveApp.getFolderById(cid);
        if (f && !f.isTrashed()) {
          saveRootFolderId_(f.getId());
          return f;
        }
      } catch (e) {}
    }
  }

  var it = DriveApp.getFoldersByName('Richman Accounts');
  while (it.hasNext()) {
    var existing = it.next();
    if (!existing.isTrashed()) {
      saveRootFolderId_(existing.getId());
      return existing;
    }
  }

  var created = DriveApp.createFolder('Richman Accounts');
  saveRootFolderId_(created.getId());
  return created;
}

function getOrCreateChildFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  while (it.hasNext()) {
    var f = it.next();
    if (!f.isTrashed()) return f;
  }
  return parent.createFolder(name);
}

function getFySubfolder_(rootFolderId, fyStr, categoryName) {
  var root = getOrCreateRootFolder_(rootFolderId);
  var fyFolder = getOrCreateChildFolder_(root, fyStr || computeFY_(''));
  return getOrCreateChildFolder_(fyFolder, categoryName);
}

function saveOrReplaceBase64File_(folder, fileName, mimeType, base64Data) {
  var cleanB64 = String(base64Data).replace(/^data:[^;]+;base64,/, '');
  var bytes = Utilities.base64Decode(cleanB64);
  var blob = Utilities.newBlob(bytes, mimeType, fileName);

  // Replace existing file of same name so re-downloads don't duplicate files in Drive
  var existingIt = folder.getFilesByName(fileName);
  while (existingIt.hasNext()) {
    var oldFile = existingIt.next();
    if (!oldFile.isTrashed()) {
      oldFile.setTrashed(true);
    }
  }

  var file = folder.createFile(blob);
  return file.getUrl();
}
