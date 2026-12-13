/**
 * Richman Accounts by Studio Mogli — Universal Google Sheet & Drive Sync Bridge (Phase 2)
 *
 * SETUP (60 seconds):
 * 1. Create a new Google Sheet in your Google Drive (name it e.g. "Richman Accounts Ledger").
 * 2. Open Extensions -> Apps Script.
 * 3. Delete any existing code and paste this entire file. Save (Ctrl+S).
 * 4. Click Deploy -> New deployment -> Select type: Web app.
 *    - Description: Richman Accounts Sync v1
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Click Deploy, authorize Drive & Sheets permissions, and copy the Web App URL.
 * 6. Paste that Web App URL into Richman Accounts -> Cloud Sync tab.
 */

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
    'gateway', 'efiraNo', 'efiraLink', 'efiraStatus', 'notes', 'createdAt'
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
      version: '2.0.0',
      spreadsheetName: info.name,
      spreadsheetUrl: info.url
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    ensureAllSheets_();
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var req = JSON.parse(raw);
    var action = req.action || 'ping';
    var driveFolderId = extractFolderId_(req.driveFolderId || getSetting_('driveFolderId') || '');

    if (req.driveFolderId !== undefined) {
      setSetting_('driveFolderId', driveFolderId);
    }

    switch (action) {
      case 'ping':
      case 'setup': {
        var rootFolder = getOrCreateRootFolder_(driveFolderId);
        setSetting_('driveFolderId', rootFolder.getId());
        return jsonOut_({
          ok: true,
          spreadsheetName: SpreadsheetApp.getActiveSpreadsheet().getName(),
          driveFolderId: rootFolder.getId(),
          driveFolderUrl: rootFolder.getUrl(),
          counts: getCounts_()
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
          inv.pdfLink = saveBase64File_(invFolder, req.pdfFile.name || (inv.voucherNo + '.pdf'), req.pdfFile.mimeType || 'application/pdf', req.pdfFile.base64);
        }

        upsertRow_('Invoices', 'invoiceId', inv);
        return jsonOut_({ ok: true, invoice: inv });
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
          pay.efiraLink = saveBase64File_(firaFolder, fName, req.efiraFile.mimeType || 'application/pdf', req.efiraFile.base64);
        }

        pay.efiraStatus = (pay.efiraLink || pay.efiraNo) ? 'Attached' : 'Pending';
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
          pObj.efiraLink = saveBase64File_(fFolder, fname, req.efiraFile.mimeType || 'application/pdf', req.efiraFile.base64);
        }
        pObj.efiraStatus = (pObj.efiraLink || pObj.efiraNo) ? 'Attached' : 'Pending';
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
          exp.receiptLink = saveBase64File_(expFolder, rName, req.receiptFile.mimeType || 'application/pdf', req.receiptFile.base64);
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
        Object.keys(map).forEach(function(k) {
          setSetting_(k, typeof map[k] === 'string' ? map[k] : JSON.stringify(map[k]));
        });
        return jsonOut_({ ok: true });
      }

      default:
        return jsonOut_({ ok: false, error: 'Unknown action: ' + action });
    }
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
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
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  return values.map(function(row) {
    var obj = {};
    headers.forEach(function(h, idx) {
      var v = row[idx];
      if (v instanceof Date) {
        obj[h] = Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
      } else {
        obj[h] = v;
      }
    });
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
    updatedAt: new Date().toISOString()
  });
}

function computeFY_(dateStr) {
  var d = dateStr ? new Date(dateStr) : new Date();
  if (isNaN(d.getTime())) d = new Date();
  var y = d.getFullYear();
  var m = d.getMonth() + 1; // 1-12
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
  if (folderId) {
    try { return DriveApp.getFolderById(folderId); } catch (e) {}
  }
  var it = DriveApp.getFoldersByName('Richman Accounts');
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder('Richman Accounts');
}

function getOrCreateChildFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parent.createFolder(name);
}

function getFySubfolder_(rootFolderId, fyStr, categoryName) {
  var root = getOrCreateRootFolder_(rootFolderId);
  var fyFolder = getOrCreateChildFolder_(root, fyStr || computeFY_(''));
  return getOrCreateChildFolder_(fyFolder, categoryName);
}

function saveBase64File_(folder, fileName, mimeType, base64Data) {
  var cleanB64 = String(base64Data).replace(/^data:[^;]+;base64,/, '');
  var bytes = Utilities.base64Decode(cleanB64);
  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var file = folder.createFile(blob);
  return file.getUrl();
}
