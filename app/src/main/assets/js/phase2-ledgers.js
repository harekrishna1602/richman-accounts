/**
 * Richman Accounts — Phase 2 UI Module
 * Auto-mounts Register, Client Directory, Payments & e-FIRA, Expenses, and Cloud Sync
 * cleanly on top of Phase 1 index.html without rewriting Phase 1 files.
 */
(function () {
  var DB = window.RichmanDB;
  if (!DB) return;

  var uiState = {
    activeInvoiceId: null,
    activeClientId: '',
    regFilter: 'ALL',
    regSearch: '',
    cliSearch: '',
    moneyTab: 'payments', // payments | expenses
    payFilter: 'ALL',     // ALL | PENDING_FIRA
    modalMode: null,
    modalTargetId: null
  };

  function safeEsc(v) {
    return typeof window.esc === 'function'
      ? window.esc(v)
      : String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(msg) {
    if (typeof window.notify === 'function') window.notify(msg);
    else alert(msg);
  }

  function fmtCur(amount, cur) {
    var map = { USD: '$', INR: '₹', EUR: '€', MXN: 'MX$', DOP: 'RD$' };
    var sym = map[cur || 'USD'] || '$';
    return sym + Number(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtInr(amount) {
    return '₹' + Number(amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function todayIso() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  /* ==================== MOUNT DOM SHELL ==================== */

  function mountShell() {
    // 1. Add Sync Status Pill inside Topbar
    var subEl = document.querySelector('.topbar .brand-sub');
    if (subEl && !document.getElementById('p2-sync-pill')) {
      var pill = document.createElement('span');
      pill.id = 'p2-sync-pill';
      pill.className = 'p2-sync-pill';
      pill.onclick = function () { window.openTab('cloud'); };
      pill.innerHTML = '<span class="p2-sync-dot" id="p2-sync-dot"></span><span id="p2-sync-txt">Local</span>';
      subEl.appendChild(pill);
    }

    // 2. Add Quick Client Picker + Save to Register bar at top of Editor
    var editorEl = document.getElementById('screen-editor');
    if (editorEl && !document.getElementById('p2-editor-bar')) {
      var bar = document.createElement('div');
      bar.id = 'p2-editor-bar';
      bar.className = 'p2-editor-bar';
      bar.innerHTML =
        '<select id="p2-quick-client" onchange="RichmanP2.applyClientToEditor(this.value)">' +
        '<option value="">Pick saved client...</option></select>' +
        '<button class="p2-btn-sm p2-btn-dark" onclick="RichmanP2.saveCurrentInvoice()">Save Invoice</button>' +
        '<button class="p2-btn-sm p2-btn-light" onclick="RichmanP2.newBlankInvoice()">New</button>';
      editorEl.insertBefore(bar, editorEl.firstChild);
    }

    // 3. Add Save to Register button inside Preview screen
    var previewEl = document.getElementById('screen-preview');
    if (previewEl && !document.getElementById('p2-preview-save')) {
      var saveWrap = document.createElement('div');
      saveWrap.id = 'p2-preview-save';
      saveWrap.className = 'p2-save-bar';
      saveWrap.style.marginBottom = '10px';
      saveWrap.innerHTML =
        '<button class="btn-outline" onclick="RichmanP2.saveCurrentInvoice()">Save / Update Invoice in Register &amp; Sheet</button>';
      var actionBar = previewEl.querySelector('.action-bar');
      if (actionBar) actionBar.insertAdjacentElement('afterend', saveWrap);
    }

    // 4. Inject New Screens before bottom nav
    var nav = document.querySelector('.bottom-nav');
    var container = document.createElement('div');
    container.innerHTML = [
      // SCREEN: REGISTER
      '<div id="screen-register" class="screen p2-screen">',
      '  <div id="p2-reg-fy-bar" class="p2-fy-bar"></div>',
      '  <div class="p2-kpi-strip" id="p2-reg-kpis"></div>',
      '  <input class="p2-search" id="p2-reg-search" placeholder="Search voucher #, client, company..." oninput="RichmanP2.setRegSearch(this.value)" />',
      '  <div class="p2-pills" id="p2-reg-pills"></div>',
      '  <div id="p2-reg-list"></div>',
      '</div>',

      // SCREEN: CLIENTS
      '<div id="screen-clients" class="screen p2-screen">',
      '  <div style="display:flex;gap:8px;margin-bottom:10px;">',
      '    <input class="p2-search" style="margin:0;flex:1;" id="p2-cli-search" placeholder="Search clients, WhatsApp, country..." oninput="RichmanP2.setCliSearch(this.value)" />',
      '    <button class="p2-btn-sm p2-btn-dark" onclick="RichmanP2.openClientModal(null)">+ Client</button>',
      '  </div>',
      '  <div id="p2-cli-list"></div>',
      '</div>',

      // SCREEN: MONEY (PAYMENTS & e-FIRA + EXPENSES)
      '<div id="screen-money" class="screen p2-screen">',
      '  <div class="p2-subtabs">',
      '    <button id="p2-mtab-payments" class="active" onclick="RichmanP2.setMoneyTab(\'payments\')">Payments &amp; e-FIRA</button>',
      '    <button id="p2-mtab-expenses" onclick="RichmanP2.setMoneyTab(\'expenses\')">Expenses (INR)</button>',
      '  </div>',
      '  <div id="p2-money-body"></div>',
      '</div>',

      // SCREEN: CLOUD SYNC & SETTINGS
      '<div id="screen-cloud" class="screen p2-screen">',
      '  <div class="card">',
      '    <div class="card-title"><span>1-Link Google Sheet &amp; Drive Sync</span><span id="p2-cloud-badge" style="color:#111"></span></div>',
      '    <p style="font-size:12px;color:#52525b;margin:0 0 12px;line-height:1.5;">Paste your deployed Google Apps Script Web App URL below. Richman Accounts auto-creates all 5 tabs and organizes PDFs into <strong>FY / Invoices</strong>, <strong>e-FIRA</strong>, and <strong>Expenses</strong> folders in your own Drive.</p>',
      '    <div class="field"><label>Google Apps Script Web App URL</label><input id="p2-cfg-url" placeholder="https://script.google.com/macros/s/.../exec" /></div>',
      '    <div class="field"><label>Google Drive Folder Link or ID (Optional)</label><input id="p2-cfg-folder" placeholder="Leave blank to auto-create Richman Accounts folder" /></div>',
      '    <div class="action-bar" style="margin-top:10px;">',
      '      <button class="btn-primary" onclick="RichmanP2.connectCloud()">Save &amp; Test Sync</button>',
      '      <button class="btn-outline" onclick="RichmanP2.syncNow()">Sync Queue Now</button>',
      '    </div>',
      '    <button class="btn-outline" style="margin-bottom:8px;" onclick="RichmanP2.pullCloud()">Pull All Data from Google Sheet</button>',
      '    <div id="p2-cloud-meta" style="font-size:11.5px;color:#52525b;line-height:1.55;"></div>',
      '  </div>',
      '  <div class="card">',
      '    <div class="card-title">App Updates &amp; Version Rollback</div>',
      '    <p style="font-size:12px;color:#52525b;margin:0 0 10px;">Check GitHub Releases for newer APKs or roll back to any previous version.</p>',
      '    <button class="btn-outline" onclick="openTab(\'updates\')">Open GitHub Updates &amp; Rollback →</button>',
      '  </div>',
      '</div>',

      // UNIVERSAL MODAL
      '<div id="p2-modal" class="p2-modal" onclick="if(event.target===this)RichmanP2.closeModal()">',
      '  <div class="p2-modal-card">',
      '    <div class="p2-modal-head">',
      '      <span class="p2-modal-title" id="p2-modal-title">Modal</span>',
      '      <button class="p2-close" onclick="RichmanP2.closeModal()">×</button>',
      '    </div>',
      '    <div id="p2-modal-body"></div>',
      '  </div>',
      '</div>'
    ].join('\n');

    while (container.firstChild) {
      nav.parentNode.insertBefore(container.firstChild, nav);
    }

    // 5. Upgrade Bottom Navigation to 5 Tabs
    nav.classList.add('p2-nav-5');
    nav.innerHTML = [
      '<button id="nav-editor" class="active" onclick="openTab(\'editor\')"><span>Editor</span><span class="dot"></span></button>',
      '<button id="nav-preview" onclick="openTab(\'preview\')"><span>PDF</span><span class="dot"></span></button>',
      '<button id="nav-register" onclick="openTab(\'register\')"><span>Register</span><span class="dot"></span></button>',
      '<button id="nav-clients" onclick="openTab(\'clients\')"><span>Clients</span><span class="dot"></span></button>',
      '<button id="nav-money" onclick="openTab(\'money\')"><span>Money</span><span class="dot"></span></button>'
    ].join('');
  }

  /* ==================== TAB ROUTING HOOK ==================== */

  var ALL_SCREENS = ['editor', 'preview', 'register', 'clients', 'money', 'cloud', 'updates'];
  var activeTab = 'editor';

  window.openTab = function (tab) {
    activeTab = tab;
    ALL_SCREENS.forEach(function (t) {
      var s = document.getElementById('screen-' + t);
      if (s) s.classList.toggle('active', t === tab);
      var n = document.getElementById('nav-' + t);
      if (n) n.classList.toggle('active', t === tab);
    });
    if (tab === 'preview' && typeof window.renderInvoice === 'function') window.renderInvoice();
    if (tab === 'updates' && typeof window.loadGithubReleases === 'function') window.loadGithubReleases(false);
    if (tab === 'register') renderRegister();
    if (tab === 'clients') renderClients();
    if (tab === 'money') renderMoney();
    if (tab === 'cloud') renderCloud();
    window.scrollTo(0, 0);
  };

  window.handleAndroidBack = function () {
    var modal = document.getElementById('p2-modal');
    if (modal && modal.classList.contains('open')) {
      RichmanP2.closeModal();
      return true;
    }
    if (activeTab === 'updates') {
      window.openTab('cloud');
      return true;
    }
    if (activeTab !== 'editor') {
      window.openTab('editor');
      return true;
    }
    return false;
  };

  /* ==================== SYNC PILL ==================== */

  function renderSyncPill() {
    DB.updateStatus();
    var dot = document.getElementById('p2-sync-dot');
    var txt = document.getElementById('p2-sync-txt');
    if (!dot || !txt) return;
    dot.className = 'p2-sync-dot ' + DB.status;
    var qLen = DB.getQueue().length;
    if (DB.status === 'synced') txt.textContent = 'Sheet Synced';
    else if (DB.status === 'syncing') txt.textContent = 'Syncing...';
    else if (DB.status === 'pending') txt.textContent = 'Pending (' + qLen + ')';
    else txt.textContent = 'Cloud Setup';
  }

  function refreshClientDropdown() {
    var sel = document.getElementById('p2-quick-client');
    if (!sel) return;
    var clients = DB.getClients();
    var cur = uiState.activeClientId || '';
    sel.innerHTML = '<option value="">Pick saved client (' + clients.length + ')...</option>' +
      clients.map(function (c) {
        var label = (c.company ? c.company + ' — ' : '') + (c.name || 'Unnamed');
        return '<option value="' + safeEsc(c.clientId) + '"' + (c.clientId === cur ? ' selected' : '') + '>' + safeEsc(label) + '</option>';
      }).join('');
  }

  /* ==================== REGISTER SCREEN ==================== */

  function buildFyBarHtml(selectId) {
    var activeFy = DB.getSelectedViewFY ? DB.getSelectedViewFY() : 'ALL';
    var fys = DB.getAvailableFYs ? DB.getAvailableFYs(false) : [];
    if (activeFy !== 'ALL' && fys.indexOf(activeFy) < 0) fys.unshift(activeFy);
    var ov = DB.getWorkingFYOverride ? DB.getWorkingFYOverride() : '';
    var ovChip = ov
      ? '<span class="p2-fy-override-pill" onclick="window.RichmanV2B && RichmanV2B.openSetupHub(\'defaults\')">Override: ' + safeEsc(ov) + '</span>'
      : '';
    var opts = fys.map(function (f) {
      return '<option value="' + safeEsc(f) + '"' + (f === activeFy ? ' selected' : '') + '>' + safeEsc(f) + '</option>';
    }).join('') + '<option value="ALL"' + (activeFy === 'ALL' ? ' selected' : '') + '>All FYs</option>';
    return (
      '<div class="p2-fy-left">' +
      '  <span class="p2-fy-lbl">Financial Year</span>' + ovChip +
      '</div>' +
      '<select id="' + selectId + '" class="p2-fy-select" onchange="RichmanP2.setViewFY(this.value)">' + opts + '</select>'
    );
  }

  function renderRegister() {
    var activeFy = DB.getSelectedViewFY ? DB.getSelectedViewFY() : 'ALL';
    var fyBar = document.getElementById('p2-reg-fy-bar');
    if (fyBar) fyBar.innerHTML = buildFyBarHtml('p2-reg-fy-sel');

    var allInvoices = DB.getInvoices();
    var allPayments = DB.getPayments();
    var invoices = activeFy === 'ALL'
      ? allInvoices
      : allInvoices.filter(function (i) { return (i.fy || DB.computeFY(i.issueDate)) === activeFy; });
    var payments = activeFy === 'ALL'
      ? allPayments
      : allPayments.filter(function (p) { return (p.fy || DB.computeFY(p.paymentDate)) === activeFy; });

    var pendingFiraByInv = {};
    allPayments.forEach(function (p) {
      if ((DB.isEfiraPending ? DB.isEfiraPending(p) : p.efiraStatus !== 'Attached') && p.invoiceId) {
        pendingFiraByInv[p.invoiceId] = (pendingFiraByInv[p.invoiceId] || 0) + 1;
      }
    });

    var realInvoices = invoices.filter(function (i) {
      var dt = String(i.docType || 'invoice').toLowerCase();
      return dt !== 'proforma' && dt !== 'receipt';
    });
    var openBal = realInvoices.filter(function (i) { return i.status !== 'Void'; })
      .reduce(function (s, i) { return s + Number(i.balanceDue || 0); }, 0);
    var totalInr = payments.reduce(function (s, p) { return s + Number(p.inrCredited || 0); }, 0);
    var fyTag = activeFy === 'ALL' ? 'All FYs' : activeFy;

    document.getElementById('p2-reg-kpis').innerHTML =
      '<div class="p2-kpi"><div class="p2-kpi-k">INR Received · ' + safeEsc(fyTag) + '</div><div class="p2-kpi-v">' + fmtInr(totalInr) + '</div></div>' +
      '<div class="p2-kpi light"><div class="p2-kpi-k">Open Invoices · ' + safeEsc(fyTag) + '</div><div class="p2-kpi-v">' +
      realInvoices.filter(function (i) { return i.status === 'Unpaid' || i.status === 'Partially Paid'; }).length +
      ' <span style="font-size:11px;font-weight:500;color:#71717a;">(' + openBal.toFixed(0) + ' due)</span></div></div>';

    var filters = ['ALL', 'Unpaid', 'Partially Paid', 'Paid', 'Proforma', 'Receipt', 'Void'];
    document.getElementById('p2-reg-pills').innerHTML = filters.map(function (f) {
      return '<button class="p2-pill ' + (uiState.regFilter === f ? 'active' : '') + '" onclick="RichmanP2.setRegFilter(\'' + f + '\')">' + f + '</button>';
    }).join('');

    var q = uiState.regSearch.trim().toLowerCase();
    var filtered = invoices.filter(function (inv) {
      var dt = String(inv.docType || 'invoice').toLowerCase();
      if (uiState.regFilter === 'Proforma') {
        if (dt !== 'proforma') return false;
      } else if (uiState.regFilter === 'Receipt') {
        if (dt !== 'receipt') return false;
      } else if (uiState.regFilter !== 'ALL') {
        if (dt === 'proforma' || dt === 'receipt') return false;
        if (inv.status !== uiState.regFilter) return false;
      }
      if (!q) return true;
      return [inv.voucherNo, inv.clientName, inv.clientCompany, inv.fy, inv.docType].join(' ').toLowerCase().indexOf(q) >= 0;
    });

    var listEl = document.getElementById('p2-reg-list');
    if (!filtered.length) {
      var showAllBtn = (activeFy !== 'ALL' && allInvoices.length > 0)
        ? '<div style="margin-top:8px;"><button class="p2-btn-sm p2-btn-dark" onclick="RichmanP2.setViewFY(\'ALL\')">Show All FYs (' + allInvoices.length + ')</button></div>'
        : '';
      listEl.innerHTML = '<div class="p2-empty">No documents found for <strong>' + safeEsc(fyTag) + '</strong>.' + showAllBtn + '</div>';
      return;
    }

    listEl.innerHTML = filtered.map(function (inv) {
      var docType = String(inv.docType || 'invoice').toLowerCase();
      var isProforma = docType === 'proforma';
      var isReceipt = docType === 'receipt';
      var stCls = inv.status === 'Paid' ? 'p2-tag-paid'
        : inv.status === 'Partially Paid' ? 'p2-tag-partial'
        : inv.status === 'Void' ? 'p2-tag-void' : 'p2-tag-unpaid';
      var firaWarn = pendingFiraByInv[inv.invoiceId]
        ? '<span class="p2-tag p2-tag-fira-pending">e-FIRA Pending</span>' : '';
      var docBadge = isProforma
        ? '<span class="p2-tag p2-tag-proforma">Proforma</span>'
        : (isReceipt ? '<span class="p2-tag p2-tag-receipt">Receipt</span>' : '<span class="p2-tag ' + stCls + '">' + safeEsc(inv.status) + '</span>');

      return (
        '<div class="p2-list-card">' +
        '  <div class="p2-row-top">' +
        '    <div>' +
        '      <div class="p2-voucher">' + safeEsc(inv.voucherNo) + '</div>' +
        '      <div class="p2-sub">' + safeEsc(inv.clientCompany || inv.clientName || 'Walk-in Client') + ' · ' + safeEsc(inv.issueDate) + '</div>' +
        '      <div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:4px;">' + docBadge + (isProforma && inv.status === 'Void' ? '<span class="p2-tag p2-tag-void">Void</span>' : '') + firaWarn + '</div>' +
        '    </div>' +
        '    <div class="p2-amt">' +
        '      <div>' + fmtCur(inv.total, inv.currency) + '</div>' +
        (isProforma
          ? '<div class="p2-amt-sub" style="color:#1d4ed8;font-weight:600;">Quote / Estimate</div>'
          : (isReceipt
              ? '<div class="p2-amt-sub" style="color:#047857;font-weight:600;">Payment Receipt</div>'
              : '<div class="p2-amt-sub">Paid: ' + fmtCur(inv.paidAmount, inv.currency) + '</div>' +
                '<div class="p2-amt-sub" style="color:#111;font-weight:600;">Due: ' + fmtCur(inv.balanceDue, inv.currency) + '</div>')) +
        '    </div>' +
        '  </div>' +
        '  <div class="p2-actions">' +
        '    <button class="p2-btn-sm p2-btn-dark" onclick="RichmanP2.openInvoiceFromRegister(\'' + inv.invoiceId + '\', false)">Edit</button>' +
        '    <button class="p2-btn-sm p2-btn-light" onclick="RichmanP2.openInvoiceFromRegister(\'' + inv.invoiceId + '\', true)">PDF</button>' +
        (isProforma && inv.status !== 'Void'
          ? '<button class="p2-btn-sm p2-btn-ok" onclick="RichmanP2.convertProformaToInvoice(\'' + inv.invoiceId + '\')">Convert &rarr; Invoice</button>'
          : '') +
        (!isProforma && !isReceipt && inv.status !== 'Void' && Number(inv.balanceDue) > 0.01
          ? '<button class="p2-btn-sm p2-btn-ok" onclick="RichmanP2.openPaymentModal(\'' + inv.invoiceId + '\')">+ Payment</button>'
          : '') +
        (!isProforma && !isReceipt && inv.status !== 'Void'
          ? '<button class="p2-btn-sm p2-btn-warn" onclick="RichmanP2.voidInvoiceConfirm(\'' + inv.invoiceId + '\')">Void</button>'
          : '') +
        '    <button class="p2-btn-sm p2-btn-danger" onclick="RichmanP2.deleteInvoiceConfirm(\'' + inv.invoiceId + '\')">Delete</button>' +
        '  </div>' +
        '</div>'
      );
    }).join('');
  }

  /* ==================== CLIENTS SCREEN ==================== */

  function renderClients() {
    var clients = DB.getClients();
    var q = uiState.cliSearch.trim().toLowerCase();
    var filtered = clients.filter(function (c) {
      if (!q) return true;
      return [c.name, c.company, c.phone, c.country, c.email].join(' ').toLowerCase().indexOf(q) >= 0;
    });

    var listEl = document.getElementById('p2-cli-list');
    if (!filtered.length) {
      listEl.innerHTML = '<div class="p2-empty">No clients saved yet.<br/>Tap <strong>+ Client</strong> to add your LatAm / international clients for 1-tap autofill.</div>';
      return;
    }

    listEl.innerHTML = filtered.map(function (c) {
      return (
        '<div class="p2-list-card">' +
        '  <div class="p2-row-top">' +
        '    <div>' +
        '      <div class="p2-voucher">' + safeEsc(c.company || c.name) + '</div>' +
        '      <div class="p2-sub">' + (c.company && c.name ? safeEsc(c.name) + ' · ' : '') + safeEsc(c.country || c.address || '') + '</div>' +
        '      <div class="p2-sub">' + [c.phone, c.email].filter(Boolean).map(safeEsc).join(' · ') + '</div>' +
        '    </div>' +
        '    <div class="p2-amt-sub" style="text-align:right;">' + safeEsc(c.defaultCurrency || 'USD') + ' · ' + safeEsc((c.defaultLang || 'dual').toUpperCase()) + '</div>' +
        '  </div>' +
        '  <div class="p2-actions">' +
        '    <button class="p2-btn-sm p2-btn-dark" onclick="RichmanP2.startInvoiceForClient(\'' + c.clientId + '\')">+ Invoice</button>' +
        '    <button class="p2-btn-sm p2-btn-light" onclick="RichmanP2.openClientModal(\'' + c.clientId + '\')">Edit</button>' +
        (c.phone ? '<button class="p2-btn-sm p2-btn-ok" onclick="RichmanP2.openWhatsAppDirect(\'' + safeEsc(c.phone) + '\')">WhatsApp</button>' : '') +
        '    <button class="p2-btn-sm p2-btn-danger" onclick="RichmanP2.deleteClientConfirm(\'' + c.clientId + '\')">Delete</button>' +
        '  </div>' +
        '</div>'
      );
    }).join('');
  }

  /* ==================== MONEY SCREEN (PAYMENTS & EXPENSES) ==================== */

  function renderMoney() {
    document.getElementById('p2-mtab-payments').classList.toggle('active', uiState.moneyTab === 'payments');
    document.getElementById('p2-mtab-expenses').classList.toggle('active', uiState.moneyTab === 'expenses');
    var body = document.getElementById('p2-money-body');
    var activeFy = DB.getSelectedViewFY ? DB.getSelectedViewFY() : 'ALL';
    var fyTag = activeFy === 'ALL' ? 'All FYs' : activeFy;
    var fyBarHtml = '<div class="p2-fy-bar">' + buildFyBarHtml('p2-mon-fy-sel') + '</div>';

    if (uiState.moneyTab === 'payments') {
      var allPays = DB.getPayments();
      var pays = activeFy === 'ALL'
        ? allPays
        : allPays.filter(function (p) { return (p.fy || DB.computeFY(p.paymentDate)) === activeFy; });
      var pendingCount = pays.filter(function (p) { return DB.isEfiraPending ? DB.isEfiraPending(p) : (p.efiraStatus !== 'Attached'); }).length;
      var totalInr = pays.reduce(function (s, p) { return s + Number(p.inrCredited || 0); }, 0);

      var list = uiState.payFilter === 'PENDING_FIRA'
        ? pays.filter(function (p) { return DB.isEfiraPending ? DB.isEfiraPending(p) : (p.efiraStatus !== 'Attached'); })
        : pays;

      var html =
        fyBarHtml +
        '<div class="p2-kpi-strip">' +
        '  <div class="p2-kpi"><div class="p2-kpi-k">Bank Credited · ' + safeEsc(fyTag) + '</div><div class="p2-kpi-v">' + fmtInr(totalInr) + '</div></div>' +
        '  <div class="p2-kpi light"><div class="p2-kpi-k">e-FIRA Pending</div><div class="p2-kpi-v" style="color:' + (pendingCount ? '#c2410c' : '#15803d') + ';">' + pendingCount + '</div></div>' +
        '</div>' +
        '<div class="p2-guide-box">' +
        '  <strong>Day-to-Day e-FIRA Rule:</strong> When Infinity or Wise credits INR to your Indian bank, log the payment here immediately. Once Infinity emails the e-FIRA PDF (usually 1–3 days), tap <strong>Upload e-FIRA</strong> — it auto-saves into <em>FY / e-FIRA</em> in your Drive so DIY ITR filing stays effortless.' +
        '</div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:6px;">' +
        '  <div class="p2-pills" style="margin:0;">' +
        '    <button class="p2-pill ' + (uiState.payFilter === 'ALL' ? 'active' : '') + '" onclick="RichmanP2.setPayFilter(\'ALL\')">All (' + pays.length + ')</button>' +
        '    <button class="p2-pill ' + (uiState.payFilter === 'PENDING_FIRA' ? 'active' : '') + '" onclick="RichmanP2.setPayFilter(\'PENDING_FIRA\')">e-FIRA Pending (' + pendingCount + ')</button>' +
        '  </div>' +
        '  <button class="p2-btn-sm p2-btn-dark" onclick="RichmanP2.openPaymentModal(null)">+ Log Payment</button>' +
        '</div>';

      if (!list.length) {
        html += '<div class="p2-empty">No payment records matching this filter.</div>';
      } else {
        html += list.map(function (p) {
          var isDom = DB.isDomesticInr ? DB.isDomesticInr(p) : (String(p.currency || '').toUpperCase() === 'INR');
          var firaAttached = p.efiraStatus === 'Attached';
          var statusBadge = firaAttached
            ? '<span class="p2-tag p2-tag-fira-ok">e-FIRA Attached' + (p.efiraNo ? ' · ' + safeEsc(p.efiraNo) : '') + '</span>'
            : (isDom
                ? '<span class="p2-tag" style="background:#f4f4f5;color:#3f3f46;border:1px solid #d4d4d8;">N/A (Domestic)</span>'
                : '<span class="p2-tag p2-tag-fira-pending">e-FIRA Pending</span>');
          var metaChips = '';
          if (p.bankUtr) metaChips += ' <span class="p2-tag" style="background:#fafafa;color:#27272a;border:1px solid #e4e4e7;">UTR: ' + safeEsc(p.bankUtr) + '</span>';
          if (p.purposeCode && p.purposeCode !== 'N/A') metaChips += ' <span class="p2-tag" style="background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;">RBI: ' + safeEsc(p.purposeCode) + '</span>';
          var firaBtnLabel = firaAttached ? 'Update e-FIRA' : (isDom ? 'Attach Proof' : 'Upload e-FIRA');
          var firaBtnCls = (firaAttached || isDom) ? 'p2-btn-light' : 'p2-btn-warn';
          return (
            '<div class="p2-list-card" data-pay-id="' + safeEsc(p.paymentId) + '">' +
            '  <div class="p2-row-top">' +
            '    <div>' +
            '      <div class="p2-voucher">' + safeEsc(p.voucherNo || 'Direct Payment') + ' · ' + safeEsc(p.fy) + '</div>' +
            '      <div class="p2-sub">' + safeEsc(p.clientName || '') + ' · ' + safeEsc(p.paymentDate) + ' · ' + safeEsc(p.gateway || 'Infinity ACH') + '</div>' +
            '      <div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:4px;">' + statusBadge + metaChips + '</div>' +
            '    </div>' +
            '    <div class="p2-amt">' +
            '      <div>' + fmtInr(p.inrCredited) + '</div>' +
            '      <div class="p2-amt-sub">' + fmtCur(p.amountForeign, p.currency) + (Number(p.gatewayFeeForeign) > 0 ? ' (Fee ' + fmtCur(p.gatewayFeeForeign, p.currency) + ')' : '') + '</div>' +
            '    </div>' +
            '  </div>' +
            '  <div class="p2-actions">' +
            '    <button class="p2-btn-sm p2-btn-dark" onclick="RichmanP2.openPaymentModal(null, \'' + p.paymentId + '\')">Edit</button>' +
            '    <button class="p2-btn-sm ' + firaBtnCls + '" onclick="RichmanP2.openEfiraModal(\'' + p.paymentId + '\')">' + firaBtnLabel + '</button>' +
            (p.efiraLink ? '<button class="p2-btn-sm p2-btn-light" onclick="RichmanP2.openLink(\'' + safeEsc(p.efiraLink) + '\')">View PDF</button>' : '') +
            '    <button class="p2-btn-sm p2-btn-danger" onclick="RichmanP2.deletePaymentConfirm(\'' + p.paymentId + '\')">Delete</button>' +
            '  </div>' +
            '</div>'
          );
        }).join('');
      }
      body.innerHTML = html;
      return;
    }

    // EXPENSES SUB-TAB
    var allExps = DB.getExpenses();
    var exps = activeFy === 'ALL'
      ? allExps
      : allExps.filter(function (e) { return (e.fy || DB.computeFY(e.date)) === activeFy; });
    var totalExp = exps.reduce(function (s, e) { return s + Number(e.amountInr || 0); }, 0);
    var eHtml =
      fyBarHtml +
      '<div class="p2-kpi-strip">' +
      '  <div class="p2-kpi"><div class="p2-kpi-k">Expenses · ' + safeEsc(fyTag) + '</div><div class="p2-kpi-v">' + fmtInr(totalExp) + '</div></div>' +
      '  <div class="p2-kpi light" style="display:flex;align-items:center;justify-content:center;">' +
      '    <button class="p2-btn-sm p2-btn-dark" style="width:100%;padding:11px;" onclick="RichmanP2.openExpenseModal()">+ Log Expense</button>' +
      '  </div>' +
      '</div>';

    if (!exps.length) {
      eHtml += '<div class="p2-empty">No expenses logged yet.<br/>Track domains, hosting, tools, or hardware receipts in INR here.</div>';
    } else {
      eHtml += exps.map(function (e) {
        return (
          '<div class="p2-list-card">' +
          '  <div class="p2-row-top">' +
          '    <div>' +
          '      <div class="p2-voucher">' + safeEsc(e.category) + (e.vendor ? ' · ' + safeEsc(e.vendor) : '') + '</div>' +
          '      <div class="p2-sub">' + safeEsc(e.date) + ' · ' + safeEsc(e.fy) + (e.notes ? ' — ' + safeEsc(e.notes) : '') + '</div>' +
          '    </div>' +
          '    <div class="p2-amt">' + fmtInr(e.amountInr) + '</div>' +
          '  </div>' +
          '  <div class="p2-actions">' +
          (e.receiptLink ? '<button class="p2-btn-sm p2-btn-light" onclick="RichmanP2.openLink(\'' + safeEsc(e.receiptLink) + '\')">View Receipt</button>' : '') +
          '    <button class="p2-btn-sm p2-btn-danger" onclick="RichmanP2.deleteExpenseConfirm(\'' + e.expenseId + '\')">Delete</button>' +
          '  </div>' +
          '</div>'
        );
      }).join('');
    }
    body.innerHTML = eHtml;
  }

  /* ==================== CLOUD SYNC SCREEN ==================== */

  function renderCloud() {
    var cfg = DB.getConfig();
    var q = DB.getQueue();
    document.getElementById('p2-cfg-url').value = cfg.scriptUrl || '';
    document.getElementById('p2-cfg-folder').value = cfg.driveFolderInput || cfg.driveFolderId || '';
    document.getElementById('p2-cloud-badge').textContent = cfg.scriptUrl ? (q.length ? q.length + ' queued' : 'Connected') : 'Local Only';

    var meta = [];
    if (cfg.spreadsheetName) meta.push('Sheet: <strong>' + safeEsc(cfg.spreadsheetName) + '</strong>');
    if (cfg.driveFolderUrl) meta.push('Drive Folder: <a href="#" onclick="RichmanP2.openLink(\'' + safeEsc(cfg.driveFolderUrl) + '\');return false;">Open in Drive</a>');
    if (cfg.lastSyncedAt) meta.push('Last Synced: ' + new Date(cfg.lastSyncedAt).toLocaleString());
    meta.push('Local Records: ' + DB.getInvoices().length + ' Invoices · ' + DB.getPayments().length + ' Payments · ' + DB.getClients().length + ' Clients · ' + DB.getExpenses().length + ' Expenses');
    document.getElementById('p2-cloud-meta').innerHTML = meta.join('<br/>');
  }

  /* ==================== PUBLIC ACTIONS ==================== */

  var RichmanP2 = {
    setRegFilter: function (f) { uiState.regFilter = f; renderRegister(); },
    setRegSearch: function (v) { uiState.regSearch = v; renderRegister(); },
    setCliSearch: function (v) { uiState.cliSearch = v; renderClients(); },
    setMoneyTab: function (t) { uiState.moneyTab = t; renderMoney(); },
    setPayFilter: function (f) { uiState.payFilter = f; renderMoney(); },
    setViewFY: function (fy) {
      if (DB.setSelectedViewFY) DB.setSelectedViewFY(fy);
      renderRegister();
      renderMoney();
      if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') window.RichmanITR.refresh();
    },

    openLink: function (url) {
      if (!url) return;
      if (window.RichmanNative && window.RichmanNative.openExternalUrl) window.RichmanNative.openExternalUrl(url);
      else window.open(url, '_blank');
    },

    openWhatsAppDirect: function (phone) {
      var clean = String(phone || '').replace(/[^0-9]/g, '');
      this.openLink('https://wa.me/' + clean);
    },

    applyClientToEditor: function (clientId) {
      uiState.activeClientId = clientId || '';
      if (!clientId) return;
      var c = DB.getClients().find(function (x) { return x.clientId === clientId; });
      if (!c || typeof window.state === 'undefined') return;
      window.state.cname = c.name || '';
      window.state.ccompany = c.company || '';
      window.state.cphone = c.phone || '';
      window.state.cemail = c.email || '';
      window.state.caddr = [c.address, c.country].filter(Boolean).join(', ');
      window.state.ctax = c.taxId || '';
      if (c.defaultCurrency) window.state.currency = c.defaultCurrency;
      if (c.defaultLang) window.state.lang = c.defaultLang;
      window.persistState();
      window.hydrateForm();
      toast('Client loaded: ' + (c.company || c.name));
    },

    startInvoiceForClient: function (clientId) {
      uiState.activeInvoiceId = null;
      window.state.paid = 0;
      if (typeof window.bumpVoucher === 'function') window.bumpVoucher();
      this.applyClientToEditor(clientId);
      window.openTab('editor');
    },

    newBlankInvoice: function () {
      uiState.activeInvoiceId = null;
      window.state.paid = 0;
      window.state.date = todayIso();
      if (typeof window.bumpVoucher === 'function') window.bumpVoucher();
      window.hydrateForm();
      try { window.dispatchEvent(new CustomEvent('ra:invoice-loaded', { detail: { isNew: true, voucher: window.state.voucher } })); } catch (e) {}
      toast('Started new invoice ' + window.state.voucher);
    },

    saveCurrentInvoice: async function () {
      var s = window.state;
      var c = window.calcTotals();
      var existing = uiState.activeInvoiceId
        ? DB.getInvoices().find(function (x) { return x.invoiceId === uiState.activeInvoiceId; })
        : DB.getInvoices().find(function (x) { return x.voucherNo === s.voucher; });

      var invId = existing ? existing.invoiceId : ('INV_' + Date.now());
      uiState.activeInvoiceId = invId;

      var paidAmt = existing ? Number(existing.paidAmount || s.paid || 0) : Number(s.paid || 0);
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
        clientId: uiState.activeClientId || (existing ? existing.clientId : ''),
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

      var res = await DB.saveInvoice(record);
      toast(res.queued ? 'Saved locally (queued for Sheet sync)' : 'Invoice ' + record.voucherNo + ' saved');
    },

    openInvoiceFromRegister: function (invoiceId, goPreview) {
      var inv = DB.getInvoices().find(function (x) { return x.invoiceId === invoiceId; });
      if (!inv) return;
      uiState.activeInvoiceId = inv.invoiceId;
      uiState.activeClientId = inv.clientId || '';
      if (inv.payloadJson) {
        try {
          var parsed = JSON.parse(inv.payloadJson);
          Object.assign(window.state, parsed);
        } catch (e) {}
      }
      // Always sync live paidAmount from Payments ledger into the PDF state!
      window.state.paid = Number(inv.paidAmount || 0);
      window.persistState();
      window.hydrateForm();
      refreshClientDropdown();
      try { window.dispatchEvent(new CustomEvent('ra:invoice-loaded', { detail: { isNew: false, invoiceId: inv.invoiceId, voucher: inv.voucherNo } })); } catch (e) {}
      window.openTab(goPreview ? 'preview' : 'editor');
    },

    voidInvoiceConfirm: async function (invoiceId) {
      if (!confirm('Mark this invoice as VOID? Its voucher number stays logged at 0 for clean tax records.')) return;
      await DB.voidInvoice(invoiceId);
      renderRegister();
      toast('Invoice marked as Void');
    },

    deleteInvoiceConfirm: async function (invoiceId) {
      if (!confirm('HARD DELETE this invoice permanently from local storage and your Google Sheet?')) return;
      var delPays = confirm('Also delete any payment records linked to this invoice?');
      await DB.deleteInvoice(invoiceId, delPays);
      if (uiState.activeInvoiceId === invoiceId) uiState.activeInvoiceId = null;
      renderRegister();
      toast('Invoice permanently deleted');
    },

    /* ---------- MODALS ---------- */

    openModal: function (title, html) {
      document.getElementById('p2-modal-title').textContent = title;
      document.getElementById('p2-modal-body').innerHTML = html;
      document.getElementById('p2-modal').classList.add('open');
    },

    closeModal: function () {
      document.getElementById('p2-modal').classList.remove('open');
    },

    openClientModal: function (clientId) {
      var c = clientId ? DB.getClients().find(function (x) { return x.clientId === clientId; }) : {};
      c = c || {};
      this.openModal(clientId ? 'Edit Client' : 'Add Client', [
        '<div class="grid-2">',
        '  <div class="field"><label>Contact Name *</label><input id="m_cname" value="' + safeEsc(c.name || '') + '" /></div>',
        '  <div class="field"><label>Company</label><input id="m_ccomp" value="' + safeEsc(c.company || '') + '" /></div>',
        '</div>',
        '<div class="grid-2">',
        '  <div class="field"><label>WhatsApp / Phone</label><input id="m_cphone" placeholder="+1809..." value="' + safeEsc(c.phone || '') + '" /></div>',
        '  <div class="field"><label>Email</label><input id="m_cemail" value="' + safeEsc(c.email || '') + '" /></div>',
        '</div>',
        '<div class="grid-2">',
        '  <div class="field"><label>City / Address</label><input id="m_caddr" value="' + safeEsc(c.address || '') + '" /></div>',
        '  <div class="field"><label>Country</label><input id="m_ccountry" placeholder="Dominican Republic" value="' + safeEsc(c.country || '') + '" /></div>',
        '</div>',
        '<div class="grid-3">',
        '  <div class="field"><label>Tax ID (RNC/RFC)</label><input id="m_ctax" value="' + safeEsc(c.taxId || '') + '" /></div>',
        '  <div class="field"><label>Currency</label><select id="m_ccur">' +
          ['USD', 'INR', 'EUR', 'MXN', 'DOP'].map(function (x) { return '<option value="' + x + '"' + ((c.defaultCurrency || 'USD') === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') +
        '  </select></div>',
        '  <div class="field"><label>Language</label><select id="m_clang">' +
          [['dual', 'EN+ES'], ['es', 'ES'], ['en', 'EN']].map(function (p) { return '<option value="' + p[0] + '"' + ((c.defaultLang || 'dual') === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') +
        '  </select></div>',
        '</div>',
        '<div class="field"><label>Notes</label><textarea id="m_cnotes">' + safeEsc(c.notes || '') + '</textarea></div>',
        '<button class="btn-primary" onclick="RichmanP2.submitClient(\'' + safeEsc(clientId || '') + '\')">Save Client</button>'
      ].join(''));
    },

    submitClient: async function (clientId) {
      var name = document.getElementById('m_cname').value.trim();
      var company = document.getElementById('m_ccomp').value.trim();
      if (!name && !company) { toast('Enter client name or company'); return; }
      await DB.saveClient({
        clientId: clientId || undefined,
        name: name,
        company: company,
        phone: document.getElementById('m_cphone').value.trim(),
        email: document.getElementById('m_cemail').value.trim(),
        address: document.getElementById('m_caddr').value.trim(),
        country: document.getElementById('m_ccountry').value.trim(),
        taxId: document.getElementById('m_ctax').value.trim(),
        defaultCurrency: document.getElementById('m_ccur').value,
        defaultLang: document.getElementById('m_clang').value,
        notes: document.getElementById('m_cnotes').value.trim()
      });
      this.closeModal();
      refreshClientDropdown();
      renderClients();
      toast('Client saved');
    },

    deleteClientConfirm: async function (clientId) {
      if (!confirm('Delete this client permanently?')) return;
      await DB.deleteClient(clientId);
      refreshClientDropdown();
      renderClients();
      toast('Client deleted');
    },

    convertProformaToInvoice: function (proformaId) {
      var inv = DB.getInvoices().find(function (x) { return x.invoiceId === proformaId; });
      if (!inv) return;
      uiState.activeInvoiceId = null;
      uiState.activeClientId = inv.clientId || '';
      if (inv.payloadJson) {
        try {
          var parsed = JSON.parse(inv.payloadJson);
          Object.assign(window.state, parsed);
        } catch (e) {}
      }
      window.state.doctype = 'invoice';
      window.state.paid = 0;
      window.state.date = todayIso();
      if (typeof window.RichmanP2.assignNextVoucherForDocType === 'function') {
        window.RichmanP2.assignNextVoucherForDocType('invoice');
      } else if (typeof window.bumpVoucher === 'function') {
        window.bumpVoucher();
      }
      window.persistState();
      window.hydrateForm();
      refreshClientDropdown();
      try { window.dispatchEvent(new CustomEvent('ra:invoice-loaded', { detail: { isNew: true, voucher: window.state.voucher, convertedFrom: inv.voucherNo } })); } catch (e) {}
      var titleEl = document.querySelector('#v2b-composer-head .v2b-subhead-title');
      if (titleEl) titleEl.textContent = 'New Invoice';
      window.openTab('editor');
      toast('Converted ' + inv.voucherNo + ' to Invoice ' + window.state.voucher);
    },

    updatePaymentFxHint: function () {
      var hintEl = document.getElementById('m_pfx_hint');
      if (!hintEl) return;
      var cur = (document.getElementById('m_pcur') || {}).value || 'USD';
      var amt = Number((document.getElementById('m_pamt') || {}).value || 0);
      var fee = Number((document.getElementById('m_pfee') || {}).value || 0);
      var inr = Number((document.getElementById('m_pinr') || {}).value || 0);
      if (String(cur).toUpperCase() === 'INR') {
        hintEl.textContent = 'Domestic INR receipt — e-FIRA auto-marked N/A (Domestic).';
        hintEl.style.color = '#52525b';
        return;
      }
      var netF = Math.max(0, amt - fee);
      if (netF > 0 && inr > 0) {
        var fx = inr / netF;
        var warn = (fx < 60 || fx > 130) ? ' (Check INR digits!)' : '';
        hintEl.textContent = 'Effective FX: ₹' + fx.toFixed(2) + ' / ' + cur + warn;
        hintEl.style.color = warn ? '#b91c1c' : '#065f46';
      } else {
        hintEl.textContent = '';
      }
    },

    openPaymentModal: function (invoiceId, editPaymentId) {
      var existingPay = editPaymentId ? DB.getPayments().find(function (p) { return p.paymentId === editPaymentId; }) : null;
      var targetInvId = existingPay ? (existingPay.invoiceId || '') : (invoiceId || '');
      var invoices = DB.getInvoices().filter(function (i) {
        var dt = String(i.docType || 'invoice').toLowerCase();
        return i.status !== 'Void' && dt !== 'proforma' && dt !== 'receipt';
      });
      var inv = targetInvId ? invoices.find(function (i) { return i.invoiceId === targetInvId; }) : null;
      var defaultAmt = existingPay
        ? Number(existingPay.amountForeign || 0)
        : (inv ? (Number(inv.paidAmount) === 0 && Number(inv.advancePct) > 0
            ? Number((Number(inv.total) * Number(inv.advancePct) / 100).toFixed(2))
            : Number(inv.balanceDue || 0)) : 0);
      var curVal = existingPay ? (existingPay.currency || 'USD') : (inv ? (inv.currency || 'USD') : 'USD');
      var gwVal = existingPay ? (existingPay.gateway || 'Infinity ACH') : 'Infinity ACH';
      var dateVal = existingPay ? (existingPay.paymentDate || todayIso()) : todayIso();
      var purpVal = existingPay ? (existingPay.purposeCode || (String(curVal).toUpperCase() === 'INR' ? 'N/A' : 'P0802')) : (String(curVal).toUpperCase() === 'INR' ? 'N/A' : 'P0802');

      var invOptions = '<option value="">— Standalone / Direct Payment —</option>' +
        invoices.map(function (i) {
          return '<option value="' + safeEsc(i.invoiceId) + '"' + (i.invoiceId === targetInvId ? ' selected' : '') + '>' +
            safeEsc(i.voucherNo + ' · ' + (i.clientCompany || i.clientName) + ' (Due ' + fmtCur(i.balanceDue, i.currency) + ')') +
            '</option>';
        }).join('');

      var gateways = ['Infinity ACH', 'Wise', 'Bank Transfer (INR)', 'PayPal', 'Other'];
      this.openModal(existingPay ? 'Edit Payment Record' : 'Record Payment & e-FIRA', [
        '<input type="hidden" id="m_pid" value="' + safeEsc(existingPay ? existingPay.paymentId : '') + '" />',
        '<div class="p2-guide-box" style="margin-bottom:10px;">',
        '  <strong>Tip:</strong> Enter the exact <strong>INR credited</strong> to your bank for accurate FY ITR reporting. Domestic INR receipts are auto-marked <strong>N/A (Domestic)</strong>.',
        '</div>',
        '<div class="field"><label>Linked Invoice</label><select id="m_pinv" onchange="RichmanP2.prefillPaymentInv(this.value)">' + invOptions + '</select></div>',
        '<div class="grid-2">',
        '  <div class="field"><label>Payment Date</label><input id="m_pdate" type="date" value="' + safeEsc(dateVal) + '" /></div>',
        '  <div class="field"><label>Gateway</label><select id="m_pgate" onchange="RichmanP2.syncPaymentPurpose()">' +
          gateways.map(function (g) { return '<option' + (g === gwVal ? ' selected' : '') + '>' + g + '</option>'; }).join('') +
        '  </select></div>',
        '</div>',
        '<div class="grid-3">',
        '  <div class="field"><label>Currency</label><select id="m_pcur" onchange="RichmanP2.syncPaymentPurpose();RichmanP2.updatePaymentFxHint()">' +
          ['USD', 'INR', 'EUR', 'MXN', 'DOP'].map(function (x) { return '<option value="' + x + '"' + (curVal === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') +
        '  </select></div>',
        '  <div class="field"><label>Amount</label><input id="m_pamt" type="number" step="0.01" value="' + defaultAmt + '" oninput="RichmanP2.updatePaymentFxHint()" /></div>',
        '  <div class="field"><label>Fee</label><input id="m_pfee" type="number" step="0.01" value="' + Number(existingPay ? (existingPay.gatewayFeeForeign || 0) : 0) + '" oninput="RichmanP2.updatePaymentFxHint()" /></div>',
        '</div>',
        '<div class="field"><label>Actual INR Credited in Indian Bank (₹) *</label><input id="m_pinr" type="number" step="0.01" value="' + (existingPay && existingPay.inrCredited ? Number(existingPay.inrCredited) : '') + '" placeholder="e.g. 42150" oninput="RichmanP2.updatePaymentFxHint()" /><div id="m_pfx_hint" style="font-size:11px;font-weight:600;margin-top:4px;color:#065f46;"></div></div>',
        '<div class="grid-2">',
        '  <div class="field"><label>e-FIRA / FIRC No.</label><input id="m_pfirano" value="' + safeEsc(existingPay ? (existingPay.efiraNo || '') : '') + '" placeholder="FIRA-XXXX" /></div>',
        '  <div class="field"><label>Attach e-FIRA PDF</label><input id="m_pfirafile" type="file" accept="application/pdf,image/*" /></div>',
        '</div>',
        '<div class="grid-2">',
        '  <div class="field"><label>Bank UTR / Ref</label><input id="m_putr" value="' + safeEsc(existingPay ? (existingPay.bankUtr || '') : '') + '" placeholder="e.g. HDFCN52026..." /></div>',
        '  <div class="field"><label>RBI Purpose Code</label><input id="m_ppurpose" list="p2-purpose-list" value="' + safeEsc(purpVal) + '" placeholder="P0802 / P0807 / N/A" /></div>',
        '</div>',
        '<datalist id="p2-purpose-list">',
        '  <option value="P0802">P0802 — Software Consultancy &amp; Implementation</option>',
        '  <option value="P0807">P0807 — Off-site Software Exports</option>',
        '  <option value="P0803">P0803 — Database &amp; Data Processing</option>',
        '  <option value="P1006">P1006 — Business / Design Consultancy</option>',
        '  <option value="N/A">N/A — Domestic INR Payment</option>',
        '</datalist>',
        '<div class="field"><label>Notes</label><input id="m_pnotes" value="' + safeEsc(existingPay ? (existingPay.notes || '') : '') + '" placeholder="50% Advance / Final Balance" /></div>',
        '<button class="btn-primary" id="m_psubmit" onclick="RichmanP2.submitPayment()">' + (existingPay ? 'Update Payment' : 'Record Payment') + '</button>'
      ].join(''));
      this.updatePaymentFxHint();
    },

    prefillPaymentInv: function (invoiceId) {
      var inv = DB.getInvoices().find(function (i) { return i.invoiceId === invoiceId; });
      if (!inv) return;
      document.getElementById('m_pcur').value = inv.currency || 'USD';
      document.getElementById('m_pamt').value = Number(inv.balanceDue || 0);
      this.syncPaymentPurpose();
    },

    syncPaymentPurpose: function () {
      var curEl = document.getElementById('m_pcur');
      var gwEl = document.getElementById('m_pgate');
      var purpEl = document.getElementById('m_ppurpose');
      if (!purpEl) return;
      var cur = curEl ? String(curEl.value || '').toUpperCase() : '';
      var gw = gwEl ? String(gwEl.value || '').toLowerCase() : '';
      var isDom = (cur === 'INR') || gw.indexOf('(inr)') >= 0;
      if (isDom) {
        if (!purpEl.value || purpEl.value === 'P0802' || purpEl.value === 'P0807') purpEl.value = 'N/A';
      } else {
        if (!purpEl.value || purpEl.value === 'N/A') purpEl.value = 'P0802';
      }
    },

    submitPayment: async function () {
      var btn = document.getElementById('m_psubmit');
      var amt = Number(document.getElementById('m_pamt').value || 0);
      var inr = Number(document.getElementById('m_pinr').value || 0);
      if (amt <= 0 && inr <= 0) { toast('Enter payment amount or INR credited'); return; }

      var invId = document.getElementById('m_pinv').value;
      var inv = invId ? DB.getInvoices().find(function (i) { return i.invoiceId === invId; }) : null;
      var fileInput = document.getElementById('m_pfirafile');
      var file = fileInput && fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;

      btn.disabled = true;
      btn.textContent = file ? 'Uploading e-FIRA...' : 'Saving...';

      try {
        var fileObj = file ? await DB.fileToBase64(file) : null;
        var pDate = document.getElementById('m_pdate').value || todayIso();
        var editId = document.getElementById('m_pid') ? document.getElementById('m_pid').value.trim() : '';
        var prevPay = editId ? DB.getPayments().find(function (x) { return x.paymentId === editId; }) : null;
        await DB.recordPayment({
          paymentId: editId || undefined,
          efiraLink: prevPay ? (prevPay.efiraLink || '') : '',
          createdAt: prevPay ? prevPay.createdAt : undefined,
          paymentDate: pDate,
          fy: DB.computeFY(pDate),
          invoiceId: invId || '',
          voucherNo: inv ? inv.voucherNo : '',
          clientName: inv ? (inv.clientCompany || inv.clientName) : '',
          country: inv ? inv.country : '',
          currency: document.getElementById('m_pcur').value,
          amountForeign: amt,
          gatewayFeeForeign: Number(document.getElementById('m_pfee').value || 0),
          inrCredited: inr,
          gateway: document.getElementById('m_pgate').value,
          efiraNo: document.getElementById('m_pfirano').value.trim(),
          bankUtr: (document.getElementById('m_putr') ? document.getElementById('m_putr').value.trim() : ''),
          purposeCode: (document.getElementById('m_ppurpose') ? document.getElementById('m_ppurpose').value.trim().toUpperCase() : ''),
          notes: document.getElementById('m_pnotes').value.trim()
        }, fileObj);

        this.closeModal();
        renderRegister();
        renderMoney();
        toast('Payment logged' + (fileObj ? ' & e-FIRA uploaded' : ''));
      } catch (err) {
        toast('Error: ' + err.message);
        btn.disabled = false;
        btn.textContent = 'Record Payment';
      }
    },

    openEfiraModal: function (paymentId) {
      var p = DB.getPayments().find(function (x) { return x.paymentId === paymentId; });
      if (!p) return;
      this.openModal('Attach e-FIRA PDF', [
        '<div class="p2-guide-box">',
        '  <strong>How to get your e-FIRA:</strong><br/>',
        '  1. Open Infinity / Wise dashboard &rarr; download the e-FIRA / FIRC PDF for this payout.<br/>',
        '  2. Pick the PDF below &rarr; Richman Accounts saves it straight into <strong>' + safeEsc(p.fy) + ' / e-FIRA</strong> in your Google Drive.',
        '</div>',
        '<div class="field"><label>e-FIRA / FIRC Reference No.</label><input id="m_efno" value="' + safeEsc(p.efiraNo || '') + '" placeholder="FIRA-2026-XXXX" /></div>',
        '<div class="field"><label>Select e-FIRA PDF / Image</label><input id="m_effile" type="file" accept="application/pdf,image/*" /></div>',
        '<button class="btn-primary" id="m_efsubmit" onclick="RichmanP2.submitEfira(\'' + safeEsc(paymentId) + '\')">Upload &amp; Sync e-FIRA</button>'
      ].join(''));
    },

    submitEfira: async function (paymentId) {
      var btn = document.getElementById('m_efsubmit');
      var efNo = document.getElementById('m_efno').value.trim();
      var fIn = document.getElementById('m_effile');
      var file = fIn && fIn.files && fIn.files[0] ? fIn.files[0] : null;
      if (!efNo && !file) { toast('Enter an e-FIRA number or choose a PDF'); return; }

      btn.disabled = true;
      btn.textContent = 'Uploading to Drive...';
      try {
        var fileObj = file ? await DB.fileToBase64(file) : null;
        await DB.uploadEfira(paymentId, efNo, fileObj);
        this.closeModal();
        renderMoney();
        renderRegister();
        toast('e-FIRA synced to Drive');
      } catch (err) {
        toast('Upload failed: ' + err.message);
        btn.disabled = false;
        btn.textContent = 'Upload & Sync e-FIRA';
      }
    },

    deletePaymentConfirm: async function (paymentId) {
      if (!confirm('Delete this payment record? The linked invoice balance will automatically recalculate.')) return;
      await DB.deletePayment(paymentId);
      renderMoney();
      renderRegister();
      toast('Payment deleted');
    },

    openExpenseModal: function () {
      this.openModal('Log Business Expense (INR)', [
        '<div class="grid-2">',
        '  <div class="field"><label>Date</label><input id="m_edate" type="date" value="' + todayIso() + '" /></div>',
        '  <div class="field"><label>Category</label><select id="m_ecat"><option>Domains &amp; Hosting</option><option>Software &amp; AI Tools</option><option>Hardware &amp; Gear</option><option>Marketing &amp; Ads</option><option>Internet &amp; Phone</option><option>Travel &amp; Office</option><option>Other</option></select></div>',
        '</div>',
        '<div class="grid-2">',
        '  <div class="field"><label>Vendor / App</label><input id="m_evend" placeholder="Cloudflare, Namecheap..." /></div>',
        '  <div class="field"><label>Amount (₹ INR) *</label><input id="m_eamt" type="number" step="0.01" placeholder="1200" /></div>',
        '</div>',
        '<div class="field"><label>Notes</label><input id="m_enotes" placeholder="Annual renewal" /></div>',
        '<div class="field"><label>Receipt PDF / Photo (Optional)</label><input id="m_efile" type="file" accept="application/pdf,image/*" /></div>',
        '<button class="btn-primary" id="m_esubmit" onclick="RichmanP2.submitExpense()">Save Expense</button>'
      ].join(''));
    },

    submitExpense: async function () {
      var btn = document.getElementById('m_esubmit');
      var amt = Number(document.getElementById('m_eamt').value || 0);
      if (amt <= 0) { toast('Enter an expense amount in INR'); return; }
      var fIn = document.getElementById('m_efile');
      var file = fIn && fIn.files && fIn.files[0] ? fIn.files[0] : null;
      btn.disabled = true;
      btn.textContent = file ? 'Uploading Receipt...' : 'Saving...';

      try {
        var fileObj = file ? await DB.fileToBase64(file) : null;
        var dt = document.getElementById('m_edate').value || todayIso();
        await DB.saveExpense({
          date: dt,
          fy: DB.computeFY(dt),
          category: document.getElementById('m_ecat').value,
          vendor: document.getElementById('m_evend').value.trim(),
          amountInr: amt,
          notes: document.getElementById('m_enotes').value.trim()
        }, fileObj);
        this.closeModal();
        renderMoney();
        toast('Expense saved');
      } catch (err) {
        toast('Error: ' + err.message);
        btn.disabled = false;
        btn.textContent = 'Save Expense';
      }
    },

    deleteExpenseConfirm: async function (expenseId) {
      if (!confirm('Delete this expense permanently?')) return;
      await DB.deleteExpense(expenseId);
      renderMoney();
      toast('Expense deleted');
    },

    /* ---------- CLOUD SYNC ACTIONS ---------- */

    connectCloud: async function () {
      var url = document.getElementById('p2-cfg-url').value.trim();
      var folder = document.getElementById('p2-cfg-folder').value.trim();
      if (!url) { toast('Paste your Google Apps Script Web App URL first'); return; }
      try {
        var res = await DB.testAndSetup(url, folder);
        renderCloud();
        toast('Connected to "' + (res.spreadsheetName || 'Google Sheet') + '"');
      } catch (err) {
        toast('Sync failed: ' + err.message);
      }
    },

    syncNow: async function () {
      try {
        var res = await DB.flushQueue();
        renderCloud();
        toast(res.flushed ? 'Synced ' + res.flushed + ' queued items' : 'Already up to date');
      } catch (err) {
        toast('Sync error: ' + err.message);
      }
    },

    pullCloud: async function () {
      if (!confirm('Pull all invoices, payments, clients, and expenses from your Google Sheet into this phone?')) return;
      try {
        await DB.pullAllFromCloud();
        refreshClientDropdown();
        renderCloud();
        toast('Data restored from Google Sheet');
      } catch (err) {
        toast('Pull failed: ' + err.message);
      }
    }
  };

  window.RichmanP2 = RichmanP2;

  /* ==================== BOOT ==================== */
  mountShell();
  DB.onChange(renderSyncPill);
  window.addEventListener('ra:fy-changed', function () {
    var regScr = document.getElementById('screen-register');
    var monScr = document.getElementById('screen-money');
    if (regScr && regScr.classList.contains('active')) renderRegister();
    if (monScr && monScr.classList.contains('active')) renderMoney();
  });
  renderSyncPill();
  refreshClientDropdown();
})();
