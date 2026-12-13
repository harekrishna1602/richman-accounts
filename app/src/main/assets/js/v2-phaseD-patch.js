/**
 * Richman Accounts — V1.4.0 Feature Patch
 * 1. Clickable Studio Mogli PDF footer link (https://studiomogli.com)
 * 2. Item-level SAC codes (Saved Items Catalog + Line Items + PDF)
 * 3. Single-language default (EN / ES) while keeping EN+ES optional
 * 4. Optional Beneficiary Address in Payment Profiles + PDF payment box
 * 5. 1-Tap "Copy Account Details" button formatted cleanly for WhatsApp
 *
 * Add ONE line at the very end of index.html (right before </body>):
 *   <script src="js/v2-phaseD-patch.js"></script>
 */
(function () {
  if (window.__RA_V140__) return;
  window.__RA_V140__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseD.css';
  document.head.appendChild(css);

  var STORE_KEY = 'ra_v2c_presets_v1';
  var LANG_PREF_KEY = 'ra_v140_single_lang';
  var STUDIO_URL = 'https://studiomogli.com';

  function toast(msg) {
    if (typeof window.notify === 'function') window.notify(msg);
    else console.log(msg);
  }

  function safeEsc(v) {
    return typeof window.esc === 'function'
      ? window.esc(v)
      : String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function loadPresets() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        terms: Array.isArray(parsed.terms) ? parsed.terms : [],
        payments: Array.isArray(parsed.payments) ? parsed.payments : []
      };
    } catch (e) {
      return { items: [], terms: [], payments: [] };
    }
  }

  function savePresets(data) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
    } catch (e) {}
  }

  function getActivePaymentProfile(profileId) {
    var data = loadPresets();
    var targetId = profileId || (window.state && window.state.paymentProfileId);
    var found = targetId ? data.payments.find(function (p) { return p.id === targetId; }) : null;
    if (!found) found = data.payments.find(function (p) { return p.isDefault; }) || data.payments[0];
    return found || null;
  }

  function labelBi(en, es) {
    var lang = (window.state && window.state.lang) || 'en';
    if (lang === 'es') return es;
    if (lang === 'dual') return en === es ? en : (en + ' / ' + es);
    return en;
  }

  /* ==================== CLIPBOARD HELPER ==================== */
  function copyText(text) {
    if (window.RichmanNative && typeof window.RichmanNative.copyToClipboard === 'function') {
      if (window.RichmanNative.copyToClipboard(text)) return true;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  /* ==================== 5. COPY ACCOUNT DETAILS FOR WHATSAPP ==================== */
  function formatAccountDetailsForWhatsApp(profile) {
    if (!profile) return '';
    var lang = (window.state && window.state.lang) || 'en';
    var isEs = lang === 'es';
    var lines = [];

    if (profile.type === 'indian') {
      lines.push(isEs ? '*Datos Bancarios (Banco / UPI):*' : '*Bank / UPI Account Details:*');
      if (profile.holder) lines.push((isEs ? 'Titular: ' : 'Account Holder: ') + profile.holder);
      if (profile.bank) lines.push((isEs ? 'Banco: ' : 'Bank: ') + profile.bank);
      if (profile.account) lines.push((isEs ? 'N.° de Cuenta: ' : 'Account No.: ') + profile.account);
      if (profile.ifsc) lines.push('IFSC Code: ' + profile.ifsc);
      if (profile.upi) lines.push('UPI ID: ' + profile.upi);
      if (profile.beneficiaryAddress) {
        lines.push((isEs ? 'Dirección del Beneficiario: ' : 'Beneficiary Address: ') + profile.beneficiaryAddress);
      }
    } else if (profile.type === 'custom') {
      lines.push('*' + (profile.name || (isEs ? 'Datos de Pago' : 'Payment Details')) + ':*');
      if (profile.holder) lines.push((isEs ? 'Destinatario: ' : 'Recipient: ') + profile.holder);
      if (profile.upi) lines.push((isEs ? 'Enlace de Pago: ' : 'Payment Link: ') + profile.upi);
      if (profile.beneficiaryAddress) {
        lines.push((isEs ? 'Dirección del Beneficiario: ' : 'Beneficiary Address: ') + profile.beneficiaryAddress);
      }
      if (profile.customDetails) lines.push(profile.customDetails);
    } else {
      // US ACH (Infinity / Wise)
      lines.push(isEs ? '*Datos Bancarios (US ACH):*' : '*Bank Account Details (US ACH):*');
      if (profile.holder) lines.push((isEs ? 'Titular: ' : 'Account Holder: ') + profile.holder);
      if (profile.bank) lines.push((isEs ? 'Banco: ' : 'Bank Name: ') + profile.bank);
      if (profile.acctType) lines.push((isEs ? 'Tipo de Cuenta: ' : 'Account Type: ') + profile.acctType);
      if (profile.routing) lines.push((isEs ? 'Routing (ACH): ' : 'ACH Routing No.: ') + profile.routing);
      if (profile.account) lines.push((isEs ? 'N.° de Cuenta: ' : 'Account No.: ') + profile.account);
      if (profile.beneficiaryAddress) {
        lines.push((isEs ? 'Dirección del Beneficiario: ' : 'Beneficiary Address: ') + profile.beneficiaryAddress);
      }
      if (profile.noFedwire !== false) {
        lines.push(
          isEs
            ? 'Nota: Enviar únicamente por US ACH (no Fedwire) para evitar comisiones bancarias adicionales.'
            : 'Note: Send via US ACH only (No Fedwire) to avoid extra bank wire fees.'
        );
      }
      if (profile.wiseNote) {
        lines.push(profile.wiseNote);
      }
    }

    return lines.join('\n');
  }

  function copyAccountDetails(profileId) {
    var p = getActivePaymentProfile(profileId);
    if (!p) {
      toast('No payment profile configured yet');
      return;
    }
    var txt = formatAccountDetailsForWhatsApp(p);
    if (!txt) {
      toast('Add your account details in Setup -> Payment Methods first');
      return;
    }
    if (copyText(txt)) {
      toast('Account details copied for WhatsApp');
    } else {
      toast('Could not copy to clipboard');
    }
  }

  /* ==================== 1 & 2 & 4. INVOICE PDF ENHANCEMENTS ==================== */
  function enhanceInvoiceSheet() {
    var sheet = document.getElementById('invoice-sheet');
    if (!sheet) return;
    var s = window.state || {};

    // 1. Clickable Studio Mogli footer (works in preview + embedded as real PDF link in MainActivity.kt)
    var foot = sheet.querySelector('.inv-brand-footer');
    if (foot) {
      foot.innerHTML =
        '<a class="v2d-footer-link" href="' + STUDIO_URL + '" target="_blank" ' +
        'onclick="RichmanV140.openStudioUrl(event)">Richman Accounts by Studio Mogli</a>';
    }

    // 2. Item-level SAC codes rendered under each line item in the invoice table
    var rows = sheet.querySelectorAll('table.inv-table tbody tr');
    var items = Array.isArray(s.items) ? s.items : [];
    rows.forEach(function (tr, idx) {
      var item = items[idx];
      if (!item) return;
      var sacVal = String(item.sac || '').trim();
      var firstTd = tr.querySelector('td');
      if (!firstTd) return;
      var existingTag = firstTd.querySelector('.v2d-item-sac-tag');
      if (existingTag) existingTag.remove();
      if (sacVal) {
        var tag = document.createElement('div');
        tag.className = 'v2d-item-sac-tag';
        tag.textContent = 'SAC: ' + sacVal;
        firstTd.appendChild(tag);
      }
    });

    // 4. Beneficiary Address inside Invoice Payment Box (US ACH, Indian Bank/UPI, Custom)
    var payBox = sheet.querySelector('.inv-pay-box');
    var prof = s.paymentProfileSnapshot || getActivePaymentProfile();
    if (payBox && prof && prof.beneficiaryAddress && String(prof.beneficiaryAddress).trim()) {
      var oldAddr = payBox.querySelector('.v2d-ben-addr-line');
      if (oldAddr) oldAddr.remove();

      var addrRow = document.createElement('div');
      addrRow.className = 'inv-pay-line v2d-ben-addr-line';
      addrRow.innerHTML =
        '<span class="inv-pay-k">' + safeEsc(labelBi('Beneficiary Address', 'Dirección del Beneficiario')) + '</span>' +
        '<span class="inv-pay-v" style="text-align:right;max-width:64%;">' + safeEsc(prof.beneficiaryAddress.trim()) + '</span>';

      // Insert right before the Fedwire/Wise note if present, otherwise append at end
      var noteNode = payBox.querySelector('.inv-nofed-badge, .inv-wise-note');
      if (noteNode && noteNode.parentNode === payBox) {
        payBox.insertBefore(addrRow, noteNode);
      } else {
        payBox.appendChild(addrRow);
      }
    }
  }

  /* ==================== 2. ITEM-LEVEL SAC IN COMPOSER & SAVED ITEMS ==================== */
  function ensureSacDatalist() {
    if (document.getElementById('v2d-sac-list')) return;
    var dl = document.createElement('datalist');
    dl.id = 'v2d-sac-list';
    dl.innerHTML =
      '<option value="998314">998314 — IT Design &amp; Development (Web/Apps)</option>' +
      '<option value="998313">998313 — IT Consulting &amp; Support</option>' +
      '<option value="998391">998391 — Specialty / Brand Design Only</option>';
    document.body.appendChild(dl);
  }

  function injectComposerItemSacFields() {
    ensureSacDatalist();
    var container = document.getElementById('items-editor');
    if (!container || !window.state || !Array.isArray(window.state.items)) return;

    var defaultSac = String(window.state.sac || '998314').trim() || '998314';
    var boxes = container.querySelectorAll('.item-box');
    boxes.forEach(function (box, idx) {
      var item = window.state.items[idx];
      if (!item) return;
      if (item.sac === undefined) item.sac = defaultSac;

      if (box.querySelector('.v2d-sac-row')) return;
      var row = document.createElement('div');
      row.className = 'v2d-sac-row';
      row.innerHTML =
        '<label>SAC Code</label>' +
        '<input list="v2d-sac-list" placeholder="998314" value="' + safeEsc(item.sac || '') + '" ' +
        'oninput="RichmanV140.updateItemSac(' + idx + ', this.value)" />';
      box.appendChild(row);
    });
  }

  function patchSavedItemsAndPaymentModals() {
    var V2C = window.RichmanV2C;
    if (!V2C || V2C.__v140Patched) return;
    V2C.__v140Patched = true;

    // A. Saved Items Modal: add SAC Code input
    var origOpenItem = V2C.openItemModal.bind(V2C);
    V2C.openItemModal = function (itemId) {
      origOpenItem(itemId);
      ensureSacDatalist();
      var data = loadPresets();
      var it = itemId ? data.items.find(function (x) { return x.id === itemId; }) : null;
      var sacVal = (it && it.sac !== undefined) ? it.sac : '998314';
      var body = document.getElementById('p2-modal-body');
      if (body && !document.getElementById('c_it_sac')) {
        var btn = body.querySelector('button.btn-primary');
        var sacField = document.createElement('div');
        sacField.className = 'field';
        sacField.innerHTML =
          '<label>SAC Code (e.g. 998314 Dev · 998391 Design · 998313 Consulting)</label>' +
          '<input id="c_it_sac" list="v2d-sac-list" value="' + safeEsc(sacVal) + '" placeholder="998314" />';
        if (btn) body.insertBefore(sacField, btn);
        else body.appendChild(sacField);
      }
    };

    var origSubmitItem = V2C.submitItem.bind(V2C);
    V2C.submitItem = function (itemId) {
      var sacInput = document.getElementById('c_it_sac');
      var sacVal = sacInput ? sacInput.value.trim() : '998314';
      origSubmitItem(itemId);
      // Persist SAC on the newly added/updated saved item
      var data = loadPresets();
      var target = itemId
        ? data.items.find(function (x) { return x.id === itemId; })
        : data.items[0];
      if (target) {
        target.sac = sacVal;
        savePresets(data);
        enhanceSavedItemsCards();
      }
    };

    // B. Insert Saved Item into Composer -> carry its SAC code onto the line item!
    var origInsert = V2C.insertSavedItem.bind(V2C);
    V2C.insertSavedItem = function (itemId) {
      var data = loadPresets();
      var itm = data.items.find(function (x) { return x.id === itemId; });
      var prevLen = (window.state && window.state.items) ? window.state.items.length : 0;
      var wasBlankFirst = prevLen === 1 &&
        !String(window.state.items[0].title || '').trim() &&
        Number(window.state.items[0].rate || 0) === 0;

      origInsert(itemId);

      if (itm && window.state && Array.isArray(window.state.items) && window.state.items.length) {
        var targetIdx = wasBlankFirst ? 0 : (window.state.items.length - 1);
        window.state.items[targetIdx].sac = itm.sac || '998314';
        if (typeof window.persistState === 'function') window.persistState();
        if (typeof window.renderItemsEditor === 'function') window.renderItemsEditor();
        if (typeof window.renderInvoice === 'function') window.renderInvoice();
      }
    };

    // C. Payment Profile Modal: add Optional Beneficiary Address field
    var origOpenPay = V2C.openPaymentProfileModal.bind(V2C);
    V2C.openPaymentProfileModal = function (profileId) {
      origOpenPay(profileId);
      var data = loadPresets();
      var p = profileId ? data.payments.find(function (x) { return x.id === profileId; }) : null;
      var addrVal = (p && p.beneficiaryAddress) ? p.beneficiaryAddress : '';
      var body = document.getElementById('p2-modal-body');
      if (body && !document.getElementById('c_pay_ben_addr')) {
        var btn = body.querySelector('button.btn-primary');
        var addrField = document.createElement('div');
        addrField.className = 'field';
        addrField.innerHTML =
          '<label>Beneficiary / Recipient Address (Optional — helpful for Wise &amp; ACH)</label>' +
          '<textarea id="c_pay_ben_addr" style="min-height:58px;" placeholder="Street, City, State, Postal Code, India">' +
          safeEsc(addrVal) + '</textarea>';
        if (btn) body.insertBefore(addrField, btn);
        else body.appendChild(addrField);
      }
    };

    var origSubmitPay = V2C.submitPaymentProfile.bind(V2C);
    V2C.submitPaymentProfile = function (profileId) {
      var addrEl = document.getElementById('c_pay_ben_addr');
      var benAddr = addrEl ? addrEl.value.trim() : '';
      var beforeIds = loadPresets().payments.map(function (x) { return x.id; });

      origSubmitPay(profileId);

      var data = loadPresets();
      var target = profileId
        ? data.payments.find(function (x) { return x.id === profileId; })
        : data.payments.find(function (x) { return beforeIds.indexOf(x.id) < 0; }) || data.payments[data.payments.length - 1];

      if (target) {
        target.beneficiaryAddress = benAddr;
        savePresets(data);
        if (window.state && (window.state.paymentProfileId === target.id || target.isDefault)) {
          window.state.paymentProfileSnapshot = Object.assign({}, target);
          if (typeof window.persistState === 'function') window.persistState();
          if (typeof window.renderInvoice === 'function') window.renderInvoice();
        }
        enhancePaymentProfileCards();
      }
    };
  }

  /* ==================== UI BUTTON INJECTIONS (COPY ACCOUNT DETAILS + SAC BADGES) ==================== */
  function enhanceSavedItemsCards() {
    var pane = document.getElementById('v2c-pane-items');
    if (!pane) return;
    var data = loadPresets();
    var cards = pane.querySelectorAll('.v2c-preset-card');
    cards.forEach(function (card, idx) {
      var it = data.items[idx];
      if (!it) return;
      var titleEl = card.querySelector('.v2c-preset-title');
      if (titleEl && !titleEl.querySelector('.v2d-sac-badge')) {
        var b = document.createElement('span');
        b.className = 'v2c-badge v2d-sac-badge';
        b.textContent = 'SAC ' + (it.sac || '998314');
        titleEl.appendChild(b);
      }
    });
  }

  function enhancePaymentProfileCards() {
    var box = document.getElementById('v2c-pay-profiles-box');
    if (!box) return;
    var data = loadPresets();
    var cards = box.querySelectorAll('.v2c-preset-card');
    cards.forEach(function (card, idx) {
      var p = data.payments[idx];
      if (!p) return;

      // Show Beneficiary Address line on card if saved
      if (p.beneficiaryAddress && !card.querySelector('.v2d-card-addr')) {
        var sub = card.querySelector('.v2c-preset-sub');
        if (sub) {
          var ad = document.createElement('div');
          ad.className = 'v2d-card-addr';
          ad.style.fontSize = '11px';
          ad.style.color = '#71717a';
          ad.style.marginTop = '3px';
          ad.textContent = 'Address: ' + p.beneficiaryAddress;
          sub.parentNode.appendChild(ad);
        }
      }

      // Add "Copy Details" button on each Payment Profile card
      var actions = card.querySelector('.v2c-preset-actions');
      if (actions && !actions.querySelector('.v2d-copy-prof-btn')) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'p2-btn-sm p2-btn-ok v2d-copy-prof-btn';
        btn.textContent = 'Copy Details';
        btn.onclick = function () { copyAccountDetails(p.id); };
        actions.insertBefore(btn, actions.firstChild);
      }
    });
  }

  function enhanceComposerCopyButton() {
    var box = document.getElementById('v2c-composer-presets');
    if (!box) return;
    var sel = box.querySelector('select');
    if (!sel || box.querySelector('.v2d-composer-copy-btn')) return;

    var fieldWrap = sel.closest('.field');
    if (!fieldWrap) return;
    fieldWrap.className = 'v2d-copy-row';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'v2d-copy-btn v2d-composer-copy-btn';
    btn.textContent = 'Copy Details';
    btn.onclick = function () { copyAccountDetails(sel.value); };
    fieldWrap.appendChild(btn);
  }

  function enhancePreviewCopyButton() {
    var preview = document.getElementById('screen-preview');
    if (!preview || document.getElementById('v2d-preview-copy-btn')) return;
    var bar = preview.querySelector('.action-bar');
    if (!bar) return;

    var btn = document.createElement('button');
    btn.id = 'v2d-preview-copy-btn';
    btn.type = 'button';
    btn.className = 'btn-outline';
    btn.textContent = 'Copy Account Details';
    btn.onclick = function () { copyAccountDetails(); };
    bar.appendChild(btn);
  }

  /* ==================== 3. SINGLE-LANGUAGE DEFAULT ==================== */
  function setupSingleLanguageDefault() {
    // Remember when user selects a single language (EN or ES)
    if (typeof window.setLang === 'function' && !window.setLang.__v140Wrapped) {
      var prevSetLang = window.setLang;
      var wrappedSetLang = function (l) {
        if (l === 'en' || l === 'es') {
          try { localStorage.setItem(LANG_PREF_KEY, l); } catch (e) {}
        }
        prevSetLang(l);
      };
      wrappedSetLang.__v140Wrapped = true;
      window.setLang = wrappedSetLang;
    }

    // Default brand-new invoices to single language (EN or last-used single language)
    if (window.RichmanV2B && typeof window.RichmanV2B.createNewInvoice === 'function' && !window.RichmanV2B.createNewInvoice.__v140Wrapped) {
      var prevNew = window.RichmanV2B.createNewInvoice.bind(window.RichmanV2B);
      var wrappedNew = function () {
        prevNew();
        var pref = 'en';
        try {
          var saved = localStorage.getItem(LANG_PREF_KEY);
          if (saved === 'en' || saved === 'es') pref = saved;
        } catch (e) {}
        if (window.state && window.state.lang === 'dual') {
          if (typeof window.setLang === 'function') window.setLang(pref);
          else window.state.lang = pref;
        }
      };
      wrappedNew.__v140Wrapped = true;
      window.RichmanV2B.createNewInvoice = wrappedNew;
    }
  }

  /* ==================== WRAPPERS & OBSERVERS ==================== */
  function installWrappers() {
    if (typeof window.renderInvoice === 'function' && !window.renderInvoice.__v140Wrapped) {
      var prevRender = window.renderInvoice;
      var wrappedRender = function () {
        prevRender();
        enhanceInvoiceSheet();
      };
      wrappedRender.__v140Wrapped = true;
      window.renderInvoice = wrappedRender;
    }

    if (typeof window.renderItemsEditor === 'function' && !window.renderItemsEditor.__v140Wrapped) {
      var prevItemsEd = window.renderItemsEditor;
      var wrappedItemsEd = function () {
        prevItemsEd();
        injectComposerItemSacFields();
      };
      wrappedItemsEd.__v140Wrapped = true;
      window.renderItemsEditor = wrappedItemsEd;
    }

    if (window.RichmanV2B && typeof window.RichmanV2B.openSetupHub === 'function' && !window.RichmanV2B.openSetupHub.__v140Wrapped) {
      var prevHub = window.RichmanV2B.openSetupHub.bind(window.RichmanV2B);
      var wrappedHub = function (pane) {
        prevHub(pane);
        if (pane === 'items') setTimeout(enhanceSavedItemsCards, 20);
        if (pane === 'payment') setTimeout(enhancePaymentProfileCards, 20);
      };
      wrappedHub.__v140Wrapped = true;
      window.RichmanV2B.openSetupHub = wrappedHub;
    }

    // Keep Composer Copy button alive whenever Phase C re-renders controls
    var compBox = document.getElementById('v2c-composer-presets');
    if (compBox && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        enhanceComposerCopyButton();
      }).observe(compBox, { childList: true });
    }
    var payBox = document.getElementById('v2c-pay-profiles-box');
    if (payBox && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        enhancePaymentProfileCards();
      }).observe(payBox, { childList: true });
    }
    var itemsPane = document.getElementById('v2c-pane-items');
    if (itemsPane && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        enhanceSavedItemsCards();
      }).observe(itemsPane, { childList: true });
    }
  }

  /* ==================== PUBLIC API ==================== */
  window.RichmanV140 = {
    copyAccountDetails: copyAccountDetails,
    updateItemSac: function (idx, val) {
      if (!window.state || !window.state.items || !window.state.items[idx]) return;
      window.state.items[idx].sac = String(val || '').trim();
      if (typeof window.persistState === 'function') window.persistState();
      if (typeof window.renderInvoice === 'function') window.renderInvoice();
    },
    openStudioUrl: function (ev) {
      if (ev) ev.preventDefault();
      if (window.RichmanNative && typeof window.RichmanNative.openExternalUrl === 'function') {
        window.RichmanNative.openExternalUrl(STUDIO_URL);
      } else {
        window.open(STUDIO_URL, '_blank');
      }
    }
  };

  /* ==================== BOOT ==================== */
  function boot(tries) {
    if (window.__RA_V2_PHASEC__ && document.getElementById('v2c-composer-presets')) {
      patchSavedItemsAndPaymentModals();
      setupSingleLanguageDefault();
      installWrappers();
      injectComposerItemSacFields();
      enhanceComposerCopyButton();
      enhancePreviewCopyButton();
      enhancePaymentProfileCards();
      enhanceSavedItemsCards();
      enhanceInvoiceSheet();
    } else if (tries < 90) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);
})();
