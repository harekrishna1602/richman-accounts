/**
 * Richman Accounts — V1.6.2 Phase 3: 2-Page Split Bilingual PDF Engine
 *
 * Replaces the cramped 1-page mixed bilingual layout (when lang === 'dual') with a
 * clean, studio-grade 2-Page PDF:
 *   - Page 1 (.ra-pdf-page.ra-page-es): 100% pure Español with "PÁGINA 1 DE 2 · FACTURA ORIGINAL"
 *   - Page 2 (.ra-pdf-page.ra-page-en): 100% pure English with
 *     "ENGLISH REFERENCE COPY — SAME INVOICE (SM/26-27/101) · PAGE 2 OF 2"
 *
 * Pure single-language EN and ES stay crisp 1-page invoices untouched.
 * Paired with MainActivity.kt v1.6.2 per-container A4 rendering so Page 1 & Page 2
 * never clip across page breaks and both Studio Mogli footers are independently clickable.
 */
(function () {
  if (window.__RA_V162_H__) return;
  window.__RA_V162_H__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseH.css';
  document.head.appendChild(css);

  // Also inject inline <style> so standalone HTML snapshots sent to PDF WebView always keep split styles
  if (!document.getElementById('ra-v162-inline-pdf-css')) {
    var st = document.createElement('style');
    st.id = 'ra-v162-inline-pdf-css';
    st.textContent =
      '#invoice-sheet.ra-split-dual,#invoice-sheet:has(.ra-pdf-page){padding:0!important;background:transparent!important;box-shadow:none!important;border:none!important;}' +
      '.ra-pdf-page{width:794px;min-height:1123px;box-sizing:border-box;background:#ffffff;position:relative;padding:34px 38px 28px 38px;margin:0 auto;}' +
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

  function updateDualLangButtonLabel() {
    var btns = document.querySelectorAll('button, .lang-btn, .seg-btn');
    btns.forEach(function (b) {
      var oc = String(b.getAttribute('onclick') || '');
      var dl = String(b.getAttribute('data-lang') || '');
      if (dl === 'dual' || /setLang\(\s*['"]dual['"]\s*\)/.test(oc)) {
        if (!b.getAttribute('data-v162-renamed')) {
          b.setAttribute('data-v162-renamed', '1');
          b.textContent = '2-Page (ES+EN)';
          b.title = 'Page 1: Español · Page 2: English Reference Copy';
        }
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
      var sheetWrap = document.getElementById('invoice-sheet');
      var anchor = sheetWrap ? sheetWrap.parentNode : preview;
      if (anchor && sheetWrap) {
        anchor.insertBefore(existing, sheetWrap);
      } else {
        preview.insertBefore(existing, preview.firstChild);
      }
    }
    var invNo = (window.state && (window.state.invoiceNo || window.state.invNo)) || '';
    existing.innerHTML =
      '<div>2-Page Split Bilingual Mode Active' +
        '<small>Page 1: Español (Original) · Page 2: English Reference Copy (' + safeEsc(invNo || 'Same Invoice') + ')</small>' +
      '</div>' +
      '<span>2 Pages</span>';
  }

  function snapshotDynamicFields() {
    var s = window.state || {};
    return {
      lang: s.lang,
      terms: s.terms,
      notes: s.notes,
      paymentProfileSnapshot: s.paymentProfileSnapshot ? Object.assign({}, s.paymentProfileSnapshot) : null,
      items: Array.isArray(s.items)
        ? s.items.map(function (it) {
            return { title: it.title, desc: it.desc, description: it.description };
          })
        : []
    };
  }

  function restoreDynamicFields(snap) {
    if (!window.state || !snap) return;
    var s = window.state;
    s.lang = snap.lang;
    s.terms = snap.terms;
    s.notes = snap.notes;
    if (snap.paymentProfileSnapshot) s.paymentProfileSnapshot = snap.paymentProfileSnapshot;
    if (Array.isArray(s.items) && Array.isArray(snap.items)) {
      s.items.forEach(function (it, idx) {
        if (!snap.items[idx]) return;
        it.title = snap.items[idx].title;
        if (snap.items[idx].desc !== undefined) it.desc = snap.items[idx].desc;
        if (snap.items[idx].description !== undefined) it.description = snap.items[idx].description;
      });
    }
  }

  function buildPageBannerHtml(lang, invNo) {
    var safeInv = safeEsc(invNo || '');
    if (lang === 'es') {
      return (
        '<div class="ra-page-banner ra-page-banner-es">' +
          '<span>FACTURA ORIGINAL — ESPAÑOL' + (safeInv ? (' · ' + safeInv) : '') + '</span>' +
          '<span class="ra-page-banner-tag">PÁGINA 1 DE 2</span>' +
        '</div>'
      );
    }
    return (
      '<div class="ra-page-banner ra-page-banner-en">' +
        '<span>ENGLISH REFERENCE COPY — SAME INVOICE' + (safeInv ? (' (' + safeInv + ')') : '') + '</span>' +
        '<span class="ra-page-banner-tag">PAGE 2 OF 2</span>' +
      '</div>'
    );
  }

  function installSplitPdfWrapper() {
    if (typeof window.renderInvoice !== 'function' || window.renderInvoice.__v162SplitWrapped) return;
    var innerRender = window.renderInvoice;
    var isBuildingSplit = false;

    var wrappedRender = function () {
      var sheet = document.getElementById('invoice-sheet');
      if (isBuildingSplit || !window.state || window.state.lang !== 'dual' || !sheet) {
        if (sheet && (!window.state || window.state.lang !== 'dual')) {
          sheet.classList.remove('ra-split-dual');
        }
        updatePreviewSplitBanner(false);
        return innerRender.apply(this, arguments);
      }

      isBuildingSplit = true;
      var snap = snapshotDynamicFields();
      var invNo = String(window.state.invoiceNo || window.state.invNo || '').trim();
      var esHtml = '';
      var enHtml = '';

      try {
        // 1. Render pure Page 1: Español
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

      // 3. Assemble 2-Page Split Document inside #invoice-sheet
      sheet.classList.add('ra-split-dual');
      sheet.innerHTML =
        '<div class="ra-pdf-page ra-page-es" data-page="1" data-lang="es">' +
          buildPageBannerHtml('es', invNo) +
          esHtml +
        '</div>' +
        '<div class="ra-page-gap-label">Page 1: Español ↑ &nbsp;·&nbsp; Page 2: English Reference Copy ↓</div>' +
        '<div class="ra-pdf-page ra-page-en" data-page="2" data-lang="en">' +
          buildPageBannerHtml('en', invNo) +
          enHtml +
        '</div>';

      updatePreviewSplitBanner(true);
    };

    wrappedRender.__v162SplitWrapped = true;
    window.renderInvoice = wrappedRender;
  }

  window.RichmanV162 = {
    refreshSplitView: function () {
      updateDualLangButtonLabel();
      if (typeof window.renderInvoice === 'function') window.renderInvoice();
    }
  };

  function boot(tries) {
    if (window.__RA_V161_G_READY__ && typeof window.renderInvoice === 'function') {
      installSplitPdfWrapper();
      updateDualLangButtonLabel();
      window.__RA_V162_H_READY__ = true;
      if (window.state && window.state.lang === 'dual') {
        window.renderInvoice();
      }
    } else if (tries < 140) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);
})();
