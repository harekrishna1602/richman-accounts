/**
 * Richman Accounts — V1.6.0 ITR Compliance Module (Upgraded from v1.5.1)
 *
 * Audit Fixes Applied in v1.6.0:
 * - Split / Partial Payment Card Matching (matches by ID + date + amount + consumed set)
 * - Uses centralized callbackId-keyed native callback registry for CSV export
 * - Syncs outside-PAN ₹20L turnover entries via Settings (v151OutsidePanJson) across devices
 * - Hooks payment submission directly so Bank UTR & RBI Purpose Code capture reliably without race conditions
 * - Respects Cancelled/Void invoice status in reconciliation
 */
(function () {
  if (window.__RA_V151__) return;
  window.__RA_V151__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseE.css';
  document.head.appendChild(css);

  var META_STORE_KEY = 'ra_v151_pay_meta_v1';
  var OUTSIDE_PAN_KEY = 'ra_v151_outside_pan_v1';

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

  /* ==================== INDIAN FY & CURRENCY HELPERS ==================== */
  function getIndianFY(dateStr) {
    if (!dateStr) return '';
    var m = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    var y, mo;
    if (m) {
      y = parseInt(m[1], 10);
      mo = parseInt(m[2], 10);
    } else {
      var d = new Date(dateStr);
      if (isNaN(d.getTime())) return '';
      y = d.getFullYear();
      mo = d.getMonth() + 1;
    }
    var startYear = mo >= 4 ? y : (y - 1);
    var endShort = String((startYear + 1) % 100);
    if (endShort.length < 2) endShort = '0' + endShort;
    return 'FY ' + startYear + '-' + endShort;
  }

  function getCurrentFY() {
    var now = new Date();
    var y = now.getFullYear();
    var mo = now.getMonth() + 1;
    var startYear = mo >= 4 ? y : (y - 1);
    var endShort = String((startYear + 1) % 100);
    if (endShort.length < 2) endShort = '0' + endShort;
    return 'FY ' + startYear + '-' + endShort;
  }

  function fmtInr(num) {
    var n = Number(num || 0);
    if (!isFinite(n)) n = 0;
    try {
      return '₹' + Math.round(n).toLocaleString('en-IN');
    } catch (e) {
      return '₹' + Math.round(n);
    }
  }

  function isDomesticInrPayment(p) {
    if (!p) return false;
    var curr = String(p.currency || p.curr || '').trim().toUpperCase();
    if (curr === 'INR' || curr === '₹') return true;
    var gw = String(p.gateway || p.method || '').toLowerCase();
    if (!curr && /(upi|indian bank|neft|imps|rtgs|gpay|phonepe|paytm)/i.test(gw)) return true;
    return false;
  }

  function normalizeEfiraStatus(p) {
    if (!p) return 'Pending';
    if (isDomesticInrPayment(p)) return 'N/A (Domestic)';
    var st = String(p.efiraStatus || '').trim();
    if (p.efiraUrl || p.efiraDriveUrl || p.efiraFileId || /attached|done|uploaded/i.test(st)) {
      return 'Attached';
    }
    return 'Pending';
  }

  /* ==================== META & OUTSIDE-PAN STORES (CLOUD-SYNCED) ==================== */
  function loadPayMeta() {
    try {
      return JSON.parse(localStorage.getItem(META_STORE_KEY) || '{}') || {};
    } catch (e) {
      return {};
    }
  }

  function savePayMeta(map) {
    try {
      var json = JSON.stringify(map || {});
      localStorage.setItem(META_STORE_KEY, json);
      if (window.state) {
        window.state.v151PayMetaJson = json;
        if (typeof window.persistState === 'function') window.persistState();
      }
    } catch (e) {}
  }

  function payKey(p) {
    if (!p) return '';
    return String(p.id || p.paymentId || ((p.invoiceNo || p.invNo || '') + '|' + (p.date || p.payDate || '') + '|' + (p.inrCredited || p.amountInr || '')));
  }

  function setMetaForPayment(key, bankUtr, purposeCode) {
    if (!key) return;
    var map = loadPayMeta();
    map[key] = {
      bankUtr: String(bankUtr || '').trim(),
      purposeCode: String(purposeCode || '').trim().toUpperCase(),
      updatedAt: Date.now()
    };
    savePayMeta(map);
  }

  function loadOutsidePanMap() {
    try {
      return JSON.parse(localStorage.getItem(OUTSIDE_PAN_KEY) || '{}') || {};
    } catch (e) {
      return {};
    }
  }

  function saveOutsidePanMap(map, skipCloud) {
    try {
      var payload = Object.assign({}, map || {}, { _updatedAt: Date.now() });
      var json = JSON.stringify(payload);
      localStorage.setItem(OUTSIDE_PAN_KEY, json);
      if (window.state) {
        window.state.v151OutsidePanJson = json;
        if (typeof window.persistState === 'function') window.persistState();
      }
      if (!skipCloud && window.RichmanV140 && typeof window.RichmanV140.queueSettingsSync === 'function') {
        window.RichmanV140.queueSettingsSync(json);
      }
    } catch (e) {}
  }

  function setOutsidePanAmount(fy, val) {
    var map = loadOutsidePanMap();
    var num = parseFloat(val);
    map[fy] = isFinite(num) && num > 0 ? num : 0;
    saveOutsidePanMap(map, false);
  }

  function syncFromCloudState() {
    try {
      if (window.state && typeof window.state.v151OutsidePanJson === 'string' && window.state.v151OutsidePanJson) {
        var cloudPan = JSON.parse(window.state.v151OutsidePanJson);
        var localPan = loadOutsidePanMap();
        if (cloudPan && ((Number(cloudPan._updatedAt || 0) > Number(localPan._updatedAt || 0)) || Object.keys(localPan).length === 0)) {
          localStorage.setItem(OUTSIDE_PAN_KEY, JSON.stringify(cloudPan));
        }
      }
      if (window.state && typeof window.state.v151PayMetaJson === 'string' && window.state.v151PayMetaJson) {
        var cloudMeta = JSON.parse(window.state.v151PayMetaJson);
        var localMeta = loadPayMeta();
        if (cloudMeta && typeof cloudMeta === 'object') {
          Object.keys(cloudMeta).forEach(function (k) {
            if (!localMeta[k] || Number(cloudMeta[k].updatedAt || 0) > Number(localMeta[k].updatedAt || 0)) {
              localMeta[k] = cloudMeta[k];
            }
          });
          localStorage.setItem(META_STORE_KEY, JSON.stringify(localMeta));
        }
      }
      renderItrComplianceDashboard();
      enhancePaymentCardsAndBadges();
    } catch (e) {}
  }

  /* ==================== RESILIENT DATA DISCOVERY ==================== */
  function readArrayCandidates(globalNames, storagePatterns) {
    for (var i = 0; i < globalNames.length; i++) {
      var parts = globalNames[i].split('.');
      var cur = window;
      for (var j = 0; j < parts.length; j++) {
        cur = cur ? cur[parts[j]] : null;
      }
      if (Array.isArray(cur)) return cur;
    }
    try {
      for (var k = 0; k < localStorage.length; k++) {
        var key = localStorage.key(k);
        if (!key) continue;
        for (var p = 0; p < storagePatterns.length; p++) {
          if (storagePatterns[p].test(key)) {
            var parsed = JSON.parse(localStorage.getItem(key) || 'null');
            if (Array.isArray(parsed)) return parsed;
            if (parsed && typeof parsed === 'object') {
              if (Array.isArray(parsed.payments) && /pay/i.test(storagePatterns[p].source)) return parsed.payments;
              if (Array.isArray(parsed.invoices) && /inv/i.test(storagePatterns[p].source)) return parsed.invoices;
            }
          }
        }
      }
    } catch (e) {}
    return [];
  }

  function getPaymentsArray() {
    var list = readArrayCandidates(
      ['db.payments', 'appData.payments', 'store.payments', 'payments', 'RichmanDB.payments', 'state.payments'],
      [/^ra_.*payments/i, /payments_received/i, /^richman.*db/i, /^ra_db/i]
    );
    var meta = loadPayMeta();
    list.forEach(function (p) {
      if (!p || typeof p !== 'object') return;
      p.efiraStatus = normalizeEfiraStatus(p);
      var k = payKey(p);
      var saved = (p.id ? meta[p.id] : null) || meta[k];
      if (saved) {
        if (!p.bankUtr && saved.bankUtr) p.bankUtr = saved.bankUtr;
        if (!p.purposeCode && saved.purposeCode) p.purposeCode = saved.purposeCode;
      }
      if (!p.purposeCode && isDomesticInrPayment(p)) {
        p.purposeCode = 'N/A';
      }
    });
    return list;
  }

  function getInvoicesArray() {
    return readArrayCandidates(
      ['db.invoices', 'appData.invoices', 'store.invoices', 'invoices', 'RichmanDB.invoices', 'state.invoices'],
      [/^ra_.*invoices/i, /^richman.*db/i, /^ra_db/i]
    );
  }

  function computePaymentFinancials(p) {
    var isDom = isDomesticInrPayment(p);
    var grossForeign = Number(p.amountForeign || p.grossForeign || p.amount || 0) || 0;
    var feeForeign = Number(p.gatewayFeeForeign || p.feeForeign || p.gatewayFee || p.fee || 0) || 0;
    var netForeign = Math.max(0, grossForeign - feeForeign);
    var netInr = Number(p.inrCredited || p.netInr || p.amountInr || 0) || 0;

    if (isDom) {
      var domGross = grossForeign > 0 ? grossForeign : netInr;
      var domFee = feeForeign > 0 ? feeForeign : Math.max(0, domGross - netInr);
      var domNet = netInr > 0 ? netInr : Math.max(0, domGross - domFee);
      return {
        isDomestic: true,
        grossForeign: domGross,
        feeForeign: domFee,
        netForeign: domNet,
        effectiveFx: 1,
        grossInrEquiv: domNet + domFee,
        feeInrEquiv: domFee,
        netInrCredited: domNet
      };
    }

    var fxRate = Number(p.fxRate || p.exchangeRate || 0) || 0;
    if (fxRate <= 0 && netForeign > 0 && netInr > 0) {
      fxRate = netInr / netForeign;
    } else if (fxRate <= 0 && grossForeign > 0 && netInr > 0) {
      fxRate = netInr / grossForeign;
    }

    var feeInr = (feeForeign > 0 && fxRate > 0) ? (feeForeign * fxRate) : 0;
    var grossInr = netInr + feeInr;

    return {
      isDomestic: false,
      grossForeign: grossForeign,
      feeForeign: feeForeign,
      netForeign: netForeign,
      effectiveFx: fxRate,
      grossInrEquiv: grossInr,
      feeInrEquiv: feeInr,
      netInrCredited: netInr
    };
  }

  /* ==================== RBI PURPOSE CODE & PAYMENT MODAL FIELDS ==================== */
  function ensurePurposeDatalist() {
    if (document.getElementById('v151-purpose-list')) return;
    var dl = document.createElement('datalist');
    dl.id = 'v151-purpose-list';
    dl.innerHTML =
      '<option value="P0802">P0802 — Software Consultancy &amp; Implementation (Web/Apps)</option>' +
      '<option value="P0807">P0807 — Off-site Software Exports</option>' +
      '<option value="P0803">P0803 — Database &amp; Data Processing Services</option>' +
      '<option value="P1006">P1006 — Business / Design Consultancy Services</option>' +
      '<option value="N/A">N/A — Domestic INR Payment (Not Applicable)</option>';
    document.body.appendChild(dl);
  }

  var _lastModalMeta = { bankUtr: '', purposeCode: '', currency: '', invoiceNo: '', date: '', inr: '', ts: 0 };

  function readModalMetaNow() {
    var u = document.getElementById('v151_bank_utr');
    var pc = document.getElementById('v151_purpose_code');
    if (!u && !pc) return _lastModalMeta;
    var body = document.getElementById('p2-modal-body') || document.body;
    var currEl = body.querySelector('#p_curr, #pay_currency, select[id*="curr"], input[id*="curr"]');
    var invEl = body.querySelector('#p_inv, #pay_inv, select[id*="inv"], input[id*="inv"]');
    var dateEl = body.querySelector('#p_date, #pay_date, input[type="date"]');
    var inrEl = body.querySelector('#p_inr, #pay_inr, input[id*="inr"]');
    _lastModalMeta = {
      bankUtr: u ? u.value.trim() : '',
      purposeCode: pc ? pc.value.trim().toUpperCase() : '',
      currency: currEl ? String(currEl.value || '').toUpperCase() : '',
      invoiceNo: invEl ? String(invEl.value || '').trim() : '',
      date: dateEl ? String(dateEl.value || '').trim() : '',
      inr: inrEl ? String(inrEl.value || '').trim() : '',
      ts: Date.now()
    };
    return _lastModalMeta;
  }

  function detectPaymentModal(root) {
    if (!root) return false;
    var hasPaymentField = root.querySelector(
      '#p_gateway, #pay_gateway, #p_inr, #pay_inr, #p_efira_no, #pay_efira_no, input[id*="efira"], input[id*="inrCredited"], select[id*="gateway"]'
    );
    if (hasPaymentField) return true;
    var txt = (root.textContent || '').toLowerCase();
    return (txt.indexOf('inr credited') >= 0 || txt.indexOf('e-fira') >= 0) && txt.indexOf('gateway') >= 0;
  }

  function injectPaymentModalFields() {
    var body = document.getElementById('p2-modal-body') || document.querySelector('.modal.open, .p2-modal.open');
    if (!body || !detectPaymentModal(body)) return;
    if (document.getElementById('v151_bank_utr')) return;

    ensurePurposeDatalist();

    var currEl = body.querySelector('#p_curr, #pay_currency, select[id*="curr"], input[id*="curr"]');
    var gwEl = body.querySelector('#p_gateway, #pay_gateway, select[id*="gateway"]');
    var curVal = currEl ? String(currEl.value || '').toUpperCase() : '';
    var gwVal = gwEl ? String(gwEl.value || '').toLowerCase() : '';

    var isDom = (curVal === 'INR') || /(upi|indian bank|neft|imps|rtgs)/i.test(gwVal);
    var defaultPurpose = isDom ? 'N/A' : 'P0802';

    var existingUtr = '';
    var existingPurpose = '';
    var payIdEl = body.querySelector('input[id*="pay_id"], input[name="paymentId"]');
    if (payIdEl && payIdEl.value) {
      var meta = loadPayMeta()[payIdEl.value];
      if (meta) {
        existingUtr = meta.bankUtr || '';
        existingPurpose = meta.purposeCode || '';
      }
    }

    var wrap = document.createElement('div');
    wrap.id = 'v151-pay-extra-fields';
    wrap.innerHTML =
      '<div class="field">' +
        '<label>Bank UTR / Settlement Ref (Optional — matches bank statement)</label>' +
        '<input id="v151_bank_utr" type="text" placeholder="e.g. HDFCN520261215123456" value="' + safeEsc(existingUtr) + '" />' +
      '</div>' +
      '<div class="field">' +
        '<label>RBI Purpose Code (Foreign: P0802 / P0807 · Domestic INR: N/A)</label>' +
        '<input id="v151_purpose_code" list="v151-purpose-list" placeholder="' + defaultPurpose + '" value="' + safeEsc(existingPurpose || defaultPurpose) + '" />' +
      '</div>';

    var submitBtn = body.querySelector('button.btn-primary, button[type="submit"]');
    if (submitBtn && submitBtn.parentNode === body) {
      body.insertBefore(wrap, submitBtn);
    } else if (submitBtn && submitBtn.parentNode) {
      submitBtn.parentNode.insertBefore(wrap, submitBtn);
    } else {
      body.appendChild(wrap);
    }

    var utrInp = document.getElementById('v151_bank_utr');
    var pcInp = document.getElementById('v151_purpose_code');
    if (utrInp) utrInp.addEventListener('input', readModalMetaNow);
    if (pcInp) pcInp.addEventListener('input', readModalMetaNow);

    function onCurrOrGwChange() {
      var c = currEl ? String(currEl.value || '').toUpperCase() : '';
      var g = gwEl ? String(gwEl.value || '').toLowerCase() : '';
      var domNow = (c === 'INR') || /(upi|indian bank|neft|imps|rtgs)/i.test(g);
      if (pcInp) {
        if (domNow && (!pcInp.value || pcInp.value === 'P0802' || pcInp.value === 'P0807')) {
          pcInp.value = 'N/A';
        } else if (!domNow && (!pcInp.value || pcInp.value === 'N/A')) {
          pcInp.value = 'P0802';
        }
      }
      readModalMetaNow();
    }
    if (currEl) currEl.addEventListener('change', onCurrOrGwChange);
    if (gwEl) gwEl.addEventListener('change', onCurrOrGwChange);

    if (submitBtn) {
      submitBtn.addEventListener('click', function () {
        var beforeIds = getPaymentsArray().map(function (x) { return payKey(x); });
        readModalMetaNow();
        // Check quickly and once more after async save settles
        setTimeout(function () { applyDraftMetaToPayment(beforeIds); }, 80);
        setTimeout(function () { applyDraftMetaToPayment(beforeIds); }, 550);
      }, true);
    }
    readModalMetaNow();
  }

  function applyDraftMetaToPayment(beforeKeys) {
    if (!_lastModalMeta || (Date.now() - (_lastModalMeta.ts || 0)) > 25000) return;
    var list = getPaymentsArray();
    if (!list.length) return;

    var target = null;
    if (Array.isArray(beforeKeys) && beforeKeys.length) {
      for (var k = list.length - 1; k >= 0; k--) {
        if (beforeKeys.indexOf(payKey(list[k])) < 0) {
          target = list[k];
          break;
        }
      }
    }
    if (!target) {
      for (var i = list.length - 1; i >= 0; i--) {
        var p = list[i];
        if (!p) continue;
        var invOk = !_lastModalMeta.invoiceNo || (p.invoiceNo === _lastModalMeta.invoiceNo || p.invNo === _lastModalMeta.invoiceNo);
        var dateOk = !_lastModalMeta.date || (p.date === _lastModalMeta.date || p.payDate === _lastModalMeta.date);
        var inrOk = !_lastModalMeta.inr || String(Math.round(Number(p.inrCredited || p.amountInr || 0))) === String(Math.round(Number(_lastModalMeta.inr)));
        if (invOk && dateOk && inrOk) {
          target = p;
          break;
        }
      }
    }
    if (!target) target = list[list.length - 1];
    if (!target) return;

    if (_lastModalMeta.bankUtr) target.bankUtr = _lastModalMeta.bankUtr;
    if (_lastModalMeta.purposeCode) target.purposeCode = _lastModalMeta.purposeCode;
    target.efiraStatus = normalizeEfiraStatus(target);

    setMetaForPayment(payKey(target), target.bankUtr, target.purposeCode);
    if (target.id) setMetaForPayment(target.id, target.bankUtr, target.purposeCode);

    renderItrComplianceDashboard();
    enhancePaymentCardsAndBadges();
  }

  /* ==================== OUTBOUND CLOUD SYNC ENRICHER ==================== */
  function enrichOutboundPayload(bodyStr) {
    try {
      if (!bodyStr || typeof bodyStr !== 'string' || bodyStr.charAt(0) !== '{') return bodyStr;
      var payload = JSON.parse(bodyStr);
      var act = String(payload.action || '').toLowerCase();
      if (act === 'savepayment' || act === 'addpayment' || act === 'updatepayment') {
        var draft = readModalMetaNow();
        var rec = payload.payment || payload.record || payload.data || payload;
        if (rec && typeof rec === 'object') {
          if (draft && (Date.now() - (draft.ts || 0)) < 25000) {
            if (draft.bankUtr && !rec.bankUtr) rec.bankUtr = draft.bankUtr;
            if (draft.purposeCode && !rec.purposeCode) rec.purposeCode = draft.purposeCode;
          }
          rec.efiraStatus = normalizeEfiraStatus(rec);
          if (!rec.purposeCode && isDomesticInrPayment(rec)) rec.purposeCode = 'N/A';
          var fin = computePaymentFinancials(rec);
          rec.grossInrEquiv = Math.round(fin.grossInrEquiv * 100) / 100;
          rec.feeInrEquiv = Math.round(fin.feeInrEquiv * 100) / 100;

          if (rec.id || rec.invoiceNo) {
            setMetaForPayment(payKey(rec), rec.bankUtr, rec.purposeCode);
            if (rec.id) setMetaForPayment(rec.id, rec.bankUtr, rec.purposeCode);
          }
        }
        return JSON.stringify(payload);
      }
    } catch (e) {}
    return bodyStr;
  }

  function installNetworkEnricher() {
    ['cloudPost', 'apiPost', 'postToSheet', 'sheetPost'].forEach(function (fnName) {
      if (typeof window[fnName] === 'function' && !window[fnName].__v151Wrapped) {
        var origFn = window[fnName];
        var wrapped = function (payloadOrAction, maybeData) {
          if (payloadOrAction && typeof payloadOrAction === 'object') {
            try {
              payloadOrAction = JSON.parse(enrichOutboundPayload(JSON.stringify(payloadOrAction)));
            } catch (e) {}
          } else if (typeof payloadOrAction === 'string' && /payment/i.test(payloadOrAction) && maybeData && typeof maybeData === 'object') {
            var draft = readModalMetaNow();
            if (draft && (Date.now() - (draft.ts || 0)) < 25000) {
              if (draft.bankUtr && !maybeData.bankUtr) maybeData.bankUtr = draft.bankUtr;
              if (draft.purposeCode && !maybeData.purposeCode) maybeData.purposeCode = draft.purposeCode;
            }
            maybeData.efiraStatus = normalizeEfiraStatus(maybeData);
            if (!maybeData.purposeCode && isDomesticInrPayment(maybeData)) maybeData.purposeCode = 'N/A';
          }
          return origFn.apply(this, arguments);
        };
        wrapped.__v151Wrapped = true;
        window[fnName] = wrapped;
      }
    });

    // Hook payment submit functions directly if exposed
    ['submitPayment', 'savePayment', 'logPayment'].forEach(function (fnName) {
      var targetObj = (window.RichmanV2B && typeof window.RichmanV2B[fnName] === 'function')
        ? window.RichmanV2B
        : (typeof window[fnName] === 'function' ? window : null);
      if (targetObj && !targetObj[fnName].__v160PayWrapped) {
        var orig = targetObj[fnName].bind(targetObj);
        var wrappedPay = function () {
          var beforeKeys = getPaymentsArray().map(function (x) { return payKey(x); });
          readModalMetaNow();
          var r = orig.apply(null, arguments);
          applyDraftMetaToPayment(beforeKeys);
          return r;
        };
        wrappedPay.__v160PayWrapped = true;
        targetObj[fnName] = wrappedPay;
      }
    });

    if (typeof window.fetch === 'function' && !window.fetch.__v151Wrapped) {
      var origFetch = window.fetch;
      var wrappedFetch = function (input, init) {
        if (init && typeof init.body === 'string' && init.body.indexOf('Payment') >= 0) {
          init = Object.assign({}, init, { body: enrichOutboundPayload(init.body) });
        }
        return origFetch.call(this, input, init);
      };
      wrappedFetch.__v151Wrapped = true;
      window.fetch = wrappedFetch;
    }
  }

  /* ==================== SPLIT-PAYMENT-SAFE CARD MATCHING ==================== */
  function extractPaymentIdFromCard(card) {
    if (!card) return '';
    var direct = card.getAttribute('data-pay-id') || card.getAttribute('data-id');
    if (direct) return direct;
    var btns = card.querySelectorAll('[onclick]');
    for (var i = 0; i < btns.length; i++) {
      var oc = btns[i].getAttribute('onclick') || '';
      var m = oc.match(/(?:Payment|Efira|deletePay)\w*\(\s*['"]([^'"]+)['"]/i);
      if (m && m[1]) return m[1];
    }
    return '';
  }

  function matchPaymentForCard(card, payments, consumedSet) {
    var pid = extractPaymentIdFromCard(card);
    if (pid) {
      var exact = payments.find(function (p) { return String(p.id || '') === pid; });
      if (exact) {
        consumedSet[payKey(exact)] = true;
        return exact;
      }
    }

    var text = (card.textContent || '').replace(/,/g, '');
    var best = null;
    var bestScore = -1;

    payments.forEach(function (p) {
      var pk = payKey(p);
      if (consumedSet[pk]) return;

      var score = 0;
      var invRef = String(p.invoiceNo || p.invNo || '').trim();
      if (invRef && text.indexOf(invRef) >= 0) score += 3;
      else if (invRef) return; // Must match invoiceNo when present

      var dt = String(p.date || p.payDate || '').trim();
      if (dt && text.indexOf(dt) >= 0) score += 4;

      var inrVal = Math.round(Number(p.inrCredited || p.amountInr || 0));
      if (inrVal > 0 && text.indexOf(String(inrVal)) >= 0) score += 4;

      var fVal = Number(p.amountForeign || p.amount || 0);
      if (fVal > 0 && text.indexOf(String(fVal)) >= 0) score += 2;

      var gw = String(p.gateway || p.method || '').trim();
      if (gw && text.toLowerCase().indexOf(gw.toLowerCase()) >= 0) score += 1;

      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    });

    if (best && bestScore >= 3) {
      consumedSet[payKey(best)] = true;
      return best;
    }
    return null;
  }

  function enhancePaymentCardsAndBadges() {
    var payments = getPaymentsArray();
    var pendingForeignCount = payments.filter(function (p) {
      return normalizeEfiraStatus(p) === 'Pending';
    }).length;

    var navBadges = document.querySelectorAll('#itr-pending-badge, .itr-badge, [data-efira-badge]');
    navBadges.forEach(function (b) {
      if (pendingForeignCount === 0) {
        b.style.display = 'none';
        b.textContent = '0';
      } else {
        b.style.display = '';
        b.textContent = String(pendingForeignCount);
      }
    });

    var moneyRoot = document.getElementById('screen-money') || document.getElementById('payments-list') || document.getElementById('p2-payments-list');
    if (!moneyRoot) return;
    var cards = moneyRoot.querySelectorAll('.pay-card, .p2-card, .ledger-card, .list-card');
    var consumed = Object.create(null);

    cards.forEach(function (card) {
      var matched = matchPaymentForCard(card, payments, consumed);
      if (!matched) return;

      if (isDomesticInrPayment(matched)) {
        var badges = card.querySelectorAll('.badge, .pill, .tag, span');
        badges.forEach(function (el) {
          if (/e-?fira\s*pending/i.test(el.textContent || '')) {
            el.textContent = 'N/A (Domestic)';
            el.classList.add('v151-dom-badge');
          }
        });
      }

      var oldMeta = card.querySelector('.v151-pay-meta');
      if (oldMeta) oldMeta.remove();

      if (matched.bankUtr || matched.purposeCode || isDomesticInrPayment(matched)) {
        var metaRow = document.createElement('div');
        metaRow.className = 'v151-pay-meta';
        var html = '';
        if (matched.bankUtr) {
          html += '<span class="v151-chip">UTR: ' + safeEsc(matched.bankUtr) + '</span>';
        }
        if (matched.purposeCode && matched.purposeCode !== 'N/A') {
          html += '<span class="v151-chip v151-chip-ok">RBI: ' + safeEsc(matched.purposeCode) + '</span>';
        } else if (isDomesticInrPayment(matched)) {
          html += '<span class="v151-chip">Domestic INR</span>';
        }
        metaRow.innerHTML = html;
        card.appendChild(metaRow);
      }
    });
  }

  /* ==================== AUDIT-READY ITR DASHBOARD & CSV EXPORT ==================== */
  var selectedFY = getCurrentFY();

  function buildAuditSummary(fyFilter) {
    var payments = getPaymentsArray();
    var invoices = getInvoicesArray();

    var invByNo = {};
    invoices.forEach(function (inv) {
      var no = String(inv.invoiceNo || inv.invNo || inv.number || '').trim();
      if (no) invByNo[no] = inv;
    });

    var fySet = {};
    fySet[getCurrentFY()] = true;
    payments.forEach(function (p) {
      var fy = getIndianFY(p.date || p.payDate || p.receivedDate);
      if (fy) fySet[fy] = true;
    });
    invoices.forEach(function (inv) {
      var fy = getIndianFY(inv.issueDate || inv.date);
      if (fy) fySet[fy] = true;
    });

    var rows = [];
    var totalGrossInr = 0;
    var totalFeesInr = 0;
    var totalNetInr = 0;
    var foreignCount = 0;
    var attachedCount = 0;
    var pendingCount = 0;
    var domesticCount = 0;
    var crossFyList = [];

    payments.forEach(function (p) {
      var payDate = p.date || p.payDate || p.receivedDate || '';
      var payFy = getIndianFY(payDate) || getCurrentFY();
      if (fyFilter !== 'ALL' && payFy !== fyFilter) return;

      var invNo = String(p.invoiceNo || p.invNo || '').trim();
      var inv = invByNo[invNo] || null;
      var invDate = inv ? (inv.issueDate || inv.date || '') : (p.invoiceDate || '');
      var invFy = invDate ? getIndianFY(invDate) : '';
      var isCancelled = inv && /cancel|void/i.test(String(inv.status || ''));
      var isCrossFy = !isCancelled && !!(invFy && payFy && invFy !== payFy);

      var fin = computePaymentFinancials(p);
      var efiraSt = normalizeEfiraStatus(p);

      totalGrossInr += fin.grossInrEquiv;
      totalFeesInr += fin.feeInrEquiv;
      totalNetInr += fin.netInrCredited;

      if (fin.isDomestic) {
        domesticCount++;
      } else {
        foreignCount++;
        if (efiraSt === 'Attached') attachedCount++;
        else pendingCount++;
      }

      if (isCrossFy) {
        crossFyList.push({
          invoiceNo: invNo || 'Unlinked',
          invDate: invDate,
          invFy: invFy,
          payDate: payDate,
          payFy: payFy,
          netInr: fin.netInrCredited
        });
      }

      rows.push({
        fy: payFy,
        payDate: payDate,
        invoiceNo: invNo,
        invoiceDate: invDate,
        crossFyFlag: isCrossFy ? ('YES (' + invFy + ' -> ' + payFy + ')') : 'NO',
        clientName: (inv && (inv.clientName || inv.client)) || p.clientName || p.client || '',
        country: (inv && (inv.clientCountry || inv.country)) || p.country || (fin.isDomestic ? 'India' : ''),
        currency: String(p.currency || p.curr || (fin.isDomestic ? 'INR' : 'USD')).toUpperCase(),
        grossForeign: fin.grossForeign,
        feeForeign: fin.feeForeign,
        netForeign: fin.netForeign,
        effectiveFx: fin.effectiveFx,
        grossInrEquiv: fin.grossInrEquiv,
        feeInrEquiv: fin.feeInrEquiv,
        netInrCredited: fin.netInrCredited,
        gateway: p.gateway || p.method || '',
        bankUtr: p.bankUtr || '',
        purposeCode: p.purposeCode || (fin.isDomestic ? 'N/A' : ''),
        efiraStatus: efiraSt,
        efiraNo: p.efiraNo || '',
        efiraLink: p.efiraUrl || p.efiraDriveUrl || ''
      });
    });

    var fyOptions = Object.keys(fySet).sort().reverse();
    return {
      fyOptions: fyOptions,
      rows: rows,
      totalGrossInr: totalGrossInr,
      totalFeesInr: totalFeesInr,
      totalNetInr: totalNetInr,
      foreignCount: foreignCount,
      attachedCount: attachedCount,
      pendingCount: pendingCount,
      domesticCount: domesticCount,
      crossFyList: crossFyList
    };
  }

  function renderItrComplianceDashboard() {
    var itrScreen = document.getElementById('screen-itr') ||
      document.getElementById('pane-itr') ||
      document.querySelector('[data-screen="itr"]');
    if (!itrScreen) return;

    var host = document.getElementById('v151-itr-audit-card');
    if (!host) {
      host = document.createElement('div');
      host.id = 'v151-itr-audit-card';
      host.className = 'v151-card';
      var playbookCard = document.getElementById('v15-itr-playbook-card');
      if (playbookCard && playbookCard.parentNode === itrScreen) {
        itrScreen.insertBefore(host, playbookCard);
      } else {
        itrScreen.insertBefore(host, itrScreen.firstChild);
      }
    }

    var sum = buildAuditSummary(selectedFY);
    var outsideMap = loadOutsidePanMap();
    var outsideAmt = selectedFY === 'ALL'
      ? Object.keys(outsideMap).reduce(function (acc, k) {
          if (k === '_updatedAt') return acc;
          return acc + (Number(outsideMap[k]) || 0);
        }, 0)
      : (Number(outsideMap[selectedFY]) || 0);

    var panCombined = sum.totalGrossInr + outsideAmt;
    var gstLimit = 2000000;
    var pct = Math.min(100, Math.round((panCombined / gstLimit) * 1000) / 10);
    var fillClass = panCombined >= gstLimit ? 'danger' : (panCombined >= 1700000 ? 'warn' : '');
    var meterStatusText = panCombined >= gstLimit
      ? 'Crossed ₹20L — GST Registration + LUT Required'
      : (panCombined >= 1700000 ? 'Approaching ₹20L — Prepare GST + LUT' : (pct + '% of ₹20L Non-GST Limit'));

    var fyOptsHtml = sum.fyOptions.map(function (fy) {
      return '<option value="' + safeEsc(fy) + '"' + (fy === selectedFY ? ' selected' : '') + '>' + safeEsc(fy) + '</option>';
    }).join('') + '<option value="ALL"' + (selectedFY === 'ALL' ? ' selected' : '') + '>All FYs</option>';

    var crossFyHtml = '';
    if (sum.crossFyList.length > 0) {
      crossFyHtml =
        '<div class="v151-crossfy-box">' +
          '<strong>Cross-FY Boundary Alert (' + sum.crossFyList.length + ' invoice' + (sum.crossFyList.length > 1 ? 's' : '') + ')</strong>' +
          'Billed in one FY, paid in another — counted by <em>Payment Date</em> for ITR Cash Basis, verify <em>Invoice Date</em> for GST accrual:' +
          sum.crossFyList.map(function (c) {
            return '<div class="v151-crossfy-item">• <b>' + safeEsc(c.invoiceNo) + '</b>: Billed ' + safeEsc(c.invDate) + ' (' + safeEsc(c.invFy) + ') → Paid ' + safeEsc(c.payDate) + ' (' + safeEsc(c.payFy) + ') · ' + fmtInr(c.netInr) + '</div>';
          }).join('') +
        '</div>';
    }

    host.innerHTML =
      '<div class="v151-head">' +
        '<h4 class="v151-title">ITR Audit &amp; Reconciliation (v1.6.0)</h4>' +
        '<select class="v151-fy-select" onchange="RichmanV151.setFY(this.value)">' + fyOptsHtml + '</select>' +
      '</div>' +
      '<div class="v151-basis-strip">' +
        '<span class="v151-chip v151-chip-dark">Cash Basis (By Payment Receipt Date)</span>' +
        '<span class="v151-chip">Sec 44ADA Est. Profit (50%): ' + fmtInr(sum.totalGrossInr * 0.5) + '</span>' +
      '</div>' +
      '<div class="v151-kpi-grid">' +
        '<div class="v151-kpi">' +
          '<div class="v151-kpi-label">Gross Receipts Equiv.</div>' +
          '<div class="v151-kpi-val">' + fmtInr(sum.totalGrossInr) + '</div>' +
          '<div class="v151-kpi-sub">Before gateway fees</div>' +
        '</div>' +
        '<div class="v151-kpi">' +
          '<div class="v151-kpi-label">Platform / FX Fees</div>' +
          '<div class="v151-kpi-val">' + fmtInr(sum.totalFeesInr) + '</div>' +
          '<div class="v151-kpi-sub">Est. INR deducted</div>' +
        '</div>' +
        '<div class="v151-kpi">' +
          '<div class="v151-kpi-label">Net Bank Credited</div>' +
          '<div class="v151-kpi-val">' + fmtInr(sum.totalNetInr) + '</div>' +
          '<div class="v151-kpi-sub">Matches bank stmt</div>' +
        '</div>' +
      '</div>' +
      '<div class="v151-efira-row">' +
        '<span class="v151-chip v151-chip-ok">e-FIRA Attached: ' + sum.attachedCount + '</span>' +
        '<span class="v151-chip ' + (sum.pendingCount > 0 ? 'v151-chip-danger' : 'v151-chip-ok') + '">Foreign e-FIRA Pending: ' + sum.pendingCount + '</span>' +
        '<span class="v151-chip">Domestic INR (N/A): ' + sum.domesticCount + '</span>' +
      '</div>' +
      crossFyHtml +
      '<div class="v151-meter-box">' +
        '<div class="v151-meter-top">' +
          '<span>PAN-Wide GST ₹20L Meter</span>' +
          '<span>' + fmtInr(panCombined) + ' / ₹20,00,000</span>' +
        '</div>' +
        '<div class="v151-meter-bar"><div class="v151-meter-fill ' + fillClass + '" style="width:' + pct + '%;"></div></div>' +
        '<div class="v151-meter-top" style="font-size:10px;color:#52525b;">' +
          '<span>' + safeEsc(meterStatusText) + '</span>' +
          '<span>App: ' + fmtInr(sum.totalGrossInr) + '</span>' +
        '</div>' +
        (selectedFY !== 'ALL'
          ? '<div class="v151-outside-row">' +
              '<label>Outside business receipts under Balram\'s PAN (₹)</label>' +
              '<input type="number" min="0" step="1000" value="' + (outsideAmt || '') + '" placeholder="0" ' +
              'onchange="RichmanV151.updateOutsidePan(this.value)" />' +
            '</div>'
          : '') +
        '<p class="v151-pan-note">The ₹20L GST limit aggregates <strong>all business &amp; freelance turnover under Balram\'s PAN</strong> — include any payouts received outside Richman Accounts above (synced with Settings).</p>' +
      '</div>' +
      '<div class="v151-actions">' +
        '<button type="button" class="v151-btn-dark" onclick="RichmanV151.exportAuditCsv()">Export Audit-Ready ITR CSV</button>' +
        '<button type="button" class="v151-btn-light" onclick="RichmanV151.refresh()">Refresh</button>' +
      '</div>';
  }

  function csvCell(v) {
    var s = String(v === null || v === undefined ? '' : v);
    if (s.indexOf(',') >= 0 || s.indexOf('"') >= 0 || s.indexOf('\n') >= 0) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function exportAuditCsv() {
    var sum = buildAuditSummary(selectedFY);
    var headers = [
      'FY', 'Payment Date', 'Invoice No', 'Invoice Date', 'Cross-FY Flag',
      'Client Name', 'Country', 'Currency', 'Gross Foreign', 'Gateway Fee Foreign',
      'Net Foreign', 'Effective FX Rate', 'Gross INR Equiv', 'Est Fee INR',
      'Net Bank INR Credited', 'Payment Channel', 'Bank UTR Ref',
      'RBI Purpose Code', 'e-FIRA Status', 'e-FIRA No', 'e-FIRA Drive Link'
    ];
    var lines = [headers.map(csvCell).join(',')];

    sum.rows.forEach(function (r) {
      lines.push([
        r.fy, r.payDate, r.invoiceNo, r.invoiceDate, r.crossFyFlag,
        r.clientName, r.country, r.currency,
        r.grossForeign.toFixed(2), r.feeForeign.toFixed(2), r.netForeign.toFixed(2),
        r.effectiveFx ? r.effectiveFx.toFixed(4) : '',
        r.grossInrEquiv.toFixed(2), r.feeInrEquiv.toFixed(2), r.netInrCredited.toFixed(2),
        r.gateway, r.bankUtr, r.purposeCode, r.efiraStatus, r.efiraNo, r.efiraLink
      ].map(csvCell).join(','));
    });

    lines.push([
      selectedFY, 'TOTAL', '', '', '', '', '', '', '', '', '', '',
      sum.totalGrossInr.toFixed(2), sum.totalFeesInr.toFixed(2), sum.totalNetInr.toFixed(2),
      '', '', '', 'Attached:' + sum.attachedCount + ' Pending:' + sum.pendingCount + ' Dom:' + sum.domesticCount, '', ''
    ].map(csvCell).join(','));

    var csvText = '\uFEFF' + lines.join('\r\n');
    var safeFy = selectedFY.replace(/[^a-zA-Z0-9-]/g, '_');
    var fileName = 'StudioMogli_ITR_' + safeFy + '.csv';

    if (window.RichmanNative && typeof window.RichmanNative.saveTextFile === 'function') {
      var cbId = 'v151_csv_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      var handleSaveRes = function (payloadStr) {
        try {
          var res = typeof payloadStr === 'string' ? JSON.parse(payloadStr) : payloadStr;
          if (res && res.ok) {
            toast('Saved: ' + (res.savedPath || fileName));
            if (res.uri && window.RichmanNative && typeof window.RichmanNative.shareFileUri === 'function') {
              window.RichmanNative.shareFileUri(res.uri, 'text/csv', 'Studio Mogli ITR Ledger (' + selectedFY + ')');
            }
          } else {
            toast('CSV export failed: ' + ((res && res.error) || 'Unknown error'));
          }
        } catch (e) {
          toast('CSV saved to Downloads/Richman Accounts');
        }
      };

      if (typeof window.__raRegisterNativeCallback === 'function') {
        window.__raRegisterNativeCallback(cbId, handleSaveRes);
      } else {
        var prevCb = window.__raNativeCallback;
        window.__raNativeCallback = function (id, payloadStr) {
          if (id === cbId) { handleSaveRes(payloadStr); return; }
          if (typeof prevCb === 'function') prevCb(id, payloadStr);
        };
      }
      window.RichmanNative.saveTextFile(csvText, fileName, 'text/csv', cbId);
      return;
    }

    try {
      var blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      toast('Exported ' + fileName);
    } catch (e) {
      toast('Unable to export CSV on this browser');
    }
  }

  /* ==================== EDITOR "PAID" FIELD SAFETY LOCK ==================== */
  function enforceEditorPaidSafety() {
    var paidInp = document.getElementById('inp_paid') ||
      document.getElementById('paidAmount') ||
      document.querySelector('#screen-editor input[id*="paid"], #screen-compose input[id*="paid"]');
    if (!paidInp) return;

    var invNo = window.state && (window.state.invoiceNo || window.state.invNo);
    var invoices = getInvoicesArray();
    var isExisting = !!(invNo && invoices.some(function (x) {
      return String(x.invoiceNo || x.invNo || '') === String(invNo);
    }));

    var fieldWrap = paidInp.closest('.field') || paidInp.parentNode;
    var existingHint = fieldWrap ? fieldWrap.querySelector('.v151-paid-hint') : null;

    if (isExisting) {
      paidInp.readOnly = true;
      paidInp.classList.add('v151-paid-locked');
      if (fieldWrap && !existingHint) {
        var hint = document.createElement('div');
        hint.className = 'v151-paid-hint';
        hint.innerHTML =
          '<span>Tracked via Money tab (prevents overwrite)</span>' +
          '<button type="button" class="v151-paid-link" onclick="RichmanV151.openLogPayment()">+ Log Payment</button>';
        fieldWrap.appendChild(hint);
      }
    } else {
      paidInp.readOnly = false;
      paidInp.classList.remove('v151-paid-locked');
      if (existingHint) existingHint.remove();
    }
  }

  function openLogPaymentShortcut() {
    if (window.RichmanV2B && typeof window.RichmanV2B.openLogPaymentModal === 'function') {
      window.RichmanV2B.openLogPaymentModal(window.state && window.state.invoiceNo);
    } else if (typeof window.openPaymentModal === 'function') {
      window.openPaymentModal(window.state && window.state.invoiceNo);
    } else if (typeof window.switchScreen === 'function') {
      window.switchScreen('money');
      toast('Use + Log Payment on the Money tab');
    } else {
      var moneyBtn = document.querySelector('[data-nav="money"], [onclick*="money"]');
      if (moneyBtn) moneyBtn.click();
    }
  }

  /* ==================== OBSERVERS & WRAPPERS ==================== */
  function installObservers() {
    var modalBody = document.getElementById('p2-modal-body');
    if (modalBody && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        setTimeout(injectPaymentModalFields, 25);
      }).observe(modalBody, { childList: true, subtree: true });
    }

    var itrScreen = document.getElementById('screen-itr') || document.getElementById('pane-itr');
    if (itrScreen && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        if (!document.getElementById('v151-itr-audit-card')) {
          renderItrComplianceDashboard();
        }
      }).observe(itrScreen, { childList: true });
    }

    var moneyScreen = document.getElementById('screen-money') || document.getElementById('payments-list');
    if (moneyScreen && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        setTimeout(function () {
          enhancePaymentCardsAndBadges();
          renderItrComplianceDashboard();
        }, 60);
      }).observe(moneyScreen, { childList: true, subtree: true });
    }

    if (typeof window.renderInvoice === 'function' && !window.renderInvoice.__v151Wrapped) {
      var prevR = window.renderInvoice;
      var wrappedR = function () {
        prevR();
        enforceEditorPaidSafety();
      };
      wrappedR.__v151Wrapped = true;
      window.renderInvoice = wrappedR;
    }

    ['renderItrScreen', 'renderItr', 'renderPayments', 'renderMoneyScreen'].forEach(function (fnName) {
      if (typeof window[fnName] === 'function' && !window[fnName].__v151Wrapped) {
        var orig = window[fnName];
        var wr = function () {
          var r = orig.apply(this, arguments);
          setTimeout(function () {
            enhancePaymentCardsAndBadges();
            renderItrComplianceDashboard();
          }, 30);
          return r;
        };
        wr.__v151Wrapped = true;
        window[fnName] = wr;
      }
    });
  }

  /* ==================== PUBLIC API ==================== */
  window.RichmanV151 = {
    setFY: function (fy) {
      selectedFY = fy || getCurrentFY();
      renderItrComplianceDashboard();
    },
    updateOutsidePan: function (val) {
      setOutsidePanAmount(selectedFY, val);
      renderItrComplianceDashboard();
    },
    exportAuditCsv: exportAuditCsv,
    openLogPayment: openLogPaymentShortcut,
    syncFromCloudState: syncFromCloudState,
    refresh: function () {
      enhancePaymentCardsAndBadges();
      renderItrComplianceDashboard();
      enforceEditorPaidSafety();
      toast('ITR audit summary refreshed');
    }
  };

  /* ==================== BOOT ==================== */
  function boot(tries) {
    if (document.body && (window.__RA_V150__ || window.__RA_V2_PHASEC__ || tries > 40)) {
      syncFromCloudState();
      installNetworkEnricher();
      installObservers();
      enhancePaymentCardsAndBadges();
      renderItrComplianceDashboard();
      enforceEditorPaidSafety();
    } else if (tries < 90) {
      setTimeout(function () { boot(tries + 1); }, 120);
    }
  }

  boot(0);
})();
