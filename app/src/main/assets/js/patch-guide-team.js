/**
 * Richman Accounts — Patch: Built-In 60-Second Cloud Setup Guide + Multi-User Team Access
 *
 * Add ONE line at the very end of index.html (right before </body>):
 *   <script src="js/patch-guide-team.js"></script>
 *
 * Optional: If you create a public view-only "Master Sheet Template" with Code.gs pre-pasted,
 * paste its Google Sheet URL in TEMPLATE_SHEET_URL below to enable a 1-tap "Copy Template Sheet" button.
 */
(function () {
  if (window.__RA_PATCH_GUIDE_TEAM__) return;
  window.__RA_PATCH_GUIDE_TEAM__ = true;

  // OPTIONAL: Paste a public view-only Google Sheet template URL here if you want 1-tap Make a Copy
  var TEMPLATE_SHEET_URL = '';

  var EMBEDDED_CODE_GS = "/**\n * Richman Accounts by Studio Mogli \u2014 Universal Google Sheet & Drive Sync Bridge\n *\n * SETUP (60 seconds):\n * 1. Create a new Google Sheet in your Google Drive (e.g. \"Richman Accounts Ledger\").\n * 2. Open Extensions -> Apps Script.\n * 3. Delete any existing code, paste this entire script, and Save (Ctrl+S).\n * 4. Click Deploy -> New deployment -> Select type: Web app.\n *    - Description: Richman Accounts Sync\n *    - Execute as: Me\n *    - Who has access: Anyone\n * 5. Click Deploy, authorize Drive & Sheets permissions, and copy the Web App URL.\n * 6. Paste that Web App URL into Richman Accounts -> Cloud Setup.\n */\n\nvar SHEET_SCHEMAS = {\n  Invoices: [\n    'invoiceId', 'voucherNo', 'docType', 'issueDate', 'dueDate', 'fy',\n    'clientId', 'clientName', 'clientCompany', 'country', 'lang', 'currency',\n    'subtotal', 'discountPct', 'taxPct', 'total', 'advancePct',\n    'paidAmount', 'balanceDue', 'status', 'pdfLink', 'payloadJson', 'updatedAt'\n  ],\n  Payments_Received: [\n    'paymentId', 'fy', 'paymentDate', 'invoiceId', 'voucherNo', 'clientName',\n    'country', 'currency', 'amountForeign', 'gatewayFeeForeign', 'inrCredited',\n    'gateway', 'efiraNo', 'efiraLink', 'efiraStatus', 'notes', 'createdAt'\n  ],\n  Clients: [\n    'clientId', 'name', 'company', 'phone', 'email', 'address', 'country',\n    'taxId', 'defaultCurrency', 'defaultLang', 'notes', 'updatedAt'\n  ],\n  Expenses: [\n    'expenseId', 'date', 'fy', 'category', 'vendor', 'amountInr',\n    'notes', 'receiptLink', 'createdAt'\n  ],\n  Settings: [\n    'key', 'value', 'updatedAt'\n  ]\n};\n\nfunction doGet(e) {\n  try {\n    var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'ping';\n    if (action === 'syncAll') {\n      ensureAllSheets_();\n      return jsonOut_({ ok: true, data: readAllData_() });\n    }\n    var info = ensureAllSheets_();\n    return jsonOut_({\n      ok: true,\n      app: 'Richman Accounts Sync Bridge',\n      version: '2.0.0',\n      spreadsheetName: info.name,\n      spreadsheetUrl: info.url\n    });\n  } catch (err) {\n    return jsonOut_({ ok: false, error: String(err) });\n  }\n}\n\nfunction doPost(e) {\n  try {\n    ensureAllSheets_();\n    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';\n    var req = JSON.parse(raw);\n    var action = req.action || 'ping';\n    var driveFolderId = extractFolderId_(req.driveFolderId || getSetting_('driveFolderId') || '');\n\n    if (req.driveFolderId !== undefined && req.driveFolderId !== '') {\n      setSetting_('driveFolderId', driveFolderId);\n    }\n\n    switch (action) {\n      case 'ping':\n      case 'setup': {\n        var rootFolder = getOrCreateRootFolder_(driveFolderId);\n        setSetting_('driveFolderId', rootFolder.getId());\n        return jsonOut_({\n          ok: true,\n          spreadsheetName: SpreadsheetApp.getActiveSpreadsheet().getName(),\n          driveFolderId: rootFolder.getId(),\n          driveFolderUrl: rootFolder.getUrl(),\n          counts: getCounts_()\n        });\n      }\n\n      case 'syncAll':\n        return jsonOut_({ ok: true, data: readAllData_() });\n\n      case 'saveInvoice': {\n        var inv = req.invoice || {};\n        if (!inv.invoiceId) inv.invoiceId = 'INV_' + new Date().getTime();\n        inv.fy = inv.fy || computeFY_(inv.issueDate);\n        inv.updatedAt = new Date().toISOString();\n\n        if (req.pdfFile && req.pdfFile.base64) {\n          var invFolder = getFySubfolder_(driveFolderId, inv.fy, 'Invoices');\n          inv.pdfLink = saveBase64File_(invFolder, req.pdfFile.name || (inv.voucherNo + '.pdf'), req.pdfFile.mimeType || 'application/pdf', req.pdfFile.base64);\n        }\n\n        upsertRow_('Invoices', 'invoiceId', inv);\n        return jsonOut_({ ok: true, invoice: inv });\n      }\n\n      case 'voidInvoice': {\n        var voidId = req.invoiceId;\n        var existingInv = findRowObj_('Invoices', 'invoiceId', voidId);\n        if (!existingInv) return jsonOut_({ ok: false, error: 'Invoice not found' });\n        existingInv.status = 'Void';\n        existingInv.balanceDue = 0;\n        existingInv.updatedAt = new Date().toISOString();\n        upsertRow_('Invoices', 'invoiceId', existingInv);\n        return jsonOut_({ ok: true, invoice: existingInv });\n      }\n\n      case 'deleteInvoice': {\n        var delInvId = req.invoiceId;\n        var deleted = deleteRowByKey_('Invoices', 'invoiceId', delInvId);\n        if (req.deleteLinkedPayments) {\n          deleteRowsWhere_('Payments_Received', 'invoiceId', delInvId);\n        }\n        return jsonOut_({ ok: true, deleted: deleted });\n      }\n\n      case 'recordPayment': {\n        var pay = req.payment || {};\n        if (!pay.paymentId) pay.paymentId = 'PAY_' + new Date().getTime();\n        pay.fy = pay.fy || computeFY_(pay.paymentDate);\n        pay.createdAt = pay.createdAt || new Date().toISOString();\n\n        if (req.efiraFile && req.efiraFile.base64) {\n          var firaFolder = getFySubfolder_(driveFolderId, pay.fy, 'e-FIRA');\n          var safePrefix = (pay.voucherNo || pay.paymentId).replace(/[^a-zA-Z0-9_-]/g, '_');\n          var fName = req.efiraFile.name || ('eFIRA_' + safePrefix + '.pdf');\n          pay.efiraLink = saveBase64File_(firaFolder, fName, req.efiraFile.mimeType || 'application/pdf', req.efiraFile.base64);\n        }\n\n        pay.efiraStatus = (pay.efiraLink || pay.efiraNo) ? 'Attached' : 'Pending';\n        upsertRow_('Payments_Received', 'paymentId', pay);\n\n        var updatedInv = null;\n        if (pay.invoiceId) {\n          updatedInv = recalculateInvoicePayments_(pay.invoiceId);\n        }\n        return jsonOut_({ ok: true, payment: pay, invoice: updatedInv });\n      }\n\n      case 'uploadEfira': {\n        var pObj = findRowObj_('Payments_Received', 'paymentId', req.paymentId);\n        if (!pObj) return jsonOut_({ ok: false, error: 'Payment record not found' });\n\n        if (req.efiraNo !== undefined) pObj.efiraNo = req.efiraNo;\n        if (req.efiraFile && req.efiraFile.base64) {\n          var fyStr = pObj.fy || computeFY_(pObj.paymentDate);\n          var fFolder = getFySubfolder_(driveFolderId, fyStr, 'e-FIRA');\n          var fname = req.efiraFile.name || ('eFIRA_' + pObj.paymentId + '.pdf');\n          pObj.efiraLink = saveBase64File_(fFolder, fname, req.efiraFile.mimeType || 'application/pdf', req.efiraFile.base64);\n        }\n        pObj.efiraStatus = (pObj.efiraLink || pObj.efiraNo) ? 'Attached' : 'Pending';\n        upsertRow_('Payments_Received', 'paymentId', pObj);\n        return jsonOut_({ ok: true, payment: pObj });\n      }\n\n      case 'deletePayment': {\n        var existingPay = findRowObj_('Payments_Received', 'paymentId', req.paymentId);\n        var invIdToRecalc = existingPay ? existingPay.invoiceId : null;\n        var delPay = deleteRowByKey_('Payments_Received', 'paymentId', req.paymentId);\n        var recalcInv = invIdToRecalc ? recalculateInvoicePayments_(invIdToRecalc) : null;\n        return jsonOut_({ ok: true, deleted: delPay, invoice: recalcInv });\n      }\n\n      case 'saveClient': {\n        var cli = req.client || {};\n        if (!cli.clientId) cli.clientId = 'CLI_' + new Date().getTime();\n        cli.updatedAt = new Date().toISOString();\n        upsertRow_('Clients', 'clientId', cli);\n        return jsonOut_({ ok: true, client: cli });\n      }\n\n      case 'deleteClient': {\n        var delCli = deleteRowByKey_('Clients', 'clientId', req.clientId);\n        return jsonOut_({ ok: true, deleted: delCli });\n      }\n\n      case 'saveExpense': {\n        var exp = req.expense || {};\n        if (!exp.expenseId) exp.expenseId = 'EXP_' + new Date().getTime();\n        exp.fy = exp.fy || computeFY_(exp.date);\n        exp.createdAt = exp.createdAt || new Date().toISOString();\n\n        if (req.receiptFile && req.receiptFile.base64) {\n          var expFolder = getFySubfolder_(driveFolderId, exp.fy, 'Expenses');\n          var rName = req.receiptFile.name || ('Receipt_' + exp.expenseId + '.pdf');\n          exp.receiptLink = saveBase64File_(expFolder, rName, req.receiptFile.mimeType || 'application/pdf', req.receiptFile.base64);\n        }\n\n        upsertRow_('Expenses', 'expenseId', exp);\n        return jsonOut_({ ok: true, expense: exp });\n      }\n\n      case 'deleteExpense': {\n        var delExp = deleteRowByKey_('Expenses', 'expenseId', req.expenseId);\n        return jsonOut_({ ok: true, deleted: delExp });\n      }\n\n      case 'saveSettings': {\n        var map = req.settings || {};\n        Object.keys(map).forEach(function(k) {\n          setSetting_(k, typeof map[k] === 'string' ? map[k] : JSON.stringify(map[k]));\n        });\n        return jsonOut_({ ok: true });\n      }\n\n      default:\n        return jsonOut_({ ok: false, error: 'Unknown action: ' + action });\n    }\n  } catch (err) {\n    return jsonOut_({ ok: false, error: String(err) });\n  }\n}\n\n/* ==================== HELPERS ==================== */\n\nfunction jsonOut_(obj) {\n  return ContentService\n    .createTextOutput(JSON.stringify(obj))\n    .setMimeType(ContentService.MimeType.JSON);\n}\n\nfunction ensureAllSheets_() {\n  var ss = SpreadsheetApp.getActiveSpreadsheet();\n  Object.keys(SHEET_SCHEMAS).forEach(function(name) {\n    var sheet = ss.getSheetByName(name);\n    var headers = SHEET_SCHEMAS[name];\n    if (!sheet) {\n      sheet = ss.insertSheet(name);\n    }\n    if (sheet.getLastRow() === 0) {\n      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);\n      sheet.getRange(1, 1, 1, headers.length)\n        .setBackground('#111111')\n        .setFontColor('#ffffff')\n        .setFontWeight('bold');\n      sheet.setFrozenRows(1);\n    }\n  });\n  return { name: ss.getName(), url: ss.getUrl() };\n}\n\nfunction readAllData_() {\n  return {\n    invoices: readTabAsObjects_('Invoices'),\n    payments: readTabAsObjects_('Payments_Received'),\n    clients: readTabAsObjects_('Clients'),\n    expenses: readTabAsObjects_('Expenses'),\n    settings: readSettingsMap_()\n  };\n}\n\nfunction getCounts_() {\n  var ss = SpreadsheetApp.getActiveSpreadsheet();\n  var out = {};\n  Object.keys(SHEET_SCHEMAS).forEach(function(name) {\n    var s = ss.getSheetByName(name);\n    out[name] = s ? Math.max(0, s.getLastRow() - 1) : 0;\n  });\n  return out;\n}\n\nfunction readTabAsObjects_(tabName) {\n  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);\n  if (!sheet || sheet.getLastRow() < 2) return [];\n  var headers = SHEET_SCHEMAS[tabName];\n  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();\n  return values.map(function(row) {\n    var obj = {};\n    headers.forEach(function(h, idx) {\n      var v = row[idx];\n      if (v instanceof Date) {\n        obj[h] = Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');\n      } else {\n        obj[h] = v;\n      }\n    });\n    return obj;\n  });\n}\n\nfunction findRowObj_(tabName, keyCol, keyVal) {\n  var all = readTabAsObjects_(tabName);\n  for (var i = 0; i < all.length; i++) {\n    if (String(all[i][keyCol]) === String(keyVal)) return all[i];\n  }\n  return null;\n}\n\nfunction upsertRow_(tabName, keyCol, obj) {\n  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);\n  var headers = SHEET_SCHEMAS[tabName];\n  var keyIdx = headers.indexOf(keyCol);\n  var rowVals = headers.map(function(h) {\n    return obj[h] !== undefined && obj[h] !== null ? obj[h] : '';\n  });\n\n  var lastRow = sheet.getLastRow();\n  if (lastRow >= 2) {\n    var keys = sheet.getRange(2, keyIdx + 1, lastRow - 1, 1).getValues();\n    for (var i = 0; i < keys.length; i++) {\n      if (String(keys[i][0]) === String(obj[keyCol])) {\n        sheet.getRange(i + 2, 1, 1, headers.length).setValues([rowVals]);\n        return;\n      }\n    }\n  }\n  sheet.appendRow(rowVals);\n}\n\nfunction deleteRowByKey_(tabName, keyCol, keyVal) {\n  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);\n  if (!sheet || sheet.getLastRow() < 2) return false;\n  var headers = SHEET_SCHEMAS[tabName];\n  var keyIdx = headers.indexOf(keyCol);\n  var keys = sheet.getRange(2, keyIdx + 1, sheet.getLastRow() - 1, 1).getValues();\n  for (var i = keys.length - 1; i >= 0; i--) {\n    if (String(keys[i][0]) === String(keyVal)) {\n      sheet.deleteRow(i + 2);\n      return true;\n    }\n  }\n  return false;\n}\n\nfunction deleteRowsWhere_(tabName, colName, targetVal) {\n  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);\n  if (!sheet || sheet.getLastRow() < 2) return 0;\n  var headers = SHEET_SCHEMAS[tabName];\n  var idx = headers.indexOf(colName);\n  var vals = sheet.getRange(2, idx + 1, sheet.getLastRow() - 1, 1).getValues();\n  var count = 0;\n  for (var i = vals.length - 1; i >= 0; i--) {\n    if (String(vals[i][0]) === String(targetVal)) {\n      sheet.deleteRow(i + 2);\n      count++;\n    }\n  }\n  return count;\n}\n\nfunction recalculateInvoicePayments_(invoiceId) {\n  var inv = findRowObj_('Invoices', 'invoiceId', invoiceId);\n  if (!inv) return null;\n  if (inv.status === 'Void') return inv;\n\n  var payments = readTabAsObjects_('Payments_Received');\n  var totalPaid = 0;\n  payments.forEach(function(p) {\n    if (String(p.invoiceId) === String(invoiceId)) {\n      totalPaid += Number(p.amountForeign || 0);\n    }\n  });\n\n  var total = Number(inv.total || 0);\n  var balance = Math.max(0, Number((total - totalPaid).toFixed(2)));\n  inv.paidAmount = Number(totalPaid.toFixed(2));\n  inv.balanceDue = balance;\n  if (total > 0 && balance <= 0.01) {\n    inv.status = 'Paid';\n  } else if (totalPaid > 0) {\n    inv.status = 'Partially Paid';\n  } else {\n    inv.status = 'Unpaid';\n  }\n  inv.updatedAt = new Date().toISOString();\n  upsertRow_('Invoices', 'invoiceId', inv);\n  return inv;\n}\n\nfunction readSettingsMap_() {\n  var rows = readTabAsObjects_('Settings');\n  var map = {};\n  rows.forEach(function(r) { map[r.key] = r.value; });\n  return map;\n}\n\nfunction getSetting_(key) {\n  var map = readSettingsMap_();\n  return map[key] || '';\n}\n\nfunction setSetting_(key, value) {\n  upsertRow_('Settings', 'key', {\n    key: key,\n    value: value,\n    updatedAt: new Date().toISOString()\n  });\n}\n\nfunction computeFY_(dateStr) {\n  var d = dateStr ? new Date(dateStr) : new Date();\n  if (isNaN(d.getTime())) d = new Date();\n  var y = d.getFullYear();\n  var m = d.getMonth() + 1;\n  var startYear = m >= 4 ? y : y - 1;\n  var endShort = String(startYear + 1).slice(-2);\n  return 'FY ' + startYear + '-' + endShort;\n}\n\nfunction extractFolderId_(input) {\n  if (!input) return '';\n  var str = String(input).trim();\n  var match = str.match(/folders\\/([a-zA-Z0-9_-]+)/);\n  if (match && match[1]) return match[1];\n  var idMatch = str.match(/[?&]id=([a-zA-Z0-9_-]+)/);\n  if (idMatch && idMatch[1]) return idMatch[1];\n  return str;\n}\n\nfunction getOrCreateRootFolder_(folderId) {\n  if (folderId) {\n    try { return DriveApp.getFolderById(folderId); } catch (e) {}\n  }\n  var it = DriveApp.getFoldersByName('Richman Accounts');\n  if (it.hasNext()) return it.next();\n  return DriveApp.createFolder('Richman Accounts');\n}\n\nfunction getOrCreateChildFolder_(parent, name) {\n  var it = parent.getFoldersByName(name);\n  if (it.hasNext()) return it.next();\n  return parent.createFolder(name);\n}\n\nfunction getFySubfolder_(rootFolderId, fyStr, categoryName) {\n  var root = getOrCreateRootFolder_(rootFolderId);\n  var fyFolder = getOrCreateChildFolder_(root, fyStr || computeFY_(''));\n  return getOrCreateChildFolder_(fyFolder, categoryName);\n}\n\nfunction saveBase64File_(folder, fileName, mimeType, base64Data) {\n  var cleanB64 = String(base64Data).replace(/^data:[^;]+;base64,/, '');\n  var bytes = Utilities.base64Decode(cleanB64);\n  var blob = Utilities.newBlob(bytes, mimeType, fileName);\n  var file = folder.createFile(blob);\n  return file.getUrl();\n}\n";

  // Auto-inject patch stylesheet
  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/patch-guide-team.css';
  document.head.appendChild(css);

  function toast(msg) {
    if (typeof window.notify === 'function') window.notify(msg);
    else alert(msg);
  }

  function openExternal(url) {
    if (!url) return;
    if (window.RichmanNative && window.RichmanNative.openExternalUrl) window.RichmanNative.openExternalUrl(url);
    else window.open(url, '_blank');
  }

  function copyText(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast(okMsg || 'Copied to clipboard');
      }).catch(function () { fallbackCopy(text, okMsg); });
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast(okMsg || 'Copied to clipboard');
    } catch (e) {
      toast('Could not copy automatically — please copy manually.');
    }
    document.body.removeChild(ta);
  }

  function safeBtoa(str) { return btoa(unescape(encodeURIComponent(str))); }
  function safeAtob(b64) { return decodeURIComponent(escape(atob(b64.trim()))); }

  function parseTeamInput(raw) {
    var str = String(raw || '').trim();
    if (!str) return null;

    // 1. RATEAM:<base64> invite code
    if (str.indexOf('RATEAM:') === 0) {
      try {
        var obj = JSON.parse(safeAtob(str.slice(7)));
        if (obj && obj.u) {
          return { scriptUrl: String(obj.u).trim(), driveFolderId: obj.f || '', name: obj.n || '' };
        }
      } catch (e) {}
    }

    // 2. Plain Apps Script URL (or pasted inside a WhatsApp invite block)
    var m = str.match(/https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/exec/);
    if (m && m[0]) {
      return { scriptUrl: m[0], driveFolderId: '', name: '' };
    }

    if (str.indexOf('http://') === 0 || str.indexOf('https://') === 0) {
      return { scriptUrl: str, driveFolderId: '', name: '' };
    }

    return null;
  }

  function getLatestApkUrl() {
    try {
      if (typeof GITHUB_OWNER !== 'undefined' && typeof GITHUB_REPO !== 'undefined' && GITHUB_OWNER !== 'YOUR_GITHUB_USERNAME') {
        return 'https://github.com/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/releases/latest';
      }
    } catch (e) {}
    return 'https://studiomogli.com';
  }

  /* ==================== SMART TEAM VOUCHER COLLISION GUARD ==================== */

  function splitVoucher(v) {
    var s = String(v || 'SM/26-27/001');
    var m = s.match(/^(.*?)(\d+)$/);
    if (!m) return { prefix: s + '-', num: 1, width: 3 };
    return { prefix: m[1], num: parseInt(m[2], 10) || 1, width: Math.max(3, m[2].length) };
  }

  function computeNextFreeVoucher(currentVoucher) {
    var parts = splitVoucher(currentVoucher);
    var maxNum = parts.num;
    if (window.RichmanDB) {
      window.RichmanDB.getInvoices().forEach(function (inv) {
        var p2 = splitVoucher(inv.voucherNo);
        if (p2.prefix === parts.prefix && p2.num >= maxNum) {
          maxNum = p2.num;
        }
      });
    }
    var nextNum = maxNum + 1;
    return {
      seq: nextNum,
      voucher: parts.prefix + String(nextNum).padStart(parts.width, '0')
    };
  }

  function installMultiUserGuards() {
    // 1. Upgrade bumpVoucher() to respect ALL teammates' synced invoices
    if (typeof window.bumpVoucher === 'function' && !window.bumpVoucher.__ptWrapped) {
      var origBump = window.bumpVoucher;
      var smartBump = function () {
        if (!window.state || !window.RichmanDB) return origBump();
        var next = computeNextFreeVoucher(window.state.voucher);
        window.state.voucherSeq = next.seq;
        window.state.voucher = next.voucher;
        if (typeof window.hydrateForm === 'function') window.hydrateForm();
        if (typeof window.persistState === 'function') window.persistState();
        toast('Next free voucher: ' + next.voucher);
      };
      smartBump.__ptWrapped = true;
      window.bumpVoucher = smartBump;
    }

    // 2. Guard saveCurrentInvoice against accidental duplicate voucher from another teammate
    if (window.RichmanP2 && typeof window.RichmanP2.saveCurrentInvoice === 'function' && !window.RichmanP2.saveCurrentInvoice.__ptWrapped) {
      var origSave = window.RichmanP2.saveCurrentInvoice.bind(window.RichmanP2);
      var guardedSave = async function () {
        var DB = window.RichmanDB;
        if (DB && window.state) {
          var curVoucher = String(window.state.voucher || '').trim();
          var matches = DB.getInvoices().filter(function (i) { return String(i.voucherNo) === curVoucher; });
          if (matches.length > 0) {
            var existing = matches[0];
            var sameClient = String(existing.clientName || '') === String(window.state.cname || '') &&
                             String(existing.clientCompany || '') === String(window.state.ccompany || '');
            if (!sameClient) {
              var suggestion = computeNextFreeVoucher(curVoucher);
              var useNext = confirm(
                'Voucher ' + curVoucher + ' already exists for "' + (existing.clientCompany || existing.clientName || 'another client') + '".\n\n' +
                'Tap OK to auto-assign the next free number (' + suggestion.voucher + '), or Cancel to overwrite ' + curVoucher + '.'
              );
              if (useNext) {
                window.state.voucherSeq = suggestion.seq;
                window.state.voucher = suggestion.voucher;
                if (typeof window.hydrateForm === 'function') window.hydrateForm();
                if (typeof window.persistState === 'function') window.persistState();
              }
            }
          }
        }
        return origSave();
      };
      guardedSave.__ptWrapped = true;
      window.RichmanP2.saveCurrentInvoice = guardedSave;
    }
  }

  /* ==================== MOUNT SETUP GUIDE + TEAM SHARE UI ==================== */

  function mountCloudEnhancements() {
    var cloudScreen = document.getElementById('screen-cloud');
    if (!cloudScreen || document.getElementById('pt-team-card')) return;

    var memberName = localStorage.getItem('ra_pt_member_name') || '';

    // 1. Team Access Card (Unlimited Users)
    var teamCard = document.createElement('div');
    teamCard.id = 'pt-team-card';
    teamCard.className = 'pt-card pt-team-card';
    teamCard.innerHTML = [
      '<div class="card-title">',
      '  <span>Team Access (Unlimited Users)</span>',
      '  <span class="pt-badge-dark">1-Link Shared Drive</span>',
      '</div>',
      '<div class="pt-tabs">',
      '  <button id="pt-tab-join" class="active" onclick="RichmanTeam.switchTab(\'join\')">Join Team Account</button>',
      '  <button id="pt-tab-share" onclick="RichmanTeam.switchTab(\'share\')">Share My Account</button>',
      '</div>',

      // PANEL: JOIN
      '<div id="pt-panel-join" class="pt-panel active">',
      '  <p class="pt-note">Got a Team URL from the account owner? Paste it below to connect instantly — all brand headers, clients, invoices, and Drive uploads will sync straight to their Google Sheet.</p>',
      '  <div class="field"><label>Paste Team Sync URL or Invite Key</label><input id="pt-join-input" placeholder="https://script.google.com/macros/s/.../exec" /></div>',
      '  <div class="field"><label>Your Name (Optional Device Label)</label><input id="pt-member-name" value="' + memberName.replace(/"/g, '&quot;') + '" placeholder="e.g. Balram" /></div>',
      '  <button class="btn-primary" id="pt-join-btn" onclick="RichmanTeam.joinWorkspace()">Join Team &amp; Pull All Data</button>',
      '</div>',

      // PANEL: SHARE
      '<div id="pt-panel-share" class="pt-panel">',
      '  <p class="pt-note">Let your brother, co-founder, or team create invoices and log payments on the <strong>exact same Google Sheet &amp; Drive</strong>. Zero user limits and no Drive permissions to configure.</p>',
      '  <div class="pt-code-actions">',
      '    <button class="p2-btn-sm p2-btn-dark" style="padding:11px 8px;" onclick="RichmanTeam.copyTeamUrl()">Copy 1-Line Team URL</button>',
      '    <button class="p2-btn-sm p2-btn-ok" style="padding:11px 8px;" onclick="RichmanTeam.shareViaWhatsApp()">WhatsApp Invite</button>',
      '  </div>',
      '  <button class="btn-outline" style="margin-top:8px;" onclick="RichmanTeam.pushBrandForTeam()">Sync Latest Brand Header &amp; ACH to Team</button>',
      '  <div class="pt-warn-box">',
      '    <strong>Security Note:</strong> Treat your Team URL like an office key — only share it with trusted teammates. To revoke access later, archive or create a new deployment in Google Apps Script and the old link stops working immediately.',
      '  </div>',
      '</div>'
    ].join('');

    // 2. Collapsible 60-Second Self-Setup Guide Card
    var guideCard = document.createElement('div');
    guideCard.id = 'pt-guide-card';
    guideCard.className = 'pt-card';
    guideCard.innerHTML = [
      '<details class="pt-details">',
      '  <summary>',
      '    <span>First Time? 60-Second Setup Guide</span>',
      '    <span class="pt-chev">Open Guide</span>',
      '  </summary>',
      '  <p class="pt-note" style="margin-top:10px;">Own 100% of your invoices, clients, and e-FIRA PDFs in your own free Google Drive — no Richman Accounts server or login required:</p>',
      '  <ol class="pt-steps">',
      '    <li><span class="pt-step-num">1</span><span>Create a new blank <strong>Google Sheet</strong> in your Google Drive (name it e.g. <em>Richman Accounts</em>).</span></li>',
      '    <li><span class="pt-step-num">2</span><span>In that Sheet, open <strong>Extensions &rarr; Apps Script</strong>. <small style="color:#71717a;">(On mobile, open Google Sheets in Chrome with Desktop Site enabled, or do this 60-second step once on any PC.)</small></span></li>',
      '    <li><span class="pt-step-num">3</span><span>Tap <strong>Copy Code.gs</strong> below, delete any default text in Apps Script, paste the code, and hit <strong>Save</strong>.</span></li>',
      '    <li><span class="pt-step-num">4</span><span>Click <strong>Deploy &rarr; New deployment &rarr; Web app</strong>. Set <em>Execute as:</em> <strong>Me</strong> and <em>Who has access:</em> <strong>Anyone</strong>, then authorize permissions.</span></li>',
      '    <li><span class="pt-step-num">5</span><span>Copy the generated <strong>Web App URL</strong> (ends in <code>/exec</code>), paste it in the Sync box below, and tap <strong>Save &amp; Test Sync</strong>.</span></li>',
      '  </ol>',
      '  <div class="pt-code-actions">',
      '    <button class="p2-btn-sm p2-btn-dark" style="padding:11px 8px;" onclick="RichmanTeam.copyCodeGs()">Copy Code.gs Script</button>',
      (TEMPLATE_SHEET_URL
        ? '    <button class="p2-btn-sm p2-btn-light" style="padding:11px 8px;" onclick="RichmanTeam.openTemplateSheet()">Copy Template Sheet</button>'
        : '    <button class="p2-btn-sm p2-btn-light" style="padding:11px 8px;" onclick="RichmanTeam.openNewSheet()">Create Google Sheet</button>'),
      '  </div>',
      '</details>'
    ].join('');

    cloudScreen.insertBefore(guideCard, cloudScreen.firstChild);
    cloudScreen.insertBefore(teamCard, guideCard);

    // 3. Add 1-Tap "Refresh Team Data" bar inside Register Screen
    var regScreen = document.getElementById('screen-register');
    if (regScreen && !document.getElementById('pt-reg-refresh')) {
      var rBar = document.createElement('div');
      rBar.id = 'pt-reg-refresh';
      rBar.className = 'pt-refresh-bar';
      rBar.innerHTML =
        '<span id="pt-reg-sync-label">Shared Team Register</span>' +
        '<button class="p2-btn-sm p2-btn-light" onclick="RichmanTeam.refreshTeamData(true)">Refresh Team</button>';
      regScreen.insertBefore(rBar, regScreen.firstChild);
    }
  }

  /* ==================== PUBLIC API ==================== */

  var RichmanTeam = {
    switchTab: function (tab) {
      ['join', 'share'].forEach(function (t) {
        var b = document.getElementById('pt-tab-' + t);
        var p = document.getElementById('pt-panel-' + t);
        if (b) b.classList.toggle('active', t === tab);
        if (p) p.classList.toggle('active', t === tab);
      });
    },

    copyCodeGs: function () {
      copyText(EMBEDDED_CODE_GS, 'Code.gs copied! Paste into Google Sheet -> Extensions -> Apps Script.');
    },

    openNewSheet: function () {
      openExternal('https://sheets.new');
    },

    openTemplateSheet: function () {
      if (TEMPLATE_SHEET_URL) openExternal(TEMPLATE_SHEET_URL);
    },

    pushBrandForTeam: async function (silent) {
      var DB = window.RichmanDB;
      if (!DB || !DB.getConfig().scriptUrl) {
        if (!silent) toast('Connect your Google Sheet Web App URL first.');
        return false;
      }
      try {
        var brandState = localStorage.getItem('ra_state_v1') || '{}';
        var itrPrefs = localStorage.getItem('ra_p3_itr_prefs') || '{}';
        await DB.postToScript({
          action: 'saveSettings',
          settings: {
            brandStateJson: brandState,
            itrPrefsJson: itrPrefs
          }
        });
        if (!silent) toast('Brand header, ACH & stamp synced to Team Sheet!');
        return true;
      } catch (err) {
        if (!silent) toast('Sync failed: ' + err.message);
        return false;
      }
    },

    copyTeamUrl: async function () {
      var DB = window.RichmanDB;
      var cfg = DB ? DB.getConfig() : {};
      if (!cfg.scriptUrl) {
        toast('Set up and test your Google Sheet URL first before sharing.');
        return;
      }
      // Sync latest brand setup first so teammate gets your exact header & ACH details
      await this.pushBrandForTeam(true);
      copyText(
        cfg.scriptUrl,
        'Team Sync URL copied! Your teammate just pastes this in Cloud Setup -> Join Team Account.'
      );
    },

    shareViaWhatsApp: async function () {
      var DB = window.RichmanDB;
      var cfg = DB ? DB.getConfig() : {};
      if (!cfg.scriptUrl) {
        toast('Set up and test your Google Sheet URL first before sharing.');
        return;
      }
      await this.pushBrandForTeam(true);
      var brand = (window.state && window.state.brand) || 'Richman Accounts';
      var apkUrl = getLatestApkUrl();
      var msg =
        'Join our *' + brand + '* workspace on Richman Accounts:\n\n' +
        '1. Download & install Richman Accounts APK:\n' + apkUrl + '\n\n' +
        '2. Open the app -> tap *Cloud Setup* (top bar) -> *Join Team Account* -> paste this Team URL:\n' +
        cfg.scriptUrl + '\n\n' +
        '3. Tap *Join Team & Pull All Data*. Everything syncs directly to our shared Google Sheet & Drive.';
      openExternal('https://wa.me/?text=' + encodeURIComponent(msg));
    },

    joinWorkspace: async function () {
      var DB = window.RichmanDB;
      if (!DB) return;
      var raw = document.getElementById('pt-join-input').value.trim();
      var parsed = parseTeamInput(raw);
      if (!parsed || !parsed.scriptUrl) {
        toast('Please paste a valid Google Apps Script Web App URL (ends with /exec).');
        return;
      }

      var member = document.getElementById('pt-member-name').value.trim();
      if (member) localStorage.setItem('ra_pt_member_name', member);

      var btn = document.getElementById('pt-join-btn');
      btn.disabled = true;
      btn.textContent = 'Connecting & Pulling Team Data...';

      try {
        var setupRes = await DB.testAndSetup(parsed.scriptUrl, parsed.driveFolderId || '');
        var syncRes = await DB.pullAllFromCloud();
        var data = (syncRes && syncRes.data) ? syncRes.data : {};
        var settings = data.settings || {};

        // Restore Drive Folder ID if stored in Sheet
        if (settings.driveFolderId) {
          DB.saveConfig({ driveFolderId: settings.driveFolderId, driveFolderInput: settings.driveFolderId });
        }

        // Restore shared brand header, ACH, and stamp from owner's Sheet
        if (settings.brandStateJson) {
          try {
            var parsedBrand = JSON.parse(settings.brandStateJson);
            localStorage.setItem('ra_state_v1', JSON.stringify(parsedBrand));
            if (typeof window.state === 'object' && window.state) {
              Object.assign(window.state, parsedBrand);
            }
            // Auto-advance voucher to next free slot for this teammate
            if (window.state && window.state.voucher) {
              var next = computeNextFreeVoucher(window.state.voucher);
              window.state.voucherSeq = next.seq;
              window.state.voucher = next.voucher;
              window.state.paid = 0;
              if (typeof window.persistState === 'function') window.persistState();
            }
            if (typeof window.hydrateForm === 'function') window.hydrateForm();
          } catch (e) {}
        }

        if (settings.itrPrefsJson) {
          localStorage.setItem('ra_p3_itr_prefs', settings.itrPrefsJson);
        }

        if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') {
          window.RichmanITR.refresh();
        }

        var invCount = (data.invoices || []).length;
        var cliCount = (data.clients || []).length;
        toast('Joined "' + (setupRes.spreadsheetName || 'Team Workspace') + '" (' + invCount + ' invoices, ' + cliCount + ' clients)');
        window.openTab('register');
      } catch (err) {
        toast('Could not join workspace: ' + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Join Team & Pull All Data';
      }
    },

    refreshTeamData: async function (showToast) {
      var DB = window.RichmanDB;
      if (!DB || !DB.getConfig().scriptUrl) {
        if (showToast) toast('Connect or join a Google Sheet first.');
        return;
      }
      try {
        // Push any offline edits first, then pull latest team updates
        if (DB.getQueue().length > 0) {
          await DB.flushQueue();
        }
        await DB.pullAllFromCloud();
        var lbl = document.getElementById('pt-reg-sync-label');
        if (lbl) lbl.textContent = 'Synced ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') window.RichmanITR.refresh();
        // Re-render current active tab if register/clients/money
        var active = document.querySelector('.screen.active');
        if (active && active.id === 'screen-register') window.openTab('register');
        else if (active && active.id === 'screen-clients') window.openTab('clients');
        else if (active && active.id === 'screen-money') window.openTab('money');
        if (showToast) toast('Team data refreshed from Google Sheet');
      } catch (err) {
        if (showToast) toast('Refresh failed (offline?): ' + err.message);
      }
    }
  };

  window.RichmanTeam = RichmanTeam;

  /* ==================== BOOT ==================== */
  function initWhenReady(tries) {
    if (window.RichmanDB && window.RichmanP2 && document.getElementById('screen-cloud')) {
      mountCloudEnhancements();
      installMultiUserGuards();
      // Silent background refresh on launch so teammates stay automatically up to date
      if (window.RichmanDB.getConfig().scriptUrl && navigator.onLine) {
        setTimeout(function () { RichmanTeam.refreshTeamData(false); }, 1200);
      }
    } else if (tries < 50) {
      setTimeout(function () { initWhenReady(tries + 1); }, 100);
    }
  }

  initWhenReady(0);
})();
