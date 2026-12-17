/**
 * Richman Accounts — Phase 2 Offline-First Storage & 1-Link Google Sync Engine
 */
(function () {
  var KEYS = {
    invoices: 'ra_p2_invoices',
    payments: 'ra_p2_payments',
    clients: 'ra_p2_clients',
    expenses: 'ra_p2_expenses',
    config: 'ra_p2_sync_config',
    queue: 'ra_p2_sync_queue'
  };

  function readJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      console.warn('Storage write error for', key, e);
    }
  }

  function computeFY(dateStr) {
    var y, m;
    var iso = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})/);
    if (iso) {
      y = parseInt(iso[1], 10);
      m = parseInt(iso[2], 10);
    } else {
      var d = dateStr ? new Date(dateStr) : new Date();
      if (isNaN(d.getTime())) d = new Date();
      y = d.getFullYear();
      m = d.getMonth() + 1;
    }
    var start = m >= 4 ? y : y - 1;
    return 'FY ' + start + '-' + String(start + 1).slice(-2);
  }

  var ITR_PREFS_KEY = 'ra_p3_itr_prefs';

  function localTodayStr() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function fyToShort(fyStr) {
    var m = String(fyStr || '').match(/(\d{4})-(\d{2})/);
    if (m) return m[1].slice(-2) + '-' + m[2];
    var cur = computeFY(localTodayStr());
    var m2 = cur.match(/(\d{4})-(\d{2})/);
    return m2 ? (m2[1].slice(-2) + '-' + m2[2]) : '26-27';
  }

  function getDefaultDateForFY(fyStr) {
    var curFy = computeFY(localTodayStr());
    if (!fyStr || fyStr === 'ALL' || fyStr === curFy) return localTodayStr();
    var m = String(fyStr).match(/(\d{4})-(\d{2})/);
    var cm = String(curFy).match(/(\d{4})-(\d{2})/);
    if (!m || !cm) return localTodayStr();
    var sy = parseInt(m[1], 10);
    var curSy = parseInt(cm[1], 10);
    if (sy < curSy) return (sy + 1) + '-03-31';
    if (sy > curSy) return sy + '-04-01';
    return localTodayStr();
  }

  function readItrPrefsObj() {
    var p = readJson(ITR_PREFS_KEY, {});
    return (p && typeof p === 'object') ? p : {};
  }

  function writeItrPrefsObj(patch) {
    var cur = readItrPrefsObj();
    var next = Object.assign({}, cur, patch || {}, { updatedAt: Date.now() });
    writeJson(ITR_PREFS_KEY, next);
    if (window.RichmanTeam && typeof window.RichmanTeam.pushBrandForTeam === 'function' && RichmanDB.getConfig().scriptUrl && navigator.onLine) {
      clearTimeout(writeItrPrefsObj._t);
      writeItrPrefsObj._t = setTimeout(function () { window.RichmanTeam.pushBrandForTeam(true); }, 1200);
    }
    return next;
  }

  function isDomesticInr(p) {
    if (!p) return false;
    var cur = String(p.currency || '').trim().toUpperCase();
    if (cur === 'INR' || cur === '₹') return true;
    var gw = String(p.gateway || '').toLowerCase();
    return !cur && /(upi|indian bank|bank transfer \(inr\)|neft|imps|rtgs)/i.test(gw);
  }

  function isEfiraPending(p) {
    if (!p || isDomesticInr(p)) return false;
    return p.efiraStatus !== 'Attached';
  }

  function normalizePaymentObj(p) {
    if (!p || typeof p !== 'object') return p;
    if (isDomesticInr(p)) {
      if (!p.efiraLink && !p.efiraNo && p.efiraStatus !== 'Attached') {
        p.efiraStatus = 'N/A (Domestic)';
      }
      if (!p.purposeCode) p.purposeCode = 'N/A';
    }
    return p;
  }

  function extractDriveFolderId(input) {
    if (!input) return '';
    var s = String(input).trim();
    var m = s.match(/folders\/([a-zA-Z0-9_-]+)/);
    if (m && m[1]) return m[1];
    var m2 = s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m2 && m2[1]) return m2[1];
    return s;
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      if (!file) return resolve(null);
      if (file.size > 9 * 1024 * 1024) {
        return reject(new Error('File is larger than 9 MB. Please select a smaller PDF or image.'));
      }
      var reader = new FileReader();
      reader.onload = function () {
        resolve({
          name: file.name,
          mimeType: file.type || 'application/pdf',
          base64: reader.result
        });
      };
      reader.onerror = function () { reject(new Error('Failed to read file')); };
      reader.readAsDataURL(file);
    });
  }

  var RichmanDB = {
    status: 'local', // local | syncing | synced | pending | error
    listeners: [],

    onChange: function (fn) {
      this.listeners.push(fn);
    },

    emit: function () {
      this.listeners.forEach(function (fn) {
        try { fn(); } catch (e) {}
      });
    },

    getConfig: function () {
      return readJson(KEYS.config, {
        scriptUrl: '',
        driveFolderInput: '',
        driveFolderId: '',
        driveFolderUrl: '',
        spreadsheetName: '',
        lastSyncedAt: ''
      });
    },

    saveConfig: function (patch) {
      var cur = Object.assign({}, this.getConfig(), patch);
      cur.driveFolderId = extractDriveFolderId(cur.driveFolderInput || cur.driveFolderId || '');
      writeJson(KEYS.config, cur);
      this.updateStatus();
      this.emit();
      return cur;
    },

    getInvoices: function () { return readJson(KEYS.invoices, []); },
    setInvoices: function (arr) { writeJson(KEYS.invoices, arr); this.emit(); },

    getPayments: function () { return readJson(KEYS.payments, []).map(normalizePaymentObj); },
    setPayments: function (arr) { writeJson(KEYS.payments, arr); this.emit(); },

    getClients: function () { return readJson(KEYS.clients, []); },
    setClients: function (arr) { writeJson(KEYS.clients, arr); this.emit(); },

    getExpenses: function () { return readJson(KEYS.expenses, []); },
    setExpenses: function (arr) { writeJson(KEYS.expenses, arr); this.emit(); },

    getQueue: function () { return readJson(KEYS.queue, []); },
    setQueue: function (arr) { writeJson(KEYS.queue, arr); this.updateStatus(); this.emit(); },

    computeFY: computeFY,
    fyToShort: fyToShort,
    getDefaultDateForFY: getDefaultDateForFY,
    isDomesticInr: isDomesticInr,
    isEfiraPending: isEfiraPending,

    getWorkingFYOverride: function () {
      var p = readItrPrefsObj();
      return String(p.workingFyOverride || '').trim();
    },

    getActiveWorkingFY: function () {
      return this.getWorkingFYOverride() || computeFY(localTodayStr());
    },

    setWorkingFYOverride: function (fy) {
      var clean = String(fy || '').trim();
      var activeFy = clean || computeFY(localTodayStr());
      writeItrPrefsObj({
        workingFyOverride: clean,
        selectedViewFy: activeFy,
        selectedFy: activeFy
      });
      this.emit();
      try { window.dispatchEvent(new CustomEvent('ra:fy-changed', { detail: { workingFyOverride: clean, selectedViewFy: activeFy } })); } catch (e) {}
      return activeFy;
    },

    getSelectedViewFY: function () {
      var p = readItrPrefsObj();
      if (p.selectedViewFy) return String(p.selectedViewFy);
      return this.getActiveWorkingFY();
    },

    setSelectedViewFY: function (fy) {
      var clean = String(fy || '').trim() || this.getActiveWorkingFY();
      var patch = { selectedViewFy: clean };
      if (clean !== 'ALL') patch.selectedFy = clean;
      writeItrPrefsObj(patch);
      this.emit();
      try { window.dispatchEvent(new CustomEvent('ra:fy-changed', { detail: { selectedViewFy: clean } })); } catch (e) {}
      return clean;
    },

    getAvailableFYs: function (includeAdjacent) {
      var set = {};
      var curFy = computeFY(localTodayStr());
      set[curFy] = true;
      var ov = this.getWorkingFYOverride();
      if (ov) set[ov] = true;

      if (includeAdjacent) {
        var m = curFy.match(/(\d{4})-(\d{2})/);
        if (m) {
          var sy = parseInt(m[1], 10);
          set['FY ' + (sy - 1) + '-' + String(sy).slice(-2)] = true;
          set['FY ' + (sy + 1) + '-' + String(sy + 2).slice(-2)] = true;
        }
      }

      this.getInvoices().forEach(function (i) {
        var fy = i.fy || computeFY(i.issueDate);
        if (fy) set[fy] = true;
      });
      this.getPayments().forEach(function (p) {
        var fy = p.fy || computeFY(p.paymentDate);
        if (fy) set[fy] = true;
      });
      this.getExpenses().forEach(function (e) {
        var fy = e.fy || computeFY(e.date);
        if (fy) set[fy] = true;
      });
      return Object.keys(set).sort().reverse();
    },
    extractDriveFolderId: extractDriveFolderId,
    fileToBase64: fileToBase64,

    updateStatus: function () {
      var cfg = this.getConfig();
      var q = this.getQueue();
      if (!cfg.scriptUrl) this.status = 'local';
      else if (q.length > 0) this.status = 'pending';
      else this.status = 'synced';
    },

    /* ---------- LOCAL CRUD + SYNC DISPATCH ---------- */

    upsertInvoiceLocal: function (inv) {
      var list = this.getInvoices();
      var idx = list.findIndex(function (x) { return x.invoiceId === inv.invoiceId; });
      if (idx >= 0) list[idx] = Object.assign({}, list[idx], inv);
      else list.unshift(inv);
      this.setInvoices(list);
      return inv;
    },

    saveInvoice: async function (inv, pdfFile) {
      if (!inv.invoiceId) inv.invoiceId = 'INV_' + Date.now();
      inv.fy = inv.fy || computeFY(inv.issueDate);
      inv.updatedAt = new Date().toISOString();
      this.upsertInvoiceLocal(inv);
      return this.sendOrQueue({ action: 'saveInvoice', invoice: inv, pdfFile: pdfFile || null });
    },

    voidInvoice: async function (invoiceId) {
      var list = this.getInvoices();
      var item = list.find(function (x) { return x.invoiceId === invoiceId; });
      if (item) {
        item.status = 'Void';
        item.balanceDue = 0;
        item.updatedAt = new Date().toISOString();
        this.setInvoices(list);
      }
      return this.sendOrQueue({ action: 'voidInvoice', invoiceId: invoiceId });
    },

    deleteInvoice: async function (invoiceId, deleteLinkedPayments) {
      this.setInvoices(this.getInvoices().filter(function (x) { return x.invoiceId !== invoiceId; }));
      if (deleteLinkedPayments) {
        this.setPayments(this.getPayments().filter(function (p) { return p.invoiceId !== invoiceId; }));
      }
      return this.sendOrQueue({
        action: 'deleteInvoice',
        invoiceId: invoiceId,
        deleteLinkedPayments: Boolean(deleteLinkedPayments)
      });
    },

    recalcInvoiceLocal: function (invoiceId) {
      var invoices = this.getInvoices();
      var inv = invoices.find(function (x) { return x.invoiceId === invoiceId; });
      if (!inv || inv.status === 'Void') return inv;

      var paid = this.getPayments()
        .filter(function (p) { return p.invoiceId === invoiceId; })
        .reduce(function (sum, p) { return sum + Number(p.amountForeign || 0); }, 0);

      var total = Number(inv.total || 0);
      var bal = Math.max(0, Number((total - paid).toFixed(2)));
      inv.paidAmount = Number(paid.toFixed(2));
      inv.balanceDue = bal;
      inv.status = (total > 0 && bal <= 0.01) ? 'Paid' : (paid > 0 ? 'Partially Paid' : 'Unpaid');
      inv.updatedAt = new Date().toISOString();
      this.setInvoices(invoices);
      return inv;
    },

    recordPayment: async function (pay, efiraFileObj) {
      if (!pay.paymentId) pay.paymentId = 'PAY_' + Date.now();
      pay.fy = pay.fy || computeFY(pay.paymentDate);
      if (isDomesticInr(pay)) {
        pay.efiraStatus = (pay.efiraLink || pay.efiraNo || efiraFileObj) ? 'Attached' : 'N/A (Domestic)';
        if (!pay.purposeCode) pay.purposeCode = 'N/A';
      } else {
        pay.efiraStatus = (pay.efiraLink || pay.efiraNo || efiraFileObj) ? 'Attached' : 'Pending';
      }
      pay.createdAt = pay.createdAt || new Date().toISOString();

      var list = this.getPayments();
      var idx = list.findIndex(function (x) { return x.paymentId === pay.paymentId; });
      if (idx >= 0) list[idx] = Object.assign({}, list[idx], pay);
      else list.unshift(pay);
      this.setPayments(list);
      if (pay.invoiceId) this.recalcInvoiceLocal(pay.invoiceId);

      var res = await this.sendOrQueue({
        action: 'recordPayment',
        payment: pay,
        efiraFile: efiraFileObj || null
      });
      if (res && res.ok && res.payment) {
        var latest = this.getPayments();
        var i2 = latest.findIndex(function (x) { return x.paymentId === res.payment.paymentId; });
        if (i2 >= 0) {
          latest[i2] = Object.assign({}, latest[i2], res.payment);
          this.setPayments(latest);
        }
      }
      return res;
    },

    uploadEfira: async function (paymentId, efiraNo, efiraFileObj) {
      var list = this.getPayments();
      var item = list.find(function (p) { return p.paymentId === paymentId; });
      if (item) {
        if (efiraNo !== undefined) item.efiraNo = efiraNo;
        if (efiraFileObj || item.efiraNo || item.efiraLink) item.efiraStatus = 'Attached';
        this.setPayments(list);
      }
      var res = await this.sendOrQueue({
        action: 'uploadEfira',
        paymentId: paymentId,
        efiraNo: efiraNo,
        efiraFile: efiraFileObj || null
      });
      if (res && res.ok && res.payment) {
        var latest = this.getPayments();
        var idx = latest.findIndex(function (p) { return p.paymentId === paymentId; });
        if (idx >= 0) {
          latest[idx] = Object.assign({}, latest[idx], res.payment);
          this.setPayments(latest);
        }
      }
      return res;
    },

    deletePayment: async function (paymentId) {
      var target = this.getPayments().find(function (p) { return p.paymentId === paymentId; });
      var invId = target ? target.invoiceId : null;
      this.setPayments(this.getPayments().filter(function (p) { return p.paymentId !== paymentId; }));
      if (invId) this.recalcInvoiceLocal(invId);
      return this.sendOrQueue({ action: 'deletePayment', paymentId: paymentId });
    },

    saveClient: async function (cli) {
      if (!cli.clientId) cli.clientId = 'CLI_' + Date.now();
      cli.updatedAt = new Date().toISOString();
      var list = this.getClients();
      var idx = list.findIndex(function (c) { return c.clientId === cli.clientId; });
      if (idx >= 0) list[idx] = Object.assign({}, list[idx], cli);
      else list.unshift(cli);
      this.setClients(list);
      return this.sendOrQueue({ action: 'saveClient', client: cli });
    },

    deleteClient: async function (clientId) {
      this.setClients(this.getClients().filter(function (c) { return c.clientId !== clientId; }));
      return this.sendOrQueue({ action: 'deleteClient', clientId: clientId });
    },

    saveExpense: async function (exp, receiptFileObj) {
      if (!exp.expenseId) exp.expenseId = 'EXP_' + Date.now();
      exp.fy = exp.fy || computeFY(exp.date);
      exp.createdAt = exp.createdAt || new Date().toISOString();

      var list = this.getExpenses();
      var idx = list.findIndex(function (e) { return e.expenseId === exp.expenseId; });
      if (idx >= 0) list[idx] = Object.assign({}, list[idx], exp);
      else list.unshift(exp);
      this.setExpenses(list);

      var res = await this.sendOrQueue({
        action: 'saveExpense',
        expense: exp,
        receiptFile: receiptFileObj || null
      });
      if (res && res.ok && res.expense) {
        var latest = this.getExpenses();
        var i2 = latest.findIndex(function (x) { return x.expenseId === res.expense.expenseId; });
        if (i2 >= 0) {
          latest[i2] = Object.assign({}, latest[i2], res.expense);
          this.setExpenses(latest);
        }
      }
      return res;
    },

    deleteExpense: async function (expenseId) {
      this.setExpenses(this.getExpenses().filter(function (e) { return e.expenseId !== expenseId; }));
      return this.sendOrQueue({ action: 'deleteExpense', expenseId: expenseId });
    },

    /* ---------- NETWORK BRIDGE ---------- */

    postToScript: async function (payload) {
      var cfg = this.getConfig();
      if (!cfg.scriptUrl) {
        return { ok: false, offline: true, error: 'No Google Apps Script URL configured.' };
      }
      var body = Object.assign({}, payload, { driveFolderId: cfg.driveFolderId || '' });
      this.status = 'syncing';
      this.emit();

      var res = await fetch(cfg.scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Sync rejected by Google Script');
      return json;
    },

    sendOrQueue: async function (payload) {
      var cfg = this.getConfig();
      if (!cfg.scriptUrl) {
        this.status = 'local';
        this.emit();
        return { ok: true, localOnly: true };
      }
      try {
        var result = await this.postToScript(payload);
        this.saveConfig({ lastSyncedAt: new Date().toISOString() });
        this.updateStatus();
        this.emit();
        return result;
      } catch (err) {
        var q = this.getQueue();
        // Avoid overflowing localStorage with huge base64 files in offline queue
        var slim = Object.assign({}, payload, { queuedAt: new Date().toISOString() });
        if (slim.efiraFile && slim.efiraFile.base64 && slim.efiraFile.base64.length > 900000) {
          delete slim.efiraFile;
          slim._fileSkipped = true;
        }
        if (slim.receiptFile && slim.receiptFile.base64 && slim.receiptFile.base64.length > 900000) {
          delete slim.receiptFile;
          slim._fileSkipped = true;
        }
        q.push(slim);
        this.setQueue(q);
        this.status = 'pending';
        this.emit();
        return { ok: false, queued: true, error: String(err) };
      }
    },

    flushQueue: async function () {
      var cfg = this.getConfig();
      if (!cfg.scriptUrl) return { ok: false, error: 'Set Google Script URL first' };
      var q = this.getQueue();
      if (!q.length) {
        this.updateStatus();
        this.emit();
        return { ok: true, flushed: 0 };
      }
      var remaining = [];
      var flushed = 0;
      for (var i = 0; i < q.length; i++) {
        try {
          await this.postToScript(q[i]);
          flushed++;
        } catch (err) {
          remaining = q.slice(i);
          break;
        }
      }
      this.setQueue(remaining);
      if (!remaining.length) {
        this.saveConfig({ lastSyncedAt: new Date().toISOString() });
      }
      this.updateStatus();
      this.emit();
      return { ok: remaining.length === 0, flushed: flushed, remaining: remaining.length };
    },

    testAndSetup: async function (scriptUrl, driveFolderInput) {
      var cleanUrl = String(scriptUrl || '').trim();
      var folderId = extractDriveFolderId(driveFolderInput);
      this.saveConfig({
        scriptUrl: cleanUrl,
        driveFolderInput: driveFolderInput || '',
        driveFolderId: folderId
      });
      var res = await this.postToScript({ action: 'setup', driveFolderId: folderId });
      this.saveConfig({
        spreadsheetName: res.spreadsheetName || '',
        driveFolderId: res.driveFolderId || folderId,
        driveFolderUrl: res.driveFolderUrl || '',
        lastSyncedAt: new Date().toISOString()
      });
      this.updateStatus();
      this.emit();
      return res;
    },

    pullAllFromCloud: async function () {
      var res = await this.postToScript({ action: 'syncAll' });
      if (res && res.ok && res.data) {
        if (Array.isArray(res.data.invoices)) this.setInvoices(res.data.invoices);
        if (Array.isArray(res.data.payments)) this.setPayments(res.data.payments);
        if (Array.isArray(res.data.clients)) this.setClients(res.data.clients);
        if (Array.isArray(res.data.expenses)) this.setExpenses(res.data.expenses);
        if (res.data.settings && typeof res.data.settings === 'object') {
          try {
            var stMap = res.data.settings;
            if (stMap.v2cPresetsJson) {
              var cloudP = JSON.parse(stMap.v2cPresetsJson);
              var localP = readJson('ra_v2c_presets_v1', null);
              var localCnt = localP ? ((localP.items || []).length + (localP.terms || []).length + (localP.payments || []).length) : 0;
              var cloudTs = Number((cloudP && cloudP.updatedAt) || 0);
              var localTs = Number((localP && localP.updatedAt) || 0);
              if (cloudP && (localCnt === 0 || (cloudTs > 0 && cloudTs > localTs))) {
                localStorage.setItem('ra_v2c_presets_v1', stMap.v2cPresetsJson);
              }
            }
            if (stMap.itrPrefsJson) {
              var cloudItr = JSON.parse(stMap.itrPrefsJson);
              var localItr = readJson('ra_p3_itr_prefs', null);
              if (cloudItr && (!localItr || Number(cloudItr.updatedAt || 0) > Number(localItr.updatedAt || 0))) {
                localStorage.setItem('ra_p3_itr_prefs', stMap.itrPrefsJson);
              }
            }
          } catch (e) {}
        }
        this.saveConfig({ lastSyncedAt: new Date().toISOString() });
      }
      this.updateStatus();
      this.emit();
      return res;
    }
  };

  window.RichmanDB = RichmanDB;
  window.addEventListener('online', function () {
    if (RichmanDB.getConfig().scriptUrl && RichmanDB.getQueue().length > 0) {
      RichmanDB.flushQueue();
    }
  });
})();
