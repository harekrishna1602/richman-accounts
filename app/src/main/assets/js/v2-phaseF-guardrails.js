/**
 * Richman Accounts — V1.7.1 Phase 2 Rewired Serial & Chronological Date Guardrails
 *
 * Rewired directly to real repo DOM & APIs:
 * - Reads real invoices & payments from window.RichmanDB (voucherNo, issueDate, invoiceId, status)
 * - Binds live to real Composer `#f_voucher` & `#f_date` (`window.state.voucher` / `window.state.date`)
 * - Blocks saving via `RichmanP2.saveCurrentInvoice` (and PDF export) if chronological date conflicts
 * - Hooks `RichmanP2.deleteInvoiceConfirm` & `RichmanP2.voidInvoiceConfirm` (after v2-phaseA boots)
 *   to block accidental mid-sequence deletion, recommend Void, and warn if payments are already logged.
 */
(function () {
  if (window.__RA_V170_F__) return;
  window.__RA_V170_F__ = true;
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

  function getInvoices() {
    return (window.RichmanDB && typeof window.RichmanDB.getInvoices === 'function')
      ? window.RichmanDB.getInvoices()
      : [];
  }

  function getLinkedPayments(invoiceId, voucherNo) {
    if (!window.RichmanDB || typeof window.RichmanDB.getPayments !== 'function') return [];
    var idStr = String(invoiceId || '').trim();
    var vStr = String(voucherNo || '').trim();
    return window.RichmanDB.getPayments().filter(function (p) {
      if (!p) return false;
      if (idStr && String(p.invoiceId || '').trim() === idStr) return true;
      if (vStr && String(p.voucherNo || '').trim() === vStr) return true;
      return false;
    });
  }

  /* ==================== SERIAL PARSING ==================== */
  function parseSerial(voucherNo) {
    var raw = String(voucherNo || '').trim();
    if (!raw) return null;
    var m = raw.match(/^(.*?)(\d+)\s*$/);
    if (!m) return null;
    var num = parseInt(m[2], 10);
    if (!isFinite(num)) return null;
    return {
      raw: raw,
      prefix: m[1].toUpperCase(),
      rawPrefix: m[1],
      num: num,
      padLen: Math.max(3, m[2].length)
    };
  }

  function formatSerial(rawPrefix, num, padLen) {
    var s = String(num);
    while (s.length < (padLen || 3)) s = '0' + s;
    return rawPrefix + s;
  }

  function normalizeIsoDate(d) {
    var m = String(d || '').trim().match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : '';
  }

  function getSeriesPeers(voucherNo) {
    var parsed = parseSerial(voucherNo);
    if (!parsed) return { parsed: null, peers: [], prev: null, next: null, higher: [] };

    var peers = [];
    getInvoices().forEach(function (inv) {
      var no = String(inv.voucherNo || '').trim();
      var p = parseSerial(no);
      if (!p || p.prefix !== parsed.prefix) return;
      peers.push({
        inv: inv,
        invoiceId: inv.invoiceId,
        voucherNo: no,
        num: p.num,
        issueDate: normalizeIsoDate(inv.issueDate),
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

  /* ==================== 1. CHRONOLOGICAL DATE GUARDRAIL (#f_voucher + #f_date) ==================== */
  function checkChronologicalDate(voucherNo, issueDate) {
    var iso = normalizeIsoDate(issueDate);
    if (!voucherNo || !iso) return { ok: true };

    var info = getSeriesPeers(voucherNo);
    if (!info.parsed) return { ok: true };

    if (info.prev && info.prev.issueDate && iso < info.prev.issueDate) {
      return {
        ok: false,
        type: 'before_prev',
        conflictInvoice: info.prev.voucherNo,
        conflictDate: info.prev.issueDate,
        suggestedDate: info.prev.issueDate,
        message: voucherNo + ' cannot be dated (' + iso + ') before ' + info.prev.voucherNo + ' (' + info.prev.issueDate + ').'
      };
    }

    if (info.next && info.next.issueDate && iso > info.next.issueDate) {
      return {
        ok: false,
        type: 'after_next',
        conflictInvoice: info.next.voucherNo,
        conflictDate: info.next.issueDate,
        suggestedDate: info.next.issueDate,
        message: voucherNo + ' cannot be dated (' + iso + ') after ' + info.next.voucherNo + ' (' + info.next.issueDate + ').'
      };
    }

    return { ok: true, prev: info.prev, next: info.next };
  }

  function renderDateGuardBanner() {
    var vInp = document.getElementById('f_voucher');
    var dInp = document.getElementById('f_date');
    if (!dInp) return { ok: true };

    var voucher = String((vInp && vInp.value) || (window.state && window.state.voucher) || '').trim();
    var issueDate = normalizeIsoDate((dInp && dInp.value) || (window.state && window.state.date) || '');

    var datesRow = document.getElementById('ra-dates-row') || dInp.closest('.grid-2, .grid-3') || dInp.closest('.field');
    var cardParent = datesRow ? datesRow.parentNode : (dInp.closest('.field') || dInp.parentNode);
    if (!cardParent) return { ok: true };

    cardParent.querySelectorAll('.v160-date-alert, .v160-date-ok').forEach(function (el) { el.remove(); });

    var check = checkChronologicalDate(voucher, issueDate);
    if (!check.ok) {
      var alertEl = document.createElement('div');
      alertEl.className = 'v160-date-alert';
      alertEl.style.marginBottom = '10px';
      alertEl.innerHTML =
        '<strong>Chronological Date Conflict</strong>' +
        '<div>' + safeEsc(check.message) + '</div>' +
        '<div class="v160-date-fix-row">' +
          '<button type="button" class="v160-btn-fix" onclick="RichmanV160.applySuggestedDate(\'' + safeEsc(check.suggestedDate) + '\')">' +
            'Fix Date to ' + safeEsc(check.suggestedDate) +
          '</button>' +
        '</div>';
      if (datesRow && datesRow.nextSibling) cardParent.insertBefore(alertEl, datesRow.nextSibling);
      else cardParent.appendChild(alertEl);
    } else if (check.prev && check.prev.issueDate) {
      var okEl = document.createElement('div');
      okEl.className = 'v160-date-ok';
      okEl.style.margin = '-4px 0 9px 0';
      okEl.textContent = 'Date OK (>= ' + check.prev.voucherNo + ' · ' + check.prev.issueDate + ')';
      if (datesRow && datesRow.nextSibling) cardParent.insertBefore(okEl, datesRow.nextSibling);
      else cardParent.appendChild(okEl);
    }
    return check;
  }

  function applySuggestedDate(isoDate) {
    var dInp = document.getElementById('f_date');
    if (dInp) {
      dInp.value = isoDate;
      dInp.dispatchEvent(new Event('input', { bubbles: true }));
      dInp.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (window.state) {
      window.state.date = isoDate;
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
      var dInp = document.getElementById('f_date');
      if (dInp && typeof dInp.scrollIntoView === 'function') {
        dInp.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return false;
    }
    return true;
  }

  /* ==================== 2. FRESH SERIAL PROTECTION ==================== */
  function ensureFreshSerial() {
    if (!window.state || !window.state.voucher) return;
    var parsed = parseSerial(window.state.voucher);
    if (!parsed) return;

    var info = getSeriesPeers(window.state.voucher);
    var alreadyExists = info.peers.some(function (p) { return p.num === parsed.num; });
    if (!alreadyExists) {
      renderDateGuardBanner();
      return;
    }

    var maxNum = info.peers.reduce(function (mx, p) { return Math.max(mx, p.num); }, parsed.num);
    var nextNo = formatSerial(parsed.rawPrefix, maxNum + 1, parsed.padLen);
    window.state.voucherSeq = maxNum + 1;
    window.state.voucher = nextNo;
    var vInp = document.getElementById('f_voucher');
    if (vInp) vInp.value = nextNo;
    if (typeof window.persistState === 'function') window.persistState();
    if (typeof window.renderInvoice === 'function') window.renderInvoice();
    renderDateGuardBanner();
  }

  /* ==================== 3. SERIAL GAP PROTECTION + PAID-INVOICE GUARD MODAL ==================== */
  var _activeGuardInvoiceId = null;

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
    _activeGuardInvoiceId = null;
  }

  async function voidByInvoiceId(invoiceId) {
    var DB = window.RichmanDB;
    if (!DB || !invoiceId) { closeGuardModal(); return; }
    var inv = DB.getInvoices().find(function (x) { return x.invoiceId === invoiceId; });
    if (!inv) { toast('Invoice not found'); closeGuardModal(); return; }

    var linked = getLinkedPayments(inv.invoiceId, inv.voucherNo);
    if (linked.length > 0 && window.RichmanDialog && typeof window.RichmanDialog.confirm === 'function') {
      var ok = await window.RichmanDialog.confirm(
        'Payment Already Logged',
        inv.voucherNo + ' has ' + linked.length + ' receipt(s) in Money/ITR. Voiding the invoice does NOT erase those receipts. Continue voiding anyway?',
        'Mark Void Anyway',
        true
      );
      if (!ok) return;
    }

    closeGuardModal();
    await DB.voidInvoice(invoiceId);
    if (typeof window.openTab === 'function') window.openTab('register');
    if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') window.RichmanITR.refresh();
    toast(inv.voucherNo + ' marked Void — serial sequence preserved');
  }

  async function executeHardDelete(requireTypedWord) {
    if (requireTypedWord) {
      var inp = document.getElementById('v160-delete-confirm-inp');
      if (!inp || String(inp.value || '').trim().toUpperCase() !== 'DELETE') {
        toast('Type DELETE to confirm forced removal');
        return;
      }
    }
    var invoiceId = _activeGuardInvoiceId;
    var DB = window.RichmanDB;
    if (!DB || !invoiceId) { closeGuardModal(); return; }

    var inv = DB.getInvoices().find(function (x) { return x.invoiceId === invoiceId; });
    var linked = inv ? getLinkedPayments(inv.invoiceId, inv.voucherNo) : [];
    closeGuardModal();

    var delPay = false;
    if (linked.length > 0) {
      if (window.RichmanDialog && typeof window.RichmanDialog.confirm === 'function') {
        delPay = await window.RichmanDialog.confirm(
          'Linked Payments Found',
          'Also delete the ' + linked.length + ' payment record(s) linked to ' + (inv ? inv.voucherNo : 'this invoice') + '?',
          'Delete Payments Too',
          true
        );
      } else if (typeof window.confirm === 'function') {
        delPay = window.confirm('Also delete linked payment records?');
      }
    }

    await DB.deleteInvoice(invoiceId, delPay);
    if (typeof window.openTab === 'function') window.openTab('register');
    if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') window.RichmanITR.refresh();
    toast((inv ? inv.voucherNo : 'Invoice') + ' permanently deleted');
  }

  function openSequenceDeleteGuard(invoiceId) {
    var DB = window.RichmanDB;
    if (!DB) return;
    var inv = DB.getInvoices().find(function (x) { return x.invoiceId === invoiceId; });
    if (!inv) return;

    ensureGuardModal();
    _activeGuardInvoiceId = invoiceId;

    var voucherNo = String(inv.voucherNo || invoiceId);
    var info = getSeriesPeers(voucherNo);
    var head = document.getElementById('v160-gm-head');
    var title = document.getElementById('v160-gm-title');
    var body = document.getElementById('v160-gm-body');
    var modal = document.getElementById('v160-guard-modal');

    var isMidSequence = info.higher && info.higher.length > 0;
    var linkedPays = getLinkedPayments(inv.invoiceId, inv.voucherNo);
    var linkedInr = linkedPays.reduce(function (acc, p) {
      return acc + (Number(p.inrCredited || 0) || 0);
    }, 0);

    var paidWarningHtml = '';
    if (linkedPays.length > 0) {
      var inrStr = '₹' + Math.round(linkedInr).toLocaleString('en-IN');
      paidWarningHtml =
        '<div class="v163-paid-warn-box">' +
          '<b>Warning — Payment Already Logged!</b> ' +
          linkedPays.length + ' receipt(s) totaling <b>' + safeEsc(inrStr) + '</b> are linked to <b>' + safeEsc(voucherNo) + '</b> in the Money / ITR ledger. ' +
          'Voiding keeps those receipts in ITR unless you remove or adjust them in the Money tab.' +
        '</div>';
    }

    if (isMidSequence) {
      var nextHigher = info.higher[0].voucherNo;
      var latestHigher = info.higher[info.higher.length - 1].voucherNo;
      head.className = 'v160-modal-head';
      title.textContent = 'Cannot Delete Mid-Sequence Invoice';
      body.innerHTML =
        '<div>Deleting <strong>' + safeEsc(voucherNo) + '</strong> will break your sequential numbering because <strong>' + safeEsc(nextHigher) + '</strong>' +
        (latestHigher !== nextHigher ? (' through <strong>' + safeEsc(latestHigher) + '</strong>') : '') +
        ' already exist.</div>' +
        paidWarningHtml +
        '<div class="v160-serial-box">' +
          '<b>Audit-Safe Option:</b> Mark <b>' + safeEsc(voucherNo) + '</b> as <b>Void (₹0)</b> instead. ' +
          'It stays recorded in your Register and Google Sheet so ITR &amp; GST serial checks stay clean with zero gaps.' +
        '</div>' +
        (inv.status !== 'Void'
          ? '<button type="button" class="v160-btn-void" onclick="RichmanV160.voidInvoice(\'' + safeEsc(invoiceId) + '\')">Mark ' + safeEsc(voucherNo) + ' as Void (Recommended)</button>'
          : '') +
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
        '<div><strong>' + safeEsc(voucherNo) + '</strong> is the latest invoice in this series — deleting it will not create a serial gap.</div>' +
        paidWarningHtml +
        '<div class="v160-serial-box">' +
          'If you already sent this PDF to a client, choose <b>Mark as Void</b> instead of deleting.' +
        '</div>' +
        (inv.status !== 'Void'
          ? '<button type="button" class="v160-btn-void" onclick="RichmanV160.voidInvoice(\'' + safeEsc(invoiceId) + '\')">Mark as Void (₹0)</button>'
          : '') +
        '<button type="button" class="v160-btn-danger" style="width:100%;padding:10px;border-radius:10px;margin-bottom:8px;" onclick="RichmanV160.confirmDelete(false)">Delete ' + safeEsc(voucherNo) + ' Permanently</button>' +
        '<button type="button" class="v160-btn-cancel" onclick="RichmanV160.closeGuardModal()">Cancel</button>';
    }

    modal.classList.add('open');
  }

  /* ==================== INSTALL REAL-REPO HOOKS ==================== */
  function installHooks() {
    var P2 = window.RichmanP2;
    if (P2) {
      // 1. Chronological Date Lock on real RichmanP2.saveCurrentInvoice
      if (typeof P2.saveCurrentInvoice === 'function' && !P2.saveCurrentInvoice.__v170GuardWrapped) {
        var origSave = P2.saveCurrentInvoice.bind(P2);
        var guardedSave = async function () {
          if (!validateBeforeSave()) return null;
          return origSave.apply(null, arguments);
        };
        guardedSave.__v170GuardWrapped = true;
        P2.saveCurrentInvoice = guardedSave;
      }

      // 2. Mid-sequence Delete Guard on real RichmanP2.deleteInvoiceConfirm
      P2.deleteInvoiceConfirm = async function (invoiceId) {
        openSequenceDeleteGuard(invoiceId);
      };

      // 3. Paid-Invoice Warning on real RichmanP2.voidInvoiceConfirm
      P2.voidInvoiceConfirm = async function (invoiceId) {
        var DB = window.RichmanDB;
        var inv = DB ? DB.getInvoices().find(function (x) { return x.invoiceId === invoiceId; }) : null;
        if (!inv) return;
        var linked = getLinkedPayments(inv.invoiceId, inv.voucherNo);
        var msg = linked.length > 0
          ? (inv.voucherNo + ' already has ' + linked.length + ' payment receipt(s) logged in Money/ITR! Marking it Void keeps those receipts in ITR unless removed separately. Continue marking Void?')
          : ('Mark ' + inv.voucherNo + ' as Void? Its voucher number stays logged at ₹0 for clean tax records.');
        var ok = (window.RichmanDialog && typeof window.RichmanDialog.confirm === 'function')
          ? await window.RichmanDialog.confirm(linked.length > 0 ? 'Paid Invoice — Confirm Void?' : 'Void Invoice?', msg, 'Mark Void', true)
          : window.confirm(msg);
        if (!ok) return;
        await DB.voidInvoice(invoiceId);
        if (typeof window.openTab === 'function') window.openTab('register');
        if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') window.RichmanITR.refresh();
        toast(inv.voucherNo + ' marked as Void');
      };
    }

    // 4. Live Composer listeners on real #f_voucher & #f_date
    var vInp = document.getElementById('f_voucher');
    var dInp = document.getElementById('f_date');
    if (vInp && !vInp.__v170Bound) {
      vInp.__v170Bound = true;
      vInp.addEventListener('input', renderDateGuardBanner);
      vInp.addEventListener('change', renderDateGuardBanner);
    }
    if (dInp && !dInp.__v170Bound) {
      dInp.__v170Bound = true;
      dInp.addEventListener('input', renderDateGuardBanner);
      dInp.addEventListener('change', renderDateGuardBanner);
    }

    if (typeof window.hydrateForm === 'function' && !window.hydrateForm.__v170GuardWrapped) {
      var prevH = window.hydrateForm;
      var wrH = function () {
        var r = prevH.apply(this, arguments);
        renderDateGuardBanner();
        return r;
      };
      wrH.__v170GuardWrapped = true;
      window.hydrateForm = wrH;
    }

    window.addEventListener('ra:invoice-loaded', renderDateGuardBanner);
    if (window.RichmanDB && typeof window.RichmanDB.onChange === 'function') {
      window.RichmanDB.onChange(renderDateGuardBanner);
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
    voidInvoice: voidByInvoiceId,
    confirmDelete: executeHardDelete
  };

  /* ==================== BOOT (STRICTLY AFTER PHASE A & PHASE D) ==================== */
  function boot(tries) {
    if (window.__RA_V170_D_READY__ && window.__RA_V2_PHASEA__ && window.RichmanDB && window.RichmanP2) {
      installHooks();
      renderDateGuardBanner();
      window.__RA_V170_F_READY__ = true;
    } else if (tries < 110) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);
})();
