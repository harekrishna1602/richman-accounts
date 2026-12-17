/**
 * Richman Accounts — V2 Phase A Core Hotfix & Native Engine Bridge
 * Add ONE line at the very end of index.html (right before </body>):
 *   <script src="js/v2-phaseA-hotfix.js"></script>
 */
(function () {
  if (window.__RA_V2_PHASEA__) return;
  window.__RA_V2_PHASEA__ = true;

  // Inject CSS
  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseA.css';
  document.head.appendChild(css);

  function toast(msg) {
    if (typeof window.notify === 'function') window.notify(msg);
    else console.log(msg);
  }

  /* ==================== 1. NATIVE CALLBACK DISPATCHER ==================== */
  var pendingNative = {};
  var cbSeq = 1;

  window.__raNativeCallback = function (callbackId, rawJson) {
    var resolver = pendingNative[callbackId];
    if (!resolver) return;
    delete pendingNative[callbackId];
    try {
      resolver.resolve(JSON.parse(rawJson));
    } catch (e) {
      resolver.resolve({ ok: false, error: 'Malformed native response', raw: rawJson });
    }
  };

  function callNativeAsync(invoker) {
    return new Promise(function (resolve, reject) {
      var id = 'cb_' + Date.now() + '_' + (cbSeq++);
      pendingNative[id] = { resolve: resolve, reject: reject };
      try {
        invoker(id);
      } catch (err) {
        delete pendingNative[id];
        reject(err);
      }
    });
  }

  /* ==================== 2. CUSTOM IN-APP DIALOG (NO "file:// says") ==================== */
  function ensureDialogDom() {
    if (document.getElementById('v2a-dialog')) return;
    var el = document.createElement('div');
    el.id = 'v2a-dialog';
    el.className = 'v2a-dialog-overlay';
    el.innerHTML =
      '<div class="v2a-dialog-box">' +
      '  <div class="v2a-dialog-title" id="v2a-dlg-title">Richman Accounts</div>' +
      '  <div class="v2a-dialog-msg" id="v2a-dlg-msg"></div>' +
      '  <div class="v2a-dialog-actions">' +
      '    <button class="v2a-btn-cancel" id="v2a-dlg-cancel">Cancel</button>' +
      '    <button class="v2a-btn-confirm" id="v2a-dlg-ok">Confirm</button>' +
      '  </div>' +
      '</div>';
    document.body.appendChild(el);
  }

  var RichmanDialog = {
    confirm: function (title, message, okLabel, isDanger) {
      ensureDialogDom();
      return new Promise(function (resolve) {
        var overlay = document.getElementById('v2a-dialog');
        var tEl = document.getElementById('v2a-dlg-title');
        var mEl = document.getElementById('v2a-dlg-msg');
        var okBtn = document.getElementById('v2a-dlg-ok');
        var cancelBtn = document.getElementById('v2a-dlg-cancel');

        tEl.textContent = title || 'Richman Accounts';
        mEl.textContent = message || '';
        okBtn.textContent = okLabel || 'Confirm';
        okBtn.className = 'v2a-btn-confirm' + (isDanger ? ' danger' : '');
        cancelBtn.style.display = 'inline-block';
        overlay.classList.add('open');

        function done(val) {
          overlay.classList.remove('open');
          okBtn.onclick = null;
          cancelBtn.onclick = null;
          overlay.onclick = null;
          resolve(val);
        }
        okBtn.onclick = function () { done(true); };
        cancelBtn.onclick = function () { done(false); };
        overlay.onclick = function (e) { if (e.target === overlay) done(false); };
      });
    },
    alert: function (title, message) {
      ensureDialogDom();
      return new Promise(function (resolve) {
        var overlay = document.getElementById('v2a-dialog');
        var tEl = document.getElementById('v2a-dlg-title');
        var mEl = document.getElementById('v2a-dlg-msg');
        var okBtn = document.getElementById('v2a-dlg-ok');
        var cancelBtn = document.getElementById('v2a-dlg-cancel');

        tEl.textContent = title || 'Richman Accounts';
        mEl.textContent = message || '';
        okBtn.textContent = 'OK';
        okBtn.className = 'v2a-btn-confirm';
        cancelBtn.style.display = 'none';
        overlay.classList.add('open');

        okBtn.onclick = function () {
          overlay.classList.remove('open');
          okBtn.onclick = null;
          resolve();
        };
      });
    }
  };
  window.RichmanDialog = RichmanDialog;

  /* ==================== 3. ACTION DOUBLE-TAP LOCK ==================== */
  var busyLocks = {};
  async function runLocked(key, fn) {
    if (busyLocks[key]) return;
    busyLocks[key] = true;
    try {
      return await fn();
    } finally {
      busyLocks[key] = false;
    }
  }

  /* ==================== 4. SCRUB PERSONAL SAMPLE DATA & LATAM COPY ==================== */
  function scrubSampleData() {
    if (typeof window.state !== 'object' || !window.state) return;
    var dirty = false;
    if (String(window.state.cname || '').toLowerCase().indexOf('osiris') >= 0) {
      window.state.cname = '';
      dirty = true;
    }
    if (String(window.state.ccompany || '').toLowerCase().indexOf('las terrenas') >= 0) {
      window.state.ccompany = '';
      dirty = true;
    }
    if (String(window.state.caddr || '').toLowerCase().indexOf('dominican') >= 0 ||
        String(window.state.caddr || '').toLowerCase().indexOf('las terrenas') >= 0) {
      window.state.caddr = '';
      dirty = true;
    }
    if (window.state.cphone === '+18090000000') {
      window.state.cphone = '';
      dirty = true;
    }
    if (window.state.cemail === 'client@example.com') {
      window.state.cemail = '';
      dirty = true;
    }
    if (dirty) {
      if (typeof window.persistState === 'function') window.persistState();
      if (typeof window.hydrateForm === 'function') window.hydrateForm();
    }
    var cphoneInput = document.getElementById('f_cphone');
    if (cphoneInput) cphoneInput.placeholder = '+1 / +91 ...';
  }

  /* ==================== 5. NATIVE HTTP SYNC BRIDGE (FIXES PULL ALL DATA) ==================== */
  function patchSyncBridge() {
    var DB = window.RichmanDB;
    if (!DB || DB.__v2aPatched) return;
    DB.__v2aPatched = true;

    var origPost = DB.postToScript.bind(DB);
    DB.postToScript = async function (payload) {
      var cfg = DB.getConfig();
      if (!cfg.scriptUrl) {
        return { ok: false, offline: true, error: 'No Google Apps Script URL configured.' };
      }

      if (window.RichmanNative && typeof window.RichmanNative.nativeHttpPost === 'function') {
        var bodyObj = Object.assign({}, payload, { driveFolderId: cfg.driveFolderId || '' });
        DB.status = 'syncing';
        DB.emit();

        var nativeRes = await callNativeAsync(function (cbId) {
          window.RichmanNative.nativeHttpPost(cfg.scriptUrl, JSON.stringify(bodyObj), cbId);
        });

        if (!nativeRes || !nativeRes.ok) {
          DB.status = 'error';
          DB.emit();
          throw new Error((nativeRes && nativeRes.error) ? nativeRes.error : ('HTTP ' + (nativeRes ? nativeRes.status : 'Error')));
        }

        var parsed;
        try {
          parsed = JSON.parse(nativeRes.body || '{}');
        } catch (e) {
          DB.status = 'error';
          DB.emit();
          throw new Error('Google Script returned non-JSON. Re-deploy as Web App with access: Anyone.');
        }

        if (!parsed.ok) {
          DB.status = 'error';
          DB.emit();
          throw new Error(parsed.error || 'Sync rejected by Google Script');
        }
        return parsed;
      }

      return origPost(payload);
    };

    DB.lockSheetTabs = async function () {
      var res = await DB.postToScript({ action: 'lockSheets' });
      DB.updateStatus();
      DB.emit();
      return res;
    };

    DB.uploadInvoicePdf = async function (invoiceId, voucherNo, issueDate, pdfBase64, fileName) {
      var cfg = DB.getConfig();
      if (!cfg.scriptUrl || !pdfBase64) return { ok: false, skipped: true };
      var fy = DB.computeFY(issueDate);
      var res = await DB.postToScript({
        action: 'uploadInvoicePdf',
        invoiceId: invoiceId || '',
        voucherNo: voucherNo || '',
        fy: fy,
        pdfFile: { name: fileName, mimeType: 'application/pdf', base64: pdfBase64 }
      });
      if (res && res.ok && res.pdfLink && invoiceId) {
        var invs = DB.getInvoices();
        var idx = invs.findIndex(function (x) { return x.invoiceId === invoiceId; });
        if (idx >= 0) {
          invs[idx].pdfLink = res.pdfLink;
          DB.setInvoices(invs);
        }
      }
      return res;
    };
  }

  /* ==================== 6. FIX DISAPPEARING INVOICES + 4X DUPLICATE CLIENTS + DIALOGS ==================== */
  var currentEditingInvoiceId = null;

  function splitVoucher(v) {
    var s = String(v || 'SM/26-27/001');
    var m = s.match(/^(.*?)(\d+)$/);
    if (!m) return { prefix: s + '-', num: 1, width: 3 };
    return { prefix: m[1], num: parseInt(m[2], 10) || 1, width: Math.max(3, m[2].length) };
  }

  function nextFreeVoucher(curVoucher) {
    var p = splitVoucher(curVoucher);
    var maxNum = 0;
    var hasAny = false;
    if (window.RichmanDB) {
      window.RichmanDB.getInvoices().forEach(function (inv) {
        var p2 = splitVoucher(inv.voucherNo);
        if (p2.prefix === p.prefix) {
          hasAny = true;
          if (p2.num > maxNum) maxNum = p2.num;
        }
      });
    }
    var next = hasAny ? (maxNum + 1) : (p.num + 1);
    return { seq: next, voucher: p.prefix + String(next).padStart(p.width, '0') };
  }

  function patchLedgerHandlers() {
    var DB = window.RichmanDB;
    var P2 = window.RichmanP2;
    if (!DB || !P2) return;

    function localTodayIso() {
      var d = new Date();
      var y = d.getFullYear();
      var m = String(d.getMonth() + 1).padStart(2, '0');
      var day = String(d.getDate()).padStart(2, '0');
      return y + '-' + m + '-' + day;
    }

    function computeFyShort(isoDate) {
      var m = String(isoDate || localTodayIso()).match(/^(\d{4})-(\d{2})/);
      var y = m ? parseInt(m[1], 10) : new Date().getFullYear();
      var mo = m ? parseInt(m[2], 10) : (new Date().getMonth() + 1);
      var sy = mo >= 4 ? y : (y - 1);
      return String(sy).slice(-2) + '-' + String(sy + 1).slice(-2);
    }

    function extractStudioBasePrefix(curVoucher) {
      var curP = splitVoucher(curVoucher || 'SM/26-27/001');
      var pref = String(curP.prefix || 'SM/');
      // Ignore proforma / receipt prefixes when deriving the invoice studio code
      if (/^(PF|RCP)[\/-]/i.test(pref)) return 'SM/';
      // Strip trailing FY segment (e.g. "SM/26-27/" -> "SM/") so April-1 auto-rolls over cleanly
      var stripped = pref.replace(/\d{2}-\d{2}[\/-]?$/, '');
      if (!stripped) return 'SM/';
      if (!/[\/-]$/.test(stripped)) stripped += '/';
      return stripped;
    }

    function nextFreeVoucherForDocType(docType, targetDateStr) {
      var tp = (docType === 'proforma' || docType === 'receipt') ? docType : 'invoice';
      var fyShort = computeFyShort(targetDateStr || (window.state && window.state.date) || localTodayIso());
      var prefix;
      if (tp === 'proforma') {
        prefix = 'PF/' + fyShort + '/';
      } else if (tp === 'receipt') {
        prefix = 'RCP/' + fyShort + '/';
      } else {
        var studioBase = extractStudioBasePrefix(window.state && window.state.voucher);
        prefix = studioBase + fyShort + '/';
      }

      var maxNum = 0;
      if (window.RichmanDB) {
        window.RichmanDB.getInvoices().forEach(function (inv) {
          var p2 = splitVoucher(inv.voucherNo);
          if (p2.prefix.toUpperCase() === prefix.toUpperCase() && p2.num > maxNum) {
            maxNum = p2.num;
          }
        });
      }
      var next = maxNum + 1;
      return { seq: next, voucher: prefix + String(next).padStart(3, '0') };
    }

    // 1. Fix Next # button: always detaches from previous invoice & respects April-1 FY rollover
    window.bumpVoucher = function () {
      if (!window.state) return;
      currentEditingInvoiceId = null;
      var tp = window.state.doctype || 'invoice';
      var nxt = nextFreeVoucherForDocType(tp, window.state.date);
      window.state.voucherSeq = nxt.seq;
      window.state.voucher = nxt.voucher;
      window.state.paid = 0;
      if (typeof window.hydrateForm === 'function') window.hydrateForm();
      if (typeof window.persistState === 'function') window.persistState();
      toast('New voucher: ' + nxt.voucher);
    };

    P2.assignNextVoucherForDocType = function (docType, targetDateStr) {
      var nxt = nextFreeVoucherForDocType(docType, targetDateStr);
      window.state.voucherSeq = nxt.seq;
      window.state.voucher = nxt.voucher;
      return nxt;
    };

    P2.newBlankInvoice = function (docType) {
      currentEditingInvoiceId = null;
      var tp = (docType === 'proforma' || docType === 'receipt') ? docType : 'invoice';
      window.state.doctype = tp;

      // Respect Setup Working FY Override if user explicitly picked a past/future FY
      var ovFy = (DB.getWorkingFYOverride && DB.getWorkingFYOverride()) || '';
      var draftDate = (ovFy && DB.getDefaultDateForFY) ? DB.getDefaultDateForFY(ovFy) : localTodayIso();
      window.state.date = draftDate;

      var nxt = nextFreeVoucherForDocType(tp, draftDate);
      window.state.voucherSeq = nxt.seq;
      window.state.voucher = nxt.voucher;
      window.state.paid = 0;
      if (typeof window.hydrateForm === 'function') window.hydrateForm();
      if (typeof window.persistState === 'function') window.persistState();
      try {
        window.dispatchEvent(new CustomEvent('ra:invoice-loaded', { detail: { isNew: true, docType: tp, voucher: nxt.voucher } }));
      } catch (e) {}
      var lbl = tp === 'proforma' ? 'proforma' : (tp === 'receipt' ? 'receipt' : 'invoice');
      toast('Ready for new ' + lbl + ' ' + nxt.voucher);
    };

    var docTypeSel = document.getElementById('f_doctype');
    if (docTypeSel && !docTypeSel.__v173Bound) {
      docTypeSel.__v173Bound = true;
      docTypeSel.addEventListener('change', function () {
        if (!currentEditingInvoiceId && window.state) {
          var nxt = nextFreeVoucherForDocType(docTypeSel.value, window.state.date);
          window.state.voucherSeq = nxt.seq;
          window.state.voucher = nxt.voucher;
          var vInp = document.getElementById('f_voucher');
          if (vInp) vInp.value = nxt.voucher;
          if (typeof window.persistState === 'function') window.persistState();
          if (typeof window.renderInvoice === 'function') window.renderInvoice();
        }
      });
    }

    // Auto-rollover voucher FY segment when Issue Date crosses March 31 / April 1 on an unsaved draft
    var dateInp = document.getElementById('f_date');
    if (dateInp && !dateInp.__v174FyBound) {
      dateInp.__v174FyBound = true;
      dateInp.addEventListener('change', function () {
        if (currentEditingInvoiceId || !window.state || !dateInp.value) return;
        var newFyShort = computeFyShort(dateInp.value);
        var curVoucher = String(window.state.voucher || '');
        var curFyMatch = curVoucher.match(/(\d{2}-\d{2})/);
        if (!curFyMatch || curFyMatch[1] !== newFyShort) {
          var nxt = nextFreeVoucherForDocType(window.state.doctype || 'invoice', dateInp.value);
          window.state.voucherSeq = nxt.seq;
          window.state.voucher = nxt.voucher;
          var vInp = document.getElementById('f_voucher');
          if (vInp) {
            vInp.value = nxt.voucher;
            vInp.dispatchEvent(new Event('input', { bubbles: true }));
          }
          if (typeof window.persistState === 'function') window.persistState();
          if (typeof window.renderInvoice === 'function') window.renderInvoice();
          toast('FY updated -> ' + nxt.voucher);
        }
      });
    }

    P2.startInvoiceForClient = function (clientId) {
      P2.newBlankInvoice();
      P2.applyClientToEditor(clientId);
      window.openTab('editor');
    };

    var origOpenInv = P2.openInvoiceFromRegister.bind(P2);
    P2.openInvoiceFromRegister = function (invoiceId, goPreview) {
      currentEditingInvoiceId = invoiceId;
      origOpenInv(invoiceId, goPreview);
      if (goPreview) setTimeout(applyFitZoom, 80);
    };

    // 2. Bulletproof Save Invoice (instant local save + background Sheet sync + no accidental overwrite)
    P2.saveCurrentInvoice = function () {
      return runLocked('saveInvoice', async function () {
        var s = window.state;
        var c = window.calcTotals();
        var allInvs = DB.getInvoices();
        var existing = currentEditingInvoiceId
          ? allInvs.find(function (x) { return x.invoiceId === currentEditingInvoiceId; })
          : null;

        if (!existing) {
          var byVoucher = allInvs.find(function (x) { return String(x.voucherNo) === String(s.voucher); });
          if (byVoucher) {
            var sameParty = String(byVoucher.clientName || '') === String(s.cname || '') &&
                            String(byVoucher.clientCompany || '') === String(s.ccompany || '');
            if (sameParty) {
              existing = byVoucher;
            } else {
              var sug = nextFreeVoucher(s.voucher);
              var pickNew = await RichmanDialog.confirm(
                'Voucher Number Exists',
                'Voucher ' + s.voucher + ' is already used for "' + (byVoucher.clientCompany || byVoucher.clientName || 'another client') + '".\n\nSave this as a new invoice with ' + sug.voucher + '?',
                'Use ' + sug.voucher,
                false
              );
              if (pickNew) {
                s.voucherSeq = sug.seq;
                s.voucher = sug.voucher;
                if (typeof window.hydrateForm === 'function') window.hydrateForm();
                if (typeof window.persistState === 'function') window.persistState();
              } else {
                existing = byVoucher;
              }
            }
          }
        }

        var invId = existing ? existing.invoiceId : ('INV_' + Date.now() + '_' + Math.floor(Math.random() * 1000));
        currentEditingInvoiceId = invId;

        var paidAmt = existing ? Number(existing.paidAmount || 0) : Number(s.paid || 0);
        var bal = Math.max(0, Number((c.total - paidAmt).toFixed(2)));
        var status = (existing && existing.status === 'Void')
          ? 'Void'
          : (c.total > 0 && bal <= 0.01 ? 'Paid' : (paidAmt > 0 ? 'Partially Paid' : 'Unpaid'));

        var record = {
          invoiceId: invId,
          voucherNo: s.voucher,
          docType: s.doctype,
          issueDate: s.date,
          dueDate: s.due,
          fy: DB.computeFY(s.date),
          clientId: (document.getElementById('p2-quick-client') && document.getElementById('p2-quick-client').value) || (existing ? existing.clientId : ''),
          clientName: s.cname,
          clientCompany: s.ccompany,
          country: s.caddr,
          lang: s.lang,
          currency: s.currency,
          subtotal: Number(c.subtotal.toFixed(2)),
          discountPct: Number(s.discount || 0),
          taxPct: Number(s.tax || 0),
          total: Number(c.total.toFixed(2)),
          advancePct: Number(s.advpct || 0),
          paidAmount: Number(paidAmt.toFixed(2)),
          balanceDue: bal,
          status: status,
          pdfLink: existing ? (existing.pdfLink || '') : '',
          payloadJson: JSON.stringify(s)
        };

        // Instant local write first so it immediately appears in Register even offline
        DB.upsertInvoiceLocal(record);
        toast('Saved invoice ' + record.voucherNo);

        // Background sync to Sheet
        DB.sendOrQueue({ action: 'saveInvoice', invoice: record }).catch(function () {});
        return record;
      });
    };

    // 3. Fix 4x Duplicate Client Bug: instant local save + immediate modal close + lock
    var origOpenClientModal = P2.openClientModal.bind(P2);
    P2.openClientModal = function (clientId) {
      origOpenClientModal(clientId);
      // Clean placeholder text (no regional hardcoding)
      var ph = document.getElementById('m_cphone');
      if (ph) ph.placeholder = '+1 / +91 ...';
      var co = document.getElementById('m_ccountry');
      if (co) co.placeholder = 'Country';
    };

    P2.submitClient = function (clientId) {
      return runLocked('submitClient', async function () {
        var name = document.getElementById('m_cname').value.trim();
        var company = document.getElementById('m_ccomp').value.trim();
        if (!name && !company) { toast('Enter client name or company'); return; }

        var payload = {
          clientId: clientId || ('CLI_' + Date.now() + '_' + Math.floor(Math.random() * 1000)),
          name: name,
          company: company,
          phone: document.getElementById('m_cphone').value.trim(),
          email: document.getElementById('m_cemail').value.trim(),
          address: document.getElementById('m_caddr').value.trim(),
          country: document.getElementById('m_ccountry').value.trim(),
          taxId: document.getElementById('m_ctax').value.trim(),
          defaultCurrency: document.getElementById('m_ccur').value,
          defaultLang: document.getElementById('m_clang').value,
          notes: document.getElementById('m_cnotes').value.trim(),
          updatedAt: new Date().toISOString()
        };

        // Close modal & update UI immediately so rapid taps are impossible
        P2.closeModal();
        var list = DB.getClients();
        var idx = list.findIndex(function (c) { return c.clientId === payload.clientId; });
        if (idx >= 0) list[idx] = Object.assign({}, list[idx], payload);
        else list.unshift(payload);
        DB.setClients(list);

        if (document.getElementById('screen-clients').classList.contains('active')) {
          window.openTab('clients');
        }
        // Refresh quick dropdown in Editor
        var sel = document.getElementById('p2-quick-client');
        if (sel) {
          sel.innerHTML = '<option value="">Pick saved client (' + list.length + ')...</option>' +
            list.map(function (c) {
              var lbl = (c.company ? c.company + ' — ' : '') + (c.name || 'Unnamed');
              return '<option value="' + c.clientId + '">' + lbl.replace(/</g, '&lt;') + '</option>';
            }).join('');
        }
        toast('Client saved');
        DB.sendOrQueue({ action: 'saveClient', client: payload }).catch(function () {});
      });
    };

    // 4. Replace all confirm() dialogs with clean RichmanDialog (no "file:// says")
    P2.voidInvoiceConfirm = async function (invoiceId) {
      var ok = await RichmanDialog.confirm(
        'Void Invoice?',
        'This marks the invoice as Void and keeps its voucher number at 0 for clean tax records.',
        'Mark Void',
        true
      );
      if (!ok) return;
      await DB.voidInvoice(invoiceId);
      window.openTab('register');
      toast('Invoice marked as Void');
    };

    P2.deleteInvoiceConfirm = async function (invoiceId) {
      var ok = await RichmanDialog.confirm(
        'Delete Invoice?',
        'Permanently delete this invoice from your phone and Google Sheet?',
        'Delete',
        true
      );
      if (!ok) return;
      var hasPay = DB.getPayments().some(function (p) { return p.invoiceId === invoiceId; });
      var delPay = false;
      if (hasPay) {
        delPay = await RichmanDialog.confirm(
          'Linked Payments Found',
          'Also delete the payment records linked to this invoice?',
          'Delete Payments Too',
          true
        );
      }
      await DB.deleteInvoice(invoiceId, delPay);
      if (currentEditingInvoiceId === invoiceId) currentEditingInvoiceId = null;
      window.openTab('register');
      toast('Invoice deleted');
    };

    P2.deleteClientConfirm = async function (clientId) {
      var ok = await RichmanDialog.confirm(
        'Delete Client?',
        'Remove this client permanently from your directory and Google Sheet?',
        'Delete',
        true
      );
      if (!ok) return;
      await DB.deleteClient(clientId);
      window.openTab('clients');
      toast('Client deleted');
    };

    P2.deletePaymentConfirm = async function (paymentId) {
      var ok = await RichmanDialog.confirm(
        'Delete Payment?',
        'Delete this payment record? The linked invoice balance will recalculate automatically.',
        'Delete',
        true
      );
      if (!ok) return;
      await DB.deletePayment(paymentId);
      window.openTab('money');
      toast('Payment deleted');
    };

    P2.deleteExpenseConfirm = async function (expenseId) {
      var ok = await RichmanDialog.confirm(
        'Delete Expense?',
        'Delete this expense permanently from your ledger and Google Sheet?',
        'Delete',
        true
      );
      if (!ok) return;
      await DB.deleteExpense(expenseId);
      window.openTab('money');
      toast('Expense deleted');
    };

    // 5. Lock Connect Cloud & Pull All Data (fixes duplicate Drive folder + shows exact restore counts)
    P2.connectCloud = function () {
      return runLocked('connectCloud', async function () {
        var url = document.getElementById('p2-cfg-url').value.trim();
        var folder = document.getElementById('p2-cfg-folder').value.trim();
        if (!url) { toast('Paste your Google Apps Script Web App URL first'); return; }
        toast('Connecting & locking Sheet tabs...');
        try {
          var res = await DB.testAndSetup(url, folder);
          window.openTab('cloud');
          var lockNote = res.protectedTabs ? (' (' + res.protectedTabs + ' tabs locked)') : '';
          toast('Connected to "' + (res.spreadsheetName || 'Google Sheet') + '"' + lockNote);
        } catch (err) {
          RichmanDialog.alert('Cloud Sync Error', err.message || 'Unable to connect to Google Apps Script.');
        }
      });
    };

    P2.pullCloud = function () {
      return runLocked('pullCloud', async function () {
        var ok = await RichmanDialog.confirm(
          'Pull Data from Google Sheet?',
          'This will fetch all invoices, payments, clients, and expenses from your connected Google Sheet onto this phone.',
          'Pull Now',
          false
        );
        if (!ok) return;
        toast('Pulling from Google Sheet...');
        try {
          await DB.pullAllFromCloud();
          var iC = DB.getInvoices().length;
          var cC = DB.getClients().length;
          var pC = DB.getPayments().length;
          var eC = DB.getExpenses().length;
          window.openTab('cloud');
          if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') window.RichmanITR.refresh();
          toast('Restored: ' + iC + ' invoices, ' + cC + ' clients, ' + pC + ' payments, ' + eC + ' expenses');
        } catch (err) {
          RichmanDialog.alert('Pull Failed', err.message || 'Could not read data from Google Sheet.');
        }
      });
    };

    // Replace rollback confirm in Phase 1 updater
    window.downloadRelease = async function (url, isRollback, ver) {
      if (isRollback) {
        var ok = await RichmanDialog.confirm(
          'Rollback to v' + ver + '?',
          'Android blocks installing an older APK over a newer one.\n\n1. Copy your Lite Backup Key first.\n2. Download this v' + ver + ' APK.\n3. Uninstall current app, then install v' + ver + '.',
          'Download v' + ver,
          false
        );
        if (!ok) return;
      }
      if (window.RichmanNative && window.RichmanNative.openExternalUrl) window.RichmanNative.openExternalUrl(url);
      else window.open(url, '_blank');
    };
  }

  /* ==================== 7. DIRECT DOWNLOAD INVOICE + ZOOMABLE PREVIEW + FOOTER ==================== */
  var previewZoom = 0.5;
  var lastSavedPdfUri = '';
  var lastSavedPdfName = '';

  function buildStandalonePdfHtml(innerHtml, isItr) {
    var styles = Array.prototype.map.call(document.querySelectorAll('style'), function (s) { return s.textContent; }).join('\n');
    var accent = (window.state && window.state.accent) || '#111111';
    var isSplit = !isItr && String(innerHtml || '').indexOf('ra-pdf-page') >= 0;
    var sheetRule = isSplit
      ? '#invoice-sheet,#invoice-sheet.ra-split-dual{width:794px !important;min-height:1123px !important;box-shadow:none !important;border:none !important;margin:0 !important;padding:0 !important;background:#ffffff !important;}' +
        '.ra-pdf-page{width:794px !important;min-height:1123px !important;box-sizing:border-box !important;background:#ffffff !important;margin:0 !important;border:none !important;box-shadow:none !important;padding:42px 48px 36px 48px !important;display:flex !important;flex-direction:column !important;overflow:visible !important;}' +
        '.ra-pdf-page > .inv-bottom{margin-top:auto !important;padding-top:14px !important;}' +
        '.ra-page-gap-label,.v162-split-pill{display:none !important;}' +
        '.ra-page-banner{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:6px 10px;border-radius:6px;margin-bottom:14px;font-size:9.5px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;}' +
        '.ra-page-banner-es{background:#f4f4f5;color:#3f3f46;border:1px solid #e4e4e7;}' +
        '.ra-page-banner-en{background:#eff6ff;color:#1e3a8a;border:1px solid #bfdbfe;}'
      : '#invoice-sheet{width:794px !important;min-height:1123px !important;box-shadow:none !important;margin:0 !important;padding:56px 52px 44px 52px !important;}';
    return '<!DOCTYPE html><html><head><meta charset="UTF-8" />' +
      '<link href="https://fonts.googleapis.com/css2?family=Caveat:wght@600&family=Dancing+Script:wght@600&family=Great+Vibes&family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet" />' +
      '<style>' + styles +
      ':root{--accent:' + accent + ';}' +
      'html,body{margin:0;padding:0;background:#ffffff;width:794px;}' +
      sheetRule +
      '.v2d-item-sac-tag{display:inline-block;font-size:9.5px;font-weight:600;color:#71717a;letter-spacing:0.03em;margin-top:2px;}' +
      '.inv-brand-footer{display:block !important;visibility:visible !important;opacity:1 !important;}' +
      '.v2d-footer-prefix{color:#71717a;font-weight:500;}' +
      '.v2d-footer-link{color:#1d4ed8 !important;font-weight:700 !important;text-decoration:underline !important;text-underline-offset:2px;}' +
      '.p3-pt-table{width:100%;border-collapse:collapse;margin-top:10px;font-size:11px;}' +
      '.p3-pt-table th{text-align:left;border-bottom:1.5px solid #111;padding:6px 4px;font-size:10px;text-transform:uppercase;color:#52525b;}' +
      '.p3-pt-table td{border-bottom:0.5px solid #e4e4e7;padding:6px 4px;}' +
      '.p3-pt-num{text-align:right;white-space:nowrap;}' +
      '</style></head><body>' +
      (isItr
        ? '<div style="width:794px;padding:48px 46px;box-sizing:border-box;background:#fff;color:#111;font-family:Inter,-apple-system,sans-serif;">' + innerHtml + '</div>'
        : '<div id="invoice-sheet"' + (isSplit ? ' class="ra-split-dual"' : '') + '>' + innerHtml + '</div>') +
      '</body></html>';
  }

  function applyZoom(val) {
    var sheet = document.getElementById('invoice-sheet');
    var sizer = document.getElementById('v2a-zoom-sizer');
    var lbl = document.getElementById('v2a-zoom-pct');
    if (!sheet || !sizer) return;
    previewZoom = Math.min(1.5, Math.max(0.32, val));
    var baseW = 794;
    var baseH = Math.max(1123, sheet.scrollHeight || 1123);
    sheet.style.width = baseW + 'px';
    sheet.style.transform = 'scale(' + previewZoom + ')';
    sizer.style.width = Math.round(baseW * previewZoom) + 'px';
    sizer.style.height = Math.round(baseH * previewZoom) + 'px';
    if (lbl) lbl.textContent = Math.round(previewZoom * 100) + '%';
  }

  function applyFitZoom() {
    var stage = document.getElementById('v2a-zoom-stage');
    if (!stage) return;
    var avail = Math.max(260, stage.clientWidth - 22);
    applyZoom(avail / 794);
  }

  function setupPreviewUpgrade() {
    var previewEl = document.getElementById('screen-preview');
    if (!previewEl || document.getElementById('v2a-zoom-bar')) return;

    // Rename "Export Vector PDF" -> "Download Invoice"
    var btns = previewEl.querySelectorAll('.action-bar button');
    if (btns[0]) {
      btns[0].id = 'v2a-download-btn';
      btns[0].textContent = 'Download Invoice';
    }

    // Add Saved PDF Quick Open/Share Bar
    var savedBar = document.createElement('div');
    savedBar.id = 'v2a-saved-bar';
    savedBar.className = 'v2a-saved-bar';
    savedBar.innerHTML =
      '<span id="v2a-saved-txt">Saved to Downloads</span>' +
      '<div style="display:flex;gap:6px;">' +
      '  <button class="p2-btn-sm p2-btn-dark" onclick="RichmanV2A.openLastPdf()">Open</button>' +
      '  <button class="p2-btn-sm p2-btn-ok" onclick="RichmanV2A.shareLastPdf()">Share</button>' +
      '</div>';

    var wrap = previewEl.querySelector('.preview-wrap');
    if (wrap) {
      wrap.parentNode.insertBefore(savedBar, wrap);

      // Zoom toolbar
      var zBar = document.createElement('div');
      zBar.id = 'v2a-zoom-bar';
      zBar.className = 'v2a-zoom-bar';
      zBar.innerHTML =
        '<span>Invoice Preview · <strong id="v2a-zoom-pct">100%</strong></span>' +
        '<div class="v2a-zoom-btns">' +
        '  <button onclick="RichmanV2A.zoomStep(-0.12)">−</button>' +
        '  <button onclick="RichmanV2A.fitZoom()">Fit</button>' +
        '  <button onclick="RichmanV2A.zoomStep(0.12)">+</button>' +
        '</div>';
      wrap.parentNode.insertBefore(zBar, wrap);

      // Restructure preview-wrap into zoom stage + sizer
      wrap.className = 'v2a-zoom-stage';
      wrap.id = 'v2a-zoom-stage';
      var sheet = document.getElementById('invoice-sheet');
      var sizer = document.createElement('div');
      sizer.id = 'v2a-zoom-sizer';
      sizer.className = 'v2a-zoom-sizer';
      wrap.appendChild(sizer);
      if (sheet) sizer.appendChild(sheet);

      // Two-finger pinch zoom support
      var pinchStartDist = 0;
      var pinchStartZoom = 0.5;
      wrap.addEventListener('touchstart', function (e) {
        if (e.touches && e.touches.length === 2) {
          var dx = e.touches[0].clientX - e.touches[1].clientX;
          var dy = e.touches[0].clientY - e.touches[1].clientY;
          pinchStartDist = Math.hypot(dx, dy);
          pinchStartZoom = previewZoom;
        }
      }, { passive: true });

      wrap.addEventListener('touchmove', function (e) {
        if (e.touches && e.touches.length === 2 && pinchStartDist > 0) {
          var dx = e.touches[0].clientX - e.touches[1].clientX;
          var dy = e.touches[0].clientY - e.touches[1].clientY;
          var dist = Math.hypot(dx, dy);
          applyZoom(pinchStartZoom * (dist / pinchStartDist));
        }
      }, { passive: true });
    }

    // Update invoice footer text cleanly: "Richman Accounts by Studio Mogli"
    var origRender = window.renderInvoice;
    if (typeof origRender === 'function' && !origRender.__v2aWrapped) {
      var wrappedRender = function () {
        origRender();
        /* Clickable Studio Mogli footer managed by v2-phaseD-patch.js */
        if (document.getElementById('screen-preview').classList.contains('active')) {
          setTimeout(function () { applyZoom(previewZoom); }, 20);
        }
      };
      wrappedRender.__v2aWrapped = true;
      window.renderInvoice = wrappedRender;
      window.renderInvoice();
    }

    // Hook openTab so Preview always fits screen cleanly on open
    var prevTab = window.openTab;
    window.openTab = function (tab) {
      if (typeof prevTab === 'function') prevTab(tab);
      if (tab === 'preview') {
        setTimeout(applyFitZoom, 60);
      }
      if (tab === 'clients') {
        var emptyEl = document.querySelector('#p2-cli-list .p2-empty');
        if (emptyEl && emptyEl.innerHTML.indexOf('LatAm') >= 0) {
          emptyEl.innerHTML = 'No clients saved yet.<br/>Tap <strong>+ Client</strong> to save clients for 1-tap invoice autofill.';
        }
      }
    };

    // Override exportVectorPdf -> Chronological Guard + Direct Download + Local Register Save + Drive Backup
    window.exportVectorPdf = function () {
      return runLocked('downloadPdf', async function () {
        if (window.RichmanV160 && typeof window.RichmanV160.validateBeforeSave === 'function') {
          if (!window.RichmanV160.validateBeforeSave()) return;
        }
        if (typeof window.renderInvoice === 'function') window.renderInvoice();
        var sheet = document.getElementById('invoice-sheet');
        if (!sheet) return;

        var dlBtn = document.getElementById('v2a-download-btn');
        if (dlBtn) { dlBtn.disabled = true; dlBtn.textContent = 'Saving PDF...'; }

        try {
          var safeName = (window.state.brand + '_' + window.state.voucher).replace(/[^a-zA-Z0-9_-]/g, '_');

          if (window.RichmanNative && typeof window.RichmanNative.saveHtmlAsPdf === 'function') {
            var html = buildStandalonePdfHtml(sheet.innerHTML, false);
            var res = await callNativeAsync(function (cbId) {
              window.RichmanNative.saveHtmlAsPdf(html, safeName, cbId);
            });

            if (!res || !res.ok) {
              throw new Error((res && res.error) || 'Failed to save PDF');
            }

            lastSavedPdfUri = res.uri || '';
            lastSavedPdfName = res.fileName || (safeName + '.pdf');

            var sBar = document.getElementById('v2a-saved-bar');
            var sTxt = document.getElementById('v2a-saved-txt');
            if (sBar && sTxt) {
              sTxt.textContent = 'Saved: ' + (res.savedPath || lastSavedPdfName);
              sBar.classList.add('show');
            }
            toast('Saved to ' + (res.savedPath || 'Downloads/Richman Accounts'));

            // Always auto-save invoice to local Register (offline or online), then back up PDF to Drive if connected
            var savedInvRec = null;
            if (window.RichmanP2 && typeof window.RichmanP2.saveCurrentInvoice === 'function') {
              try {
                savedInvRec = await window.RichmanP2.saveCurrentInvoice();
              } catch (saveErr) {
                console.warn('Register auto-save skipped:', saveErr);
              }
            }
            if (window.RichmanDB && window.RichmanDB.getConfig().scriptUrl && navigator.onLine && res.base64) {
              try {
                var upRes = await window.RichmanDB.uploadInvoicePdf(
                  savedInvRec ? savedInvRec.invoiceId : currentEditingInvoiceId,
                  window.state.voucher,
                  window.state.date,
                  res.base64,
                  lastSavedPdfName
                );
                if (upRes && upRes.ok) {
                  toast('PDF also backed up to Drive (FY / Invoices)');
                }
              } catch (upErr) {
                console.warn('Drive PDF upload skipped:', upErr);
              }
            }
          } else {
            window.print();
          }
        } catch (err) {
          RichmanDialog.alert('PDF Download Error', err.message || 'Could not generate invoice PDF.');
        } finally {
          if (dlBtn) { dlBtn.disabled = false; dlBtn.textContent = 'Download Invoice'; }
        }
      });
    };

    // Also upgrade ITR PDF Export to direct-to-Downloads (zero double Print dialog!)
    if (window.RichmanITR && typeof window.RichmanITR.exportItrPdf === 'function') {
      var origItrPdf = window.RichmanITR.exportItrPdf.bind(window.RichmanITR);
      window.RichmanITR.exportItrPdf = async function () {
        if (!(window.RichmanNative && typeof window.RichmanNative.saveHtmlAsPdf === 'function')) {
          return origItrPdf();
        }
        var prep = (typeof window.RichmanITR.prepareItrPrintSheet === 'function')
          ? window.RichmanITR.prepareItrPrintSheet()
          : null;
        var el = prep ? prep.el : document.getElementById('p3-itr-print-sheet');
        if (!el || !el.innerHTML) return;
        toast('Saving ITR PDF to Downloads...');
        var html = buildStandalonePdfHtml(el.innerHTML, true);
        var safeName = ('Richman_ITR_' + ((prep && prep.fy) || 'Summary')).replace(/[^a-zA-Z0-9_-]/g, '_');
        var res = await callNativeAsync(function (cbId) {
          window.RichmanNative.saveHtmlAsPdf(html, safeName, cbId);
        });
        if (res && res.ok) {
          toast('Saved to ' + res.savedPath);
          if (res.uri) window.RichmanNative.openPdfUri(res.uri);
        } else {
          toast('ITR PDF save failed: ' + (res && res.error ? res.error : 'Unknown error'));
        }
      };
    }
  }

  /* ==================== 8. LOCK GOOGLE SHEET TABS CARD ==================== */
  function mountSheetProtectionCard() {
    var cloud = document.getElementById('screen-cloud');
    if (!cloud || document.getElementById('v2a-lock-card')) return;
    var card = document.createElement('div');
    card.id = 'v2a-lock-card';
    card.className = 'v2a-lock-card';
    card.innerHTML =
      '<div class="card-title"><span>Google Sheet Tab Protection</span></div>' +
      '<p style="font-size:12px;color:#52525b;margin:0 0 10px;line-height:1.5;">' +
      '  Locks all 5 tabs (<strong>Invoices, Payments, Clients, Expenses, Settings</strong>) so shared teammates cannot manually edit or break columns while the app continues syncing normally.' +
      '</p>' +
      '<button class="btn-outline" id="v2a-lock-btn" onclick="RichmanV2A.lockSheetNow()">Lock All 5 Google Sheet Tabs</button>';
    cloud.appendChild(card);
  }

  window.RichmanV2A = {
    zoomStep: function (delta) { applyZoom(previewZoom + delta); },
    fitZoom: function () { applyFitZoom(); },
    refreshZoom: function () { applyZoom(previewZoom); },
    openLastPdf: function () {
      if (lastSavedPdfUri && window.RichmanNative && window.RichmanNative.openPdfUri) {
        window.RichmanNative.openPdfUri(lastSavedPdfUri);
      }
    },
    shareLastPdf: function () {
      if (lastSavedPdfUri && window.RichmanNative && window.RichmanNative.sharePdfUri) {
        window.RichmanNative.sharePdfUri(lastSavedPdfUri, lastSavedPdfName || 'Invoice');
      }
    },
    lockSheetNow: function () {
      return runLocked('lockSheets', async function () {
        if (!window.RichmanDB || !window.RichmanDB.getConfig().scriptUrl) {
          toast('Connect your Google Sheet Web App URL first.');
          return;
        }
        var btn = document.getElementById('v2a-lock-btn');
        if (btn) { btn.disabled = true; btn.textContent = 'Locking Tabs...'; }
        try {
          var res = await window.RichmanDB.lockSheetTabs();
          toast('Locked ' + (res.protectedTabs || 5) + ' Google Sheet tabs');
        } catch (err) {
          RichmanDialog.alert('Protection Error', err.message || 'Make sure you re-deployed the updated v2.1.0 Code.gs in Apps Script.');
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = 'Lock All 5 Google Sheet Tabs'; }
        }
      });
    }
  };

  /* ==================== BOOT ==================== */
  function boot(tries) {
    if (window.RichmanDB && window.RichmanP2 && document.getElementById('screen-cloud')) {
      scrubSampleData();
      patchSyncBridge();
      patchLedgerHandlers();
      setupPreviewUpgrade();
      mountSheetProtectionCard();
    } else if (tries < 60) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);
})();
