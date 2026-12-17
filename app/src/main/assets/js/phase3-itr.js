/**
 * Richman Accounts — Phase 3 Unified Indian ITR Dashboard (v1.7.0 — Cash Basis, Gross/Fees/Net,
 * Domestic INR N/A, Cross-FY Alert, PAN-Wide ₹20L Meter, Native 21-Col Audit CSV & DIY Playbook)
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
    { id: 'c_bank', text: 'Reconcile Net Bank INR credited below with your dedicated Indian bank statement (Apr 1 – Mar 31).' },
    { id: 'c_fira', text: 'Verify every foreign payout has its e-FIRA / FIRC PDF + Bank UTR archived in your Drive FY/e-FIRA folder.' },
    { id: 'c_ais', text: 'Download AIS, TIS & Form 26AS from incometax.gov.in to confirm bank interest and any domestic TDS.' },
    { id: 'c_regime', text: 'File ITR-4 (Sugam) under Sec 44ADA on incometax.gov.in (annexure-less — do not upload e-FIRA PDFs).' },
    { id: 'c_gst', text: 'Track cumulative PAN-wide turnover (including outside receipts) against ₹20L GST + free annual LUT.' }
  ];

  function loadPrefs() {
    try {
      var parsed = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {};
      return Object.assign({
        selectedFy: DB.computeFY(),
        gstLimitInr: 2000000,
        scheme: '44ADA',
        checklist: {},
        outsidePanByFy: {}
      }, parsed);
    } catch (e) {
      return { selectedFy: DB.computeFY(), gstLimitInr: 2000000, scheme: '44ADA', checklist: {}, outsidePanByFy: {} };
    }
  }

  function savePrefs(p) {
    try {
      p.updatedAt = Date.now();
      localStorage.setItem(PREFS_KEY, JSON.stringify(p));
      if (window.RichmanTeam && typeof window.RichmanTeam.pushBrandForTeam === 'function' && DB.getConfig().scriptUrl && navigator.onLine) {
        clearTimeout(savePrefs._t);
        savePrefs._t = setTimeout(function () { window.RichmanTeam.pushBrandForTeam(true); }, 1200);
      }
    } catch (e) {}
  }

  function safeEsc(v) {
    return typeof window.esc === 'function'
      ? window.esc(v)
      : String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtInr(v) {
    return '₹' + Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtInrWhole(v) {
    return '₹' + Math.round(Number(v || 0)).toLocaleString('en-IN');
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

  function isDomestic(p) {
    return DB.isDomesticInr ? DB.isDomesticInr(p) : (String((p && p.currency) || '').toUpperCase() === 'INR');
  }

  function isPendingFira(p) {
    return DB.isEfiraPending ? DB.isEfiraPending(p) : (!isDomestic(p) && p.efiraStatus !== 'Attached');
  }

  function parseMonth(dateStr) {
    var m = String(dateStr || '').trim().match(/^\d{4}-(\d{2})/);
    if (m) return parseInt(m[1], 10);
    var d = dateStr ? new Date(dateStr) : null;
    return (d && !isNaN(d.getTime())) ? (d.getMonth() + 1) : 0;
  }

  function computePayBreakdown(p) {
    var dom = isDomestic(p);
    var grossF = Number(p.amountForeign || 0) || 0;
    var feeF = Number(p.gatewayFeeForeign || 0) || 0;
    var netF = Math.max(0, grossF - feeF);
    var netInr = Number(p.inrCredited || 0) || 0;
    if (dom) {
      var dGross = grossF > 0 ? grossF : (netInr + feeF);
      var dFee = feeF > 0 ? feeF : Math.max(0, dGross - netInr);
      return {
        isDomestic: true,
        grossForeign: dGross,
        feeForeign: dFee,
        netForeign: netInr,
        fxRate: 1,
        grossInr: netInr + dFee,
        feeInr: dFee,
        netInr: netInr
      };
    }
    var fx = (netF > 0 && netInr > 0) ? (netInr / netF) : ((grossF > 0 && netInr > 0) ? (netInr / grossF) : 0);
    var feeInr = (feeF > 0 && fx > 0) ? (feeF * fx) : 0;
    return {
      isDomestic: false,
      grossForeign: grossF,
      feeForeign: feeF,
      netForeign: netF,
      fxRate: fx,
      grossInr: netInr + feeInr,
      feeInr: feeInr,
      netInr: netInr
    };
  }

  function getAllFYs() {
    var set = {};
    set[DB.computeFY()] = true;
    DB.getPayments().forEach(function (p) {
      var fy = p.fy || DB.computeFY(p.paymentDate);
      if (fy) set[fy] = true;
    });
    DB.getExpenses().forEach(function (e) {
      var fy = e.fy || DB.computeFY(e.date);
      if (fy) set[fy] = true;
    });
    DB.getInvoices().forEach(function (i) {
      var fy = i.fy || DB.computeFY(i.issueDate);
      if (fy) set[fy] = true;
    });
    return Object.keys(set).sort().reverse();
  }

  function computeFyMetrics(fy) {
    var allInvoices = DB.getInvoices();
    var invById = {};
    var invByVoucher = {};
    allInvoices.forEach(function (inv) {
      if (inv.invoiceId) invById[inv.invoiceId] = inv;
      if (inv.voucherNo) invByVoucher[inv.voucherNo] = inv;
    });

    var payments = DB.getPayments().filter(function (p) { return (p.fy || DB.computeFY(p.paymentDate)) === fy; });
    var expenses = DB.getExpenses().filter(function (e) { return (e.fy || DB.computeFY(e.date)) === fy; });
    var invoices = allInvoices.filter(function (i) { return (i.fy || DB.computeFY(i.issueDate)) === fy && i.status !== 'Void'; });

    var totalNetInr = 0;
    var totalGrossInr = 0;
    var totalFeesInr = 0;
    var totalExpenses = 0;
    var byCurrency = {};
    var byGateway = {};
    var monthly = {};
    MONTHS_FY.forEach(function (x) { monthly[x.m] = 0; });

    var pendingFiras = [];
    var attachedFiras = 0;
    var domesticCount = 0;
    var crossFyList = [];

    payments.forEach(function (p) {
      var fin = computePayBreakdown(p);
      totalNetInr += fin.netInr;
      totalGrossInr += fin.grossInr;
      totalFeesInr += fin.feeInr;

      var cur = String(p.currency || (fin.isDomestic ? 'INR' : 'USD')).toUpperCase();
      if (!byCurrency[cur]) byCurrency[cur] = { gross: 0, fee: 0, inr: 0, count: 0 };
      byCurrency[cur].gross += fin.grossForeign;
      byCurrency[cur].fee += fin.feeForeign;
      byCurrency[cur].inr += fin.netInr;
      byCurrency[cur].count += 1;

      var gw = p.gateway || 'Other';
      byGateway[gw] = (byGateway[gw] || 0) + fin.netInr;

      var mo = parseMonth(p.paymentDate);
      if (mo) monthly[mo] = (monthly[mo] || 0) + fin.netInr;

      if (fin.isDomestic) {
        domesticCount += 1;
      } else if (isPendingFira(p)) {
        pendingFiras.push(p);
      } else {
        attachedFiras += 1;
      }

      var inv = (p.invoiceId && invById[p.invoiceId]) || (p.voucherNo && invByVoucher[p.voucherNo]) || null;
      var invDate = inv ? inv.issueDate : '';
      var invFy = invDate ? (inv.fy || DB.computeFY(invDate)) : '';
      if (inv && inv.status !== 'Void' && invFy && invFy !== fy) {
        crossFyList.push({
          voucherNo: inv.voucherNo || p.voucherNo || 'Unlinked',
          invDate: invDate,
          invFy: invFy,
          payDate: p.paymentDate || '',
          payFy: fy,
          netInr: fin.netInr
        });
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
      invById: invById,
      invByVoucher: invByVoucher,
      totalInr: totalNetInr,
      totalGrossInr: totalGrossInr,
      totalFeesInr: totalFeesInr,
      totalExpenses: totalExpenses,
      netCashInr: totalNetInr - totalExpenses,
      byCurrency: byCurrency,
      byGateway: byGateway,
      monthly: monthly,
      pendingFiras: pendingFiras,
      attachedFiras: attachedFiras,
      domesticCount: domesticCount,
      crossFyList: crossFyList
    };
  }

  /* ==================== MOUNT TOPBAR PILL & ITR SCREEN ==================== */

  function mountUI() {
    var subEl = document.querySelector('.topbar .brand-sub');
    if (subEl && !document.getElementById('p3-itr-pill')) {
      var pill = document.createElement('span');
      pill.id = 'p3-itr-pill';
      pill.className = 'p3-itr-pill';
      pill.onclick = function () { window.openTab('itr'); };
      pill.innerHTML = '<span>ITR</span><span id="p3-itr-badge" class="p3-alert-count" style="display:none;">0</span>';
      subEl.appendChild(pill);
    }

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
    var pending = DB.getPayments().filter(isPendingFira).length;
    if (pending > 0) {
      badge.textContent = String(pending);
      badge.style.display = 'inline-flex';
    } else {
      badge.style.display = 'none';
    }
  }

  /* ==================== RENDER UNIFIED DIY ITR DASHBOARD ==================== */

  function renderItrDashboard() {
    var root = document.getElementById('screen-itr');
    if (!root) return;

    var prefs = loadPrefs();
    var fys = getAllFYs();
    if (fys.indexOf(prefs.selectedFy) < 0) prefs.selectedFy = fys[0];

    var m = computeFyMetrics(prefs.selectedFy);
    var outsideAmt = Number((prefs.outsidePanByFy && prefs.outsidePanByFy[m.fy]) || 0) || 0;
    var panCombined = m.totalGrossInr + outsideAmt;
    var gstLimit = Number(prefs.gstLimitInr || 2000000);
    var gstPct = gstLimit > 0 ? Math.min(100, (panCombined / gstLimit) * 100) : 0;
    var gstRemaining = Math.max(0, gstLimit - panCombined);
    var gstCls = gstPct >= 100 ? 'danger' : (gstPct >= 80 ? 'warn' : '');

    var gstAdvice = gstPct >= 100
      ? 'Combined PAN turnover has crossed ' + fmtInrShort(gstLimit) + '. Register for GST & file a free annual LUT (Form GST RFD-11) so international exports stay at 0% GST.'
      : gstPct >= 80
        ? 'You are within ' + fmtInrShort(gstRemaining) + ' of the ' + fmtInrShort(gstLimit) + ' PAN-wide GST limit. Plan GST + free annual LUT ahead of time.'
        : 'Headroom remaining before ' + fmtInrShort(gstLimit) + ' PAN-wide Non-GST limit: <strong>' + fmtInrShort(gstRemaining) + '</strong>.';

    var est44ADA = m.totalGrossInr * 0.50;
    var est44AD = m.totalGrossInr * 0.06;
    var selectedProfit = prefs.scheme === '44AD' ? est44AD : est44ADA;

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

    var firaSummaryPills =
      '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">' +
      '  <span class="v151-chip v151-chip-ok">Foreign e-FIRA Attached: ' + m.attachedFiras + '</span>' +
      '  <span class="v151-chip ' + (m.pendingFiras.length ? 'v151-chip-danger' : 'v151-chip-ok') + '">Foreign Pending: ' + m.pendingFiras.length + '</span>' +
      '  <span class="v151-chip">Domestic INR (N/A): ' + m.domesticCount + '</span>' +
      '</div>';

    var firaBlock = firaSummaryPills + (m.pendingFiras.length
      ? '<div class="p3-banner-warn"><strong>' + m.pendingFiras.length + ' foreign payout(s) in ' + safeEsc(m.fy) + ' are missing an e-FIRA PDF.</strong> Upload them now so your Drive FY/e-FIRA folder stays audit-ready.</div>' +
        m.pendingFiras.map(function (p) {
          return (
            '<div class="p3-row">' +
            '  <div><strong>' + safeEsc(p.voucherNo || 'Direct Payout') + '</strong><div style="font-size:11px;color:#71717a;">' + safeEsc(p.clientName || '') + ' · ' + safeEsc(p.paymentDate) + ' · ' + fmtInr(p.inrCredited) + '</div></div>' +
            '  <button class="p2-btn-sm p2-btn-warn" onclick="RichmanP2.openEfiraModal(\'' + safeEsc(p.paymentId) + '\')">Upload e-FIRA</button>' +
            '</div>'
          );
        }).join('')
      : '<div class="p3-banner-ok"><strong>All clear for ' + safeEsc(m.fy) + '!</strong> Every foreign payout has an e-FIRA attached (domestic INR receipts are auto-marked N/A).</div>');

    var crossFyCard = m.crossFyList.length ? (
      '<div class="v151-crossfy-box">' +
      '  <strong>Cross-FY Boundary Alert (' + m.crossFyList.length + ' invoice' + (m.crossFyList.length > 1 ? 's' : '') + ')</strong>' +
      '  Billed in one FY, paid in another — counted by <em>Payment Receipt Date</em> for ITR Cash Basis, verify <em>Invoice Date</em> if tracking GST accrual:' +
        m.crossFyList.map(function (c) {
          return '<div class="v151-crossfy-item">• <b>' + safeEsc(c.voucherNo) + '</b>: Billed ' + safeEsc(c.invDate) + ' (' + safeEsc(c.invFy) + ') → Paid ' + safeEsc(c.payDate) + ' (' + safeEsc(c.payFy) + ') · ' + fmtInrWhole(c.netInr) + '</div>';
        }).join('') +
      '</div>'
    ) : '';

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
      '    <div style="font-size:10px;letter-spacing:0.08em;text-transform:uppercase;color:#a1a1aa;">DIY Indian ITR Dashboard · Cash Basis</div>',
      '    <div style="font-size:14px;font-weight:700;margin-top:2px;">' + safeEsc((window.state && window.state.brand) || 'Studio Mogli') + '</div>',
      '  </div>',
      '  <select onchange="RichmanITR.setFY(this.value)">' +
        fys.map(function (f) { return '<option value="' + safeEsc(f) + '"' + (f === m.fy ? ' selected' : '') + '>' + safeEsc(f) + '</option>'; }).join('') +
      '  </select>',
      '</div>',

      '<div class="v151-kpi-grid" style="margin-bottom:10px;">',
      '  <div class="v151-kpi">',
      '    <div class="v151-kpi-label">Gross Receipts</div>',
      '    <div class="v151-kpi-val">' + fmtInrWhole(m.totalGrossInr) + '</div>',
      '    <div class="v151-kpi-sub">Before FX/gw fees</div>',
      '  </div>',
      '  <div class="v151-kpi">',
      '    <div class="v151-kpi-label">Platform Fees</div>',
      '    <div class="v151-kpi-val">' + fmtInrWhole(m.totalFeesInr) + '</div>',
      '    <div class="v151-kpi-sub">Est. INR deducted</div>',
      '  </div>',
      '  <div class="v151-kpi" style="background:#111111;border-color:#111111;">',
      '    <div class="v151-kpi-label" style="color:#a1a1aa;">Net Bank INR</div>',
      '    <div class="v151-kpi-val" style="color:#ffffff;">' + fmtInrWhole(m.totalInr) + '</div>',
      '    <div class="v151-kpi-sub" style="color:#d4d4d8;">' + m.payments.length + ' payouts · ' + m.invoices.length + ' inv</div>',
      '  </div>',
      '</div>',

      crossFyCard,

      // PAN-WIDE GST THRESHOLD CARD
      '<div class="card">',
      '  <div class="card-title">',
      '    <span>PAN-Wide GST &amp; LUT Meter</span>',
      '    <select style="border:1px solid #d4d4d8;border-radius:6px;padding:3px 6px;font-size:11px;" onchange="RichmanITR.setGstLimit(this.value)">',
      '      <option value="2000000"' + (gstLimit === 2000000 ? ' selected' : '') + '>₹20L Limit (Standard)</option>',
      '      <option value="1000000"' + (gstLimit === 1000000 ? ' selected' : '') + '>₹10L Limit (Special States)</option>',
      '    </select>',
      '  </div>',
      '  <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;">',
      '    <span>' + fmtInrShort(panCombined) + ' / ' + fmtInrShort(gstLimit) + '</span>',
      '    <span>' + gstPct.toFixed(1) + '%</span>',
      '  </div>',
      '  <div class="p3-meter-track"><div class="p3-meter-fill ' + gstCls + '" style="width:' + gstPct.toFixed(1) + '%;"></div></div>',
      '  <div class="v151-outside-row" style="margin-bottom:6px;">',
      '    <label>Outside receipts under proprietor PAN (₹)</label>',
      '    <input type="number" min="0" step="1000" value="' + (outsideAmt || '') + '" placeholder="0" onchange="RichmanITR.setOutsidePan(this.value)" />',
      '  </div>',
      '  <div style="font-size:11.5px;color:#52525b;line-height:1.5;">' + gstAdvice + '</div>',
      '</div>',

      // e-FIRA ALERTS CARD
      '<div class="card">',
      '  <div class="card-title"><span>e-FIRA / FIRC Compliance (' + safeEsc(m.fy) + ')</span></div>',
      firaBlock,
      '</div>',

      // MONTHLY CASHFLOW
      '<div class="card">',
      '  <div class="card-title"><span>Monthly Net Bank INR (Apr – Mar)</span></div>',
      '  <div class="p3-bars">' + barsHtml + '</div>',
      '</div>',

      // FOREIGN CURRENCY & FX
      '<div class="card">',
      '  <div class="card-title"><span>Currency &amp; Effective FX Rate</span></div>',
      curRows,
      '</div>',

      // PRESUMPTIVE TAX ESTIMATOR
      '<div class="card">',
      '  <div class="card-title">',
      '    <span>Presumptive Taxable Income Estimator</span>',
      '    <select style="border:1px solid #d4d4d8;border-radius:6px;padding:3px 6px;font-size:11px;" onchange="RichmanITR.setScheme(this.value)">',
      '      <option value="44ADA"' + (prefs.scheme === '44ADA' ? ' selected' : '') + '>Sec 44ADA (50%)</option>',
      '      <option value="44AD"' + (prefs.scheme === '44AD' ? ' selected' : '') + '>Sec 44AD (6% Digital)</option>',
      '    </select>',
      '  </div>',
      '  <div class="p3-row"><span>Gross FY Receipts Equiv. (INR)</span><strong>' + fmtInr(m.totalGrossInr) + '</strong></div>',
      '  <div class="p3-row"><span>Net Bank Credited (INR)</span><strong>' + fmtInr(m.totalInr) + '</strong></div>',
      '  <div class="p3-row"><span>Illustrative Deemed Profit (' + (prefs.scheme === '44AD' ? '6% Digital' : '50% Technical') + ')</span><strong>' + fmtInr(selectedProfit) + '</strong></div>',
      '  <div class="p3-row"><span>Logged Expenses (Reference · Net Surplus ' + fmtInrShort(m.netCashInr) + ')</span><strong>' + fmtInr(m.totalExpenses) + '</strong></div>',
      '  <p style="font-size:11px;color:#71717a;margin:8px 0 0;line-height:1.45;">Cash Basis (by Payment Receipt Date). Illustrative estimate only — verify section eligibility and slabs on incometax.gov.in before filing ITR-4.</p>',
      '</div>',

      // EXPORT AUDIT-READY ITR PACK
      '<div class="card">',
      '  <div class="card-title"><span>Export Audit-Ready ITR Pack (' + safeEsc(m.fy) + ')</span></div>',
      '  <div class="action-bar" style="margin-bottom:8px;">',
      '    <button class="btn-primary" onclick="RichmanITR.exportAuditCsv()">Export 21-Col ITR CSV</button>',
      '    <button class="btn-outline" onclick="RichmanITR.exportItrPdf()">Export ITR PDF</button>',
      '  </div>',
      '  <div class="action-bar">',
      '    <button class="btn-outline" onclick="RichmanITR.copyCsv()">Copy CSV Text</button>',
      '    <button class="btn-outline" onclick="RichmanITR.copySummaryText()">Copy Plain Summary</button>',
      '  </div>',
      '</div>',

      // CHECKLIST
      '<div class="card">',
      '  <div class="card-title"><span>DIY Filing Checklist (' + safeEsc(m.fy) + ')</span></div>',
      checklistHtml,
      '</div>',

      // STUDIO MOGLI DIY FILING PLAYBOOK LAUNCHER
      '<div id="v15-itr-playbook-card" class="v15-guide-card">',
      '  <div class="v15-guide-head">',
      '    <div>',
      '      <h4 class="v15-guide-title">Studio Mogli DIY Filing Playbook (' + safeEsc(m.fy) + ')</h4>',
      '      <p class="v15-guide-sub">Step-by-step ITR-4 (44ADA), e-FIRA archive rules, ₹20L GST/LUT 0% guide &amp; scaling roadmap — works offline.</p>',
      '    </div>',
      '    <button type="button" class="v15-guide-open-btn" onclick="window.RichmanV140 && RichmanV140.openPlaybook(\'routine\')">Open Guide</button>',
      '  </div>',
      '  <div class="v15-guide-pills">',
      '    <span class="v15-pill v15-pill-green">Non-GST &lt; ₹20L</span>',
      '    <span class="v15-pill v15-pill-green">Exports: 0% GST w/ LUT</span>',
      '    <span class="v15-pill">No e-FIRA Upload on ITR</span>',
      '    <span class="v15-pill">SAC 998314</span>',
      '  </div>',
      '</div>'
    ].join('\n');
  }

  /* ==================== EXPORTS (21-COL AUDIT CSV + PRINTABLE PDF) ==================== */

  function csvCell(v) {
    return '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
  }

  function buildAuditCsvText(m) {
    var headers = [
      'FY', 'Payment Date', 'Invoice No', 'Invoice Date', 'Cross-FY Flag',
      'Client Name', 'Country', 'Currency', 'Gross Foreign', 'Gateway Fee Foreign',
      'Net Foreign', 'Effective FX Rate', 'Gross INR Equiv', 'Est Fee INR',
      'Net Bank INR Credited', 'Payment Channel', 'Bank UTR Ref',
      'RBI Purpose Code', 'e-FIRA Status', 'e-FIRA No', 'e-FIRA Drive Link'
    ];
    var lines = [headers.map(csvCell).join(',')];

    m.payments.forEach(function (p) {
      var fin = computePayBreakdown(p);
      var inv = (p.invoiceId && m.invById[p.invoiceId]) || (p.voucherNo && m.invByVoucher[p.voucherNo]) || null;
      var invDate = inv ? (inv.issueDate || '') : '';
      var invFy = invDate ? (inv.fy || DB.computeFY(invDate)) : '';
      var payFy = p.fy || DB.computeFY(p.paymentDate);
      var crossFlag = (inv && inv.status !== 'Void' && invFy && payFy && invFy !== payFy)
        ? ('YES (' + invFy + ' -> ' + payFy + ')') : 'NO';

      lines.push([
        payFy,
        p.paymentDate || '',
        p.voucherNo || (inv ? inv.voucherNo : ''),
        invDate,
        crossFlag,
        p.clientName || (inv ? (inv.clientCompany || inv.clientName) : ''),
        p.country || (inv ? inv.country : (fin.isDomestic ? 'India' : '')),
        String(p.currency || (fin.isDomestic ? 'INR' : 'USD')).toUpperCase(),
        fin.grossForeign.toFixed(2),
        fin.feeForeign.toFixed(2),
        fin.netForeign.toFixed(2),
        fin.fxRate ? fin.fxRate.toFixed(4) : '',
        fin.grossInr.toFixed(2),
        fin.feeInr.toFixed(2),
        fin.netInr.toFixed(2),
        p.gateway || '',
        p.bankUtr || '',
        p.purposeCode || (fin.isDomestic ? 'N/A' : ''),
        p.efiraStatus || (fin.isDomestic ? 'N/A (Domestic)' : 'Pending'),
        p.efiraNo || '',
        p.efiraLink || ''
      ].map(csvCell).join(','));
    });

    lines.push([
      m.fy, 'TOTAL', '', '', '', '', '', '', '', '', '', '',
      m.totalGrossInr.toFixed(2), m.totalFeesInr.toFixed(2), m.totalInr.toFixed(2),
      '', '', '', 'Attached:' + m.attachedFiras + ' Pending:' + m.pendingFiras.length + ' Dom:' + m.domesticCount, '', ''
    ].map(csvCell).join(','));

    return '\uFEFF' + lines.join('\r\n');
  }

  function buildPrintableDossier(m, prefs) {
    var brand = (window.state && window.state.brand) || 'Studio Mogli';
    var legal = (window.state && window.state.legal) || '';
    var pRows = m.payments.map(function (p) {
      return (
        '<tr>' +
        '  <td>' + safeEsc(p.paymentDate) + '</td>' +
        '  <td>' + safeEsc(p.voucherNo || 'Direct') + '</td>' +
        '  <td>' + safeEsc(p.clientName || '') + '</td>' +
        '  <td>' + safeEsc(p.gateway || '') + (p.bankUtr ? '<br/><small>UTR: ' + safeEsc(p.bankUtr) + '</small>' : '') + '</td>' +
        '  <td class="p3-pt-num">' + safeEsc(p.currency) + ' ' + Number(p.amountForeign || 0).toFixed(2) + '</td>' +
        '  <td class="p3-pt-num"><strong>' + fmtInr(p.inrCredited) + '</strong></td>' +
        '  <td>' + safeEsc(p.efiraNo || p.efiraStatus) + (p.purposeCode && p.purposeCode !== 'N/A' ? '<br/><small>' + safeEsc(p.purposeCode) + '</small>' : '') + '</td>' +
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
      '    <div style="font-size:9pt;font-weight:700;">' + safeEsc(m.fy) + ' · Cash Basis · Generated ' + (function(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');})() + '</div>',
      '  </div>',
      '</div>',

      '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin:14px 0;">',
      '  <div style="border:0.5pt solid #d4d4d8;padding:8px 10px;"><div style="font-size:7.5pt;color:#71717a;text-transform:uppercase;">Gross Receipts Equiv.</div><div style="font-size:13pt;font-weight:700;margin-top:3px;">' + fmtInr(m.totalGrossInr) + '</div></div>',
      '  <div style="border:0.5pt solid #d4d4d8;padding:8px 10px;"><div style="font-size:7.5pt;color:#71717a;text-transform:uppercase;">Net Bank Credited</div><div style="font-size:13pt;font-weight:700;margin-top:3px;">' + fmtInr(m.totalInr) + '</div></div>',
      '  <div style="border:0.5pt solid #d4d4d8;padding:8px 10px;"><div style="font-size:7.5pt;color:#71717a;text-transform:uppercase;">Foreign Pending e-FIRAs</div><div style="font-size:13pt;font-weight:700;margin-top:3px;">' + m.pendingFiras.length + '</div></div>',
      '</div>',

      '<div style="font-size:9pt;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-top:14px;">1. Payments Received Register (' + safeEsc(m.fy) + ')</div>',
      '<table class="p3-pt-table">',
      '  <thead><tr><th>Date</th><th>Voucher</th><th>Client</th><th>Gateway / UTR</th><th class="p3-pt-num">Foreign</th><th class="p3-pt-num">INR Bank</th><th>e-FIRA / RBI</th></tr></thead>',
      '  <tbody>' + pRows + '</tbody>',
      '</table>',

      '<div style="font-size:9pt;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-top:18px;">2. Business Expenses (' + safeEsc(m.fy) + ')</div>',
      '<table class="p3-pt-table">',
      '  <thead><tr><th>Date</th><th>Category</th><th>Vendor</th><th>Notes</th><th class="p3-pt-num">INR</th></tr></thead>',
      '  <tbody>' + eRows + '</tbody>',
      '</table>',

      '<div style="margin-top:18px;font-size:7.5pt;color:#71717a;border-top:0.5pt solid #e4e4e7;padding-top:6px;">Prepared via Richman Accounts · studiomogli.com · Presumptive estimate (' + safeEsc(prefs.scheme) + '): ' + fmtInr(prefs.scheme === '44AD' ? m.totalGrossInr * 0.06 : m.totalGrossInr * 0.5) + ' (verify eligibility on incometax.gov.in).</div>'
    ].join('');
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
      p.selectedViewFy = fy;
      savePrefs(p);
      renderItrDashboard();
      try { window.dispatchEvent(new CustomEvent('ra:fy-changed', { detail: { selectedViewFy: fy } })); } catch (e) {}
    },

    setGstLimit: function (val) {
      var p = loadPrefs();
      p.gstLimitInr = Number(val) || 2000000;
      savePrefs(p);
      renderItrDashboard();
    },

    setOutsidePan: function (val) {
      var p = loadPrefs();
      if (!p.outsidePanByFy) p.outsidePanByFy = {};
      var num = parseFloat(val);
      p.outsidePanByFy[p.selectedFy] = (isFinite(num) && num > 0) ? num : 0;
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

    exportAuditCsv: function () {
      var prefs = loadPrefs();
      var m = computeFyMetrics(prefs.selectedFy);
      var csvText = buildAuditCsvText(m);
      var safeFy = m.fy.replace(/[^a-zA-Z0-9-]/g, '_');
      var fileName = 'StudioMogli_ITR_' + safeFy + '.csv';

      if (window.RichmanNative && typeof window.RichmanNative.saveTextFile === 'function') {
        var cbId = 'itr_csv_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
        var onDone = function (payloadStr) {
          try {
            var res = typeof payloadStr === 'string' ? JSON.parse(payloadStr) : payloadStr;
            if (res && res.ok) {
              toast('Saved: ' + (res.savedPath || fileName));
              if (res.uri && window.RichmanNative.shareFileUri) {
                window.RichmanNative.shareFileUri(res.uri, 'text/csv', 'Studio Mogli ITR Ledger (' + m.fy + ')');
              }
            } else {
              toast('CSV export failed: ' + ((res && res.error) || 'Unknown error'));
            }
          } catch (e) {
            toast('Saved to Downloads/Richman Accounts/' + fileName);
          }
        };
        if (typeof window.__raRegisterNativeCallback === 'function') {
          window.__raRegisterNativeCallback(cbId, onDone);
        } else {
          var prevCb = window.__raNativeCallback;
          window.__raNativeCallback = function (id, raw) {
            if (id === cbId) { onDone(raw); return; }
            if (typeof prevCb === 'function') prevCb(id, raw);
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
        this.copyCsv();
      }
    },

    prepareItrPrintSheet: function () {
      var prefs = loadPrefs();
      var m = computeFyMetrics(prefs.selectedFy);
      var printEl = document.getElementById('p3-itr-print-sheet');
      if (!printEl) return null;
      printEl.innerHTML = buildPrintableDossier(m, prefs);
      return { el: printEl, fy: m.fy };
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
      var text = buildAuditCsvText(m).replace(/^\uFEFF/, '');
      if (window.RichmanNative && typeof window.RichmanNative.copyToClipboard === 'function' && window.RichmanNative.copyToClipboard(text)) {
        toast('21-col FY CSV copied (' + m.payments.length + ' payouts)');
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          toast('21-col FY CSV copied (' + m.payments.length + ' payouts)');
        });
      } else {
        prompt('Copy FY CSV:', text);
      }
    },

    copySummaryText: function () {
      var prefs = loadPrefs();
      var m = computeFyMetrics(prefs.selectedFy);
      var outsideAmt = Number((prefs.outsidePanByFy && prefs.outsidePanByFy[m.fy]) || 0) || 0;
      var panTotal = m.totalGrossInr + outsideAmt;
      var txt = [
        'RICHMAN ACCOUNTS — DIY ITR SUMMARY (' + m.fy + ' · Cash Basis)',
        'Gross Receipts Equiv. (INR): ' + fmtInr(m.totalGrossInr),
        'Est. Platform / FX Fees (INR): ' + fmtInr(m.totalFeesInr),
        'Net Bank Credited (INR): ' + fmtInr(m.totalInr),
        'Total Payouts Logged: ' + m.payments.length + ' (Foreign Attached: ' + m.attachedFiras + ', Foreign Pending: ' + m.pendingFiras.length + ', Domestic INR: ' + m.domesticCount + ')',
        'Logged Business Expenses (INR): ' + fmtInr(m.totalExpenses),
        'PAN-Wide GST Meter (' + fmtInrShort(prefs.gstLimitInr) + '): ' + fmtInr(panTotal) + ' (' + ((panTotal / prefs.gstLimitInr) * 100).toFixed(1) + '%)',
        'Illustrative Presumptive Profit (44ADA 50%): ' + fmtInr(m.totalGrossInr * 0.5)
      ].join('\n');

      if (window.RichmanNative && typeof window.RichmanNative.copyToClipboard === 'function' && window.RichmanNative.copyToClipboard(txt)) {
        toast('ITR Summary copied to clipboard');
        return;
      }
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
  window.addEventListener('ra:fy-changed', function () { RichmanITR.refresh(); });
  updateTopBadge();
})();
