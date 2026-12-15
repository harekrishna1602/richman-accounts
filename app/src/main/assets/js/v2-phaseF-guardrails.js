/**
 * Richman Accounts — V1.6.0 Phase 1 Invoice Serial & Chronological Date Guardrails
 *
 * 1. Serial Gap Protection (Anti-Delete Guard):
 *    - Allows deleting the latest tail invoice (e.g. 104 when nothing comes after) after confirmation.
 *    - Blocks accidental mid-sequence deletion (e.g. 102 when 103 exists) with a clear warning
 *      and offers "Mark as Cancelled / Void (₹0)" to keep serial numbers continuous for ITR/GST audits.
 *    - Buries hard delete behind an explicit typed "DELETE" override for unsent test errors only.
 * 2. Chronological Issue Date Lock (Forward-Only FY Timeline):
 *    - Validates Issue Date against neighbor serials in the same FY/prefix (102 <= 103 <= 104).
 *    - Shows a live inline banner with a 1-tap "Fix Date" button and blocks saving/PDF export
 *      while a date violation exists.
 * 3. Next-Serial Protection:
 *    - Ensures new invoices increment strictly past the highest existing serial (including Voided ones).
 */
(function () {
  if (window.__RA_V160_F__) return;
  window.__RA_V160_F__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseF.css';
  document.head.appendChild(css);

  function toast(msg) {
    if (typeof window.notify === 'function') window.notify(msg);
    else if (window.RichmanNative && typeof window.RichmanNative.showToast === 'function') {
      window.RichmanNative.showToast(msg);
    } else {
      console.log(msg);
    }
  }

  function safeEsc(v) {
    return typeof window.esc === 'function'
      ? window.esc(v)
      : String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ==================== INVOICE STORE DISCOVERY ==================== */
  function findInvoicesHost() {
    var candidates = [
      { obj: window.db, key: 'invoices' },
      { obj: window.appData, key: 'invoices' },
      { obj: window.store, key: 'invoices' },
      { obj: window.RichmanDB, key: 'invoices' },
      { obj: window, key: 'invoices' }
    ];
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      if (c.obj && Array.isArray(c.obj[c.key])) {
        return { arr: c.obj[c.key], storageKey: null };
      }
    }
    try {
      for (var k = 0; k < localStorage.length; k++) {
        var sk = localStorage.key(k);
        if (!sk) continue;
        if (/^ra_.*invoices/i.test(sk)) {
          var parsed = JSON.parse(localStorage.getItem(sk) || 'null');
          if (Array.isArray(parsed)) return { arr: parsed, storageKey: sk };
        }
      }
    } catch (e) {}
    return { arr: [], storageKey: null };
  }

  function getInvoices() {
    return findInvoicesHost().arr || [];
  }

  function persistInvoicesIfNeeded(arr, storageKey) {
    if (storageKey) {
      try { localStorage.setItem(storageKey, JSON.stringify(arr)); } catch (e) {}
    }
    if (typeof window.saveDb === 'function') {
      try { window.saveDb(); } catch (e) {}
    } else if (typeof window.persistDb === 'function') {
      try { window.persistDb(); } catch (e) {}
    } else if (typeof window.persistState === 'function') {
      try { window.persistState(); } catch (e) {}
    }
  }

  /* ==================== SERIAL NUMBER PARSING ==================== */
  function parseSerial(invNo) {
    var raw = String(invNo || '').trim();
    if (!raw) return null;
    var m = raw.match(/^(.*?)(\d+)\s*$/);
    if (!m) return null;
    var prefix = m[1].toUpperCase();
    var numStr = m[2];
    var num = parseInt(numStr, 10);
    if (!isFinite(num)) return null;
    return {
      raw: raw,
      prefix: prefix,
      num: num,
      padLen: numStr.length
    };
  }

  function formatSerial(prefix, num, padLen) {
    var s = String(num);
    while (s.length < (padLen || 3)) s = '0' + s;
    return prefix + s;
  }

  function normalizeIsoDate(d) {
    var m = String(d || '').trim().match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : '';
  }

  function getSeriesPeers(invNo) {
    var parsed = parseSerial(invNo);
    if (!parsed) return { parsed: null, peers: [], prev: null, next: null, higher: [] };

    var list = getInvoices();
    var peers = [];
    list.forEach(function (inv) {
      var no = String(inv.invoiceNo || inv.invNo || inv.number || '').trim();
      var p = parseSerial(no);
      if (!p || p.prefix !== parsed.prefix) return;
      peers.push({
        inv: inv,
        invoiceNo: no,
        num: p.num,
        issueDate: normalizeIsoDate(inv.issueDate || inv.date),
        status: String(inv.status || '')
      });
    });

    peers.sort(function (a, b) { return a.num - b.num; });

    var prev = null;
    var next = null;
    var higher = [];
    peers.forEach(function (peer) {
      if (peer.num < parsed.num) {
        if (!prev || peer.num > prev.num) prev = peer;
      } else if (peer.num > parsed.num) {
        higher.push(peer);
        if (!next || peer.num < next.num) next = peer;
      }
    });

    return { parsed: parsed, peers: peers, prev: prev, next: next, higher: higher };
  }

  /* ==================== 2. CHRONOLOGICAL DATE GUARDRAIL ==================== */
  function checkChronologicalDate(invNo, issueDate) {
    var iso = normalizeIsoDate(issueDate);
    if (!invNo || !iso) return { ok: true };

    var info = getSeriesPeers(invNo);
    if (!info.parsed) return { ok: true };

    if (info.prev && info.prev.issueDate && iso < info.prev.issueDate) {
      return {
        ok: false,
        type: 'before_prev',
        conflictInvoice: info.prev.invoiceNo,
        conflictDate: info.prev.issueDate,
        suggestedDate: info.prev.issueDate,
        message: invNo + ' cannot be dated (' + iso + ') before ' + info.prev.invoiceNo + ' (' + info.prev.issueDate + ').'
      };
    }

    if (info.next && info.next.issueDate && iso > info.next.issueDate) {
      return {
        ok: false,
        type: 'after_next',
        conflictInvoice: info.next.invoiceNo,
        conflictDate: info.next.issueDate,
        suggestedDate: info.next.issueDate,
        message: invNo + ' cannot be dated (' + iso + ') after ' + info.next.invoiceNo + ' (' + info.next.issueDate + ').'
      };
    }

    return { ok: true, prev: info.prev, next: info.next };
  }

  function findComposerInputs() {
    var invInp = document.getElementById('inp_inv_no') ||
      document.getElementById('invoiceNo') ||
      document.querySelector('#screen-editor input[id*="inv_no"], #screen-editor input[id*="invoiceNo"], #screen-compose input[id*="inv"]');
    var dateInp = document.getElementById('inp_issue_date') ||
      document.getElementById('issueDate') ||
      document.querySelector('#screen-editor input[id*="issue"], #screen-compose input[id*="issue"], #screen-editor input[type="date"]');
    return { invInp: invInp, dateInp: dateInp };
  }

  function getActiveDraftInvoiceAndDate() {
    var els = findComposerInputs();
    var invNo = (els.invInp && els.invInp.value) || (window.state && (window.state.invoiceNo || window.state.invNo)) || '';
    var issueDate = (els.dateInp && els.dateInp.value) || (window.state && (window.state.issueDate || window.state.date)) || '';
    return {
      invNo: String(invNo).trim(),
      issueDate: normalizeIsoDate(issueDate),
      els: els
    };
  }

  function renderDateGuardBanner() {
    var draft = getActiveDraftInvoiceAndDate();
    var dateInp = draft.els.dateInp;
    if (!dateInp) return { ok: true };

    var wrap = dateInp.closest('.field') || dateInp.parentNode;
    if (!wrap) return { ok: true };

    var old = wrap.querySelector('.v160-date-alert, .v160-date-ok');
    if (old) old.remove();

    var check = checkChronologicalDate(draft.invNo, draft.issueDate);
    if (!check.ok) {
      var alertEl = document.createElement('div');
      alertEl.className = 'v160-date-alert';
      alertEl.innerHTML =
        '<strong>Chronological Date Conflict</strong>' +
        '<div>' + safeEsc(check.message) + '</div>' +
        '<div class="v160-date-fix-row">' +
          '<button type="button" class="v160-btn-fix" onclick="RichmanV160.applySuggestedDate(\'' + safeEsc(check.suggestedDate) + '\')">' +
            'Fix Date to ' + safeEsc(check.suggestedDate) +
          '</button>' +
        '</div>';
      wrap.appendChild(alertEl);
    } else if (check.prev && check.prev.issueDate) {
      var okEl = document.createElement('div');
      okEl.className = 'v160-date-ok';
      okEl.textContent = 'Date OK (>= ' + check.prev.invoiceNo + ' · ' + check.prev.issueDate + ')';
      wrap.appendChild(okEl);
    }
    return check;
  }

  function applySuggestedDate(isoDate) {
    var els = findComposerInputs();
    if (els.dateInp) {
      els.dateInp.value = isoDate;
      els.dateInp.dispatchEvent(new Event('input', { bubbles: true }));
      els.dateInp.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (window.state) {
      window.state.issueDate = isoDate;
      if (typeof window.persistState === 'function') window.persistState();
      if (typeof window.renderInvoice === 'function') window.renderInvoice();
    }
    renderDateGuardBanner();
    toast('Issue date updated to ' + isoDate);
  }

  function validateBeforeSave() {
    var res = renderDateGuardBanner();
    if (!res.ok) {
      toast('Blocked: ' + res.message);
      var els = findComposerInputs();
      if (els.dateInp && typeof els.dateInp.scrollIntoView === 'function') {
        els.dateInp.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return false;
    }
    return true;
  }

  /* ==================== 3. NEXT-SERIAL PROTECTION ==================== */
  function ensureFreshSerial() {
    var draft = getActiveDraftInvoiceAndDate();
    if (!draft.invNo) return;
    var parsed = parseSerial(draft.invNo);
    if (!parsed) return;

    var info = getSeriesPeers(draft.invNo);
    var alreadyExists = info.peers.some(function (p) { return p.num === parsed.num; });
    if (!alreadyExists) {
      renderDateGuardBanner();
      return;
    }

    var maxNum = info.peers.reduce(function (mx, p) { return Math.max(mx, p.num); }, parsed.num);
    var nextNo = formatSerial(parsed.prefix, maxNum + 1, parsed.padLen);
    var els = findComposerInputs();
    if (els.invInp) {
      els.invInp.value = nextNo;
      els.invInp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (window.state) {
      window.state.invoiceNo = nextNo;
      if (typeof window.persistState === 'function') window.persistState();
      if (typeof window.renderInvoice === 'function') window.renderInvoice();
    }
    renderDateGuardBanner();
  }

  /* ==================== 1. SERIAL GAP PROTECTION (ANTI-DELETE + VOID/CANCEL) ==================== */
  var _pendingDeleteAction = null;
  var _bypassDeleteGuard = false;

  function ensureGuardModal() {
    if (document.getElementById('v160-guard-modal')) return;
    var el = document.createElement('div');
    el.id = 'v160-guard-modal';
    el.className = 'v160-modal-backdrop';
    el.onclick = function (e) {
      if (e.target === el) closeGuardModal();
    };
    el.innerHTML =
      '<div class="v160-modal-card">' +
        '<div id="v160-gm-head" class="v160-modal-head">' +
          '<h3 id="v160-gm-title">Serial Sequence Warning</h3>' +
          '<button type="button" class="v160-modal-x" onclick="RichmanV160.closeGuardModal()">&times;</button>' +
        '</div>' +
        '<div id="v160-gm-body" class="v160-modal-body"></div>' +
      '</div>';
    document.body.appendChild(el);
  }

  function closeGuardModal() {
    var m = document.getElementById('v160-guard-modal');
    if (m) m.classList.remove('open');
    _pendingDeleteAction = null;
  }

  function markInvoiceAsCancelled(invNo) {
    var host = findInvoicesHost();
    var arr = host.arr;
    var target = arr.find(function (x) {
      return String(x.invoiceNo || x.invNo || x.number || '').trim() === String(invNo).trim();
    });

    if (!target) {
      toast('Invoice not found in register');
      closeGuardModal();
      return;
    }
    var linkedPays = getLinkedPaymentsForInvoice(invNo);
    if (linkedPays.length > 0 && typeof window.confirm === 'function') {
      var okProceed = window.confirm(
        invNo + ' already has ' + linkedPays.length + ' payment receipt(s) logged in Money/ITR. ' +
        'Voiding the invoice leaves those receipts in ITR unless you remove them in the Money tab. Continue voiding anyway?'
      );
      if (!okProceed) return;
    }

    var origTotal = Number(target.total || 0);
    target.origTotalBeforeVoid = target.origTotalBeforeVoid || origTotal;
    target.status = 'Cancelled';
    target.total = 0;
    target.subtotal = 0;
    target.paidAmount = 0;
    target.voidReason = 'Voided to preserve continuous invoice serial sequence (orig: ' + origTotal + ')';
    target.updatedAt = new Date().toISOString();

    persistInvoicesIfNeeded(arr, host.storageKey);

    // Sync cancelled invoice to Google Sheets if cloud sync is configured
    try {
      var payload = { action: 'saveInvoice', invoice: target };
      if (typeof window.cloudPost === 'function') {
        window.cloudPost(payload);
      } else if (typeof window.apiPost === 'function') {
        window.apiPost(payload);
      } else if (typeof window.postToSheet === 'function') {
        window.postToSheet(payload);
      } else if (window.RichmanNative && typeof window.RichmanNative.nativeHttpPost === 'function') {
        var url = (window.state && window.state.scriptUrl) || '';
        if (url) {
          var cbId = 'v160_void_' + Date.now();
          if (typeof window.__raRegisterNativeCallback === 'function') {
            window.__raRegisterNativeCallback(cbId, function () {});
          }
          window.RichmanNative.nativeHttpPost(url, JSON.stringify(payload), cbId);
        }
      }
    } catch (e) {}

    closeGuardModal();
    toast(invNo + ' marked Cancelled (₹0) — serial sequence preserved');

    // Refresh Register & ITR views
    ['renderRegister', 'renderInvoices', 'renderDashboard', 'renderHome'].forEach(function (fn) {
      if (typeof window[fn] === 'function') {
        try { window[fn](); } catch (e) {}
      }
    });
    if (window.RichmanV151 && typeof window.RichmanV151.refresh === 'function') {
      window.RichmanV151.refresh();
    }
    setTimeout(styleCancelledRegisterCards, 80);
  }

  function executeConfirmedDelete(requireTypedWord) {
    if (requireTypedWord) {
      var inp = document.getElementById('v160-delete-confirm-inp');
      if (!inp || String(inp.value || '').trim().toUpperCase() !== 'DELETE') {
        toast('Type DELETE to confirm forced removal');
        return;
      }
    }
    var fn = _pendingDeleteAction;
    closeGuardModal();
    if (typeof fn === 'function') {
      _bypassDeleteGuard = true;
      try {
        fn();
      } finally {
        setTimeout(function () { _bypassDeleteGuard = false; }, 120);
      }
    }
  }

  function getLinkedPaymentsForInvoice(invNo) {
    var target = String(invNo || '').trim();
    if (!target) return [];
    var candidates = [
      window.db && window.db.payments,
      window.appData && window.appData.payments,
      window.store && window.store.payments,
      window.RichmanDB && window.RichmanDB.payments,
      window.payments
    ];
    var list = null;
    for (var i = 0; i < candidates.length; i++) {
      if (Array.isArray(candidates[i])) { list = candidates[i]; break; }
    }
    if (!list) {
      try {
        for (var k = 0; k < localStorage.length; k++) {
          var sk = localStorage.key(k);
          if (sk && /^ra_.*payments|payments_received/i.test(sk)) {
            var parsed = JSON.parse(localStorage.getItem(sk) || 'null');
            if (Array.isArray(parsed)) { list = parsed; break; }
          }
        }
      } catch (e) {}
    }
    if (!Array.isArray(list)) return [];
    return list.filter(function (p) {
      return p && String(p.invoiceNo || p.invNo || '').trim() === target;
    });
  }

  function openSequenceDeleteGuard(invNo, onConfirmHardDelete) {
    ensureGuardModal();
    _pendingDeleteAction = onConfirmHardDelete;

    var info = getSeriesPeers(invNo);
    var head = document.getElementById('v160-gm-head');
    var title = document.getElementById('v160-gm-title');
    var body = document.getElementById('v160-gm-body');
    var modal = document.getElementById('v160-guard-modal');

    var isMidSequence = info.higher && info.higher.length > 0;
    var linkedPays = getLinkedPaymentsForInvoice(invNo);
    var linkedInr = linkedPays.reduce(function (acc, p) {
      return acc + (Number(p.inrCredited || p.amountInr || p.netInr || 0) || 0);
    }, 0);
    var paidWarningHtml = '';
    if (linkedPays.length > 0) {
      var inrStr = '₹' + Math.round(linkedInr).toLocaleString('en-IN');
      paidWarningHtml =
        '<div class="v163-paid-warn-box">' +
          '<b>Warning — Payment Already Logged!</b> ' +
          linkedPays.length + ' receipt(s) totaling <b>' + safeEsc(inrStr) + '</b> are linked to <b>' + safeEsc(invNo) + '</b> in the Money / ITR ledger. ' +
          'Voiding or deleting this invoice will NOT erase those receipts (causing a Register vs. ITR mismatch). ' +
          'Remove or edit the linked payment in the Money tab first unless you are issuing a credit note.' +
        '</div>';
    }
    if (isMidSequence) {
      var nextHigher = info.higher[0].invoiceNo;
      var latestHigher = info.higher[info.higher.length - 1].invoiceNo;
      head.className = 'v160-modal-head';
      title.textContent = 'Cannot Delete Mid-Sequence Invoice';
      body.innerHTML =
        '<div>Deleting <strong>' + safeEsc(invNo) + '</strong> will break your sequential numbering because <strong>' + safeEsc(nextHigher) + '</strong>' +
        (latestHigher !== nextHigher ? (' through <strong>' + safeEsc(latestHigher) + '</strong>') : '') +
        ' already exist.</div>' +
        paidWarningHtml +
        '<div class="v160-serial-box">' +
          '<b>Audit-Safe Option:</b> Mark <b>' + safeEsc(invNo) + '</b> as <b>Cancelled / Void (₹0)</b> instead. ' +
          'It stays recorded in your Register and Google Sheet so ITR &amp; GST serial checks stay clean with zero gaps.' +
        '</div>' +
        '<button type="button" class="v160-btn-void" onclick="RichmanV160.voidInvoice(\'' + safeEsc(invNo) + '\')">' +
          'Mark ' + safeEsc(invNo) + ' as Cancelled / Void (Recommended)' +
        '</button>' +
        '<button type="button" class="v160-btn-cancel" onclick="RichmanV160.closeGuardModal()">Keep Invoice</button>' +
        '<details class="v160-override-details">' +
          '<summary>Force Hard Delete (Unsent Test Only)</summary>' +
          '<div style="margin-top:5px;">Only use if this was an unsent test draft. Type <b>DELETE</b> below to break sequence:</div>' +
          '<div class="v160-override-box">' +
            '<input id="v160-delete-confirm-inp" type="text" placeholder="Type DELETE" autocomplete="off" />' +
            '<button type="button" class="v160-btn-danger" onclick="RichmanV160.confirmDelete(true)">Delete</button>' +
          '</div>' +
        '</details>';
    } else {
      head.className = 'v160-modal-head safe';
      title.textContent = 'Delete Latest Invoice?';
      body.innerHTML =
        '<div><strong>' + safeEsc(invNo) + '</strong> is the latest invoice in this series — deleting it will not create a serial gap.</div>' +
        paidWarningHtml +
        '<div class="v160-serial-box">' +
          'If you already sent this PDF to a client, choose <b>Mark as Cancelled / Void</b> instead of deleting.' +
        '</div>' +
        '<button type="button" class="v160-btn-void" onclick="RichmanV160.voidInvoice(\'' + safeEsc(invNo) + '\')">' +
          'Mark as Cancelled / Void (₹0)' +
        '</button>' +
        '<button type="button" class="v160-btn-danger" style="width:100%;padding:10px;border-radius:10px;margin-bottom:8px;" onclick="RichmanV160.confirmDelete(false)">' +
          'Delete ' + safeEsc(invNo) + ' Permanently' +
        '</button>' +
        '<button type="button" class="v160-btn-cancel" onclick="RichmanV160.closeGuardModal()">Cancel</button>';
    }

    modal.classList.add('open');
  }

  /* ==================== REGISTER CANCELLED BADGE STYLING ==================== */
  function styleCancelledRegisterCards() {
    var list = getInvoices();
    var cancelledNos = Object.create(null);
    list.forEach(function (inv) {
      if (/cancel|void/i.test(String(inv.status || ''))) {
        var no = String(inv.invoiceNo || inv.invNo || inv.number || '').trim();
        if (no) cancelledNos[no] = true;
      }
    });
    var keys = Object.keys(cancelledNos);
    if (!keys.length) return;

    var regRoot = document.getElementById('screen-register') ||
      document.getElementById('screen-invoices') ||
      document.getElementById('invoices-list') ||
      document.getElementById('register-list');
    if (!regRoot) return;

    var cards = regRoot.querySelectorAll('.inv-card, .p2-card, .reg-card, .list-card');
    cards.forEach(function (card) {
      var txt = card.textContent || '';
      for (var i = 0; i < keys.length; i++) {
        if (txt.indexOf(keys[i]) >= 0) {
          card.classList.add('v160-void-card');
          if (!card.querySelector('.v160-void-pill')) {
            var h = card.querySelector('.inv-card-no, .p2-card-title, strong, h4') || card.firstElementChild;
            if (h) {
              var pill = document.createElement('span');
              pill.className = 'v160-void-pill';
              pill.textContent = 'Cancelled / Void';
              h.appendChild(pill);
            }
          }
          break;
        }
      }
    });
  }

  /* ==================== INSTALL GUARD HOOKS ==================== */
  function installSaveAndDeleteHooks() {
    // 1. Wrap saveCurrentInvoice to enforce Chronological Date Guardrail
    if (typeof window.saveCurrentInvoice === 'function' && !window.saveCurrentInvoice.__v160Wrapped) {
      var origSave = window.saveCurrentInvoice;
      var wrappedSave = function () {
        if (!validateBeforeSave()) return false;
        return origSave.apply(this, arguments);
      };
      wrappedSave.__v160Wrapped = true;
      window.saveCurrentInvoice = wrappedSave;
    }

    // 2. Wrap deleteInvoice / removeInvoice across known namespaces
    var targets = [
      { obj: window, fn: 'deleteInvoice' },
      { obj: window, fn: 'removeInvoice' },
      { obj: window.RichmanV2B, fn: 'deleteInvoice' },
      { obj: window.RichmanV2B, fn: 'deleteInvoiceByNo' }
    ];
    targets.forEach(function (t) {
      if (!t.obj || typeof t.obj[t.fn] !== 'function' || t.obj[t.fn].__v160GuardWrapped) return;
      var origDel = t.obj[t.fn].bind(t.obj);
      var guarded = function (idOrInvNo) {
        if (_bypassDeleteGuard) return origDel.apply(null, arguments);
        var args = Array.prototype.slice.call(arguments);
        var invNo = String(idOrInvNo || '').trim();
        // Resolve invoiceNo if an internal ID or index was passed
        var list = getInvoices();
        var match = list.find(function (x) {
          return String(x.invoiceNo || x.invNo || '') === invNo || String(x.id || '') === invNo;
        });
        if (!match && typeof idOrInvNo === 'number' && list[idOrInvNo]) {
          match = list[idOrInvNo];
        }
        var resolvedNo = match ? String(match.invoiceNo || match.invNo || invNo) : invNo;
        if (!resolvedNo) return origDel.apply(null, args);

        openSequenceDeleteGuard(resolvedNo, function () {
          origDel.apply(null, args);
        });
        return false;
      };
      guarded.__v160GuardWrapped = true;
      t.obj[t.fn] = guarded;
    });

    // 3. Live Composer input listeners for Issue Date & Invoice No
    var els = findComposerInputs();
    if (els.dateInp && !els.dateInp.__v160Bound) {
      els.dateInp.__v160Bound = true;
      els.dateInp.addEventListener('change', renderDateGuardBanner);
      els.dateInp.addEventListener('input', renderDateGuardBanner);
    }
    if (els.invInp && !els.invInp.__v160Bound) {
      els.invInp.__v160Bound = true;
      els.invInp.addEventListener('change', renderDateGuardBanner);
      els.invInp.addEventListener('input', renderDateGuardBanner);
    }

    // 4. Re-check date banner whenever renderInvoice runs
    if (typeof window.renderInvoice === 'function' && !window.renderInvoice.__v160GuardWrapped) {
      var prevR = window.renderInvoice;
      var wrappedR = function () {
        prevR();
        renderDateGuardBanner();
      };
      wrappedR.__v160GuardWrapped = true;
      window.renderInvoice = wrappedR;
    }

    // 5. Observe Register list for Cancelled badge styling
    var regRoot = document.getElementById('screen-register') ||
      document.getElementById('screen-invoices') ||
      document.getElementById('invoices-list');
    if (regRoot && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        setTimeout(styleCancelledRegisterCards, 40);
      }).observe(regRoot, { childList: true, subtree: true });
    }
  }

  /* ==================== PUBLIC API ==================== */
  window.RichmanV160 = {
    validateBeforeSave: validateBeforeSave,
    checkChronologicalDate: checkChronologicalDate,
    applySuggestedDate: applySuggestedDate,
    ensureFreshSerial: ensureFreshSerial,
    openSequenceDeleteGuard: openSequenceDeleteGuard,
    closeGuardModal: closeGuardModal,
    voidInvoice: markInvoiceAsCancelled,
    confirmDelete: executeConfirmedDelete
  };

  /* ==================== BOOT ==================== */
  function boot(tries) {
    if (document.body && (window.__RA_V160_D__ || window.__RA_V2_PHASEC__ || tries > 40)) {
      installSaveAndDeleteHooks();
      renderDateGuardBanner();
      styleCancelledRegisterCards();
    } else if (tries < 90) {
      setTimeout(function () { boot(tries + 1); }, 120);
    }
  }

  boot(0);
})();
