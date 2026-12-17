/**
 * Richman Accounts — V1.7.2 Phase 3 Rewired 2-Page Split Bilingual PDF Engine
 *
 * Rewired directly against real repo DOM & APIs:
 * - Waits strictly for Phase G readiness (__RA_V170_G_READY__ || __RA_V161_G_READY__) so
 *   renderInvoice wraps cleanly LAST: Base -> A -> B -> C -> D -> G -> H.
 * - Renames `#lang-dual` and `.v2b-lang-btn[data-lang="dual"]` to `2-Page` (tooltip: Page 1 ES · Page 2 EN).
 * - Uses real `window.state.voucher` in Page 1 (Español) and Page 2 (English Reference Copy) banners.
 * - Places Preview info banner cleanly OUTSIDE `#v2a-zoom-sizer` (right above `#v2a-zoom-bar`)
 *   and calls `RichmanV2A.refreshZoom()` so `#v2a-zoom-sizer` expands to show both pages smoothly.
 * - Pure `EN` and `ES` stay crisp 1-page invoices untouched.
 */
(function () {
  if (window.__RA_V172_H__) return;
  window.__RA_V172_H__ = true;
  window.__RA_V162_H__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseH.css';
  document.head.appendChild(css);

  if (!document.getElementById('ra-v162-inline-pdf-css')) {
    var st = document.createElement('style');
    st.id = 'ra-v162-inline-pdf-css';
    st.textContent =
      '#invoice-sheet.ra-split-dual,#invoice-sheet:has(.ra-pdf-page){padding:0!important;background:transparent!important;box-shadow:none!important;border:none!important;}' +
      '.ra-pdf-page{width:794px;min-height:1123px;box-sizing:border-box;background:#ffffff;position:relative;padding:42px 48px 36px 48px;margin:0 auto;display:flex;flex-direction:column;overflow:visible;}' +
      '.ra-pdf-page>.inv-bottom{margin-top:auto!important;padding-top:14px;}' +
      '.ra-page-banner{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:6px 10px;border-radius:6px;margin-bottom:14px;font-size:9.5px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;}' +
      '.ra-page-banner-es{background:#f4f4f5;color:#3f3f46;border:1px solid #e4e4e7;}' +
      '.ra-page-banner-en{background:#eff6ff;color:#1e3a8a;border:1px solid #bfdbfe;}' +
      '.ra-page-banner-tag{white-space:nowrap;font-weight:800;}' +
      '@media print{.ra-page-gap-label,.v162-split-pill{display:none!important;}.ra-pdf-page{border:none!important;box-shadow:none!important;margin:0!important;page-break-after:always;break-after:page;}.ra-pdf-page:last-of-type{page-break-after:auto;break-after:auto;}}';
    document.head.appendChild(st);
  }

  function safeEsc(v) {
    return typeof window.esc === 'function'
      ? window.esc(v)
      : String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function updateDualLangButtonLabels() {
    var tip = '2-Page Split PDF: Page 1 Español · Page 2 English Reference Copy';
    var topBtn = document.getElementById('lang-dual');
    if (topBtn && !topBtn.getAttribute('data-v172-renamed')) {
      topBtn.setAttribute('data-v172-renamed', '1');
      topBtn.textContent = '2-Page';
      topBtn.title = tip;
    }
    document.querySelectorAll('.v2b-lang-btn[data-lang="dual"], button[onclick*="setLang(\'dual\')"], button[onclick*="setLang(\\"dual\\")"]').forEach(function (b) {
      if (!b.getAttribute('data-v172-renamed')) {
        b.setAttribute('data-v172-renamed', '1');
        b.textContent = '2-Page';
        b.title = tip;
      }
    });
  }

  function updatePreviewSplitBanner(isDual) {
    var preview = document.getElementById('screen-preview');
    if (!preview) return;
    var existing = document.getElementById('v162-preview-split-pill');
    if (!isDual) {
      if (existing) existing.remove();
      return;
    }
    if (!existing) {
      existing = document.createElement('div');
      existing.id = 'v162-preview-split-pill';
      existing.className = 'v162-split-pill';
      // Place cleanly OUTSIDE #v2a-zoom-sizer (right above #v2a-zoom-bar or #v2a-zoom-stage)
      var anchor = document.getElementById('v2a-zoom-bar') || document.getElementById('v2a-zoom-stage') || preview.firstChild;
      if (anchor && anchor.parentNode === preview) {
        preview.insertBefore(existing, anchor);
      } else {
        preview.appendChild(existing);
      }
    }
    var voucherNo = (window.state && (window.state.voucher || window.state.invoiceNo)) || '';
    existing.innerHTML =
      '<div>2-Page Split Bilingual Mode Active' +
        '<small>Page 1: Español (Original) · Page 2: English Reference Copy (' + safeEsc(voucherNo || 'Same Invoice') + ')</small>' +
      '</div>' +
      '<span>2 Pages</span>';
  }

  function snapshotDynamicFields() {
    var s = window.state || {};
    return {
      lang: s.lang,
      notes: s.notes,
      wise: s.wise,
      paymentProfileSnapshot: s.paymentProfileSnapshot ? Object.assign({}, s.paymentProfileSnapshot) : null,
      items: Array.isArray(s.items)
        ? s.items.map(function (it) {
            return { title: it.title, desc: it.desc };
          })
        : []
    };
  }

  function restoreDynamicFields(snap) {
    if (!window.state || !snap) return;
    var s = window.state;
    s.lang = snap.lang;
    s.notes = snap.notes;
    s.wise = snap.wise;
    if (snap.paymentProfileSnapshot) s.paymentProfileSnapshot = snap.paymentProfileSnapshot;
    if (Array.isArray(s.items) && Array.isArray(snap.items)) {
      s.items.forEach(function (it, idx) {
        if (!snap.items[idx]) return;
        it.title = snap.items[idx].title;
        it.desc = snap.items[idx].desc;
      });
    }
  }

  function buildPageBannerHtml(lang, voucherNo) {
    var safeV = safeEsc(voucherNo || '');
    if (lang === 'es') {
      return (
        '<div class="ra-page-banner ra-page-banner-es">' +
          '<span>FACTURA ORIGINAL — ESPAÑOL' + (safeV ? (' · ' + safeV) : '') + '</span>' +
          '<span class="ra-page-banner-tag">PÁGINA 1 DE 2</span>' +
        '</div>'
      );
    }
    return (
      '<div class="ra-page-banner ra-page-banner-en">' +
        '<span>ENGLISH REFERENCE COPY — SAME INVOICE' + (safeV ? (' (' + safeV + ')') : '') + '</span>' +
        '<span class="ra-page-banner-tag">PAGE 2 OF 2</span>' +
      '</div>'
    );
  }

  function installSplitPdfWrapper() {
    if (typeof window.renderInvoice !== 'function' || window.renderInvoice.__v172SplitWrapped) return;
    var innerRender = window.renderInvoice;
    var isBuildingSplit = false;

    var wrappedRender = function () {
      var sheet = document.getElementById('invoice-sheet');
      if (isBuildingSplit || !window.state || window.state.lang !== 'dual' || !sheet) {
        if (sheet && (!window.state || window.state.lang !== 'dual')) {
          sheet.classList.remove('ra-split-dual');
        }
        updatePreviewSplitBanner(false);
        var r = innerRender.apply(this, arguments);
        if (window.RichmanV2A && typeof window.RichmanV2A.refreshZoom === 'function') {
          var prevEl = document.getElementById('screen-preview');
          if (prevEl && prevEl.classList.contains('active')) {
            setTimeout(function () { window.RichmanV2A.refreshZoom(); }, 25);
          }
        }
        return r;
      }

      isBuildingSplit = true;
      var snap = snapshotDynamicFields();
      var voucherNo = String(window.state.voucher || window.state.invoiceNo || '').trim();
      var esHtml = '';
      var enHtml = '';

      try {
        // 1. Render pure Page 1: Español (through full base + A + B + C + D + G pipeline)
        window.state.lang = 'es';
        if (window.RichmanV161 && typeof window.RichmanV161.syncActiveStateToLanguage === 'function') {
          window.RichmanV161.syncActiveStateToLanguage('es', { skipPersist: true, skipDom: true });
        }
        sheet.classList.remove('ra-split-dual');
        innerRender.apply(this, arguments);
        esHtml = sheet.innerHTML;

        // 2. Render pure Page 2: English Reference Copy
        window.state.lang = 'en';
        if (window.RichmanV161 && typeof window.RichmanV161.syncActiveStateToLanguage === 'function') {
          window.RichmanV161.syncActiveStateToLanguage('en', { skipPersist: true, skipDom: true });
        }
        innerRender.apply(this, arguments);
        enHtml = sheet.innerHTML;
      } finally {
        restoreDynamicFields(snap);
        isBuildingSplit = false;
      }

      function scopeSvgIds(html, suffix) {
        return String(html || '')
          .replace(/id="raTopArc"/g, 'id="raTopArc-' + suffix + '"')
          .replace(/id="raBotArc"/g, 'id="raBotArc-' + suffix + '"')
          .replace(/href="#raTopArc"/g, 'href="#raTopArc-' + suffix + '"')
          .replace(/href="#raBotArc"/g, 'href="#raBotArc-' + suffix + '"');
      }

      // 3. Assemble 2-Page Split Document inside #invoice-sheet
      sheet.classList.add('ra-split-dual');
      sheet.innerHTML =
        '<div class="ra-pdf-page ra-page-es" data-page="1" data-lang="es">' +
          buildPageBannerHtml('es', voucherNo) +
          scopeSvgIds(esHtml, 'es') +
        '</div>' +
        '<div class="ra-page-gap-label">Page 1: Español ↑ &nbsp;·&nbsp; Page 2: English Reference Copy ↓</div>' +
        '<div class="ra-pdf-page ra-page-en" data-page="2" data-lang="en">' +
          buildPageBannerHtml('en', voucherNo) +
          scopeSvgIds(enHtml, 'en') +
        '</div>';

      updatePreviewSplitBanner(true);

      // Refresh Preview zoom sizer height immediately so both pages scroll smoothly
      if (window.RichmanV2A && typeof window.RichmanV2A.refreshZoom === 'function') {
        setTimeout(function () { window.RichmanV2A.refreshZoom(); }, 30);
      }
    };

    wrappedRender.__v172SplitWrapped = true;
    window.renderInvoice = wrappedRender;
  }

  window.RichmanV162 = {
    refreshSplitView: function () {
      updateDualLangButtonLabels();
      if (typeof window.renderInvoice === 'function') window.renderInvoice();
    }
  };

  function boot(tries) {
    if ((window.__RA_V170_G_READY__ || window.__RA_V161_G_READY__) && typeof window.renderInvoice === 'function') {
      installSplitPdfWrapper();
      updateDualLangButtonLabels();
      window.__RA_V162_H_READY__ = true;
      window.__RA_V172_H_READY__ = true;
      if (window.state && window.state.lang === 'dual') {
        window.renderInvoice();
      }
    } else if (tries < 150) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);
})();
