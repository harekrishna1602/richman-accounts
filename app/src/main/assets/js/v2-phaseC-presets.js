/**
 * Richman Accounts — V2 Phase C Reusable Presets Engine (v1.3.0)
 * Saved Items Catalog, Switchable Terms Templates & Multiple Payment Profiles.
 *
 * Add ONE line at the very end of index.html (right before </body>):
 *   <script src="js/v2-phaseC-presets.js"></script>
 */
(function () {
  if (window.__RA_V2_PHASEC__) return;
  window.__RA_V2_PHASEC__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseC.css';
  document.head.appendChild(css);

  var STORE_KEY = 'ra_v2c_presets_v1';

  function toast(msg) {
    if (typeof window.notify === 'function') window.notify(msg);
    else console.log(msg);
  }

  function safeEsc(v) {
    return typeof window.esc === 'function'
      ? window.esc(v)
      : String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  async function askConfirm(title, msg, okLabel, isDanger) {
    if (window.RichmanDialog && typeof window.RichmanDialog.confirm === 'function') {
      return window.RichmanDialog.confirm(title, msg, okLabel, isDanger);
    }
    return true;
  }

  /* ==================== 1. DEFAULT PRESETS & STORAGE ==================== */
  function buildInitialPresets() {
    var s = window.state || {};
    return {
      items: [
        {
          id: 'ITM_WEB_1',
          title: 'Custom Website Design & Deployment',
          desc: 'Responsive UI architecture, mobile optimization, contact flow, and live domain deployment.',
          qty: 1,
          rate: 500
        },
        {
          id: 'ITM_MNT_2',
          title: 'Monthly Maintenance & Hosting Support',
          desc: 'Performance checks, content updates, uptime monitoring, and security backups.',
          qty: 1,
          rate: 100
        }
      ],
      terms: [
        {
          id: 'TRM_50_50',
          name: '50% Advance / 50% Delivery',
          advPct: 50,
          showAdvance: true,
          notes: 'Work begins upon receipt of the 50% advance payment. Remaining 50% balance is payable upon final approval prior to handover.',
          isDefault: true
        },
        {
          id: 'TRM_100',
          name: '100% Upfront',
          advPct: 100,
          showAdvance: true,
          notes: '100% advance payment is required prior to project kickoff. Delivery schedule starts once payment clears.',
          isDefault: false
        },
        {
          id: 'TRM_NET7',
          name: 'Pay on Completion (Net 7)',
          advPct: 0,
          showAdvance: false,
          notes: 'Full payment is due within 7 days of invoice issue date upon project delivery.',
          isDefault: false
        }
      ],
      payments: [
        {
          id: 'PAY_ACH_1',
          name: 'Infinity US ACH (Primary)',
          type: 'ach',
          holder: s.ach_holder || '',
          bank: s.ach_bank || 'Infinity Partner Bank (US)',
          routing: s.ach_routing || '',
          account: s.ach_acct || '',
          acctType: s.ach_type || 'Checking',
          noFedwire: true,
          wiseNote: s.wise || 'Paying from outside the US? Use Wise to transfer directly to the US ACH details above for the lowest fee.',
          ifsc: '',
          upi: '',
          customDetails: '',
          isDefault: true
        },
        {
          id: 'PAY_IN_2',
          name: 'Indian Bank / UPI (INR)',
          type: 'indian',
          holder: s.ach_holder || '',
          bank: '',
          routing: '',
          account: '',
          acctType: 'Current / Savings',
          noFedwire: false,
          wiseNote: '',
          ifsc: '',
          upi: '',
          customDetails: '',
          isDefault: false
        }
      ]
    };
  }

  function loadPresets() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) {
        var init = buildInitialPresets();
        localStorage.setItem(STORE_KEY, JSON.stringify(init));
        return init;
      }
      var parsed = JSON.parse(raw);
      var base = buildInitialPresets();
      return {
        items: Array.isArray(parsed.items) ? parsed.items : base.items,
        terms: Array.isArray(parsed.terms) && parsed.terms.length ? parsed.terms : base.terms,
        payments: Array.isArray(parsed.payments) && parsed.payments.length ? parsed.payments : base.payments
      };
    } catch (e) {
      return buildInitialPresets();
    }
  }

  function savePresets(data) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
    } catch (e) {
      console.warn('Preset save failed:', e);
    }
  }

  function getActivePaymentProfile() {
    var data = loadPresets();
    var activeId = window.state && window.state.paymentProfileId;
    var found = activeId ? data.payments.find(function (p) { return p.id === activeId; }) : null;
    if (!found) found = data.payments.find(function (p) { return p.isDefault; }) || data.payments[0];
    return found || null;
  }

  /* ==================== 2. APPLY PRESETS TO INVOICE STATE ==================== */
  function applyTermsTemplate(termId, silent) {
    var data = loadPresets();
    var t = data.terms.find(function (x) { return x.id === termId; });
    if (!t || !window.state) return;

    window.state.termsTemplateId = t.id;
    window.state.advpct = Number(t.advPct || 0);
    window.state.t_advance = Boolean(t.showAdvance && Number(t.advPct || 0) > 0);
    window.state.notes = t.notes || '';

    if (typeof window.persistState === 'function') window.persistState();
    if (typeof window.hydrateForm === 'function') window.hydrateForm();
    renderComposerControls();
    if (!silent) toast('Terms applied: ' + t.name);
  }

  function applyPaymentProfile(profileId, silent) {
    var data = loadPresets();
    var p = data.payments.find(function (x) { return x.id === profileId; });
    if (!p || !window.state) return;

    window.state.paymentProfileId = p.id;
    window.state.paymentProfileType = p.type || 'ach';
    window.state.paymentProfileSnapshot = Object.assign({}, p);

    // Keep Phase 1 ACH fields synced when profile is ACH
    if (p.type === 'ach') {
      window.state.ach_holder = p.holder || '';
      window.state.ach_bank = p.bank || '';
      window.state.ach_routing = p.routing || '';
      window.state.ach_acct = p.account || '';
      window.state.ach_type = p.acctType || 'Checking';
      window.state.t_nofedwire = Boolean(p.noFedwire);
      window.state.wise = p.wiseNote || '';
      window.state.t_wise = Boolean(p.wiseNote && p.wiseNote.trim());
    }

    if (typeof window.persistState === 'function') window.persistState();
    if (typeof window.hydrateForm === 'function') window.hydrateForm();
    renderComposerControls();
    if (!silent) toast('Payment profile: ' + p.name);
  }

  function insertSavedItem(itemId) {
    if (!itemId || !window.state) return;
    var data = loadPresets();
    var itm = data.items.find(function (x) { return x.id === itemId; });
    if (!itm) return;

    // If the single existing row is completely blank, fill it; otherwise append
    if (
      window.state.items.length === 1 &&
      !String(window.state.items[0].title || '').trim() &&
      Number(window.state.items[0].rate || 0) === 0
    ) {
      window.state.items[0] = {
        title: itm.title,
        desc: itm.desc || '',
        qty: Number(itm.qty || 1),
        rate: Number(itm.rate || 0)
      };
    } else {
      window.state.items.push({
        title: itm.title,
        desc: itm.desc || '',
        qty: Number(itm.qty || 1),
        rate: Number(itm.rate || 0)
      });
    }

    if (typeof window.persistState === 'function') window.persistState();
    if (typeof window.renderItemsEditor === 'function') window.renderItemsEditor();
    if (typeof window.renderInvoice === 'function') window.renderInvoice();

    var sel = document.getElementById('v2c-item-picker');
    if (sel) sel.value = '';
    toast('Added: ' + itm.title);
  }

  /* ==================== 3. SMART PDF PAYMENT BLOCK PER PROFILE TYPE ==================== */
  function labelBi(en, es) {
    var lang = (window.state && window.state.lang) || 'dual';
    if (lang === 'es') return es;
    if (lang === 'dual') return en === es ? en : (en + ' / ' + es);
    return en;
  }

  function renderProfilePayBox() {
    var s = window.state || {};
    var p = s.paymentProfileSnapshot || getActivePaymentProfile();
    if (!p || p.type === 'ach') return; // Default Phase 1 ACH block already renders cleanly

    var box = document.querySelector('#invoice-sheet .inv-pay-box');
    if (!box) return;

    if (p.type === 'indian') {
      var rows = [];
      if (p.holder) rows.push('<div class="inv-pay-line"><span class="inv-pay-k">' + safeEsc(labelBi('Account Holder', 'Titular')) + '</span><span class="inv-pay-v">' + safeEsc(p.holder) + '</span></div>');
      if (p.bank) rows.push('<div class="inv-pay-line"><span class="inv-pay-k">' + safeEsc(labelBi('Bank', 'Banco')) + '</span><span class="inv-pay-v">' + safeEsc(p.bank) + '</span></div>');
      if (p.account) rows.push('<div class="inv-pay-line"><span class="inv-pay-k">' + safeEsc(labelBi('Account No.', 'N.° de Cuenta')) + '</span><span class="inv-pay-v">' + safeEsc(p.account) + '</span></div>');
      if (p.ifsc) rows.push('<div class="inv-pay-line"><span class="inv-pay-k">IFSC Code</span><span class="inv-pay-v">' + safeEsc(p.ifsc) + '</span></div>');
      if (p.upi) rows.push('<div class="inv-pay-line"><span class="inv-pay-k">UPI ID</span><span class="inv-pay-v">' + safeEsc(p.upi) + '</span></div>');
      box.innerHTML =
        '<div class="inv-sec-label">' + safeEsc(labelBi('Payment Instructions (Bank / UPI)', 'Datos de Pago (Banco / UPI)')) + '</div>' +
        (rows.join('') || '<div class="inv-wise-note">Configure Indian Bank / UPI details in Setup &rarr; Payment Methods.</div>');
      return;
    }

    if (p.type === 'custom') {
      var cRows = [];
      if (p.holder) cRows.push('<div class="inv-pay-line"><span class="inv-pay-k">' + safeEsc(labelBi('Recipient', 'Destinatario')) + '</span><span class="inv-pay-v">' + safeEsc(p.holder) + '</span></div>');
      if (p.upi) cRows.push('<div class="inv-pay-line"><span class="inv-pay-k">' + safeEsc(labelBi('Payment Link / Handle', 'Enlace de Pago')) + '</span><span class="inv-pay-v">' + safeEsc(p.upi) + '</span></div>');
      box.innerHTML =
        '<div class="inv-sec-label">' + safeEsc(p.name || labelBi('Payment Instructions', 'Datos de Pago')) + '</div>' +
        cRows.join('') +
        (p.customDetails ? '<div class="inv-wise-note" style="white-space:pre-line;color:#27272a;">' + safeEsc(p.customDetails) + '</div>' : '');
    }
  }

  function wrapInvoiceRender() {
    if (typeof window.renderInvoice === 'function' && !window.renderInvoice.__v2cWrapped) {
      var prev = window.renderInvoice;
      var wrapped = function () {
        prev();
        renderProfilePayBox();
      };
      wrapped.__v2cWrapped = true;
      window.renderInvoice = wrapped;
    }

    if (typeof window.hydrateForm === 'function' && !window.hydrateForm.__v2cWrapped) {
      var prevHydrate = window.hydrateForm;
      var wrappedHydrate = function () {
        prevHydrate();
        renderComposerControls();
      };
      wrappedHydrate.__v2cWrapped = true;
      window.hydrateForm = wrappedHydrate;
    }
  }

  /* ==================== 4. MOUNT COMPOSER CONTROLS ==================== */
  function mountComposerSlots() {
    // 1. Saved Items Quick Picker inside Card 3 (Line Items)
    var itemsEd = document.getElementById('items-editor');
    if (itemsEd && !document.getElementById('v2c-items-strip')) {
      var strip = document.createElement('div');
      strip.id = 'v2c-items-strip';
      strip.className = 'v2c-strip';
      itemsEd.parentNode.insertBefore(strip, itemsEd);
    }

    // 2. Terms Template Switcher + Payment Profile Switcher inside Card 4 (#v2b-terms-card)
    var termsCard = document.getElementById('v2b-terms-card');
    if (termsCard && !document.getElementById('v2c-composer-presets')) {
      var box = document.createElement('div');
      box.id = 'v2c-composer-presets';
      var titleEl = termsCard.querySelector('.card-title');
      if (titleEl && titleEl.nextSibling) {
        termsCard.insertBefore(box, titleEl.nextSibling);
      } else {
        termsCard.appendChild(box);
      }
    }

    renderComposerControls();
  }

  function renderComposerControls() {
    var data = loadPresets();
    var s = window.state || {};

    // Items quick picker
    var strip = document.getElementById('v2c-items-strip');
    if (strip) {
      var symMap = { USD: '$', INR: '₹', EUR: '€', MXN: 'MX$', DOP: 'RD$' };
      var sym = symMap[s.currency || 'USD'] || '$';
      strip.innerHTML =
        '<select id="v2c-item-picker" onchange="RichmanV2C.insertSavedItem(this.value)">' +
        '  <option value="">+ Insert saved item (' + data.items.length + ')...</option>' +
        data.items.map(function (it) {
          return '<option value="' + safeEsc(it.id) + '">' + safeEsc(it.title) + ' (' + sym + Number(it.rate || 0) + ')</option>';
        }).join('') +
        '</select>' +
        '<button type="button" class="p2-btn-sm p2-btn-light" onclick="RichmanV2B.openSetupHub(\'items\')">Manage</button>';
    }

    // Terms & Payment Profile switchers
    var box = document.getElementById('v2c-composer-presets');
    if (box) {
      var curTermId = s.termsTemplateId || '';
      var curPay = getActivePaymentProfile();
      var curPayId = curPay ? curPay.id : '';

      var termPills = data.terms.map(function (t) {
        var active = t.id === curTermId ? ' active' : '';
        return '<button type="button" class="v2c-chip' + active + '" onclick="RichmanV2C.applyTerms(\'' + safeEsc(t.id) + '\')">' + safeEsc(t.name) + '</button>';
      }).join('');

      var payOptions = data.payments.map(function (p) {
        var tag = p.type === 'indian' ? 'Bank/UPI' : (p.type === 'custom' ? 'Custom' : 'US ACH');
        return '<option value="' + safeEsc(p.id) + '"' + (p.id === curPayId ? ' selected' : '') + '>' + safeEsc(p.name) + ' [' + tag + ']</option>';
      }).join('');

      box.innerHTML =
        '<div class="v2c-composer-sublabel"><span>Payment Terms Preset</span><a onclick="RichmanV2B.openSetupHub(\'terms\')">Edit Presets</a></div>' +
        '<div class="v2c-pill-row">' + termPills + '</div>' +
        '<div class="v2c-divider"></div>' +
        '<div class="v2c-composer-sublabel"><span>Payment Method on Invoice</span><a onclick="RichmanV2B.openSetupHub(\'payment\')">Manage Profiles</a></div>' +
        '<div class="field" style="margin-bottom:10px;"><select onchange="RichmanV2C.applyPaymentProfile(this.value)">' + payOptions + '</select></div>';
    }
  }

  /* ==================== 5. MOUNT SETUP HUB PANES (ITEMS, TERMS, PAYMENT PROFILES) ==================== */
  function mountSetupHubPresets() {
    var setupScr = document.getElementById('screen-setup');
    var menuList = document.querySelector('#v2b-pane-menu .v2b-menu-list');
    if (!setupScr || !menuList || document.getElementById('v2c-pane-items')) return;

    // 1. Add Menu Entries for Saved Items & Terms Templates right after Payment Methods
    var menuItems = menuList.querySelectorAll('.v2b-menu-item');
    var anchorAfterPayment = menuItems[2] || null; // Insert before Stamp

    var btnItems = document.createElement('button');
    btnItems.type = 'button';
    btnItems.className = 'v2b-menu-item';
    btnItems.onclick = function () { window.RichmanV2B.openSetupHub('items'); };
    btnItems.innerHTML =
      '<div class="v2b-menu-left"><span class="v2b-menu-ico">&#128230;</span><div><div class="v2b-menu-title">Saved Items Catalog</div><div class="v2b-menu-desc">Pre-filled services &amp; rates for 1-tap invoice entry</div></div></div>' +
      '<span class="v2b-menu-arrow">&#8250;</span>';

    var btnTerms = document.createElement('button');
    btnTerms.type = 'button';
    btnTerms.className = 'v2b-menu-item';
    btnTerms.onclick = function () { window.RichmanV2B.openSetupHub('terms'); };
    btnTerms.innerHTML =
      '<div class="v2b-menu-left"><span class="v2b-menu-ico">&#128220;</span><div><div class="v2b-menu-title">Terms &amp; Advance Templates</div><div class="v2b-menu-desc">Switchable 50% advance, 100% upfront, or Net 7 presets</div></div></div>' +
      '<span class="v2b-menu-arrow">&#8250;</span>';

    if (anchorAfterPayment) {
      menuList.insertBefore(btnItems, anchorAfterPayment);
      menuList.insertBefore(btnTerms, anchorAfterPayment);
    } else {
      menuList.appendChild(btnItems);
      menuList.appendChild(btnTerms);
    }

    // 2. Inject #v2c-pane-items and #v2c-pane-terms inside #screen-setup
    var paneItems = document.createElement('div');
    paneItems.id = 'v2c-pane-items';
    paneItems.className = 'v2b-setup-pane';
    setupScr.appendChild(paneItems);

    var paneTerms = document.createElement('div');
    paneTerms.id = 'v2c-pane-terms';
    paneTerms.className = 'v2b-setup-pane';
    setupScr.appendChild(paneTerms);

    // 3. Inject Multi-Profile Manager at the top of #v2b-pane-payment
    var panePay = document.getElementById('v2b-pane-payment');
    if (panePay && !document.getElementById('v2c-pay-profiles-box')) {
      var pBox = document.createElement('div');
      pBox.id = 'v2c-pay-profiles-box';
      panePay.insertBefore(pBox, panePay.firstChild);
    }

    // 4. Wrap RichmanV2B.openSetupHub to manage the new panes cleanly
    if (window.RichmanV2B && !window.RichmanV2B.openSetupHub.__v2cWrapped) {
      var origOpenHub = window.RichmanV2B.openSetupHub.bind(window.RichmanV2B);
      var wrappedHub = function (pane) {
        origOpenHub(pane);
        var pItems = document.getElementById('v2c-pane-items');
        var pTerms = document.getElementById('v2c-pane-terms');
        if (pItems) pItems.classList.toggle('active', pane === 'items');
        if (pTerms) pTerms.classList.toggle('active', pane === 'terms');

        var titleEl = document.getElementById('v2b-setup-title');
        if (pane === 'items') {
          if (titleEl) titleEl.textContent = 'Saved Items Catalog';
          renderItemsPane();
        } else if (pane === 'terms') {
          if (titleEl) titleEl.textContent = 'Terms Templates';
          renderTermsPane();
        } else if (pane === 'payment') {
          renderPaymentProfilesPane();
        }
      };
      wrappedHub.__v2cWrapped = true;
      window.RichmanV2B.openSetupHub = wrappedHub;
    }

    renderPaymentProfilesPane();
  }

  /* ==================== 6. RENDER SETUP PANES ==================== */
  function renderItemsPane() {
    var el = document.getElementById('v2c-pane-items');
    if (!el) return;
    var data = loadPresets();
    var symMap = { USD: '$', INR: '₹', EUR: '€', MXN: 'MX$', DOP: 'RD$' };
    var sym = symMap[(window.state && window.state.currency) || 'USD'] || '$';

    var listHtml = data.items.length ? data.items.map(function (it) {
      return (
        '<div class="v2c-preset-card">' +
        '  <div class="v2c-preset-head">' +
        '    <div>' +
        '      <div class="v2c-preset-title">' + safeEsc(it.title) + '</div>' +
        (it.desc ? '<div class="v2c-preset-sub">' + safeEsc(it.desc) + '</div>' : '') +
        '    </div>' +
        '    <div style="text-align:right;font-weight:700;font-size:13.5px;white-space:nowrap;">' + sym + Number(it.rate || 0).toLocaleString('en-US') + '<div style="font-size:10px;color:#71717a;font-weight:500;">Qty ' + Number(it.qty || 1) + '</div></div>' +
        '  </div>' +
        '  <div class="v2c-preset-actions">' +
        '    <button type="button" class="p2-btn-sm p2-btn-light" onclick="RichmanV2C.openItemModal(\'' + safeEsc(it.id) + '\')">Edit</button>' +
        '    <button type="button" class="p2-btn-sm p2-btn-danger" onclick="RichmanV2C.deleteItem(\'' + safeEsc(it.id) + '\')">Delete</button>' +
        '  </div>' +
        '</div>'
      );
    }).join('') : '<div class="p2-empty">No saved items yet. Add your frequent services to insert them in 1 tap.</div>';

    el.innerHTML =
      '<div class="v2c-section-head">' +
      '  <span>' + data.items.length + ' reusable item(s)</span>' +
      '  <button type="button" class="p2-btn-sm p2-btn-dark" onclick="RichmanV2C.openItemModal(null)">+ Add Saved Item</button>' +
      '</div>' +
      listHtml;
  }

  function renderTermsPane() {
    var el = document.getElementById('v2c-pane-terms');
    if (!el) return;
    var data = loadPresets();

    var listHtml = data.terms.map(function (t) {
      var badge = t.showAdvance && Number(t.advPct) > 0
        ? '<span class="v2c-badge">' + Number(t.advPct) + '% Advance</span>'
        : '<span class="v2c-badge">No Advance Split</span>';
      var defBadge = t.isDefault ? '<span class="v2c-badge gold">Default</span>' : '';
      return (
        '<div class="v2c-preset-card' + (t.isDefault ? ' is-default' : '') + '">' +
        '  <div class="v2c-preset-head">' +
        '    <div>' +
        '      <div class="v2c-preset-title">' + safeEsc(t.name) + defBadge + '</div>' +
        '      <div style="margin-top:4px;">' + badge + '</div>' +
        '      <div class="v2c-preset-sub">' + safeEsc(t.notes) + '</div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="v2c-preset-actions">' +
        '    <button type="button" class="p2-btn-sm p2-btn-dark" onclick="RichmanV2C.applyTerms(\'' + safeEsc(t.id) + '\')">Use Now</button>' +
        (!t.isDefault ? '<button type="button" class="p2-btn-sm p2-btn-light" onclick="RichmanV2C.setDefaultTerm(\'' + safeEsc(t.id) + '\')">Set Default</button>' : '') +
        '    <button type="button" class="p2-btn-sm p2-btn-light" onclick="RichmanV2C.openTermModal(\'' + safeEsc(t.id) + '\')">Edit</button>' +
        (data.terms.length > 1 ? '<button type="button" class="p2-btn-sm p2-btn-danger" onclick="RichmanV2C.deleteTerm(\'' + safeEsc(t.id) + '\')">Delete</button>' : '') +
        '  </div>' +
        '</div>'
      );
    }).join('');

    el.innerHTML =
      '<div class="v2c-section-head">' +
      '  <span>Switchable advance &amp; payment terms</span>' +
      '  <button type="button" class="p2-btn-sm p2-btn-dark" onclick="RichmanV2C.openTermModal(null)">+ Add Terms</button>' +
      '</div>' +
      listHtml;
  }

  function renderPaymentProfilesPane() {
    var el = document.getElementById('v2c-pay-profiles-box');
    if (!el) return;
    var data = loadPresets();
    var active = getActivePaymentProfile();
    var activeId = active ? active.id : '';

    var listHtml = data.payments.map(function (p) {
      var typeLbl = p.type === 'indian' ? 'Indian Bank / UPI' : (p.type === 'custom' ? 'Custom / Link' : 'US ACH');
      var summary = p.type === 'indian'
        ? [p.bank, p.account ? ('A/C: ' + p.account) : '', p.ifsc ? ('IFSC: ' + p.ifsc) : '', p.upi ? ('UPI: ' + p.upi) : ''].filter(Boolean).join(' · ')
        : p.type === 'custom'
          ? [p.upi, p.customDetails].filter(Boolean).join(' — ')
          : [p.bank, p.routing ? ('Routing: ' + p.routing) : '', p.account ? ('A/C: ' + p.account) : ''].filter(Boolean).join(' · ');

      return (
        '<div class="v2c-preset-card' + (p.id === activeId ? ' is-default' : '') + '">' +
        '  <div class="v2c-preset-head">' +
        '    <div>' +
        '      <div class="v2c-preset-title">' + safeEsc(p.name) +
          (p.isDefault ? '<span class="v2c-badge gold">Default</span>' : '') +
          '<span class="v2c-badge">' + typeLbl + '</span>' +
        '      </div>' +
        '      <div class="v2c-preset-sub">' + safeEsc(summary || 'Tap Edit to add account details') + '</div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="v2c-preset-actions">' +
        '    <button type="button" class="p2-btn-sm p2-btn-dark" onclick="RichmanV2C.applyPaymentProfile(\'' + safeEsc(p.id) + '\')">Use Active</button>' +
        (!p.isDefault ? '<button type="button" class="p2-btn-sm p2-btn-light" onclick="RichmanV2C.setDefaultPayment(\'' + safeEsc(p.id) + '\')">Set Default</button>' : '') +
        '    <button type="button" class="p2-btn-sm p2-btn-light" onclick="RichmanV2C.openPaymentProfileModal(\'' + safeEsc(p.id) + '\')">Edit</button>' +
        (data.payments.length > 1 ? '<button type="button" class="p2-btn-sm p2-btn-danger" onclick="RichmanV2C.deletePaymentProfile(\'' + safeEsc(p.id) + '\')">Delete</button>' : '') +
        '  </div>' +
        '</div>'
      );
    }).join('');

    el.innerHTML =
      '<div class="v2c-section-head">' +
      '  <span>Saved Payment Profiles (' + data.payments.length + ')</span>' +
      '  <button type="button" class="p2-btn-sm p2-btn-dark" onclick="RichmanV2C.openPaymentProfileModal(null)">+ Add Profile</button>' +
      '</div>' +
      listHtml;
  }

  /* ==================== 7. CRUD MODALS ==================== */
  function openModal(title, html) {
    if (window.RichmanP2 && typeof window.RichmanP2.openModal === 'function') {
      window.RichmanP2.openModal(title, html);
    }
  }
  function closeModal() {
    if (window.RichmanP2 && typeof window.RichmanP2.closeModal === 'function') {
      window.RichmanP2.closeModal();
    }
  }

  /* ==================== 8. CLOUD SHEET & ROLLBACK BACKUP INTEGRATION ==================== */
  function hookBackupAndTeamSync() {
    // 1. Include Phase C presets in Phase 3 Backup Key & Restore
    if (window.RichmanBackup && !window.RichmanBackup.__v2cWrapped) {
      window.RichmanBackup.__v2cWrapped = true;

      var origBuild = window.RichmanBackup.buildPayload.bind(window.RichmanBackup);
      window.RichmanBackup.buildPayload = function (includeLedgers) {
        var payload = origBuild(includeLedgers);
        payload.v2cPresets = loadPresets();
        return payload;
      };

      var origRestore = window.RichmanBackup.restoreFromInput.bind(window.RichmanBackup);
      window.RichmanBackup.restoreFromInput = function (taId) {
        var el = document.getElementById(taId);
        var raw = el ? el.value.trim() : '';
        origRestore(taId);
        if (!raw) return;
        try {
          var jsonStr = raw.indexOf('RA3:') === 0 ? decodeURIComponent(escape(atob(raw.slice(4).trim()))) : raw;
          var parsed = JSON.parse(jsonStr);
          if (parsed && parsed.v2cPresets) {
            savePresets(parsed.v2cPresets);
            renderComposerControls();
            renderPaymentProfilesPane();
          }
        } catch (e) {}
      };

      var origPushSheet = window.RichmanBackup.pushSettingsToSheet.bind(window.RichmanBackup);
      window.RichmanBackup.pushSettingsToSheet = async function () {
        await origPushSheet();
        if (window.RichmanDB && window.RichmanDB.getConfig().scriptUrl) {
          try {
            await window.RichmanDB.postToScript({
              action: 'saveSettings',
              settings: { v2cPresetsJson: localStorage.getItem(STORE_KEY) || '{}' }
            });
          } catch (e) {}
        }
      };

      var origPullSheet = window.RichmanBackup.pullSettingsFromSheet.bind(window.RichmanBackup);
      window.RichmanBackup.pullSettingsFromSheet = async function () {
        await origPullSheet();
        if (window.RichmanDB && window.RichmanDB.getConfig().scriptUrl) {
          try {
            var res = await window.RichmanDB.postToScript({ action: 'syncAll' });
            var st = res && res.data && res.data.settings ? res.data.settings : {};
            if (st.v2cPresetsJson) {
              localStorage.setItem(STORE_KEY, st.v2cPresetsJson);
              renderComposerControls();
              renderPaymentProfilesPane();
            }
          } catch (e) {}
        }
      };
    }

    // 2. Include Phase C presets in Team Share / Join
    if (window.RichmanTeam && !window.RichmanTeam.__v2cWrapped) {
      window.RichmanTeam.__v2cWrapped = true;

      var origTeamPush = window.RichmanTeam.pushBrandForTeam.bind(window.RichmanTeam);
      window.RichmanTeam.pushBrandForTeam = async function (silent) {
        var ok = await origTeamPush(silent);
        if (ok && window.RichmanDB && window.RichmanDB.getConfig().scriptUrl) {
          try {
            await window.RichmanDB.postToScript({
              action: 'saveSettings',
              settings: { v2cPresetsJson: localStorage.getItem(STORE_KEY) || '{}' }
            });
          } catch (e) {}
        }
        return ok;
      };

      var origTeamJoin = window.RichmanTeam.joinWorkspace.bind(window.RichmanTeam);
      window.RichmanTeam.joinWorkspace = async function () {
        await origTeamJoin();
        if (window.RichmanDB && window.RichmanDB.getConfig().scriptUrl) {
          try {
            var res = await window.RichmanDB.postToScript({ action: 'syncAll' });
            var st = res && res.data && res.data.settings ? res.data.settings : {};
            if (st.v2cPresetsJson) {
              localStorage.setItem(STORE_KEY, st.v2cPresetsJson);
              renderComposerControls();
              renderPaymentProfilesPane();
            }
          } catch (e) {}
        }
      };
    }

    // 3. Apply default Terms & Payment Profile when creating a new blank invoice
    if (window.RichmanV2B && typeof window.RichmanV2B.createNewInvoice === 'function' && !window.RichmanV2B.createNewInvoice.__v2cWrapped) {
      var origNew = window.RichmanV2B.createNewInvoice.bind(window.RichmanV2B);
      var wrappedNew = function () {
        origNew();
        var data = loadPresets();
        var defTerm = data.terms.find(function (t) { return t.isDefault; }) || data.terms[0];
        var defPay = data.payments.find(function (p) { return p.isDefault; }) || data.payments[0];
        if (defTerm) applyTermsTemplate(defTerm.id, true);
        if (defPay) applyPaymentProfile(defPay.id, true);
      };
      wrappedNew.__v2cWrapped = true;
      window.RichmanV2B.createNewInvoice = wrappedNew;
    }
  }

  /* ==================== 9. PUBLIC API ==================== */
  var RichmanV2C = {
    insertSavedItem: insertSavedItem,
    applyTerms: applyTermsTemplate,
    applyPaymentProfile: applyPaymentProfile,

    /* --- SAVED ITEMS CRUD --- */
    openItemModal: function (itemId) {
      var data = loadPresets();
      var it = itemId ? data.items.find(function (x) { return x.id === itemId; }) : {};
      it = it || {};
      openModal(itemId ? 'Edit Saved Item' : 'Add Saved Item', [
        '<div class="field"><label>Item / Service Title *</label><input id="c_it_title" value="' + safeEsc(it.title || '') + '" placeholder="e.g. Website Redesign" /></div>',
        '<div class="field"><label>Description / Deliverables</label><textarea id="c_it_desc" placeholder="Scope details shown on invoice">' + safeEsc(it.desc || '') + '</textarea></div>',
        '<div class="grid-2">',
        '  <div class="field"><label>Default Qty</label><input id="c_it_qty" type="number" min="1" value="' + Number(it.qty || 1) + '" /></div>',
        '  <div class="field"><label>Default Rate</label><input id="c_it_rate" type="number" min="0" step="0.01" value="' + Number(it.rate || 0) + '" /></div>',
        '</div>',
        '<button type="button" class="btn-primary" onclick="RichmanV2C.submitItem(\'' + safeEsc(itemId || '') + '\')">Save Item</button>'
      ].join(''));
    },

    submitItem: function (itemId) {
      var title = document.getElementById('c_it_title').value.trim();
      if (!title) { toast('Enter an item title'); return; }
      var data = loadPresets();
      var obj = {
        id: itemId || ('ITM_' + Date.now()),
        title: title,
        desc: document.getElementById('c_it_desc').value.trim(),
        qty: Math.max(1, Number(document.getElementById('c_it_qty').value || 1)),
        rate: Math.max(0, Number(document.getElementById('c_it_rate').value || 0))
      };
      var idx = data.items.findIndex(function (x) { return x.id === obj.id; });
      if (idx >= 0) data.items[idx] = obj;
      else data.items.unshift(obj);
      savePresets(data);
      closeModal();
      renderItemsPane();
      renderComposerControls();
      toast('Saved item updated');
    },

    deleteItem: async function (itemId) {
      var ok = await askConfirm('Delete Saved Item?', 'Remove this item from your reusable catalog?', 'Delete', true);
      if (!ok) return;
      var data = loadPresets();
      data.items = data.items.filter(function (x) { return x.id !== itemId; });
      savePresets(data);
      renderItemsPane();
      renderComposerControls();
      toast('Item removed');
    },

    /* --- TERMS TEMPLATES CRUD --- */
    openTermModal: function (termId) {
      var data = loadPresets();
      var t = termId ? data.terms.find(function (x) { return x.id === termId; }) : { advPct: 50, showAdvance: true };
      t = t || { advPct: 50, showAdvance: true };
      openModal(termId ? 'Edit Terms Template' : 'Add Terms Template', [
        '<div class="field"><label>Template Name *</label><input id="c_trm_name" value="' + safeEsc(t.name || '') + '" placeholder="e.g. 30% Deposit / 70% Delivery" /></div>',
        '<div class="grid-2">',
        '  <div class="field"><label>Advance % (0 = No Advance)</label><input id="c_trm_adv" type="number" min="0" max="100" value="' + Number(t.advPct || 0) + '" /></div>',
        '  <div class="field"><label>Show Advance Box?</label><select id="c_trm_show"><option value="1"' + (t.showAdvance ? ' selected' : '') + '>Yes</option><option value="0"' + (!t.showAdvance ? ' selected' : '') + '>No</option></select></div>',
        '</div>',
        '<div class="field"><label>Terms &amp; Payment Notes</label><textarea id="c_trm_notes" style="min-height:84px;">' + safeEsc(t.notes || '') + '</textarea></div>',
        '<button type="button" class="btn-primary" onclick="RichmanV2C.submitTerm(\'' + safeEsc(termId || '') + '\')">Save Terms Template</button>'
      ].join(''));
    },

    submitTerm: function (termId) {
      var name = document.getElementById('c_trm_name').value.trim();
      if (!name) { toast('Enter a template name'); return; }
      var data = loadPresets();
      var adv = Math.min(100, Math.max(0, Number(document.getElementById('c_trm_adv').value || 0)));
      var existing = termId ? data.terms.find(function (x) { return x.id === termId; }) : null;
      var obj = {
        id: termId || ('TRM_' + Date.now()),
        name: name,
        advPct: adv,
        showAdvance: document.getElementById('c_trm_show').value === '1' && adv > 0,
        notes: document.getElementById('c_trm_notes').value.trim(),
        isDefault: existing ? Boolean(existing.isDefault) : false
      };
      var idx = data.terms.findIndex(function (x) { return x.id === obj.id; });
      if (idx >= 0) data.terms[idx] = obj;
      else data.terms.push(obj);
      savePresets(data);
      closeModal();
      renderTermsPane();
      renderComposerControls();
      toast('Terms template saved');
    },

    setDefaultTerm: function (termId) {
      var data = loadPresets();
      data.terms.forEach(function (t) { t.isDefault = (t.id === termId); });
      savePresets(data);
      renderTermsPane();
      toast('Default terms updated');
    },

    deleteTerm: async function (termId) {
      var ok = await askConfirm('Delete Terms Template?', 'Remove this terms template?', 'Delete', true);
      if (!ok) return;
      var data = loadPresets();
      data.terms = data.terms.filter(function (x) { return x.id !== termId; });
      if (data.terms.length && !data.terms.some(function (t) { return t.isDefault; })) {
        data.terms[0].isDefault = true;
      }
      savePresets(data);
      renderTermsPane();
      renderComposerControls();
      toast('Terms template deleted');
    },

    /* --- PAYMENT PROFILES CRUD --- */
    toggleProfileFields: function () {
      var tp = document.getElementById('c_pay_type').value;
      var fAch = document.getElementById('c_pay_ach_fields');
      var fInd = document.getElementById('c_pay_ind_fields');
      var fCus = document.getElementById('c_pay_cus_fields');
      if (fAch) fAch.style.display = tp === 'ach' ? 'block' : 'none';
      if (fInd) fInd.style.display = tp === 'indian' ? 'block' : 'none';
      if (fCus) fCus.style.display = tp === 'custom' ? 'block' : 'none';
    },

    openPaymentProfileModal: function (profileId) {
      var data = loadPresets();
      var p = profileId ? data.payments.find(function (x) { return x.id === profileId; }) : { type: 'ach', noFedwire: true, acctType: 'Checking' };
      p = p || { type: 'ach', noFedwire: true, acctType: 'Checking' };

      openModal(profileId ? 'Edit Payment Profile' : 'Add Payment Profile', [
        '<div class="grid-2">',
        '  <div class="field"><label>Profile Name *</label><input id="c_pay_name" value="' + safeEsc(p.name || '') + '" placeholder="e.g. Infinity US ACH" /></div>',
        '  <div class="field"><label>Profile Type</label><select id="c_pay_type" onchange="RichmanV2C.toggleProfileFields()">' +
          '<option value="ach"' + (p.type === 'ach' ? ' selected' : '') + '>US ACH (Infinity/Wise)</option>' +
          '<option value="indian"' + (p.type === 'indian' ? ' selected' : '') + '>Indian Bank / UPI</option>' +
          '<option value="custom"' + (p.type === 'custom' ? ' selected' : '') + '>Custom / Payment Link</option>' +
        '  </select></div>',
        '</div>',
        '<div class="field"><label>Account Holder / Recipient</label><input id="c_pay_holder" value="' + safeEsc(p.holder || '') + '" /></div>',

        '<div id="c_pay_ach_fields">',
        '  <div class="grid-2">',
        '    <div class="field"><label>Bank Name</label><input id="c_pay_bank_ach" value="' + safeEsc(p.bank || '') + '" /></div>',
        '    <div class="field"><label>Account Type</label><input id="c_pay_accttype" value="' + safeEsc(p.acctType || 'Checking') + '" /></div>',
        '  </div>',
        '  <div class="grid-2">',
        '    <div class="field"><label>ACH Routing No.</label><input id="c_pay_routing" value="' + safeEsc(p.routing || '') + '" /></div>',
        '    <div class="field"><label>Account No.</label><input id="c_pay_acct_ach" value="' + safeEsc(p.account || '') + '" /></div>',
        '  </div>',
        '  <div class="toggle-row" style="margin-bottom:8px;"><span>Show "US ACH Only — No Fedwire" Banner</span><input id="c_pay_nofed" type="checkbox"' + (p.noFedwire !== false ? ' checked' : '') + ' /></div>',
        '  <div class="field"><label>Wise / International Fallback Note</label><input id="c_pay_wise" value="' + safeEsc(p.wiseNote || '') + '" /></div>',
        '</div>',

        '<div id="c_pay_ind_fields" style="display:none;">',
        '  <div class="grid-2">',
        '    <div class="field"><label>Indian Bank Name</label><input id="c_pay_bank_ind" value="' + safeEsc(p.bank || '') + '" placeholder="HDFC / SBI / ICICI..." /></div>',
        '    <div class="field"><label>IFSC Code</label><input id="c_pay_ifsc" value="' + safeEsc(p.ifsc || '') + '" placeholder="HDFC0000123" /></div>',
        '  </div>',
        '  <div class="grid-2">',
        '    <div class="field"><label>Account Number</label><input id="c_pay_acct_ind" value="' + safeEsc(p.account || '') + '" /></div>',
        '    <div class="field"><label>UPI ID (Optional)</label><input id="c_pay_upi_ind" value="' + safeEsc(p.upi || '') + '" placeholder="name@upi" /></div>',
        '  </div>',
        '</div>',

        '<div id="c_pay_cus_fields" style="display:none;">',
        '  <div class="field"><label>Payment Link / Handle (Wise, PayPal, etc.)</label><input id="c_pay_link" value="' + safeEsc(p.upi || '') + '" placeholder="https://wise.com/pay/..." /></div>',
        '  <div class="field"><label>Instructions / Details</label><textarea id="c_pay_custom">' + safeEsc(p.customDetails || '') + '</textarea></div>',
        '</div>',

        '<button type="button" class="btn-primary" onclick="RichmanV2C.submitPaymentProfile(\'' + safeEsc(profileId || '') + '\')">Save Payment Profile</button>'
      ].join(''));

      this.toggleProfileFields();
    },

    submitPaymentProfile: function (profileId) {
      var name = document.getElementById('c_pay_name').value.trim();
      if (!name) { toast('Enter a profile name'); return; }
      var tp = document.getElementById('c_pay_type').value;
      var data = loadPresets();
      var existing = profileId ? data.payments.find(function (x) { return x.id === profileId; }) : null;

      var obj = {
        id: profileId || ('PAY_' + Date.now()),
        name: name,
        type: tp,
        holder: document.getElementById('c_pay_holder').value.trim(),
        bank: tp === 'indian'
          ? document.getElementById('c_pay_bank_ind').value.trim()
          : (tp === 'ach' ? document.getElementById('c_pay_bank_ach').value.trim() : ''),
        routing: tp === 'ach' ? document.getElementById('c_pay_routing').value.trim() : '',
        account: tp === 'indian'
          ? document.getElementById('c_pay_acct_ind').value.trim()
          : (tp === 'ach' ? document.getElementById('c_pay_acct_ach').value.trim() : ''),
        acctType: tp === 'ach' ? document.getElementById('c_pay_accttype').value.trim() : '',
        noFedwire: tp === 'ach' ? document.getElementById('c_pay_nofed').checked : false,
        wiseNote: tp === 'ach' ? document.getElementById('c_pay_wise').value.trim() : '',
        ifsc: tp === 'indian' ? document.getElementById('c_pay_ifsc').value.trim().toUpperCase() : '',
        upi: tp === 'indian'
          ? document.getElementById('c_pay_upi_ind').value.trim()
          : (tp === 'custom' ? document.getElementById('c_pay_link').value.trim() : ''),
        customDetails: tp === 'custom' ? document.getElementById('c_pay_custom').value.trim() : '',
        isDefault: existing ? Boolean(existing.isDefault) : false
      };

      var idx = data.payments.findIndex(function (x) { return x.id === obj.id; });
      if (idx >= 0) data.payments[idx] = obj;
      else data.payments.push(obj);
      savePresets(data);
      closeModal();

      // If this is the currently active profile, re-apply it so PDF updates immediately
      if ((window.state && window.state.paymentProfileId === obj.id) || obj.isDefault) {
        applyPaymentProfile(obj.id, true);
      }
      renderPaymentProfilesPane();
      renderComposerControls();
      toast('Payment profile saved');
    },

    setDefaultPayment: function (profileId) {
      var data = loadPresets();
      data.payments.forEach(function (p) { p.isDefault = (p.id === profileId); });
      savePresets(data);
      applyPaymentProfile(profileId, true);
      renderPaymentProfilesPane();
      toast('Default payment profile updated');
    },

    deletePaymentProfile: async function (profileId) {
      var ok = await askConfirm('Delete Payment Profile?', 'Remove this payment profile?', 'Delete', true);
      if (!ok) return;
      var data = loadPresets();
      data.payments = data.payments.filter(function (x) { return x.id !== profileId; });
      if (data.payments.length && !data.payments.some(function (p) { return p.isDefault; })) {
        data.payments[0].isDefault = true;
      }
      savePresets(data);
      if (data.payments.length) applyPaymentProfile(data.payments[0].id, true);
      renderPaymentProfilesPane();
      renderComposerControls();
      toast('Payment profile removed');
    }
  };

  window.RichmanV2C = RichmanV2C;

  /* ==================== 10. BOOT ==================== */
  function boot(tries) {
    if (window.__RA_V2_PHASEB__ && document.getElementById('v2b-terms-card') && document.getElementById('screen-setup')) {
      wrapInvoiceRender();
      mountComposerSlots();
      mountSetupHubPresets();
      hookBackupAndTeamSync();
      renderProfilePayBox();
    } else if (tries < 90) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);
})();
