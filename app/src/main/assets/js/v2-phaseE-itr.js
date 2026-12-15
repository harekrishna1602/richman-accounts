/**
 * Richman Accounts — V1.7.0 Phase 1 Editor Paid-Field Safety Lock
 * (All ITR dashboard, domestic INR N/A, Bank UTR, RBI Purpose Code & 21-col CSV features
 *  now live cleanly inside phase2-sync.js, phase2-ledgers.js, and phase3-itr.js with zero duplication.)
 */
(function () {
  if (window.__RA_V170_E__) return;
  window.__RA_V170_E__ = true;
  window.__RA_V151__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseE.css';
  document.head.appendChild(css);

  function findMatchingSavedInvoice() {
    var DB = window.RichmanDB;
    var s = window.state;
    if (!DB || !s || !s.voucher) return null;
    var voucher = String(s.voucher).trim();
    if (!voucher) return null;
    return DB.getInvoices().find(function (inv) {
      return inv && String(inv.voucherNo || '').trim() === voucher;
    }) || null;
  }

  function enforceEditorPaidSafety() {
    var paidInp = document.getElementById('f_paid');
    if (!paidInp) return;

    var existing = findMatchingSavedInvoice();
    var fieldWrap = paidInp.closest('.field') || paidInp.parentNode;
    var existingHint = fieldWrap ? fieldWrap.querySelector('.v151-paid-hint') : null;

    if (existing) {
      paidInp.readOnly = true;
      paidInp.classList.add('v151-paid-locked');
      if (fieldWrap && !existingHint) {
        var hint = document.createElement('div');
        hint.className = 'v151-paid-hint';
        hint.innerHTML =
          '<span>Synced from Money tab (prevents overwrite)</span>' +
          '<button type="button" class="v151-paid-link" onclick="RichmanV151.openLogPayment()">+ Log Payment</button>';
        fieldWrap.appendChild(hint);
      }
    } else {
      paidInp.readOnly = false;
      paidInp.classList.remove('v151-paid-locked');
      if (existingHint) existingHint.remove();
    }
  }

  function openLogPaymentForActive() {
    var existing = findMatchingSavedInvoice();
    if (window.RichmanP2 && typeof window.RichmanP2.openPaymentModal === 'function') {
      window.RichmanP2.openPaymentModal(existing ? existing.invoiceId : null);
    } else if (typeof window.openTab === 'function') {
      window.openTab('money');
    }
  }

  function installHooks() {
    if (typeof window.hydrateForm === 'function' && !window.hydrateForm.__v170PaidWrapped) {
      var origHydrate = window.hydrateForm;
      var wrappedHydrate = function () {
        var r = origHydrate.apply(this, arguments);
        enforceEditorPaidSafety();
        return r;
      };
      wrappedHydrate.__v170PaidWrapped = true;
      window.hydrateForm = wrappedHydrate;
    }

    var voucherInp = document.getElementById('f_voucher');
    if (voucherInp && !voucherInp.__v170PaidBound) {
      voucherInp.__v170PaidBound = true;
      voucherInp.addEventListener('input', enforceEditorPaidSafety);
      voucherInp.addEventListener('change', enforceEditorPaidSafety);
    }

    window.addEventListener('ra:invoice-loaded', enforceEditorPaidSafety);
    if (window.RichmanDB && typeof window.RichmanDB.onChange === 'function') {
      window.RichmanDB.onChange(enforceEditorPaidSafety);
    }
  }

  window.RichmanV151 = {
    openLogPayment: openLogPaymentForActive,
    syncFromCloudState: function () {
      if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') window.RichmanITR.refresh();
    },
    refresh: function () {
      enforceEditorPaidSafety();
      if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') window.RichmanITR.refresh();
    }
  };

  function boot(tries) {
    if (window.RichmanDB && document.getElementById('f_paid')) {
      installHooks();
      enforceEditorPaidSafety();
    } else if (tries < 90) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);
})();
