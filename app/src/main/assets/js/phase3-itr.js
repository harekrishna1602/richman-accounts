/**
 * Richman Accounts — Phase 3 DIY Indian ITR Dashboard, GST ₹20L Meter & e-FIRA Alerts
 */
(function () {
  var DB = window.RichmanDB;
  if (!DB) return;

  var PREFS_KEY = 'ra_p3_itr_prefs';
  var MONTHS_FY = [
    { m: 4, lbl: 'Apr' }, { m: 5, lbl: 'May' }, { m: 6, lbl: 'Jun' },
    { m: 7, lbl: 'Jul' }, { m: 8, lbl: 'Aug' }, { m: 9, lbl: 'Sep' },
    { m: 10, lbl: 'Oct' }, { m: 11, lbl: 'Nov' }, { m: 12, lbl: 'Dec' },
    { m: 1, lbl: 'Jan' }, { m: 2, lbl: 'Feb' }, { m: 3, lbl: 'Mar' }
  ];

  var DEFAULT_CHECKLIST = [
    { id: 'c_bank', text: 'Reconcile total FY INR credited below with your Indian bank statement (Apr 1 – Mar 31).' },
    { id: 'c_fira', text: 'Verify every foreign payout has its e-FIRA / FIRC PDF uploaded to your Drive FY/e-FIRA folder.' },
    { id: 'c_ais', text: 'Download AIS & Form 26AS from incometax.gov.in to confirm no unexpected TDS or mismatch.' },
    { id: 'c_regime', text: 'Confirm ITR form & presumptive rule (e.g., ITR-4 under Sec 44ADA / 44AD) on the Income Tax portal.' },
    { id: 'c_gst', text: 'Check cumulative FY turnover against the GST threshold (₹20L standard / ₹10L special-category states) & LUT if registered.' }
  ];

  function loadPrefs() {
    try {
      return Object.assign({
        selectedFy: DB.computeFY(),
        gstLimitInr: 2000000,
        scheme: '44ADA', // 44ADA (50%) or 44AD (6% digital)
        checklist: {}
      }, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'));
    } catch (e) {
      return { selectedFy: DB.computeFY(), gstLimitInr: 2000000, scheme: '44ADA', checklist: {} };
    }
  }

  function savePrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (e) {}
  }

  function safeEsc(v) {
    return typeof window.esc === 'function'
      ? window.esc(v)
      : String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtInr(v) {
    return '₹' + Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtInrShort(v) {
    var n = Number(v || 0);
    if (n >= 10000000) return '₹' + (n / 10000000).toFixed(2) + ' Cr';
    if (n >= 100000) return '₹' + (n / 100000).toFixed(2) + ' L';
    return '₹' + Math.round(n).toLocaleString('en-IN');
  }

  function toast(msg) {
    if (typeof window.notify === 'function') window.notify(msg);
    else alert(msg);
  }

  function getAllFYs() {
    var set = {};
    set[DB.computeFY()] = true;
    DB.getPayments().forEach(function (p) { if (p.fy) set[p.fy] = true; });
    DB.getExpenses().forEach(function (e) { if (e.fy) set[e.fy] = true; });
    DB.getInvoices().forEach(function (i) { if (i.fy) set[i.fy] = true; });
    return Object.keys(set).sort().reverse();
  }

  function computeFyMetrics(fy) {
    var payments = DB.getPayments().filter(function (p) { return (p.fy || DB.computeFY(p.paymentDate)) === fy; });
    var expenses = DB.getExpenses().filter(function (e) { return (e.fy || DB.computeFY(e.date)) === fy; });
    var invoices = DB.getInvoices().filter(function (i) { return (i.fy || DB.computeFY(i.issueDate)) === fy && i.status !== 'Void'; });

    var totalInr = 0;
    var totalExpenses = 0;
    var byCurrency = {};
    var byGateway = {};
    var monthly = {};
    MONTHS_FY.forEach(function (x) { monthly[x.m] = 0; });

    var pendingFiras = [];
    payments.forEach(function (p) {
      var inr = Number(p.inrCredited || 0);
      totalInr += inr;

      var cur = p.currency || 'USD';
      if (!byCurrency[cur]) byCurrency[cur] = { gross: 0, fee: 0, inr: 0, count: 0 };
      byCurrency[cur].gross += Number(p.amountForeign || 0);
      byCurrency[cur].fee += Number(p.gatewayFeeForeign || 0);
      byCurrency[cur].inr += inr;
      byCurrency[cur].count += 1;

      var gw = p.gateway || 'Other';
      byGateway[gw] = (byGateway[gw] || 0) + inr;

      var d = p.paymentDate ? new Date(p.paymentDate) : null;
      if (d && !isNaN(d.getTime())) {
        var m = d.getMonth() + 1;
        monthly[m] = (monthly[m] || 0) + inr;
      }

      if (p.efiraStatus !== 'Attached') {
        pendingFiras.push(p);
      }
    });

    expenses.forEach(function (e) {
      totalExpenses += Number(e.amountInr || 0);
    });

    return {
      fy: fy,
      payments: payments,
      expenses: expenses,
      invoices: invoices,
      totalInr: totalInr,
      totalExpenses: totalExpenses,
      netCashInr: totalInr - totalExpenses,
      byCurrency: byCurrency,
      byGateway: byGateway,
      monthly: monthly,
      pendingFiras: pendingFiras
    };
  }

  /* ==================== MOUNT TOPBAR PILL & ITR SCREEN ==================== */

  function mountUI() {
    // 1. Add ITR Shortcut Pill in Topbar right after Sync Pill
    var subEl = document.querySelector('.topbar .brand-sub');
    if (subEl && !document.getElementById('p3-itr-pill')) {
      var pill = document.createElement('span');
      pill.id = 'p3-itr-pill';
      pill.className = 'p3-itr-pill';
      pill.onclick = function () { window.openTab('itr'); };
      pill.innerHTML = '<span>ITR</span><span id="p3-itr-badge" class="p3-alert-count" style="display:none;">0</span>';
      subEl.appendChild(pill);
    }

    // 2. Inject #screen-itr & hidden #p3-itr-print-sheet
    var nav = document.querySelector('.bottom-nav');
    if (nav && !document.getElementById('screen-itr')) {
      var scr = document.createElement('div');
      scr.id = 'screen-itr';
      scr.className = 'screen p2-screen';
      nav.parentNode.insertBefore(scr, nav);
    }

    if (!document.getElementById('p3-itr-print-sheet')) {
      var pr = document.createElement('div');
      pr.id = 'p3-itr-print-sheet';
      document.body.appendChild(pr);
    }

    // 3. Extend Phase 2 openTab router to include 'itr'
    var prevOpenTab = window.openTab;
    window.openTab = function (tab) {
      var itrEl = document.getElementById('screen-itr');
      if (itrEl) itrEl.classList.toggle('active', tab === 'itr');
      if (typeof prevOpenTab === 'function') prevOpenTab(tab);
      if (tab === 'itr') {
        if (itrEl) itrEl.classList.add('active');
        renderItrDashboard();
      }
    };
  }

  function updateTopBadge() {
    var badge = document.getElementById('p3-itr-badge');
    if (!badge) return;
    var pending = DB.getPayments().filter(function (p) { return p.efiraStatus !== 'Attached'; }).length;
    if (pending > 0) {
      badge.textContent = String(pending);
      badge.style.display = 'inline-flex';
    } else {
      badge.style.display = 'none';
    }
  }

  /* ==================== RENDER DIY ITR DASHBOARD ==================== */

  function renderItrDashboard() {
    var root = document.getElementById('screen-itr');
    if (!root) return;

    var prefs = loadPrefs();
    var fys = getAllFYs();
    if (fys.indexOf(prefs.selectedFy) < 0) prefs.selectedFy = fys[0];

    var m = computeFyMetrics(prefs.selectedFy);
    var gstLimit = Number(prefs.gstLimitInr || 2000000);
    var gstPct = gstLimit > 0 ? Math.min(100, (m.totalInr / gstLimit) * 100) : 0;
    var gstRemaining = Math.max(0, gstLimit - m.totalInr);
    var gstCls = gstPct >= 100 ? 'danger' : (gstPct >= 75 ? 'warn' : '');

    var gstAdvice = gstPct >= 100
      ? 'Cumulative FY turnover has crossed ' + fmtInrShort(gstLimit) + '. Check GST registration & file a free annual LUT (Letter of Undertaking) on the GST portal for zero-rated service exports.'
      : gstPct >= 75
        ? 'You are within ' + fmtInrShort(gstRemaining) + ' of the ' + fmtInrShort(gstLimit) + ' GST threshold. Plan GST + LUT registration ahead of time so export invoicing stays uninterrupted.'
        : 'Headroom remaining before ' + fmtInrShort(gstLimit) + ' threshold: <strong>' + fmtInrShort(gstRemaining) + '</strong>.';

    // Presumptive tax illustrative estimates
    var est44ADA = m.totalInr * 0.50;
    var est44AD = m.totalInr * 0.06;
    var selectedProfit = prefs.scheme === '44AD' ? est44AD : est44ADA;

    // Monthly bar heights
    var maxMonth = 0;
    MONTHS_FY.forEach(function (x) {
      if ((m.monthly[x.m] || 0) > maxMonth) maxMonth = m.monthly[x.m];
    });
    var barsHtml = MONTHS_FY.map(function (x) {
      var val = m.monthly[x.m] || 0;
      var h = maxMonth > 0 ? Math.max(4, Math.round((val / maxMonth) * 66)) : 4;
      return (
        '<div class="p3-bar-col" title="' + x.lbl + ': ' + fmtInr(val) + '">' +
        '  <div class="p3-bar-fill ' + (val <= 0 ? 'zero' : '') + '" style="height:' + h + 'px;"></div>' +
        '  <div class="p3-bar-lbl">' + x.lbl + '</div>' +
        '</div>'
      );
    }).join('');

    // Foreign currency breakdown
    var curKeys = Object.keys(m.byCurrency);
    var curRows = curKeys.length ? curKeys.map(function (cur) {
      var c = m.byCurrency[cur];
      var avgFx = c.gross > 0 ? (c.inr / c.gross).toFixed(2) : '—';
      return (
        '<div class="p3-row">' +
        '  <span><strong>' + safeEsc(cur) + '</strong> (' + c.count + ' payouts · Fees: ' + c.fee.toFixed(2) + ')</span>' +
        '  <span><strong>' + fmtInr(c.inr) + '</strong> <small style="color:#71717a;">(Avg ₹' + avgFx + ')</small></span>' +
        '</div>'
      );
    }).join('') : '<div style="font-size:12px;color:#71717a;">No payouts logged in ' + safeEsc(m.fy) + ' yet.</div>';

    // Pending e-FIRA cards
    var firaBlock = m.pendingFiras.length
      ? '<div class="p3-banner-warn"><strong>' + m.pendingFiras.length + ' payment(s) in ' + safeEsc(m.fy) + ' are missing an e-FIRA PDF.</strong> Upload them now so you don\'t chase Infinity/Wise support in July.</div>' +
        m.pendingFiras.map(function (p) {
          return (
            '<div class="p3-row">' +
            '  <div><strong>' + safeEsc(p.voucherNo || 'Direct Payout') + '</strong><div style="font-size:11px;color:#71717a;">' + safeEsc(p.clientName || '') + ' · ' + safeEsc(p.paymentDate) + ' · ' + fmtInr(p.inrCredited) + '</div></div>' +
            '  <button class="p2-btn-sm p2-btn-warn" onclick="RichmanP2.openEfiraModal(\'' + safeEsc(p.paymentId) + '\')">Upload e-FIRA</button>' +
            '</div>'
          );
        }).join('')
      : '<div class="p3-banner-ok"><strong>All clear for ' + safeEsc(m.fy) + '!</strong> Every logged payout has an e-FIRA attached (or no payouts pending).</div>';

    // Checklist for this FY
    var fyChecks = (prefs.checklist && prefs.checklist[m.fy]) ? prefs.checklist[m.fy] : {};
    var checklistHtml = DEFAULT_CHECKLIST.map(function (item) {
      var checked = Boolean(fyChecks[item.id]);
      return (
        '<label class="p3-check-item ' + (checked ? 'done' : '') + '">' +
        '  <input type="checkbox" ' + (checked ? 'checked' : '') + ' onchange="RichmanITR.toggleCheck(\'' + item.id + '\', this.checked)" />' +
        '  <span>' + safeEsc(item.text) + '</span>' +
        '</label>'
      );
    }).join('');

    root.innerHTML = [
      '<div class="p3-fy-bar">',
      '  <div>',
      '    <div style="font-size:10px;letter-spacing:0.08em;text-transform:uppercase;color:#a1a1aa;">DIY Indian ITR Dashboard</div>',
      '    <div style="font-size:14px;font-weight:700;margin-top:2px;">' + safeEsc((window.state && window.state.brand) || 'Richman Accounts') + '</div>',
      '  </div>',
      '  <select onchange="RichmanITR.setFY(this.value)">' +
        fys.map(function (f) { return '<option value="' + safeEsc(f) + '"' + (f === m.fy ? ' selected' : '') + '>' + safeEsc(f) + '</option>'; }).join('') +
      '  </select>',
      '</div>',

      '<div class="p3-kpi-grid">',
      '  <div class="p3-stat dark">',
      '    <div class="p3-stat-k">FY Turnover (Bank INR)</div>',
      '    <div class="p3-stat-v">' + fmtInr(m.totalInr) + '</div>',
      '    <div class="p3-stat-s">' + m.payments.length + ' payouts · ' + m.invoices.length + ' invoices</div>',
      '  </div>',
      '  <div class="p3-stat">',
      '    <div class="p3-stat-k">Net Surplus (INR)</div>',
      '    <div class="p3-stat-v">' + fmtInr(m.netCashInr) + '</div>',
      '    <div class="p3-stat-s">Expenses: ' + fmtInrShort(m.totalExpenses) + '</div>',
      '  </div>',
      '</div>',

      // GST THRESHOLD CARD
      '<div class="card">',
      '  <div class="card-title">',
      '    <span>GST Registration &amp; LUT Tracker</span>',
      '    <select style="border:1px solid #d4d4d8;border-radius:6px;padding:3px 6px;font-size:11px;" onchange="RichmanITR.setGstLimit(this.value)">',
      '      <option value="2000000"' + (gstLimit === 2000000 ? ' selected' : '') + '>₹20L Limit (Standard)</option>',
      '      <option value="1000000"' + (gstLimit === 1000000 ? ' selected' : '') + '>₹10L Limit (Special States)</option>',
      '    </select>',
      '  </div>',
      '  <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:600;">',
      '    <span>' + fmtInrShort(m.totalInr) + ' / ' + fmtInrShort(gstLimit) + '</span>',
      '    <span>' + gstPct.toFixed(1) + '%</span>',
      '  </div>',
      '  <div class="p3-meter-track"><div class="p3-meter-fill ' + gstCls + '" style="width:' + gstPct.toFixed(1) + '%;"></div></div>',
      '  <div style="font-size:11.5px;color:#52525b;line-height:1.5;">' + gstAdvice + '</div>',
      '</div>',

      // e-FIRA ALERTS CARD
      '<div class="card">',
      '  <div class="card-title"><span>e-FIRA / FIRC Compliance Alerts (' + safeEsc(m.fy) + ')</span></div>',
      firaBlock,
      '</div>',

      // MONTHLY CASHFLOW
      '<div class="card">',
      '  <div class="card-title"><span>Monthly INR Receipts (Apr – Mar)</span></div>',
      '  <div class="p3-bars">' + barsHtml + '</div>',
      '</div>',

      // FOREIGN CURRENCY & PRESUMPTIVE TAX ESTIMATOR
      '<div class="card">',
      '  <div class="card-title"><span>Currency &amp; Effective FX Rate</span></div>',
      curRows,
      '</div>',

      '<div class="card">',
      '  <div class="card-title">',
      '    <span>Presumptive Taxable Income Estimator</span>',
      '    <select style="border:1px solid #d4d4d8;border-radius:6px;padding:3px 6px;font-size:11px;" onchange="RichmanITR.setScheme(this.value)">',
      '      <option value="44ADA"' + (prefs.scheme === '44ADA' ? ' selected' : '') + '>Sec 44ADA (50%)</option>',
      '      <option value="44AD"' + (prefs.scheme === '44AD' ? ' selected' : '') + '>Sec 44AD (6% Digital)</option>',
      '    </select>',
      '  </div>',
      '  <div class="p3-row"><span>Gross FY Receipts (Actual INR)</span><strong>' + fmtInr(m.totalInr) + '</strong></div>',
      '  <div class="p3-row"><span>Illustrative Deemed Profit (' + (prefs.scheme === '44AD' ? '6% Digital' : '50% Technical') + ')</span><strong>' + fmtInr(selectedProfit) + '</strong></div>',
      '  <div class="p3-row"><span>Actual Logged Expenses (Reference)</span><strong>' + fmtInr(m.totalExpenses) + '</strong></div>',
      '  <p style="font-size:11px;color:#71717a;margin:8px 0 0;line-height:1.45;">Illustrative estimate only — verify your eligible section (44ADA for technical consultancy vs. 44AD for eligible business) and current slab rebates on incometax.gov.in before filing ITR-4.</p>',
      '</div>',

      // EXPORT ITR PACK
      '<div class="card">',
      '  <div class="card-title"><span>Export DIY ITR Pack (' + safeEsc(m.fy) + ')</span></div>',
      '  <div class="action-bar" style="margin-bottom:8px;">',
      '    <button class="btn-primary" onclick="RichmanITR.exportItrPdf()">Export ITR PDF</button>',
      '    <button class="btn-outline" onclick="RichmanITR.copyCsv()">Copy CSV Ledger</button>',
      '  </div>',
      '  <button class="btn-outline" onclick="RichmanITR.copySummaryText()">Copy Plain-Text ITR Summary</button>',
      '</div>',

      // CHECKLIST
      '<div class="card">',
      '  <div class="card-title"><span>DIY Filing Checklist (' + safeEsc(m.fy) + ')</span></div>',
      checklistHtml,
      '</div>'
    ].join('\n');
  }

  /* ==================== EXPORTS ==================== */

  function buildPrintableDossier(m, prefs) {
    var brand = (window.state && window.state.brand) || 'Studio Mogli';
    var legal = (window.state && window.state.legal) || '';
    var pRows = m.payments.map(function (p) {
      return (
        '<tr>' +
        '  <td>' + safeEsc(p.paymentDate) + '</td>' +
        '  <td>' + safeEsc(p.voucherNo || 'Direct') + '</td>' +
        '  <td>' + safeEsc(p.clientName || '') + '</td>' +
        '  <td>' + safeEsc(p.gateway || '') + '</td>' +
        '  <td class="p3-pt-num">' + safeEsc(p.currency) + ' ' + Number(p.amountForeign || 0).toFixed(2) + '</td>' +
        '  <td class="p3-pt-num"><strong>' + fmtInr(p.inrCredited) + '</strong></td>' +
        '  <td>' + safeEsc(p.efiraNo || p.efiraStatus) + '</td>' +
        '</tr>'
      );
    }).join('') || '<tr><td colspan="7">No payments logged in this Financial Year.</td></tr>';

    var eRows = m.expenses.map(function (e) {
      return (
        '<tr>' +
        '  <td>' + safeEsc(e.date) + '</td>' +
        '  <td>' + safeEsc(e.category) + '</td>' +
        '  <td>' + safeEsc(e.vendor || '') + '</td>' +
        '  <td>' + safeEsc(e.notes || '') + '</td>' +
        '  <td class="p3-pt-num"><strong>' + fmtInr(e.amountInr) + '</strong></td>' +
        '</tr>'
      );
    }).join('') || '<tr><td colspan="5">No expenses logged in this Financial Year.</td></tr>';

    return [
      '<div style="border-bottom:2pt solid #111;padding-bottom:10px;display:flex;justify-content:space-between;align-items:flex-end;">',
      '  <div>',
      '    <div style="font-size:17pt;font-weight:700;">' + safeEsc(brand) + '</div>',
      '    <div style="font-size:9pt;color:#52525b;">' + safeEsc(legal) + '</div>',
      '  </div>',
      '  <div style="text-align:right;">',
      '    <div style="font-size:14pt;font-weight:300;letter-spacing:0.06em;text-transform:uppercase;">ITR &amp; Export Summary</div>',
      '    <div style="font-size:9pt;font-weight:700;">' + safeEsc(m.fy) + ' · Generated ' + new Date().toISOString().slice(0, 10) + '</div>',
      '  </div>',
      '</div>',

      '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin:14px 0;">',
      '  <div style="border:0.5pt solid #d4d4d8;padding:8px 10px;"><div style="font-size:7.5pt;color:#71717a;text-transform:uppercase;">Gross FY Receipts (INR)</div><div style="font-size:13pt;font-weight:700;margin-top:3px;">' + fmtInr(m.totalInr) + '</div></div>',
      '  <div style="border:0.5pt solid #d4d4d8;padding:8px 10px;"><div style="font-size:7.5pt;color:#71717a;text-transform:uppercase;">Logged Expenses (INR)</div><div style="font-size:13pt;font-weight:700;margin-top:3px;">' + fmtInr(m.totalExpenses) + '</div></div>',
      '  <div style="border:0.5pt solid #d4d4d8;padding:8px 10px;"><div style="font-size:7.5pt;color:#71717a;text-transform:uppercase;">Pending e-FIRAs</div><div style="font-size:13pt;font-weight:700;margin-top:3px;">' + m.pendingFiras.length + '</div></div>',
      '</div>',

      '<div style="font-size:9pt;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-top:14px;">1. Payments Received Register (' + safeEsc(m.fy) + ')</div>',
      '<table class="p3-pt-table">',
      '  <thead><tr><th>Date</th><th>Voucher</th><th>Client</th><th>Gateway</th><th class="p3-pt-num">Foreign</th><th class="p3-pt-num">INR Bank</th><th>e-FIRA</th></tr></thead>',
      '  <tbody>' + pRows + '</tbody>',
      '</table>',

      '<div style="font-size:9pt;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-top:18px;">2. Business Expenses (' + safeEsc(m.fy) + ')</div>',
      '<table class="p3-pt-table">',
      '  <thead><tr><th>Date</th><th>Category</th><th>Vendor</th><th>Notes</th><th class="p3-pt-num">INR</th></tr></thead>',
      '  <tbody>' + eRows + '</tbody>',
      '</table>',

      '<div style="margin-top:18px;font-size:7.5pt;color:#71717a;border-top:0.5pt solid #e4e4e7;padding-top:6px;">Prepared via Richman Accounts · studiomogli.com · Presumptive estimate (' + safeEsc(prefs.scheme) + '): ' + fmtInr(prefs.scheme === '44AD' ? m.totalInr * 0.06 : m.totalInr * 0.5) + ' (verify eligibility on incometax.gov.in).</div>'
    ].join('');
  }

  function csvCell(v) {
    return '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
  }

  /* ==================== PUBLIC API ==================== */

  var RichmanITR = {
    refresh: function () {
      updateTopBadge();
      var scr = document.getElementById('screen-itr');
      if (scr && scr.classList.contains('active')) renderItrDashboard();
    },

    setFY: function (fy) {
      var p = loadPrefs();
      p.selectedFy = fy;
      savePrefs(p);
      renderItrDashboard();
    },

    setGstLimit: function (val) {
      var p = loadPrefs();
      p.gstLimitInr = Number(val) || 2000000;
      savePrefs(p);
      renderItrDashboard();
    },

    setScheme: function (scheme) {
      var p = loadPrefs();
      p.scheme = scheme;
      savePrefs(p);
      renderItrDashboard();
    },

    toggleCheck: function (id, checked) {
      var p = loadPrefs();
      if (!p.checklist) p.checklist = {};
      if (!p.checklist[p.selectedFy]) p.checklist[p.selectedFy] = {};
      p.checklist[p.selectedFy][id] = Boolean(checked);
      savePrefs(p);
      renderItrDashboard();
    },

    exportItrPdf: function () {
      var prefs = loadPrefs();
      var m = computeFyMetrics(prefs.selectedFy);
      var printEl = document.getElementById('p3-itr-print-sheet');
      if (!printEl) return;

      printEl.innerHTML = buildPrintableDossier(m, prefs);
      document.body.classList.add('p3-printing-itr');

      var cleanup = function () {
        document.body.classList.remove('p3-printing-itr');
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      setTimeout(cleanup, 4000);

      var job = ('Richman_ITR_' + m.fy).replace(/[^a-zA-Z0-9_-]/g, '_');
      if (window.RichmanNative && window.RichmanNative.exportPdf) {
        window.RichmanNative.exportPdf(job);
      } else {
        window.print();
      }
    },

    copyCsv: function () {
      var prefs = loadPrefs();
      var m = computeFyMetrics(prefs.selectedFy);
      var lines = ['TYPE,DATE,FY,VOUCHER_OR_CAT,PARTY,CURRENCY,FOREIGN_AMT,FEE,INR_AMT,GATEWAY,EFIRA_NO,EFIRA_STATUS'];
      m.payments.forEach(function (p) {
        lines.push([
          'RECEIPT', p.paymentDate, p.fy, p.voucherNo, p.clientName, p.currency,
          p.amountForeign, p.gatewayFeeForeign, p.inrCredited, p.gateway, p.efiraNo, p.efiraStatus
        ].map(csvCell).join(','));
      });
      m.expenses.forEach(function (e) {
        lines.push([
          'EXPENSE', e.date, e.fy, e.category, e.vendor, 'INR',
          '', '', e.amountInr, '', '', e.notes
        ].map(csvCell).join(','));
      });
      var text = lines.join('\n');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          toast('FY CSV Ledger copied (' + (lines.length - 1) + ' rows)');
        });
      } else {
        prompt('Copy FY CSV:', text);
      }
    },

    copySummaryText: function () {
      var prefs = loadPrefs();
      var m = computeFyMetrics(prefs.selectedFy);
      var txt = [
        'RICHMAN ACCOUNTS — DIY ITR SUMMARY (' + m.fy + ')',
        'Gross Bank-Credited Turnover (INR): ' + fmtInr(m.totalInr),
        'Total Payouts Logged: ' + m.payments.length,
        'Logged Business Expenses (INR): ' + fmtInr(m.totalExpenses),
        'Net Surplus (INR): ' + fmtInr(m.netCashInr),
        'Pending e-FIRAs: ' + m.pendingFiras.length,
        'GST Threshold (' + fmtInrShort(prefs.gstLimitInr) + '): ' + ((m.totalInr / prefs.gstLimitInr) * 100).toFixed(1) + '% used',
        'Illustrative Presumptive Profit (44ADA 50%): ' + fmtInr(m.totalInr * 0.5),
        'Illustrative Presumptive Profit (44AD 6% Digital): ' + fmtInr(m.totalInr * 0.06)
      ].join('\n');

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function () {
          toast('ITR Summary copied to clipboard');
        });
      } else {
        prompt('Copy ITR Summary:', txt);
      }
    }
  };

  window.RichmanITR = RichmanITR;

  mountUI();
  DB.onChange(function () { RichmanITR.refresh(); });
  updateTopBadge();
})();
