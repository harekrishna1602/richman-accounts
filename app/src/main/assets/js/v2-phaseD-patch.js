/**
 * Richman Accounts — V1.6.0 Phase 1 Patch (Replaces v2-phaseD-patch.js in place)
 *
 * Includes ALL v1.4.0 & v1.5.0 features PLUS Phase 1 (v1.6.0) Audit Fixes:
 * 1. Centralized callbackId-keyed Native Callback Registry (prevents concurrent callback collisions)
 * 2. Fixed New Saved Item SAC bug (matches newly created item by ID diff instead of items[0])
 * 3. Reliable ID-based DOM binding on Saved Items & Payment Profile cards (not fragile array index)
 * 4. Timestamped cloud preset sync & restore (syncs edits across phones even when counts match)
 * 5. Permanent clickable "Issued via Richman Accounts by Studio Mogli ↗", separated Bank/Beneficiary
 *    Addresses above No-Fedwire banner, spaced WhatsApp Copy Details, and DIY Tax Playbook
 * 6. Auto-loads Phase 2 ITR module (v2-phaseE-itr.js) and Phase 1 Guardrails (v2-phaseF-guardrails.js)
 */
(function () {
  if (window.__RA_V160_D__) return;
  window.__RA_V160_D__ = true;
  window.__RA_V150__ = true;
  window.__RA_V140__ = true;

  /* ==================== SAFE NATIVE CALLBACK REGISTRY ==================== */
  var _nativeCallbacks = Object.create(null);
  window.__raRegisterNativeCallback = function (cbId, fn) {
    if (!cbId || typeof fn !== 'function') return;
    _nativeCallbacks[String(cbId)] = fn;
  };
  window.__raDispatchNativeCallback = function (cbId, payloadStr) {
    var key = String(cbId || '');
    if (key && typeof _nativeCallbacks[key] === 'function') {
      var fn = _nativeCallbacks[key];
      delete _nativeCallbacks[key];
      try { fn(payloadStr); } catch (e) { console.error('Native cb error:', e); }
      return;
    }
    if (typeof window.__raNativeCallback === 'function') {
      window.__raNativeCallback(cbId, payloadStr);
    }
  };
  // Wrap existing __raNativeCallback if set later so older native callers also hit registry
  var _origNativeCb = window.__raNativeCallback;
  if (typeof _origNativeCb === 'function' && !_origNativeCb.__v160Proxy) {
    var proxied = function (cbId, payloadStr) {
      var key = String(cbId || '');
      if (key && typeof _nativeCallbacks[key] === 'function') {
        var fn = _nativeCallbacks[key];
        delete _nativeCallbacks[key];
        fn(payloadStr);
        return;
      }
      return _origNativeCb(cbId, payloadStr);
    };
    proxied.__v160Proxy = true;
    window.__raNativeCallback = proxied;
  }

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseD.css';
  document.head.appendChild(css);

  var STORE_KEY = 'ra_v2c_presets_v1';
  var LANG_PREF_KEY = 'ra_v140_single_lang';
  var CHECKLIST_KEY = 'ra_v150_filing_checklist_v1';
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
        payments: Array.isArray(parsed.payments) ? parsed.payments : [],
        updatedAt: Number(parsed.updatedAt || 0) || 0
      };
    } catch (e) {
      return { items: [], terms: [], payments: [], updatedAt: 0 };
    }
  }

  function savePresets(data, skipCloudSync) {
    try {
      var stamped = {
        items: Array.isArray(data.items) ? data.items : [],
        terms: Array.isArray(data.terms) ? data.terms : [],
        payments: Array.isArray(data.payments) ? data.payments : [],
        updatedAt: skipCloudSync && data.updatedAt ? Number(data.updatedAt) : Date.now()
      };
      var jsonStr = JSON.stringify(stamped);
      localStorage.setItem(STORE_KEY, jsonStr);
      if (window.state) {
        window.state.v2cPresetsJson = jsonStr;
        if (typeof window.persistState === 'function') window.persistState();
      }
      if (!skipCloudSync) {
        queuePresetsCloudSync(jsonStr);
      }
    } catch (e) {}
  }

  /* Smart one-time migration: if JPMorgan's NY address was saved in beneficiaryAddress, move to bankAddress */
  function migrateBankAddressOnce() {
    var data = loadPresets();
    var changed = false;
    data.payments.forEach(function (p) {
      if (p && p.beneficiaryAddress && !p.bankAddress && /383\s+madison\s+ave/i.test(p.beneficiaryAddress)) {
        p.bankAddress = p.beneficiaryAddress.trim();
        p.beneficiaryAddress = '';
        changed = true;
      }
    });
    if (changed) {
      savePresets(data, true);
      if (window.state && window.state.paymentProfileSnapshot) {
        var snap = window.state.paymentProfileSnapshot;
        if (snap.beneficiaryAddress && !snap.bankAddress && /383\s+madison\s+ave/i.test(snap.beneficiaryAddress)) {
          snap.bankAddress = snap.beneficiaryAddress.trim();
          snap.beneficiaryAddress = '';
          if (typeof window.persistState === 'function') window.persistState();
        }
      }
    }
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

  function isSpanishProfile(profile) {
    if (profile) {
      var probe = ((profile.name || '') + ' ' + (profile.wiseNote || '') + ' ' + (profile.customDetails || '')).toLowerCase();
      if (/(español|espanol|pagas|comisión|comision|envía|envia|datos ach|ee\.\s*uu\.|transferir directamente|cuenta corriente)/i.test(probe)) {
        return true;
      }
      if (/(english|primary|usd|paying from outside)/i.test(probe)) {
        return false;
      }
    }
    var lang = (window.state && window.state.lang) || 'en';
    return lang === 'es';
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

  /* ==================== CLEAN SPACED WHATSAPP COPY ACCOUNT DETAILS ==================== */
  function pickProfileNote(profile, fieldBase, isEs) {
    if (!profile) return '';
    var enVal = String(profile[fieldBase + 'En'] || '').trim();
    var esVal = String(profile[fieldBase + 'Es'] || '').trim();
    var legacy = String(profile[fieldBase] || '').trim();
    if (isEs) return esVal || legacy || enVal;
    return enVal || legacy || esVal;
  }

  function formatAccountDetailsForWhatsApp(profile, forceLang) {
    if (!profile) return '';
    var isEs = (forceLang === 'es') ? true : ((forceLang === 'en') ? false : isSpanishProfile(profile));
    var blocks = [];
    var rows = [];

    if (profile.type === 'indian') {
      blocks.push(isEs ? '*Datos Bancarios (Banco / UPI)*' : '*Bank / UPI Account Details*');
      if (profile.holder) rows.push((isEs ? '*Titular:* ' : '*Account Holder:* ') + profile.holder);
      if (profile.bank) rows.push((isEs ? '*Banco:* ' : '*Bank:* ') + profile.bank);
      if (profile.account) rows.push((isEs ? '*N.° de Cuenta:* ' : '*Account No.:* ') + profile.account);
      if (profile.ifsc) rows.push('*IFSC Code:* ' + profile.ifsc);
      if (profile.upi) rows.push('*UPI ID:* ' + profile.upi);
      if (profile.bankAddress) {
        rows.push((isEs ? '*Dirección del Banco:* ' : '*Bank Address:* ') + profile.bankAddress);
      }
      if (profile.beneficiaryAddress) {
        rows.push((isEs ? '*Dirección del Beneficiario:* ' : '*Beneficiary Address:* ') + profile.beneficiaryAddress);
      }
      if (rows.length) blocks.push(rows.join('\n'));
    } else if (profile.type === 'custom') {
      blocks.push('*' + (profile.name || (isEs ? 'Datos de Pago' : 'Payment Details')) + '*');
      if (profile.holder) rows.push((isEs ? '*Destinatario:* ' : '*Recipient:* ') + profile.holder);
      if (profile.upi) rows.push((isEs ? '*Enlace de Pago:* ' : '*Payment Link:* ') + profile.upi);
      if (profile.bankAddress) {
        rows.push((isEs ? '*Dirección del Banco:* ' : '*Bank Address:* ') + profile.bankAddress);
      }
      if (profile.beneficiaryAddress) {
        rows.push((isEs ? '*Dirección del Beneficiario:* ' : '*Beneficiary Address:* ') + profile.beneficiaryAddress);
      }
      if (rows.length) blocks.push(rows.join('\n'));
      var cdTxt = pickProfileNote(profile, 'customDetails', isEs);
      if (cdTxt) blocks.push(cdTxt);
    } else {
      blocks.push(isEs ? '*Datos Bancarios (US ACH)*' : '*Bank Account Details (US ACH)*');
      if (profile.holder) rows.push((isEs ? '*Titular:* ' : '*Account Holder:* ') + profile.holder);
      if (profile.bank) rows.push((isEs ? '*Banco:* ' : '*Bank Name:* ') + profile.bank);
      if (profile.acctType) rows.push((isEs ? '*Tipo de Cuenta:* ' : '*Account Type:* ') + profile.acctType);
      if (profile.routing) rows.push((isEs ? '*Routing (ACH):* ' : '*ACH Routing No.:* ') + profile.routing);
      if (profile.account) rows.push((isEs ? '*N.° de Cuenta:* ' : '*Account No.:* ') + profile.account);
      if (profile.bankAddress) {
        rows.push((isEs ? '*Dirección del Banco:* ' : '*Bank Address:* ') + profile.bankAddress);
      }
      if (profile.beneficiaryAddress) {
        rows.push((isEs ? '*Dirección del Beneficiario:* ' : '*Beneficiary Address:* ') + profile.beneficiaryAddress);
      }
      if (rows.length) blocks.push(rows.join('\n'));

      if (profile.noFedwire !== false) {
        blocks.push(
          isEs
            ? '*Nota:* Enviar únicamente por US ACH (no Fedwire) para evitar comisiones bancarias adicionales o rechazos.'
            : '*Note:* Send via US ACH only (No Fedwire) to avoid extra bank wire fees or rejections.'
        );
      }
      var wnTxt = pickProfileNote(profile, 'wiseNote', isEs);
      if (wnTxt) {
        blocks.push(wnTxt);
      }
    }

    return blocks.join('\n\n');
  }

  function copyAccountDetails(profileId, forceLang) {
    var p = getActivePaymentProfile(profileId);
    if (!p) {
      toast('No payment profile configured yet');
      return;
    }
    var txt = formatAccountDetailsForWhatsApp(p, forceLang);
    if (!txt) {
      toast('Add your account details in Setup -> Payment Methods first');
      return;
    }
    var langLabel = forceLang === 'es' ? ' (ES)' : (forceLang === 'en' ? ' (EN)' : '');
    if (copyText(txt)) {
      toast('Account details' + langLabel + ' copied for WhatsApp');
    } else {
      toast('Could not copy to clipboard');
    }
  }

  /* ==================== PERMANENT FOOTER & ADDRESS PLACEMENT ==================== */
  function enforcePermanentFooterState() {
    if (!window.state) return;
    if (window.state.showFooter === false) window.state.showFooter = true;
    if (window.state.showBrandFooter === false) window.state.showBrandFooter = true;
    if (window.state.hideFooter === true) window.state.hideFooter = false;
  }

  function hideFooterToggleInSetup() {
    var setupRoot = document.getElementById('screen-setup') || document.getElementById('v2b-setup-hub') || document.body;
    if (!setupRoot) return;
    var inputs = setupRoot.querySelectorAll('input[type="checkbox"]');
    inputs.forEach(function (inp) {
      var idStr = (inp.id || '').toLowerCase();
      var wrap = inp.closest('.toggle-row, .switch-row, .check-row, .field, label');
      var txt = (wrap ? wrap.textContent : '').toLowerCase();
      if (
        idStr.indexOf('footer') >= 0 ||
        txt.indexOf('studio mogli') >= 0 ||
        txt.indexOf('richman accounts footer') >= 0 ||
        (txt.indexOf('footer') >= 0 && (txt.indexOf('brand') >= 0 || txt.indexOf('credit') >= 0 || txt.indexOf('issued via') >= 0 || txt.indexOf('show') >= 0))
      ) {
        inp.checked = true;
        if (wrap) wrap.classList.add('v2d-hidden-legacy');
      }
    });
  }

  function hideLegacyPaymentFormInSetup() {
    var profBox = document.getElementById('v2c-pay-profiles-box');
    if (!profBox) return;
    var pane = profBox.closest('.v2b-pane, .setup-pane, section') || profBox.parentNode;
    if (!pane) return;

    var cards = pane.querySelectorAll('.card, .setup-card, .section-card, .box');
    cards.forEach(function (card) {
      if (card === profBox || card.contains(profBox) || profBox.contains(card)) return;
      var hasLegacyPayInput = card.querySelector(
        'input[id*="routing"], input[id*="ach"], input[id*="bank"], input[id*="iban"], input[id*="wise"], input[placeholder*="JPMORGAN"], input[placeholder*="Routing"]'
      );
      if (hasLegacyPayInput) {
        card.classList.add('v2d-hidden-legacy');
      }
    });
  }

  function labelForLang(en, es, forcedLang) {
    var lang = forcedLang || (window.state && window.state.lang) || 'en';
    if (lang === 'es') return es;
    if (lang === 'dual') return en === es ? en : (en + ' / ' + es);
    return en;
  }

  function enhanceSingleInvoiceContainer(container, forcedLang) {
    if (!container) return;
    var s = window.state || {};

    var foot = container.querySelector('.inv-brand-footer');
    if (!foot) {
      foot = document.createElement('div');
      foot.className = 'inv-brand-footer';
      foot.style.textAlign = 'center';
      foot.style.fontSize = '10px';
      foot.style.marginTop = '18px';
      foot.style.paddingTop = '10px';
      foot.style.borderTop = '1px solid #f4f4f5';
      container.appendChild(foot);
    }
    foot.style.display = 'block';
    foot.classList.remove('hidden', 'v2d-hidden-legacy');
    foot.innerHTML =
      '<span class="v2d-footer-prefix">Issued via Richman Accounts by </span>' +
      '<a class="v2d-footer-link" href="' + STUDIO_URL + '" target="_blank" ' +
      'onclick="RichmanV140.openStudioUrl(event)">Studio Mogli &#8599;</a>';

    var rows = container.querySelectorAll('table.inv-table tbody tr');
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

    var payBox = container.querySelector('.inv-pay-box');
    var prof = s.paymentProfileSnapshot || getActivePaymentProfile();
    if (payBox && prof) {
      var oldRows = payBox.querySelectorAll('.v2d-bank-addr-line, .v2d-ben-addr-line');
      oldRows.forEach(function (n) { n.remove(); });

      var addrNodes = [];
      if (prof.bankAddress && String(prof.bankAddress).trim()) {
        var bankRow = document.createElement('div');
        bankRow.className = 'inv-pay-line v2d-bank-addr-line';
        bankRow.innerHTML =
          '<span class="inv-pay-k">' + safeEsc(labelForLang('Bank Address', 'Dirección del Banco', forcedLang)) + '</span>' +
          '<span class="inv-pay-v" style="text-align:right;max-width:64%;">' + safeEsc(prof.bankAddress.trim()) + '</span>';
        addrNodes.push(bankRow);
      }
      if (prof.beneficiaryAddress && String(prof.beneficiaryAddress).trim()) {
        var benRow = document.createElement('div');
        benRow.className = 'inv-pay-line v2d-ben-addr-line';
        benRow.innerHTML =
          '<span class="inv-pay-k">' + safeEsc(labelForLang('Beneficiary Address', 'Dirección del Beneficiario', forcedLang)) + '</span>' +
          '<span class="inv-pay-v" style="text-align:right;max-width:64%;">' + safeEsc(prof.beneficiaryAddress.trim()) + '</span>';
        addrNodes.push(benRow);
      }

      if (addrNodes.length) {
        var existingPayLines = payBox.querySelectorAll('.inv-pay-line');
        if (existingPayLines.length > 0) {
          var anchor = existingPayLines[existingPayLines.length - 1];
          addrNodes.forEach(function (node) {
            anchor.parentNode.insertBefore(node, anchor.nextSibling);
            anchor = node;
          });
        } else {
          var bannerNode = null;
          Array.prototype.slice.call(payBox.children).forEach(function (child) {
            if (!bannerNode && /fedwire|wise|us ach only|solo us ach/i.test(child.textContent || '')) {
              bannerNode = child;
            }
          });
          addrNodes.forEach(function (node) {
            if (bannerNode && bannerNode.parentNode === payBox) {
              payBox.insertBefore(node, bannerNode);
            } else {
              payBox.appendChild(node);
            }
          });
        }
      }
    }
  }

  function enhanceInvoiceSheet() {
    var sheet = document.getElementById('invoice-sheet');
    if (!sheet) return;
    enforcePermanentFooterState();
    var splitPages = sheet.querySelectorAll('.ra-pdf-page');
    if (splitPages && splitPages.length > 0) {
      splitPages.forEach(function (pg) {
        var pgLang = pg.getAttribute('data-lang') || '';
        enhanceSingleInvoiceContainer(pg, pgLang);
      });
    } else {
      enhanceSingleInvoiceContainer(sheet, '');
    }
  }

  /* ==================== ITEM-LEVEL SAC (WITH NEW-ITEM ID DIFF FIX) ==================== */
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

  var _inSacSync = false;
  function injectComposerItemSacFields() {
    ensureSacDatalist();
    var container = document.getElementById('items-editor');
    if (!container || !window.state || !Array.isArray(window.state.items)) return;

    var defaultSac = String(window.state.sac || '998314').trim() || '998314';
    var didDefault = false;
    var boxes = container.querySelectorAll('.item-box');
    boxes.forEach(function (box, idx) {
      var item = window.state.items[idx];
      if (!item) return;
      if (item.sac === undefined) {
        item.sac = defaultSac;
        didDefault = true;
      }

      if (box.querySelector('.v2d-sac-row')) return;
      var row = document.createElement('div');
      row.className = 'v2d-sac-row';
      row.innerHTML =
        '<label>SAC Code</label>' +
        '<input list="v2d-sac-list" placeholder="998314" value="' + safeEsc(item.sac || '') + '" ' +
        'oninput="RichmanV140.updateItemSac(' + idx + ', this.value)" />';
      box.appendChild(row);
    });

    if (didDefault && !_inSacSync) {
      _inSacSync = true;
      try {
        if (typeof window.persistState === 'function') window.persistState();
        if (typeof window.renderInvoice === 'function') window.renderInvoice();
      } finally {
        _inSacSync = false;
      }
    }
  }

  function extractCardEntityId(card, fnPatterns) {
    if (!card) return '';
    var direct = card.getAttribute('data-id') || card.getAttribute('data-item-id') || card.getAttribute('data-profile-id') || card.getAttribute('data-v160-id');
    if (direct) return direct;
    var btns = card.querySelectorAll('[onclick]');
    for (var i = 0; i < btns.length; i++) {
      var oc = btns[i].getAttribute('onclick') || '';
      for (var j = 0; j < fnPatterns.length; j++) {
        var m = oc.match(fnPatterns[j]);
        if (m && m[1]) return m[1];
      }
    }
    return '';
  }

  function patchSavedItemsAndPaymentModals() {
    var V2C = window.RichmanV2C;
    if (!V2C || V2C.__v160Patched) return;
    V2C.__v160Patched = true;

    // A. Saved Items Modal: SAC Code input (FIXED: uses beforeIds diff instead of items[0])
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
          '<label>SAC Code (998314 Dev · 998391 Design · 998313 Consulting)</label>' +
          '<input id="c_it_sac" list="v2d-sac-list" value="' + safeEsc(sacVal) + '" placeholder="998314" />';
        if (btn) body.insertBefore(sacField, btn);
        else body.appendChild(sacField);
      }
    };

    var origSubmitItem = V2C.submitItem.bind(V2C);
    V2C.submitItem = function (itemId) {
      var sacInput = document.getElementById('c_it_sac');
      var sacVal = sacInput ? sacInput.value.trim() : '998314';
      var beforeIds = loadPresets().items.map(function (x) { return x.id; });

      origSubmitItem(itemId);

      var data = loadPresets();
      var target = itemId
        ? data.items.find(function (x) { return x.id === itemId; })
        : data.items.find(function (x) { return beforeIds.indexOf(x.id) < 0; }) || data.items[data.items.length - 1];
      if (target) {
        target.sac = sacVal;
        savePresets(data);
        enhanceSavedItemsCards();
      }
    };

    // B. Insert Saved Item into Composer -> carry SAC onto line item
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

    // C. Payment Profile Modal: SEPARATE Bank Address & Beneficiary Address fields
    var origOpenPay = V2C.openPaymentProfileModal.bind(V2C);
    V2C.openPaymentProfileModal = function (profileId) {
      origOpenPay(profileId);
      var data = loadPresets();
      var p = profileId ? data.payments.find(function (x) { return x.id === profileId; }) : null;
      var bankAddrVal = (p && p.bankAddress) ? p.bankAddress : '';
      var benAddrVal = (p && p.beneficiaryAddress) ? p.beneficiaryAddress : '';
      var body = document.getElementById('p2-modal-body');
      if (body && !document.getElementById('c_pay_bank_addr')) {
        var btn = body.querySelector('button.btn-primary');

        var bankField = document.createElement('div');
        bankField.className = 'field';
        bankField.innerHTML =
          '<label>Bank Address (Optional — e.g. 383 Madison Ave, New York, NY 10179, USA)</label>' +
          '<textarea id="c_pay_bank_addr" style="min-height:52px;" placeholder="Bank branch / US routing address">' +
          safeEsc(bankAddrVal) + '</textarea>';

        var benField = document.createElement('div');
        benField.className = 'field';
        benField.innerHTML =
          '<label>Beneficiary / Recipient Address (Optional — your Indian address for Wise &amp; ACH)</label>' +
          '<textarea id="c_pay_ben_addr" style="min-height:52px;" placeholder="Street, City, State, Postal Code, India">' +
          safeEsc(benAddrVal) + '</textarea>';

        if (btn) {
          body.insertBefore(bankField, btn);
          body.insertBefore(benField, btn);
        } else {
          body.appendChild(bankField);
          body.appendChild(benField);
        }
      }
    };

    var origSubmitPay = V2C.submitPaymentProfile.bind(V2C);
    V2C.submitPaymentProfile = function (profileId) {
      var bankEl = document.getElementById('c_pay_bank_addr');
      var benEl = document.getElementById('c_pay_ben_addr');
      var bankAddr = bankEl ? bankEl.value.trim() : '';
      var benAddr = benEl ? benEl.value.trim() : '';
      var beforeIds = loadPresets().payments.map(function (x) { return x.id; });

      origSubmitPay(profileId);

      var data = loadPresets();
      var target = profileId
        ? data.payments.find(function (x) { return x.id === profileId; })
        : data.payments.find(function (x) { return beforeIds.indexOf(x.id) < 0; }) || data.payments[data.payments.length - 1];

      if (target) {
        target.bankAddress = bankAddr;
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

    // D. Auto-sync Terms & Deletes too
    ['submitTerm', 'deleteItem', 'deleteTerm', 'deletePaymentProfile', 'setDefaultPaymentProfile'].forEach(function (fnName) {
      if (typeof V2C[fnName] === 'function') {
        var origFn = V2C[fnName].bind(V2C);
        V2C[fnName] = function () {
          var res = origFn.apply(null, arguments);
          setTimeout(function () {
            savePresets(loadPresets());
          }, 50);
          return res;
        };
      }
    });
  }

  /* ==================== OFFLINE REGISTER SAVE + TIMESTAMPED CLOUD PRESET SYNC ==================== */
  var _syncTimer = null;
  function getCloudUrl() {
    if (window.state && window.state.scriptUrl) return String(window.state.scriptUrl).trim();
    try {
      var cfg = JSON.parse(localStorage.getItem('ra_cloud_cfg_v1') || '{}');
      if (cfg && cfg.scriptUrl) return String(cfg.scriptUrl).trim();
    } catch (e) {}
    var inp = document.getElementById('cfg_script_url') || document.getElementById('p2_script_url');
    return inp ? String(inp.value || '').trim() : '';
  }

  function queuePresetsCloudSync(jsonStr) {
    var url = getCloudUrl();
    if (!url || !navigator.onLine) return;
    if (_syncTimer) clearTimeout(_syncTimer);
    _syncTimer = setTimeout(function () {
      try {
        if (typeof window.pushSettingsToSheet === 'function') {
          window.pushSettingsToSheet(true);
        } else if (window.RichmanV2B && typeof window.RichmanV2B.pushSettings === 'function') {
          window.RichmanV2B.pushSettings(true);
        }
      } catch (e) {}
    }, 900);
  }

  function restorePresetsFromStateIfNeeded() {
    try {
      var cloudStr = window.state && window.state.v2cPresetsJson;
      if (!cloudStr || typeof cloudStr !== 'string') return;
      var parsed = JSON.parse(cloudStr);
      if (!parsed || typeof parsed !== 'object') return;
      var local = loadPresets();
      var localCount = local.items.length + local.terms.length + local.payments.length;
      var cloudCount = (parsed.items ? parsed.items.length : 0) +
        (parsed.terms ? parsed.terms.length : 0) +
        (parsed.payments ? parsed.payments.length : 0);
      var cloudTs = Number(parsed.updatedAt || 0) || 0;
      var localTs = Number(local.updatedAt || 0) || 0;

      // Restore if local is empty, OR cloud has a newer updatedAt timestamp, OR cloud has more entries when untimestamped
      var shouldRestore = (cloudCount > 0) && (
        localCount === 0 ||
        (cloudTs > 0 && cloudTs > localTs) ||
        (cloudTs === 0 && localTs === 0 && cloudCount > localCount)
      );

      if (shouldRestore) {
        savePresets({
          items: Array.isArray(parsed.items) ? parsed.items : local.items,
          terms: Array.isArray(parsed.terms) ? parsed.terms : local.terms,
          payments: Array.isArray(parsed.payments) ? parsed.payments : local.payments,
          updatedAt: cloudTs || Date.now()
        }, true);
        migrateBankAddressOnce();
        enhancePaymentProfileCards();
        enhanceSavedItemsCards();
        enhanceInvoiceSheet();
      }
    } catch (e) {}
  }

  function patchOfflineDownloadAndCloudPull() {
    if (typeof window.exportVectorPdf === 'function' && !window.exportVectorPdf.__v160Wrapped) {
      var origExport = window.exportVectorPdf;
      var wrappedExport = function () {
        // Respect v1.6.0 Chronological Date Guardrail before exporting PDF
        if (window.RichmanV160 && typeof window.RichmanV160.validateBeforeSave === 'function') {
          if (!window.RichmanV160.validateBeforeSave()) return;
        }
        var hasUrl = !!getCloudUrl();
        var offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
        if ((!hasUrl || offline) && typeof window.saveCurrentInvoice === 'function') {
          try {
            window.saveCurrentInvoice(true);
          } catch (e) {}
        }
        return origExport.apply(this, arguments);
      };
      wrappedExport.__v160Wrapped = true;
      window.exportVectorPdf = wrappedExport;
    }

    ['pullAllFromSheet', 'pullFromCloud', 'syncAllFromSheet'].forEach(function (fnName) {
      if (typeof window[fnName] === 'function' && !window[fnName].__v160Wrapped) {
        var origPull = window[fnName];
        var wrappedPull = function () {
          var ret = origPull.apply(this, arguments);
          var onDone = function () {
            restorePresetsFromStateIfNeeded();
            if (window.RichmanV151 && typeof window.RichmanV151.syncFromCloudState === 'function') {
              window.RichmanV151.syncFromCloudState();
            }
          };
          if (ret && typeof ret.then === 'function') {
            ret.then(function () { setTimeout(onDone, 250); });
          } else {
            setTimeout(onDone, 1200);
          }
          return ret;
        };
        wrappedPull.__v160Wrapped = true;
        window[fnName] = wrappedPull;
      }
    });
  }

  /* ==================== ID-BASED CARD ENHANCEMENTS ==================== */
  function enhanceSavedItemsCards() {
    var pane = document.getElementById('v2c-pane-items');
    if (!pane) return;
    var data = loadPresets();
    var cards = pane.querySelectorAll('.v2c-preset-card');
    cards.forEach(function (card, idx) {
      var cid = extractCardEntityId(card, [
        /openItemModal\(\s*['"]([^'"]+)['"]\s*\)/,
        /deleteItem\(\s*['"]([^'"]+)['"]\s*\)/,
        /insertSavedItem\(\s*['"]([^'"]+)['"]\s*\)/
      ]);
      var it = cid ? data.items.find(function (x) { return x.id === cid; }) : null;
      if (!it) {
        var tEl = card.querySelector('.v2c-preset-title');
        var rawTitle = tEl ? tEl.childNodes[0] && String(tEl.childNodes[0].textContent || '').trim() : '';
        if (rawTitle) it = data.items.find(function (x) { return String(x.title || x.name || '').trim() === rawTitle; });
      }
      if (!it) it = data.items[idx];
      if (!it) return;

      card.setAttribute('data-v160-id', it.id || '');
      var titleEl = card.querySelector('.v2c-preset-title');
      if (titleEl) {
        var oldBadge = titleEl.querySelector('.v2d-sac-badge');
        if (oldBadge) oldBadge.textContent = 'SAC ' + (it.sac || '998314');
        else {
          var b = document.createElement('span');
          b.className = 'v2c-badge v2d-sac-badge';
          b.textContent = 'SAC ' + (it.sac || '998314');
          titleEl.appendChild(b);
        }
      }
    });
  }

  function enhancePaymentProfileCards() {
    var box = document.getElementById('v2c-pay-profiles-box');
    if (!box) return;
    var data = loadPresets();
    var cards = box.querySelectorAll('.v2c-preset-card');
    cards.forEach(function (card, idx) {
      var pid = extractCardEntityId(card, [
        /openPaymentProfileModal\(\s*['"]([^'"]+)['"]\s*\)/,
        /deletePaymentProfile\(\s*['"]([^'"]+)['"]\s*\)/,
        /setActivePaymentProfile\(\s*['"]([^'"]+)['"]\s*\)/,
        /usePaymentProfile\(\s*['"]([^'"]+)['"]\s*\)/
      ]);
      var p = pid ? data.payments.find(function (x) { return x.id === pid; }) : null;
      if (!p) {
        var tEl = card.querySelector('.v2c-preset-title');
        var rawName = tEl ? tEl.childNodes[0] && String(tEl.childNodes[0].textContent || '').trim() : '';
        if (rawName) p = data.payments.find(function (x) { return String(x.name || '').trim() === rawName; });
      }
      if (!p) p = data.payments[idx];
      if (!p) return;

      card.setAttribute('data-v160-id', p.id || '');
      var sub = card.querySelector('.v2c-preset-sub');
      if (sub) {
        var oldAddrs = card.querySelectorAll('.v2d-card-addr');
        oldAddrs.forEach(function (el) { el.remove(); });
        if (p.bankAddress) {
          var ba = document.createElement('div');
          ba.className = 'v2d-card-addr';
          ba.style.fontSize = '11px';
          ba.style.color = '#71717a';
          ba.style.marginTop = '3px';
          ba.textContent = 'Bank Address: ' + p.bankAddress;
          sub.parentNode.appendChild(ba);
        }
        if (p.beneficiaryAddress) {
          var ad = document.createElement('div');
          ad.className = 'v2d-card-addr';
          ad.style.fontSize = '11px';
          ad.style.color = '#71717a';
          ad.style.marginTop = '2px';
          ad.textContent = 'Beneficiary Address: ' + p.beneficiaryAddress;
          sub.parentNode.appendChild(ad);
        }
      }

      var actions = card.querySelector('.v2c-preset-actions');
      if (actions) {
        var existingBtn = actions.querySelector('.v2d-copy-prof-btn');
        var targetProfileId = p.id;
        if (existingBtn) {
          existingBtn.onclick = function () { copyAccountDetails(targetProfileId); };
        } else {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'p2-btn-sm p2-btn-ok v2d-copy-prof-btn';
          btn.textContent = 'Copy Details';
          btn.onclick = function () { copyAccountDetails(targetProfileId); };
          actions.insertBefore(btn, actions.firstChild);
        }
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

  /* ==================== SINGLE-LANGUAGE DEFAULT ==================== */
  function setupSingleLanguageDefault() {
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
        if (window.RichmanV160 && typeof window.RichmanV160.ensureFreshSerial === 'function') {
          window.RichmanV160.ensureFreshSerial();
        }
      };
      wrappedNew.__v140Wrapped = true;
      window.RichmanV2B.createNewInvoice = wrappedNew;
    }
  }

  /* ==================== BUILT-IN STUDIO MOGLI DIY TAX & FILING PLAYBOOK ==================== */
  var CHECKLIST_ITEMS = [
    { id: 'bank_ded', label: 'Dedicated bank account used for Studio Mogli payouts (no personal/family transfers mixed)' },
    { id: 'seq_inv', label: 'All invoices numbered sequentially for the FY (e.g. SM/26-27/101, 102...) with SAC 998314' },
    { id: 'efira_match', label: 'Every foreign receipt matched 1-to-1 with Invoice PDF + e-FIRA PDF + Bank UTR entry in Drive' },
    { id: 'pan_limit', label: 'Checked total PAN-wide turnover across all sources against ₹20L GST threshold' },
    { id: 'mar15_adv', label: 'By March 15: Estimated Section 44ADA profit (50%+) & paid Advance Tax (Challan 280) if tax > ₹10,000' },
    { id: 'ais_check', label: 'April–July: Downloaded AIS, TIS & Form 26AS from incometax.gov.in and verified bank/FD interest' },
    { id: 'itr4_file', label: 'Filed ITR-4 (Sugam) under Section 44ADA using actual INR banking receipts (annexure-less — no e-FIRA upload)' },
    { id: 'everify', label: 'Completed Aadhaar OTP e-Verification within 30 days & archived ITR-V PDF in FY Drive folder (keep 6–8 yrs)' }
  ];

  function loadChecklistState() {
    try {
      return JSON.parse(localStorage.getItem(CHECKLIST_KEY) || '{}') || {};
    } catch (e) {
      return {};
    }
  }

  function toggleChecklistItem(id) {
    var st = loadChecklistState();
    st[id] = !st[id];
    try { localStorage.setItem(CHECKLIST_KEY, JSON.stringify(st)); } catch (e) {}
    renderPlaybookTab('checklist');
  }

  function renderPlaybookTab(tabName) {
    var body = document.getElementById('v15-guide-body');
    if (!body) return;
    var tabs = document.querySelectorAll('.v15-tab-btn');
    tabs.forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-tab') === tabName);
    });

    if (tabName === 'routine') {
      body.innerHTML =
        '<div class="v15-callout v15-callout-ok">' +
          '<strong>Quick Clearance:</strong> Below ₹20 Lakh/FY, Studio Mogli stays <strong>Non-GST</strong>. ' +
          'No E-Way Bills (digital services only), no Udyam annual return, and <strong>no e-FIRA PDF upload</strong> on the ITR portal.' +
        '</div>' +
        '<div class="v15-sec-h">What Applies vs. Doesn\'t Apply</div>' +
        '<table class="v15-table">' +
          '<thead><tr><th>Item</th><th>Status</th><th>Rule for Studio Mogli</th></tr></thead>' +
          '<tbody>' +
            '<tr><td><strong>E-Way Bill</strong></td><td>No</td><td>Goods transport only. Does not apply to websites/apps.</td></tr>' +
            '<tr><td><strong>GST (&lt; ₹20L)</strong></td><td>No</td><td>Service exporters generally exempt from GST registration up to ₹20L/FY across PAN.</td></tr>' +
            '<tr><td><strong>e-FIRA PDFs</strong></td><td>Save Always</td><td>Proof of foreign remittance &amp; RBI Purpose Code (P0802 / P0807) for scrutiny &amp; GST exports.</td></tr>' +
            '<tr><td><strong>Income Tax (ITR)</strong></td><td>Annual</td><td>Filed under proprietor PAN on actual INR receipts (April 1 – March 31).</td></tr>' +
          '</tbody>' +
        '</table>' +
        '<div class="v15-sec-h">Monthly Routine (10 Minutes)</div>' +
        '<ol class="v15-list">' +
          '<li><strong>One Dedicated Bank Account:</strong> Receive all Infinity / Wise / UPI business payouts in one account. Avoid mixing personal or family transfers.</li>' +
          '<li><strong>Sequential Invoices:</strong> Keep FY sequence clean (<code>SM/26-27/101</code>, <code>102</code>...) with <code>SAC 998314</code>. Void instead of deleting mid-sequence bills.</li>' +
          '<li><strong>3-Proof Match in Drive:</strong> Keep <em>Invoice PDF + e-FIRA PDF + Bank UTR Credit</em> matched per payment in the FY folder.</li>' +
          '<li><strong>Save Business Bills:</strong> Keep bills for domains, hosting, software, and hardware separately.</li>' +
        '</ol>';
    } else if (tabName === 'itr') {
      body.innerHTML =
        '<div class="v15-callout">' +
          '<strong>Important:</strong> Indian ITR e-Filing (<code>incometax.gov.in</code>) is <strong>annexure-less</strong>. ' +
          'You enter annual INR totals only — do not upload e-FIRA PDFs or individual transaction IDs unless requested in a notice.' +
        '</div>' +
        '<div class="v15-sec-h">Step 1 — Pre-Closing (Every Year by March 15)</div>' +
        '<ol class="v15-list">' +
          '<li><strong>Total FY INR Receipts (Apr 1 – Mar 31):</strong> Sum all Studio Mogli INR receipts plus any outside freelance/business income under the same PAN.</li>' +
          '<li><strong>Section 44ADA (Presumptive):</strong> Eligible IT/web professionals (up to ₹75L if ≥95% digital receipts) declare <strong>50% or more</strong> of gross INR receipts as taxable profit — no full books or tax audit needed.</li>' +
          '<li><strong>Check Rebate &amp; Advance Tax:</strong> Under Tax Year 2026–27 New Tax Regime rules, resident individuals with taxable income up to <strong>₹12 Lakh</strong> generally qualify for full rebate on normal slab income (verify current slabs on portal). If total tax payable exceeds <strong>₹10,000</strong>, pay by <strong>March 15</strong> via <em>e-Pay Tax → Challan 280</em>.</li>' +
        '</ol>' +
        '<div class="v15-sec-h">Step 2 — Annual ITR Filing (April – July 31)</div>' +
        '<ol class="v15-list">' +
          '<li>Log in to <code>incometax.gov.in</code> with proprietor PAN.</li>' +
          '<li>Download &amp; inspect <strong>AIS</strong>, <strong>TIS</strong>, and <strong>Form 26AS</strong> (verify bank/FD interest and any domestic TDS).</li>' +
          '<li>Choose <strong>ITR-4 (Sugam)</strong> for the relevant Assessment Year (FY 26-27 → AY 27-28).</li>' +
          '<li>In <strong>Schedule BP → 44ADA</strong>, enter total gross digital/banking receipts in INR and declared profit (≥50%).</li>' +
          '<li>Confirm savings/FD interest under <em>Income from Other Sources</em>, submit, and <strong>e-Verify via Aadhaar OTP</strong> within 30 days.</li>' +
          '<li>Save the <strong>ITR-V &amp; Computation PDF</strong> in your FY Drive folder and retain records for 6–8 years.</li>' +
        '</ol>';
    } else if (tabName === 'gst') {
      body.innerHTML =
        '<div class="v15-callout v15-callout-ok">' +
          '<strong>0% GST on Valid Exports:</strong> Even after crossing ₹20 Lakh, qualifying international service exports carry <strong>0% GST</strong> once you file a free online <strong>LUT</strong> every April.' +
        '</div>' +
        '<div class="v15-sec-h">Trigger: When PAN Turnover Nears ₹18–₹19 Lakh</div>' +
        '<ol class="v15-list">' +
          '<li><strong>Register GST (<code>gst.gov.in</code>):</strong> Apply within 30 days of crossing ₹20L aggregate annual turnover across PAN.</li>' +
          '<li><strong>Submit Free Online LUT (Form GST RFD-11):</strong> File immediately after receiving GSTIN — and renew once every April. Authorizes 0% IGST exports.</li>' +
          '<li><strong>Update Export Invoices:</strong> Print your GSTIN, LUT ARN, and the line: <em>"Supply meant for export under LUT without payment of IGST."</em></li>' +
          '<li><strong>Indian Domestic Clients Only:</strong> Charge <strong>18% GST</strong> (9% CGST + 9% SGST same-state, or 18% IGST inter-state) on Indian invoices and remit via GSTR-3B.</li>' +
          '<li><strong>File GSTR-1 &amp; GSTR-3B:</strong> Report foreign exports in <strong>Table 6A</strong> (zero tax).</li>' +
          '<li><strong>Bonus — Cash ITC Refund:</strong> Claim cash refunds of GST paid on laptops, monitors, software, and broadband bought with Studio Mogli\'s GSTIN.</li>' +
        '</ol>';
    } else if (tabName === 'scale') {
      body.innerHTML =
        '<div class="v15-callout v15-callout-warn">' +
          '<strong>Exports are 0% GST — NOT 0% Income Tax:</strong> At ₹15–₹24L gross receipts, 50% 44ADA profit often lands within the ₹12L New Regime rebate (₹0 tax). Above that, normal Indian Income Tax applies.' +
        '</div>' +
        '<table class="v15-table">' +
          '<thead><tr><th>Annual Scale</th><th>GST (Exports)</th><th>Income Tax &amp; Structure</th></tr></thead>' +
          '<tbody>' +
            '<tr><td><strong>Up to ₹20L</strong><br/>(Current)</td><td>Not needed</td><td>DIY · ITR-4 (44ADA) · Save e-FIRAs.</td></tr>' +
            '<tr><td><strong>₹20L – ₹75L</strong></td><td><strong>0%</strong> with GSTIN + annual LUT</td><td>44ADA still available (≥95% digital) · GSTR-1 / 3B · ITC refund eligible.</td></tr>' +
            '<tr><td><strong>₹75L – ₹5 Cr+</strong></td><td><strong>0%</strong> with LUT<br/>(E-Invoicing &gt; ₹5 Cr)</td><td>44ADA caps out → full books &amp; CA Tax Audit required. Founders typically move to <strong>Pvt Ltd (25.168% flat)</strong>.</td></tr>' +
            '<tr><td><strong>₹100 Cr ($10M)</strong></td><td><strong>0%</strong> on valid exports under LUT</td><td>Sole Prop peaks ~<strong>39%</strong> (New Regime) vs Pvt Ltd <strong>25.168%</strong> (Income-tax Act, 2025 Sec 200) · Quarterly Advance Tax &amp; 9-month FEMA realisation tracking.</td></tr>' +
          '</tbody>' +
        '</table>' +
        '<p style="font-size:11px;color:#71717a;margin:4px 0 0 0;">Verify exact slabs, section eligibility, and RBI/FEMA notices on official portals before filing.</p>';
    } else {
      var st = loadChecklistState();
      var doneCount = CHECKLIST_ITEMS.filter(function (c) { return !!st[c.id]; }).length;
      var html =
        '<div class="v15-callout">' +
          '<strong>FY Filing Readiness: ' + doneCount + ' / ' + CHECKLIST_ITEMS.length + ' completed</strong> — tick items as you finish them across the year.' +
        '</div>';
      CHECKLIST_ITEMS.forEach(function (c) {
        var checked = !!st[c.id];
        html +=
          '<label class="v15-check-item' + (checked ? ' done' : '') + '">' +
            '<input type="checkbox" ' + (checked ? 'checked' : '') + ' onchange="RichmanV140.toggleChecklist(\'' + c.id + '\')" />' +
            '<span>' + safeEsc(c.label) + '</span>' +
          '</label>';
      });
      body.innerHTML = html;
    }
  }

  function ensurePlaybookModal() {
    if (document.getElementById('v15-guide-modal')) return;
    var modal = document.createElement('div');
    modal.id = 'v15-guide-modal';
    modal.className = 'v15-modal-backdrop';
    modal.onclick = function (e) {
      if (e.target === modal) closePlaybookModal();
    };
    modal.innerHTML =
      '<div class="v15-modal-sheet">' +
        '<div class="v15-modal-top">' +
          '<h3>Studio Mogli — DIY Tax &amp; Filing Playbook</h3>' +
          '<button type="button" class="v15-modal-close" onclick="RichmanV140.closePlaybook()">&times;</button>' +
        '</div>' +
        '<div class="v15-tabs">' +
          '<button type="button" class="v15-tab-btn active" data-tab="routine" onclick="RichmanV140.switchPlaybookTab(\'routine\')">Monthly &amp; Basics</button>' +
          '<button type="button" class="v15-tab-btn" data-tab="itr" onclick="RichmanV140.switchPlaybookTab(\'itr\')">ITR Filing Steps</button>' +
          '<button type="button" class="v15-tab-btn" data-tab="gst" onclick="RichmanV140.switchPlaybookTab(\'gst\')">₹20L+ GST &amp; LUT</button>' +
          '<button type="button" class="v15-tab-btn" data-tab="scale" onclick="RichmanV140.switchPlaybookTab(\'scale\')">Scaling to ₹100 Cr</button>' +
          '<button type="button" class="v15-tab-btn" data-tab="checklist" onclick="RichmanV140.switchPlaybookTab(\'checklist\')">FY Checklist</button>' +
        '</div>' +
        '<div id="v15-guide-body" class="v15-modal-body"></div>' +
      '</div>';
    document.body.appendChild(modal);
  }

  function openPlaybookModal(tabName) {
    ensurePlaybookModal();
    var m = document.getElementById('v15-guide-modal');
    if (m) {
      m.classList.add('open');
      renderPlaybookTab(tabName || 'routine');
    }
  }

  function closePlaybookModal() {
    var m = document.getElementById('v15-guide-modal');
    if (m) m.classList.remove('open');
  }

  function injectItrPlaybookCard() {
    var itrScreen = document.getElementById('screen-itr') ||
      document.getElementById('pane-itr') ||
      document.querySelector('[data-screen="itr"]');
    if (!itrScreen || document.getElementById('v15-itr-playbook-card')) return;

    var card = document.createElement('div');
    card.id = 'v15-itr-playbook-card';
    card.className = 'v15-guide-card';
    card.innerHTML =
      '<div class="v15-guide-head">' +
        '<div>' +
          '<h4 class="v15-guide-title">Studio Mogli DIY Filing Playbook (FY 26-27)</h4>' +
          '<p class="v15-guide-sub">Step-by-step ITR-4 (44ADA), e-FIRA archive rules, ₹20L GST/LUT 0% guide &amp; interactive checklist — works offline.</p>' +
        '</div>' +
        '<button type="button" class="v15-guide-open-btn" onclick="RichmanV140.openPlaybook(\'routine\')">Open Guide</button>' +
      '</div>' +
      '<div class="v15-guide-pills">' +
        '<span class="v15-pill v15-pill-green">Non-GST &lt; ₹20L</span>' +
        '<span class="v15-pill v15-pill-green">Exports: 0% GST w/ LUT</span>' +
        '<span class="v15-pill">No e-FIRA Upload on ITR</span>' +
        '<span class="v15-pill">SAC 998314</span>' +
      '</div>';

    itrScreen.appendChild(card);
  }

  /* ==================== WRAPPERS & OBSERVERS ==================== */
  function installWrappers() {
    if (typeof window.renderInvoice === 'function' && !window.renderInvoice.__v150Wrapped) {
      var prevRender = window.renderInvoice;
      var wrappedRender = function () {
        prevRender();
        enhanceInvoiceSheet();
      };
      wrappedRender.__v150Wrapped = true;
      window.renderInvoice = wrappedRender;
    }

    if (typeof window.renderItemsEditor === 'function' && !window.renderItemsEditor.__v150Wrapped) {
      var prevItemsEd = window.renderItemsEditor;
      var wrappedItemsEd = function () {
        prevItemsEd();
        injectComposerItemSacFields();
      };
      wrappedItemsEd.__v150Wrapped = true;
      window.renderItemsEditor = wrappedItemsEd;
    }

    if (window.RichmanV2B && typeof window.RichmanV2B.openSetupHub === 'function' && !window.RichmanV2B.openSetupHub.__v150Wrapped) {
      var prevHub = window.RichmanV2B.openSetupHub.bind(window.RichmanV2B);
      var wrappedHub = function (pane) {
        prevHub(pane);
        setTimeout(function () {
          hideFooterToggleInSetup();
          if (pane === 'items') enhanceSavedItemsCards();
          if (pane === 'payment') {
            enhancePaymentProfileCards();
            hideLegacyPaymentFormInSetup();
          }
        }, 30);
      };
      wrappedHub.__v150Wrapped = true;
      window.RichmanV2B.openSetupHub = wrappedHub;
    }

    if (typeof window.handleAndroidBack === 'function' && !window.handleAndroidBack.__v150Wrapped) {
      var prevBack = window.handleAndroidBack;
      var wrappedBack = function () {
        var gm = document.getElementById('v160-guard-modal');
        if (gm && gm.classList.contains('open')) {
          gm.classList.remove('open');
          return true;
        }
        var m = document.getElementById('v15-guide-modal');
        if (m && m.classList.contains('open')) {
          closePlaybookModal();
          return true;
        }
        return prevBack();
      };
      wrappedBack.__v150Wrapped = true;
      window.handleAndroidBack = wrappedBack;
    }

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
        hideLegacyPaymentFormInSetup();
      }).observe(payBox, { childList: true });
    }
    var itemsPane = document.getElementById('v2c-pane-items');
    if (itemsPane && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        enhanceSavedItemsCards();
      }).observe(itemsPane, { childList: true });
    }
    var itrScreen = document.getElementById('screen-itr');
    if (itrScreen && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        injectItrPlaybookCard();
      }).observe(itrScreen, { childList: true });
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
    },
    openPlaybook: openPlaybookModal,
    closePlaybook: closePlaybookModal,
    switchPlaybookTab: renderPlaybookTab,
    toggleChecklist: toggleChecklistItem,
    queueSettingsSync: queuePresetsCloudSync,
    loadPresets: loadPresets,
    savePresets: savePresets,
    getActivePaymentProfile: getActivePaymentProfile,
    formatAccountDetailsForWhatsApp: formatAccountDetailsForWhatsApp
  };
  window.RichmanV150 = window.RichmanV140;

  /* ==================== BOOT ==================== */
  function boot(tries) {
    if (window.__RA_V2_PHASEC__ && document.getElementById('v2c-composer-presets')) {
      migrateBankAddressOnce();
      restorePresetsFromStateIfNeeded();
      enforcePermanentFooterState();
      patchSavedItemsAndPaymentModals();
      patchOfflineDownloadAndCloudPull();
      setupSingleLanguageDefault();
      installWrappers();
      injectComposerItemSacFields();
      enhanceComposerCopyButton();
      enhancePreviewCopyButton();
      enhancePaymentProfileCards();
      enhanceSavedItemsCards();
      hideFooterToggleInSetup();
      hideLegacyPaymentFormInSetup();
      injectItrPlaybookCard();
      enhanceInvoiceSheet();
      window.__RA_V160_D_READY__ = true;
    } else if (tries < 90) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);

  /* Auto-load v2-phaseE-itr.js and v2-phaseF-guardrails.js so index.html needs zero edits */
  ['js/v2-phaseE-itr.js', 'js/v2-phaseF-guardrails.js', 'js/v2-phaseG-bilingual.js', 'js/v2-phaseH-splitpdf.js'].forEach(function (src) {
    if (!document.querySelector('script[src*="' + src + '"]')) {
      var el = document.createElement('script');
      el.src = src;
      document.body.appendChild(el);
    }
  });
})();
