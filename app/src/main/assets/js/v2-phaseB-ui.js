/**
 * Richman Accounts — V2 Phase B Redesigned Daily UI & Setup Hub (v1.2.0)
 * Add ONE line at the very end of index.html (right before </body>):
 *   <script src="js/v2-phaseB-ui.js"></script>
 */
(function () {
  if (window.__RA_V2_PHASEB__) return;
  window.__RA_V2_PHASEB__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseB.css';
  document.head.appendChild(css);

  var MAIN_TABS = ['register', 'clients', 'money', 'itr'];
  var SUB_SCREENS = ['editor', 'preview', 'setup', 'cloud', 'updates'];
  var currentScreen = 'register';
  var prevBeforePreview = 'register';
  var activeSetupPane = 'menu'; // menu | business | payment | stamp | defaults

  function toast(msg) {
    if (typeof window.notify === 'function') window.notify(msg);
    else console.log(msg);
  }

  function safeEsc(v) {
    return typeof window.esc === 'function'
      ? window.esc(v)
      : String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ==================== 1. EXTEND STATE FOR GSTIN & PAN ==================== */
  function ensureTaxDefaults() {
    if (typeof window.state !== 'object' || !window.state) return;
    if (window.state.gstin === undefined) window.state.gstin = '';
    if (window.state.pan === undefined) window.state.pan = '';
    if (window.state.t_gstin === undefined) window.state.t_gstin = false;
    if (window.state.t_pan === undefined) window.state.t_pan = false;
  }

  function hydrateExtraFields() {
    ensureTaxDefaults();
    var s = window.state || {};
    var gEl = document.getElementById('f_gstin');
    var pEl = document.getElementById('f_pan');
    var tgEl = document.getElementById('t_gstin');
    var tpEl = document.getElementById('t_pan');
    if (gEl) gEl.value = s.gstin || '';
    if (pEl) pEl.value = s.pan || '';
    if (tgEl) tgEl.checked = Boolean(s.t_gstin);
    if (tpEl) tpEl.checked = Boolean(s.t_pan);
    syncLangButtonsUI();
    updateMiniStampPreview();
  }

  function syncExtraTaxFields() {
    ensureTaxDefaults();
    var gEl = document.getElementById('f_gstin');
    var pEl = document.getElementById('f_pan');
    var tgEl = document.getElementById('t_gstin');
    var tpEl = document.getElementById('t_pan');
    if (gEl) window.state.gstin = gEl.value.trim().toUpperCase();
    if (pEl) window.state.pan = pEl.value.trim().toUpperCase();
    if (tgEl) window.state.t_gstin = tgEl.checked;
    if (tpEl) window.state.t_pan = tpEl.checked;
    if (typeof window.persistState === 'function') window.persistState();
    if (typeof window.renderInvoice === 'function') window.renderInvoice();
  }

  function wrapRenderAndHydrate() {
    // 1. Wrap renderInvoice to append GSTIN / PAN cleanly on the invoice header
    if (typeof window.renderInvoice === 'function' && !window.renderInvoice.__v2bWrapped) {
      var prevRender = window.renderInvoice;
      var wrappedRender = function () {
        prevRender();
        var s = window.state || {};
        var meta = document.querySelector('#invoice-sheet .inv-brand-meta');
        if (meta) {
          var parts = [];
          if (s.t_gstin && s.gstin) parts.push('GSTIN: ' + safeEsc(s.gstin));
          if (s.t_pan && s.pan) parts.push('PAN: ' + safeEsc(s.pan));
          if (parts.length) {
            var existing = meta.querySelector('.v2b-tax-line');
            if (!existing) {
              var span = document.createElement('div');
              span.className = 'v2b-tax-line';
              span.style.marginTop = '2px';
              span.style.fontWeight = '600';
              span.style.color = '#27272a';
              span.innerHTML = parts.join(' · ');
              meta.appendChild(span);
            } else {
              existing.innerHTML = parts.join(' · ');
            }
          }
        }
        updateMiniStampPreview();
      };
      wrappedRender.__v2bWrapped = true;
      window.renderInvoice = wrappedRender;
    }

    // 2. Wrap hydrateForm so extra GSTIN/PAN fields & lang buttons always stay synced
    if (typeof window.hydrateForm === 'function' && !window.hydrateForm.__v2bWrapped) {
      var prevHydrate = window.hydrateForm;
      var wrappedHydrate = function () {
        prevHydrate();
        hydrateExtraFields();
      };
      wrappedHydrate.__v2bWrapped = true;
      window.hydrateForm = wrappedHydrate;
    }

    // 3. Wrap setLang so inline composer & preview lang pills stay highlighted
    if (typeof window.setLang === 'function' && !window.setLang.__v2bWrapped) {
      var prevSetLang = window.setLang;
      var wrappedSetLang = function (l) {
        prevSetLang(l);
        syncLangButtonsUI();
      };
      wrappedSetLang.__v2bWrapped = true;
      window.setLang = wrappedSetLang;
    }
  }

  function syncLangButtonsUI() {
    var lang = (window.state && window.state.lang) || 'dual';
    document.querySelectorAll('.v2b-lang-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-lang') === lang);
    });
  }

  function buildInlineLangHtml() {
    return (
      '<div class="v2b-inline-lang">' +
      '  <button type="button" class="v2b-lang-btn" data-lang="en" onclick="setLang(\'en\')">EN</button>' +
      '  <button type="button" class="v2b-lang-btn" data-lang="es" onclick="setLang(\'es\')">ES</button>' +
      '  <button type="button" class="v2b-lang-btn" data-lang="dual" onclick="setLang(\'dual\')">EN+ES</button>' +
      '</div>'
    );
  }

  function updateMiniStampPreview() {
    var box = document.getElementById('v2b-mini-stamp');
    if (!box || typeof window.buildVectorStamp !== 'function' || !window.state) return;
    var s = window.state;
    box.innerHTML =
      '<div class="inv-stamp-layer" style="margin:0 auto;">' +
      window.buildVectorStamp() +
      '<div class="inv-sig-text" style="font-family:' + safeEsc(s.sigfont) + ';">' + safeEsc(s.signame) + '</div>' +
      '</div>' +
      '<div style="font-size:11px;color:#71717a;margin-top:4px;">Live Vector Stamp Preview</div>';
  }

  /* ==================== 2. CLEAN TOPBAR & 4-TAB BOTTOM NAV ==================== */
  function rebuildTopbarAndNav() {
    document.body.classList.add('v2b-active');

    var topbar = document.querySelector('.topbar');
    if (topbar && !document.getElementById('v2b-top-right')) {
      topbar.classList.add('v2b-topbar');
      var right = document.createElement('div');
      right.id = 'v2b-top-right';
      right.className = 'v2b-top-right';
      right.innerHTML =
        '<button type="button" class="v2b-sync-chip" id="v2b-sync-chip" onclick="RichmanV2B.openCloudFromTop()">' +
        '  <span class="p2-sync-dot" id="v2b-sync-dot"></span>' +
        '  <span id="v2b-sync-txt">Local</span>' +
        '</button>' +
        '<button type="button" class="v2b-setup-btn" id="v2b-setup-btn" onclick="RichmanV2B.openSetupHub(\'menu\')">' +
        '  <span>&#9881; Setup</span>' +
        '</button>';
      topbar.appendChild(right);
    }

    var nav = document.querySelector('.bottom-nav');
    if (nav) {
      nav.classList.remove('p2-nav-5');
      nav.classList.add('v2b-nav-4');
      nav.innerHTML =
        '<button id="nav-register" class="active" onclick="openTab(\'register\')">' +
        '  <span class="v2b-nav-ico">&#128196;</span><span>Invoices</span><span class="dot"></span>' +
        '</button>' +
        '<button id="nav-clients" onclick="openTab(\'clients\')">' +
        '  <span class="v2b-nav-ico">&#128101;</span><span>Clients</span><span class="dot"></span>' +
        '</button>' +
        '<button id="nav-money" onclick="openTab(\'money\')">' +
        '  <span class="v2b-nav-ico">&#8377;</span><span>Money</span><span class="dot"></span>' +
        '</button>' +
        '<button id="nav-itr" onclick="openTab(\'itr\')">' +
        '  <span class="v2b-nav-ico">&#128202;</span><span>ITR</span><span class="dot"></span>' +
        '  <span id="v2b-itr-badge" class="v2b-nav-badge">0</span>' +
        '</button>';
    }
  }

  function updateStatusIndicators() {
    var DB = window.RichmanDB;
    if (!DB) return;
    DB.updateStatus();

    var dot = document.getElementById('v2b-sync-dot');
    var txt = document.getElementById('v2b-sync-txt');
    if (dot && txt) {
      dot.className = 'p2-sync-dot ' + DB.status;
      var qLen = DB.getQueue().length;
      if (DB.status === 'synced') txt.textContent = 'Synced';
      else if (DB.status === 'syncing') txt.textContent = 'Syncing';
      else if (DB.status === 'pending') txt.textContent = 'Queue (' + qLen + ')';
      else txt.textContent = 'Local';
    }

    var badge = document.getElementById('v2b-itr-badge');
    if (badge) {
      var pending = DB.getPayments().filter(function (p) {
        return DB.isEfiraPending ? DB.isEfiraPending(p) : (p.efiraStatus !== 'Attached');
      }).length;
      badge.textContent = String(pending);
      badge.classList.toggle('show', pending > 0);
    }
  }

  /* ==================== 3. HOME SCREEN (INVOICES) HERO ==================== */
  function enhanceInvoicesHome() {
    var reg = document.getElementById('screen-register');
    if (!reg || document.getElementById('v2b-home-hero')) return;

    var hero = document.createElement('div');
    hero.id = 'v2b-home-hero';
    hero.className = 'v2b-home-hero';
    hero.innerHTML =
      '<div>' +
      '  <div class="v2b-home-title">Documents</div>' +
      '  <div class="v2b-home-sub" id="v2b-home-brand-sub">Invoices, Proformas &amp; Receipts</div>' +
      '</div>' +
      '<button type="button" class="v2b-new-inv-btn" onclick="RichmanV2B.createNewDocument(\'invoice\')">+ New Invoice</button>';
    reg.insertBefore(hero, reg.firstChild);

    var docStrip = document.createElement('div');
    docStrip.id = 'v173-doc-strip';
    docStrip.className = 'v173-doc-strip';
    docStrip.innerHTML =
      '<button type="button" class="v173-doc-btn" onclick="RichmanV2B.createNewDocument(\'proforma\')"><span class="v173-doc-dot pf"></span>+ New Proforma</button>' +
      '<button type="button" class="v173-doc-btn" onclick="RichmanV2B.createNewDocument(\'receipt\')"><span class="v173-doc-dot rcp"></span>+ New Receipt</button>';
    hero.insertAdjacentElement('afterend', docStrip);
  }

  /* ==================== 4. BUILD SETUP HUB & RELOCATE ONE-TIME CARDS ==================== */
  function buildSetupHubAndRefactorEditor() {
    var editor = document.getElementById('screen-editor');
    var nav = document.querySelector('.bottom-nav');
    if (!editor || !nav || document.getElementById('screen-setup')) return;

    // Collect Phase 1's 7 direct cards inside #screen-editor BEFORE moving them
    var editorCards = Array.prototype.filter.call(editor.children, function (el) {
      return el.classList && el.classList.contains('card');
    });
    // Expected order from Phase 1:
    // 0: Brand & Saved Header
    // 1: Voucher & Compliance
    // 2: Client Details
    // 3: Line Items
    // 4: Payment Details (Infinity ACH + Wise + Terms/Notes)
    // 5: Vector Stamp & Typed Signature
    // 6: Toggleable Visibility
    var cardBrand    = editorCards[0];
    var cardVoucher  = editorCards[1];
    var cardClient   = editorCards[2];
    var cardItems    = editorCards[3];
    var cardPayment  = editorCards[4];
    var cardStamp    = editorCards[5];
    var cardToggles  = editorCards[6];

    // Tag old "Preview Luxury PDF" button so CSS hides it (replaced by sticky bar)
    Array.prototype.forEach.call(editor.children, function (el) {
      if (el.tagName === 'BUTTON' && el.classList.contains('btn-primary')) {
        el.id = 'v2b-old-preview-btn';
      }
    });

    // Create #screen-setup right before .bottom-nav
    var setupScr = document.createElement('div');
    setupScr.id = 'screen-setup';
    setupScr.className = 'screen p2-screen';
    setupScr.innerHTML =
      // TOP SUBHEAD FOR SETUP HUB / SUB-PANES
      '<div class="v2b-subhead">' +
      '  <button type="button" class="v2b-back-btn" id="v2b-setup-back" onclick="RichmanV2B.handleSetupBack()">&#8592; Back</button>' +
      '  <div class="v2b-subhead-title" id="v2b-setup-title">Setup Hub</div>' +
      '  <button type="button" class="p2-btn-sm p2-btn-dark" onclick="saveDefaults()">Save</button>' +
      '</div>' +

      // PANE: MENU
      '<div id="v2b-pane-menu" class="v2b-setup-pane active">' +
      '  <div class="v2b-hub-banner">' +
      '    <div class="v2b-hub-banner-k">One-Time Configuration</div>' +
      '    <div class="v2b-hub-banner-t">Richman Accounts Setup</div>' +
      '    <div class="v2b-hub-banner-s">Configure your business profile, GSTIN/PAN, payment details, vector stamp, and Google Sheet sync once — keep your daily invoicing fast and clutter-free.</div>' +
      '  </div>' +
      '  <div class="v2b-menu-list">' +
      '    <button type="button" class="v2b-menu-item" onclick="RichmanV2B.openSetupHub(\'business\')">' +
      '      <div class="v2b-menu-left"><span class="v2b-menu-ico">&#127970;</span><div><div class="v2b-menu-title">Business Profile &amp; Tax IDs</div><div class="v2b-menu-desc">Studio name, proprietor, address, GSTIN, PAN &amp; SAC code</div></div></div>' +
      '      <span class="v2b-menu-arrow">&#8250;</span>' +
      '    </button>' +
      '    <button type="button" class="v2b-menu-item" onclick="RichmanV2B.openSetupHub(\'payment\')">' +
      '      <div class="v2b-menu-left"><span class="v2b-menu-ico">&#127974;</span><div><div class="v2b-menu-title">Payment Methods</div><div class="v2b-menu-desc">Infinity US ACH bank details &amp; Wise fallback note</div></div></div>' +
      '      <span class="v2b-menu-arrow">&#8250;</span>' +
      '    </button>' +
      '    <button type="button" class="v2b-menu-item" onclick="RichmanV2B.openSetupHub(\'stamp\')">' +
      '      <div class="v2b-menu-left"><span class="v2b-menu-ico">&#9998;</span><div><div class="v2b-menu-title">Vector Stamp &amp; Signature</div><div class="v2b-menu-desc">Authorized signatory name, seal shape, ink &amp; cursive font</div></div></div>' +
      '      <span class="v2b-menu-arrow">&#8250;</span>' +
      '    </button>' +
      '    <button type="button" class="v2b-menu-item" onclick="RichmanV2B.openSetupHub(\'defaults\')">' +
      '      <div class="v2b-menu-left"><span class="v2b-menu-ico">&#9881;</span><div><div class="v2b-menu-title">Invoice Visibility &amp; Defaults</div><div class="v2b-menu-desc">Toggle GSTIN/PAN, export box, advance split, stamp &amp; footer</div></div></div>' +
      '      <span class="v2b-menu-arrow">&#8250;</span>' +
      '    </button>' +
      '    <button type="button" class="v2b-menu-item" onclick="openTab(\'cloud\')">' +
      '      <div class="v2b-menu-left"><span class="v2b-menu-ico">&#9729;</span><div><div class="v2b-menu-title">Cloud Sync, Team Access &amp; Backup</div><div class="v2b-menu-desc">1-link Google Sheet, 60s guide, team sharing &amp; sheet lock</div></div></div>' +
      '      <span class="v2b-menu-arrow">&#8250;</span>' +
      '    </button>' +
      '    <button type="button" class="v2b-menu-item" onclick="openTab(\'updates\')">' +
      '      <div class="v2b-menu-left"><span class="v2b-menu-ico">&#8635;</span><div><div class="v2b-menu-title">App Updates &amp; Version Rollback</div><div class="v2b-menu-desc">GitHub Releases installer &amp; rollback backup keys</div></div></div>' +
      '      <span class="v2b-menu-arrow">&#8250;</span>' +
      '    </button>' +
      '  </div>' +
      '</div>' +

      // SUB-PANES
      '<div id="v2b-pane-business" class="v2b-setup-pane"></div>' +
      '<div id="v2b-pane-payment" class="v2b-setup-pane"></div>' +
      '<div id="v2b-pane-stamp" class="v2b-setup-pane"></div>' +
      '<div id="v2b-pane-defaults" class="v2b-setup-pane"></div>';

    nav.parentNode.insertBefore(setupScr, nav);

    // Move Card 1 (Brand) into Setup -> Business + add GSTIN, PAN & relocate SAC/TaxID here
    var paneBusiness = document.getElementById('v2b-pane-business');
    if (cardBrand && paneBusiness) {
      var bt = cardBrand.querySelector('.card-title span');
      if (bt) bt.textContent = 'Business Profile & Header';
      paneBusiness.appendChild(cardBrand);

      // Add Tax Identification card (GSTIN, PAN + move SAC/TaxID from Voucher card)
      var taxCard = document.createElement('div');
      taxCard.className = 'card';
      taxCard.innerHTML =
        '<div class="card-title"><span>Indian Tax &amp; Export IDs (Optional)</span></div>' +
        '<div class="grid-2">' +
        '  <div class="field"><label>GSTIN (Optional)</label><input id="f_gstin" placeholder="22AAAAA0000A1Z5" oninput="RichmanV2B.syncExtraTaxFields()" /></div>' +
        '  <div class="field"><label>PAN Number (Optional)</label><input id="f_pan" placeholder="ABCDE1234F" oninput="RichmanV2B.syncExtraTaxFields()" /></div>' +
        '</div>' +
        '<div id="v2b-moved-sac-slot"></div>';
      paneBusiness.appendChild(taxCard);

      // Move SAC + TaxID row out of daily Voucher card into Tax IDs card
      var fSac = document.getElementById('f_sac');
      if (fSac) {
        var sacRow = fSac.closest('.grid-2');
        var sacSlot = document.getElementById('v2b-moved-sac-slot');
        if (sacRow && sacSlot) sacSlot.appendChild(sacRow);
      }
    }

    // Move Card 5 (Payment Details) into Setup -> Payment, while keeping Terms & Notes in Daily Composer
    var panePayment = document.getElementById('v2b-pane-payment');
    var notesFieldWrap = null;
    if (cardPayment && panePayment) {
      var fNotes = document.getElementById('f_notes');
      if (fNotes) notesFieldWrap = fNotes.closest('.field');

      var pt = cardPayment.querySelector('.card-title');
      if (pt) pt.textContent = 'Primary Payment Details (ACH + Wise)';
      panePayment.appendChild(cardPayment);
    }

    // Move Card 6 (Vector Stamp & Signature) into Setup -> Stamp + add live preview
    var paneStamp = document.getElementById('v2b-pane-stamp');
    if (cardStamp && paneStamp) {
      var st = cardStamp.querySelector('.card-title');
      if (st) st.textContent = 'Vector Stamp & Typed Signature';
      var prevDiv = document.createElement('div');
      prevDiv.id = 'v2b-mini-stamp';
      prevDiv.className = 'v2b-stamp-preview-box';
      cardStamp.appendChild(prevDiv);
      paneStamp.appendChild(cardStamp);
    }

    // Move Card 7 (Toggleable Visibility) into Setup -> Defaults + add GSTIN & PAN toggles
    var paneDefaults = document.getElementById('v2b-pane-defaults');
    if (cardToggles && paneDefaults) {
      var tt = cardToggles.querySelector('.card-title');
      if (tt) tt.textContent = 'Invoice Display Toggles';

      var gstToggle = document.createElement('div');
      gstToggle.className = 'toggle-row';
      gstToggle.innerHTML = '<span>Show GSTIN on Invoice</span><input id="t_gstin" type="checkbox" onchange="RichmanV2B.syncExtraTaxFields()" />';

      var panToggle = document.createElement('div');
      panToggle.className = 'toggle-row';
      panToggle.innerHTML = '<span>Show PAN on Invoice</span><input id="t_pan" type="checkbox" onchange="RichmanV2B.syncExtraTaxFields()" />';

      var firstToggle = cardToggles.querySelector('.toggle-row');
      if (firstToggle && firstToggle.nextSibling) {
        cardToggles.insertBefore(gstToggle, firstToggle.nextSibling);
        cardToggles.insertBefore(panToggle, gstToggle.nextSibling);
      } else {
        cardToggles.appendChild(gstToggle);
        cardToggles.appendChild(panToggle);
      }

      var footerChk = cardToggles.querySelector('#t_footer');
      if (footerChk) {
        footerChk.checked = true;
        var footRow = footerChk.closest('.toggle-row');
        if (footRow) footRow.style.display = 'none';
      }
      if (window.state) window.state.t_footer = true;

      // V1.7.4 Financial Year (FY) & Auto-Rollover Card inside Setup -> Defaults
      var fyCard = document.createElement('div');
      fyCard.id = 'v174-setup-fy-card';
      fyCard.className = 'card';
      fyCard.innerHTML =
        '<div class="card-title"><span>Financial Year (FY) &amp; Rollover</span><span id="v174-fy-mode-badge" class="p2-tag p2-tag-paid">Auto</span></div>' +
        '<div class="field">' +
        '  <label>Active Working Financial Year</label>' +
        '  <select id="v174-fy-override-sel" onchange="RichmanV2B.setWorkingFyOverride(this.value)"></select>' +
        '</div>' +
        '<div style="font-size:11.5px;color:#52525b;line-height:1.45;">' +
        '  <strong>Auto mode</strong> automatically rolls invoices over to the new FY (e.g. <code>SM/27-28/001</code>) on April 1 and matches your Issue Date. Use manual override only if entering backdated March year-end bills in early April.' +
        '</div>';
      paneDefaults.appendChild(fyCard);
      paneDefaults.appendChild(cardToggles);
    }

    // ==================== POLISH THE FOCUSED 4-CARD DAILY COMPOSER ====================
    // Relabel remaining 3 cards cleanly (1. Voucher & Dates, 2. Client, 3. Line Items)
    if (cardVoucher) {
      var vt = cardVoucher.querySelector('.card-title span');
      if (vt) vt.textContent = '1. Voucher, Dates & Currency';
    }
    if (cardClient) {
      var ct = cardClient.querySelector('.card-title');
      if (ct) ct.textContent = '2. Client Details';
    }
    if (cardItems) {
      var it = cardItems.querySelector('.card-title span');
      if (it) it.textContent = '3. Line Items & Pricing';
    }

    // Add Card 4: Terms & Notes (per-invoice) + shortcut to Setup Hub
    var termsCard = document.createElement('div');
    termsCard.className = 'card';
    termsCard.id = 'v2b-terms-card';
    termsCard.innerHTML = '<div class="card-title"><span>4. Terms &amp; Payment Notes</span></div>';
    if (notesFieldWrap) termsCard.appendChild(notesFieldWrap);
    editor.appendChild(termsCard);

    var setupShortcut = document.createElement('div');
    setupShortcut.className = 'v2b-setup-link-card';
    setupShortcut.onclick = function () { RichmanV2B.openSetupHub('menu'); };
    setupShortcut.innerHTML =
      '<span>Edit Business Profile, GSTIN/PAN, ACH Details, or Vector Stamp</span>' +
      '<strong>&#9881; Setup &rarr;</strong>';
    editor.appendChild(setupShortcut);

    // Add Composer Top Header Bar (<- Invoices | New / Edit | EN/ES/Dual)
    var compHead = document.createElement('div');
    compHead.id = 'v2b-composer-head';
    compHead.className = 'v2b-subhead';
    compHead.innerHTML =
      '<button type="button" class="v2b-back-btn" onclick="openTab(\'register\')">&#8592; Invoices</button>' +
      '<div class="v2b-subhead-title">Composer</div>' +
      buildInlineLangHtml();
    editor.insertBefore(compHead, editor.firstChild);

    // Sticky Bottom Action Bar for Composer (Save Invoice | Preview & Download)
    var compBar = document.createElement('div');
    compBar.id = 'v2b-composer-bar';
    compBar.className = 'v2b-composer-bar';
    compBar.innerHTML =
      '<button type="button" class="btn-outline" onclick="RichmanP2.saveCurrentInvoice()">Save Invoice</button>' +
      '<button type="button" class="btn-primary" onclick="RichmanV2B.previewFromComposer()">Preview &amp; Download</button>';
    document.body.appendChild(compBar);

    // Add Sub-Headers to Preview, Cloud Sync, and Updates screens
    var prevScr = document.getElementById('screen-preview');
    if (prevScr && !document.getElementById('v2b-preview-head')) {
      var pHead = document.createElement('div');
      pHead.id = 'v2b-preview-head';
      pHead.className = 'v2b-subhead';
      pHead.innerHTML =
        '<button type="button" class="v2b-back-btn" onclick="RichmanV2B.backFromPreview()">&#8592; Back</button>' +
        '<div class="v2b-subhead-title">Invoice Preview</div>' +
        buildInlineLangHtml();
      prevScr.insertBefore(pHead, prevScr.firstChild);
    }

    var cloudScr = document.getElementById('screen-cloud');
    if (cloudScr && !document.getElementById('v2b-cloud-head')) {
      var cHead = document.createElement('div');
      cHead.id = 'v2b-cloud-head';
      cHead.className = 'v2b-subhead';
      cHead.innerHTML =
        '<button type="button" class="v2b-back-btn" onclick="RichmanV2B.openSetupHub(\'menu\')">&#8592; Setup</button>' +
        '<div class="v2b-subhead-title">Cloud Sync &amp; Team</div>' +
        '<span style="width:46px;"></span>';
      cloudScr.insertBefore(cHead, cloudScr.firstChild);
    }

    var updScr = document.getElementById('screen-updates');
    if (updScr && !document.getElementById('v2b-updates-head')) {
      var uHead = document.createElement('div');
      uHead.id = 'v2b-updates-head';
      uHead.className = 'v2b-subhead';
      uHead.innerHTML =
        '<button type="button" class="v2b-back-btn" onclick="RichmanV2B.openSetupHub(\'menu\')">&#8592; Setup</button>' +
        '<div class="v2b-subhead-title">Updates &amp; Rollback</div>' +
        '<span style="width:46px;"></span>';
      updScr.insertBefore(uHead, updScr.firstChild);
    }
  }

  /* ==================== 5. UNIFIED NAVIGATION ROUTER ==================== */
  function installRouter() {
    var prevOpenTab = window.openTab;

    window.openTab = function (tab) {
      if (tab === 'preview' && currentScreen !== 'preview') {
        prevBeforePreview = currentScreen;
      }
      currentScreen = tab;

      // Toggle Setup screen explicitly alongside all existing screens
      var setupScr = document.getElementById('screen-setup');
      if (setupScr) setupScr.classList.toggle('active', tab === 'setup');

      if (typeof prevOpenTab === 'function') {
        prevOpenTab(tab);
      }

      // Ensure setup stays active if requested (prevOpenTab doesn't know about 'setup')
      if (tab === 'setup' && setupScr) {
        document.querySelectorAll('.screen').forEach(function (s) {
          s.classList.toggle('active', s.id === 'screen-setup');
        });
      }

      // Toggle subscreen mode (hides bottom nav on Composer, Preview, Setup, Cloud, Updates)
      var isSub = SUB_SCREENS.indexOf(tab) >= 0;
      document.body.classList.toggle('v2b-subscreen', isSub);

      // Show sticky composer action bar ONLY on Editor
      var compBar = document.getElementById('v2b-composer-bar');
      if (compBar) compBar.classList.toggle('show', tab === 'editor');

      // Highlight Setup button when inside Setup, Cloud, or Updates
      var setupBtn = document.getElementById('v2b-setup-btn');
      if (setupBtn) {
        setupBtn.classList.toggle('active', tab === 'setup' || tab === 'cloud' || tab === 'updates');
      }

      // Update Home subtitle with active brand name
      if (tab === 'register') {
        var sub = document.getElementById('v2b-home-brand-sub');
        if (sub && window.state && window.state.brand) {
          sub.textContent = window.state.brand + ' · Bills, advances & PDFs';
        }
      }

      // Keep active nav button synced for the 4 main tabs
      MAIN_TABS.forEach(function (t) {
        var b = document.getElementById('nav-' + t);
        if (b) b.classList.toggle('active', t === tab);
      });

      syncLangButtonsUI();
      updateStatusIndicators();
    };

    // Clean Android hardware back stack
    window.handleAndroidBack = function () {
      var dlg = document.getElementById('v2a-dialog');
      if (dlg && dlg.classList.contains('open')) {
        var cancelBtn = document.getElementById('v2a-dlg-cancel');
        if (cancelBtn) cancelBtn.click();
        return true;
      }
      var modal = document.getElementById('p2-modal');
      if (modal && modal.classList.contains('open')) {
        if (window.RichmanP2) window.RichmanP2.closeModal();
        return true;
      }
      if (currentScreen === 'preview') {
        RichmanV2B.backFromPreview();
        return true;
      }
      if (currentScreen === 'editor') {
        window.openTab('register');
        return true;
      }
      if (currentScreen === 'cloud' || currentScreen === 'updates') {
        RichmanV2B.openSetupHub('menu');
        return true;
      }
      if (currentScreen === 'setup') {
        if (activeSetupPane !== 'menu') {
          RichmanV2B.openSetupHub('menu');
        } else {
          window.openTab('register');
        }
        return true;
      }
      if (currentScreen !== 'register') {
        window.openTab('register');
        return true;
      }
      return false;
    };
  }

  /* ==================== 6. PUBLIC API ==================== */
  var SETUP_TITLES = {
    menu: 'Setup Hub',
    business: 'Business & Tax IDs',
    payment: 'Payment Methods',
    stamp: 'Stamp & Signature',
    defaults: 'Visibility & Defaults'
  };

  var RichmanV2B = {
    syncExtraTaxFields: syncExtraTaxFields,

    refreshSetupFyCard: function () {
      var DB = window.RichmanDB;
      var sel = document.getElementById('v174-fy-override-sel');
      var badge = document.getElementById('v174-fy-mode-badge');
      if (!DB || !sel) return;
      var curAutoFy = DB.computeFY();
      var ov = DB.getWorkingFYOverride ? DB.getWorkingFYOverride() : '';
      var fys = DB.getAvailableFYs ? DB.getAvailableFYs(true) : [curAutoFy];
      sel.innerHTML =
        '<option value=""' + (!ov ? ' selected' : '') + '>Auto (Current IST FY — ' + safeEsc(curAutoFy) + ')</option>' +
        fys.map(function (f) {
          return '<option value="' + safeEsc(f) + '"' + (f === ov ? ' selected' : '') + '>Manual Override: ' + safeEsc(f) + '</option>';
        }).join('');
      if (badge) {
        badge.textContent = ov ? ('Manual: ' + ov) : ('Auto · ' + curAutoFy);
        badge.className = 'p2-tag ' + (ov ? 'p2-tag-partial' : 'p2-tag-paid');
      }
    },

    setWorkingFyOverride: function (val) {
      var DB = window.RichmanDB;
      if (!DB || !DB.setWorkingFYOverride) return;
      var activeFy = DB.setWorkingFYOverride(val);
      this.refreshSetupFyCard();
      toast(val ? ('Working FY locked to ' + activeFy) : ('Working FY set to Auto (' + activeFy + ')'));
    },

    createNewInvoice: function () {
      this.createNewDocument('invoice');
    },

    createNewDocument: function (docType) {
      var tp = (docType === 'proforma' || docType === 'receipt') ? docType : 'invoice';
      if (window.RichmanP2 && typeof window.RichmanP2.newBlankInvoice === 'function') {
        window.RichmanP2.newBlankInvoice(tp);
      } else if (window.state) {
        window.state.doctype = tp;
        if (typeof window.hydrateForm === 'function') window.hydrateForm();
      }
      var titleEl = document.querySelector('#v2b-composer-head .v2b-subhead-title');
      if (titleEl) {
        titleEl.textContent = tp === 'proforma' ? 'New Proforma' : (tp === 'receipt' ? 'New Receipt' : 'New Invoice');
      }
      window.openTab('editor');
    },

    previewFromComposer: function () {
      if (typeof window.renderInvoice === 'function') window.renderInvoice();
      window.openTab('preview');
    },

    backFromPreview: function () {
      var target = (prevBeforePreview === 'editor' || prevBeforePreview === 'register')
        ? prevBeforePreview
        : 'register';
      window.openTab(target);
    },

    openCloudFromTop: function () {
      window.openTab('cloud');
    },

    openSetupHub: function (pane) {
      activeSetupPane = pane || 'menu';
      window.openTab('setup');

      ['menu', 'business', 'payment', 'stamp', 'defaults'].forEach(function (p) {
        var el = document.getElementById('v2b-pane-' + p);
        if (el) el.classList.toggle('active', p === activeSetupPane);
      });

      var titleEl = document.getElementById('v2b-setup-title');
      var backEl = document.getElementById('v2b-setup-back');
      if (titleEl) titleEl.textContent = SETUP_TITLES[activeSetupPane] || 'Setup Hub';
      if (backEl) backEl.innerHTML = activeSetupPane === 'menu' ? '&#8592; Home' : '&#8592; Setup';

      if (activeSetupPane === 'stamp') updateMiniStampPreview();
      if (activeSetupPane === 'defaults') this.refreshSetupFyCard();
      window.scrollTo(0, 0);
    },

    handleSetupBack: function () {
      if (activeSetupPane !== 'menu') {
        this.openSetupHub('menu');
      } else {
        window.openTab('register');
      }
    }
  };

  window.RichmanV2B = RichmanV2B;

  /* ==================== 7. BOOT ==================== */
  function boot(tries) {
    if (window.RichmanDB && window.RichmanP2 && window.__RA_V2_PHASEA__ && document.getElementById('screen-itr')) {
      ensureTaxDefaults();
      wrapRenderAndHydrate();
      rebuildTopbarAndNav();
      enhanceInvoicesHome();
      buildSetupHubAndRefactorEditor();
      installRouter();
      hydrateExtraFields();

      window.RichmanDB.onChange(updateStatusIndicators);
      updateStatusIndicators();

      // Launch directly onto clean Invoices Home screen & fade out launch curtain
      window.openTab('register');
      if (typeof window.__raDismissBootSplash === 'function') {
        requestAnimationFrame(function () { window.__raDismissBootSplash(); });
      }
    } else if (tries < 80) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);
})();
