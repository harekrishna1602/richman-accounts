/**
 * Richman Accounts — V1.7.1 Phase 2 Rewired Unified Bilingual (EN + ES) Master Engine
 *
 * Rewired directly against real base repo DOM & APIs:
 * 1. Composer Line Items (`.item-row` inside `#items-editor`):
 *    - Shared Qty, Rate & SAC once; dual EN & ES Header + Description slots
 * 2. Saved Items (`RichmanV2C.openItemModal` / `submitItem` / `insertSavedItem`):
 *    - Hooks real `#c_it_title` & `#c_it_desc`, stores EN + ES inside one item, renders badges
 * 3. Terms & Payment Notes (`RichmanV2C.openTermModal` / `submitTerm` / `applyTerms` + `#f_notes`):
 *    - Hooks real `#c_trm_notes`, stores `notesEn` + `notesEs`, adds `EN | ES` toggle bar above `#f_notes`
 * 4. Payment Profiles (`RichmanV2C.openPaymentProfileModal` / `submitPaymentProfile` / `toggleProfileFields` / `applyPaymentProfile`):
 *    - Hooks real `#c_pay_type`, `#c_pay_wise`, `#c_pay_custom`; live-toggles on type switch
 *    - Upgrades Copy buttons everywhere to 1-tap `Copy EN` & `Copy ES`
 * 5. Register Reload Refresh:
 *    - Listens to `ra:invoice-loaded` (from phase2-ledgers.js) & wraps `RichmanV2B.createNewInvoice`
 *      so loading older invoices from Register never leaks stale previous-draft EN/ES text.
 * 6. Strict deterministic boot order: Phase C -> Phase D -> Phase F -> Phase G -> Phase H.
 */
(function () {
  if (window.__RA_V170_G__) return;
  window.__RA_V170_G__ = true;
  window.__RA_V161_G__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseG.css';
  document.head.appendChild(css);

  var DEFAULT_WISE_EN = 'Paying from outside the US? Use Wise to transfer directly to the US ACH details above for the lowest fee.';
  var DEFAULT_WISE_ES = '¿Pagas desde fuera de EE. UU.? Usa Wise para transferir directamente a los datos ACH de EE. UU. indicados arriba con la comisión más baja.';
  var DEFAULT_NOTES_EN = 'Work begins upon receipt of the advance payment. Remaining balance is payable upon final approval prior to handover.';
  var DEFAULT_NOTES_ES = 'El trabajo comienza al recibir el anticipo. El saldo restante se paga tras la aprobación final antes de la entrega.';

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
    if (window.RichmanV140 && typeof window.RichmanV140.loadPresets === 'function') {
      return window.RichmanV140.loadPresets();
    }
    try {
      var raw = localStorage.getItem('ra_v2c_presets_v1');
      var p = raw ? JSON.parse(raw) : {};
      return {
        items: Array.isArray(p.items) ? p.items : [],
        terms: Array.isArray(p.terms) ? p.terms : [],
        payments: Array.isArray(p.payments) ? p.payments : [],
        updatedAt: Number(p.updatedAt || 0) || 0
      };
    } catch (e) {
      return { items: [], terms: [], payments: [], updatedAt: 0 };
    }
  }

  function savePresets(data, skipCloud) {
    if (window.RichmanV140 && typeof window.RichmanV140.savePresets === 'function') {
      window.RichmanV140.savePresets(data, skipCloud);
      return;
    }
    try { localStorage.setItem('ra_v2c_presets_v1', JSON.stringify(data)); } catch (e) {}
  }

  function looksSpanish(str) {
    var s = String(str || '');
    if (!s.trim()) return false;
    return /[¿¡áéíóúñÁÉÍÓÚÑ]|\b(pago|factura|proyecto|diseño|desarrollo|servicios|comisión|comision|transferir|envía|envia|vence|días|dias|sitio web|página|pagina|español|anticipo|entrega)\b/i.test(s);
  }

  function getActiveLang() {
    return (window.state && window.state.lang) || 'en';
  }

  /* ==================== RESOLVERS (SHARED WITH PHASE 3 2-PAGE PDF) ==================== */
  function pickBiText(enVal, esVal, lang, fallback) {
    var en = String(enVal || '').trim();
    var es = String(esVal || '').trim();
    var fb = String(fallback || '').trim();
    if (lang === 'es') return es || en || fb;
    if (lang === 'en') return en || es || fb;
    if (en && es && en.toLowerCase() !== es.toLowerCase()) {
      return es + ' / ' + en;
    }
    return en || es || fb;
  }

  function ensureItemBilingualFields(item) {
    if (!item || typeof item !== 'object') return item;
    var rawTitle = String(item.title || '').trim();
    var rawDesc = String(item.desc || '').trim();
    if (item.titleEn === undefined && item.titleEs === undefined) {
      if (looksSpanish(rawTitle)) { item.titleEs = rawTitle; item.titleEn = ''; }
      else { item.titleEn = rawTitle; item.titleEs = ''; }
    } else {
      if (item.titleEn === undefined) item.titleEn = '';
      if (item.titleEs === undefined) item.titleEs = '';
    }
    if (item.descEn === undefined && item.descEs === undefined) {
      if (looksSpanish(rawDesc)) { item.descEs = rawDesc; item.descEn = ''; }
      else { item.descEn = rawDesc; item.descEs = ''; }
    } else {
      if (item.descEn === undefined) item.descEn = '';
      if (item.descEs === undefined) item.descEs = '';
    }
    return item;
  }

  function resolveItemForLang(item, lang) {
    ensureItemBilingualFields(item);
    var l = lang || getActiveLang();
    return {
      title: pickBiText(item.titleEn, item.titleEs, l, item.title || ''),
      desc: pickBiText(item.descEn, item.descEs, l, item.desc || ''),
      sac: String(item.sac || '').trim(),
      qty: Number(item.qty || 1),
      rate: Number(item.rate || 0)
    };
  }

  function resolveNotesForLang(st, lang) {
    var s = st || window.state || {};
    var l = lang || getActiveLang();
    var legacy = String(s.notes || '').trim();
    return pickBiText(s.notesEn, s.notesEs, l, legacy);
  }

  function resolvePaymentNoteForLang(profile, fieldBase, lang) {
    if (!profile) return '';
    var l = lang || getActiveLang();
    var enVal = String(profile[fieldBase + 'En'] || '').trim();
    var esVal = String(profile[fieldBase + 'Es'] || '').trim();
    var legacy = String(profile[fieldBase] || '').trim();
    if (l === 'es') return esVal || legacy || enVal;
    if (l === 'en') return enVal || legacy || esVal;
    if (enVal && esVal && enVal.toLowerCase() !== esVal.toLowerCase()) {
      return esVal + '\n' + enVal;
    }
    return esVal || enVal || legacy;
  }

  /* ==================== ONE-TIME NON-DESTRUCTIVE MIGRATION ==================== */
  function migratePresetsToBilingualOnce() {
    var data = loadPresets();
    var changed = false;

    data.items.forEach(function (it) {
      if (!it) return;
      if (it.titleEn === undefined && it.titleEs === undefined) {
        ensureItemBilingualFields(it);
        changed = true;
      }
    });

    data.terms.forEach(function (t) {
      if (!t) return;
      var raw = String(t.notes || '').trim();
      if (t.notesEn === undefined && t.notesEs === undefined && raw) {
        if (looksSpanish(raw)) { t.notesEs = raw; t.notesEn = ''; }
        else { t.notesEn = raw; t.notesEs = ''; }
        changed = true;
      }
    });

    data.payments.forEach(function (p) {
      if (!p) return;
      if (p.wiseNoteEn === undefined && p.wiseNoteEs === undefined && p.wiseNote) {
        if (looksSpanish(p.wiseNote)) { p.wiseNoteEs = String(p.wiseNote).trim(); p.wiseNoteEn = ''; }
        else { p.wiseNoteEn = String(p.wiseNote).trim(); p.wiseNoteEs = ''; }
        changed = true;
      }
      if (p.customDetailsEn === undefined && p.customDetailsEs === undefined && p.customDetails) {
        if (looksSpanish(p.customDetails)) { p.customDetailsEs = String(p.customDetails).trim(); p.customDetailsEn = ''; }
        else { p.customDetailsEn = String(p.customDetails).trim(); p.customDetailsEs = ''; }
        changed = true;
      }
    });

    if (changed) savePresets(data, true);
  }

  /* ==================== SYNC ACTIVE STATE TO LANGUAGE ==================== */
  function syncActiveStateToLanguage(targetLang, opts) {
    if (!window.state) return;
    var o = opts || {};
    var s = window.state;
    var lang = targetLang || s.lang || 'en';

    if (Array.isArray(s.items)) {
      s.items.forEach(function (it) {
        var resolved = resolveItemForLang(it, lang);
        it.title = resolved.title;
        it.desc = resolved.desc;
      });
    }

    if (s.notesEn !== undefined || s.notesEs !== undefined) {
      var resNotes = resolveNotesForLang(s, lang);
      s.notes = resNotes;
      if (!o.skipDom) {
        var notesEl = document.getElementById('f_notes');
        if (notesEl) {
          var editLang = _notesEditLang || (lang === 'es' ? 'es' : 'en');
          notesEl.value = String((editLang === 'es' ? s.notesEs : s.notesEn) || resNotes || '');
        }
      }
    }

    var activeProf = (window.RichmanV140 && window.RichmanV140.getActivePaymentProfile)
      ? window.RichmanV140.getActivePaymentProfile()
      : null;
    if (activeProf) {
      var snap = Object.assign({}, activeProf);
      snap.wiseNote = resolvePaymentNoteForLang(activeProf, 'wiseNote', lang);
      snap.customDetails = resolvePaymentNoteForLang(activeProf, 'customDetails', lang);
      s.paymentProfileSnapshot = snap;
      // Keep Phase 1 ACH state.wise in sync for base renderInvoice()!
      if (activeProf.type === 'ach' && snap.wiseNote) {
        s.wise = snap.wiseNote;
      }
    }

    if (!o.skipPersist && typeof window.persistState === 'function') window.persistState();
  }

  /* ==================== 1. COMPOSER LINE ITEMS (REAL `.item-row`) ==================== */
  var _composerItemSlotLang = Object.create(null);

  function enhanceComposerItemRows() {
    var container = document.getElementById('items-editor');
    if (!container || !window.state || !Array.isArray(window.state.items)) return;

    var activeLang = getActiveLang();
    var rows = container.querySelectorAll('.item-row, .item-box');
    rows.forEach(function (box, idx) {
      var item = window.state.items[idx];
      if (!item) return;
      ensureItemBilingualFields(item);

      // Hide raw base title input & description textarea inside `.item-row`
      var allFields = Array.prototype.slice.call(box.querySelectorAll(':scope > .field'));
      allFields.forEach(function (fld) {
        if (fld.querySelector('input[placeholder="Service title"], textarea[placeholder="Deliverables / details"]')) {
          fld.classList.add('v161-hide-legacy-input');
        }
      });

      if (box.querySelector('.v161-bi-panel')) return;

      var mode = _composerItemSlotLang[idx] || 'both';
      var showEn = (mode === 'both' || mode === 'en');
      var showEs = (mode === 'both' || mode === 'es');

      var panel = document.createElement('div');
      panel.className = 'v161-bi-panel';
      panel.setAttribute('data-item-idx', String(idx));
      panel.innerHTML =
        '<div class="v161-bi-head">' +
          '<span class="v161-bi-label">Item Text (EN + ES)</span>' +
          '<div class="v161-bi-pills">' +
            '<button type="button" class="v161-pill-btn' + (mode === 'both' ? ' active' : '') + '" onclick="RichmanV161.setItemEditMode(' + idx + ',\'both\')">EN+ES</button>' +
            '<button type="button" class="v161-pill-btn' + (mode === 'en' ? ' active' : '') + '" onclick="RichmanV161.setItemEditMode(' + idx + ',\'en\')">EN</button>' +
            '<button type="button" class="v161-pill-btn' + (mode === 'es' ? ' active' : '') + '" onclick="RichmanV161.setItemEditMode(' + idx + ',\'es\')">ES</button>' +
          '</div>' +
        '</div>' +
        '<div class="v161-bi-grid">' +
          '<div class="v161-lang-box' + (activeLang === 'en' ? ' active-lang' : '') + '" style="' + (showEn ? '' : 'display:none;') + '">' +
            '<span class="v161-lang-tag en">ENGLISH (EN)</span>' +
            '<input type="text" placeholder="Item Header (EN) — e.g. Website Design & Development" ' +
              'value="' + safeEsc(item.titleEn || '') + '" ' +
              'oninput="RichmanV161.updateComposerItemField(' + idx + ',\'titleEn\',this.value)" />' +
            '<textarea placeholder="Description (EN) — optional deliverables" ' +
              'oninput="RichmanV161.updateComposerItemField(' + idx + ',\'descEn\',this.value)">' + safeEsc(item.descEn || '') + '</textarea>' +
          '</div>' +
          '<div class="v161-lang-box' + (activeLang === 'es' ? ' active-lang' : '') + '" style="' + (showEs ? '' : 'display:none;') + '">' +
            '<span class="v161-lang-tag es">ESPAÑOL (ES)</span>' +
            '<input type="text" placeholder="Encabezado (ES) — ej. Diseño y Desarrollo Web" ' +
              'value="' + safeEsc(item.titleEs || '') + '" ' +
              'oninput="RichmanV161.updateComposerItemField(' + idx + ',\'titleEs\',this.value)" />' +
            '<textarea placeholder="Descripción (ES) — entregables opcionales" ' +
              'oninput="RichmanV161.updateComposerItemField(' + idx + ',\'descEs\',this.value)">' + safeEsc(item.descEs || '') + '</textarea>' +
          '</div>' +
        '</div>' +
        '<div class="v161-mini-hint">Shared Qty, Rate &amp; SAC below. Blank language auto-falls back to the filled one.</div>';

      var headRow = box.querySelector('.item-head');
      if (headRow && headRow.nextSibling) box.insertBefore(panel, headRow.nextSibling);
      else box.insertBefore(panel, box.firstChild);
    });
  }

  /* ==================== 2. COMPOSER TERMS & NOTES DUAL BAR (REAL `#f_notes`) ==================== */
  var _notesEditLang = null;

  function enhanceComposerNotesBar() {
    var notesEl = document.getElementById('f_notes');
    if (!notesEl || !window.state) return;
    var wrap = notesEl.closest('.field') || notesEl.parentNode;
    if (!wrap) return;

    var s = window.state;
    if (s.notesEn === undefined && s.notesEs === undefined) {
      var raw = String(s.notes || '').trim();
      if (raw) {
        if (looksSpanish(raw)) { s.notesEs = raw; s.notesEn = ''; }
        else { s.notesEn = raw; s.notesEs = ''; }
      } else {
        s.notesEn = ''; s.notesEs = '';
      }
    }

    var activeEdit = _notesEditLang || (getActiveLang() === 'es' ? 'es' : 'en');
    var hasEn = !!String(s.notesEn || '').trim();
    var hasEs = !!String(s.notesEs || '').trim();
    var statusTxt = (hasEn && hasEs) ? 'EN + ES Ready' : (hasEn ? 'EN filled' : (hasEs ? 'ES filled' : 'Empty'));
    var statusCls = (hasEn && hasEs) ? 'v161-status-dot' : 'v161-status-dot partial';

    var bar = document.getElementById('v161-bar-notes');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'v161-bar-notes';
      bar.className = 'v161-field-bar';
      wrap.insertBefore(bar, notesEl);
    }

    bar.innerHTML =
      '<div style="display:flex;align-items:center;gap:6px;">' +
        '<span class="v161-field-bar-title">Terms &amp; Notes (' + activeEdit.toUpperCase() + ')</span>' +
        '<span class="' + statusCls + '">' + statusTxt + '</span>' +
      '</div>' +
      '<div class="v161-bi-pills">' +
        '<button type="button" class="v161-pill-btn' + (activeEdit === 'en' ? ' active' : '') + '" onclick="RichmanV161.switchNotesLang(\'en\')">EN</button>' +
        '<button type="button" class="v161-pill-btn' + (activeEdit === 'es' ? ' active' : '') + '" onclick="RichmanV161.switchNotesLang(\'es\')">ES</button>' +
      '</div>';

    if (!notesEl.__v170BiBound) {
      notesEl.__v170BiBound = true;
      // Intercept oninput on #f_notes cleanly (base index.html has oninput="syncState()")
      notesEl.addEventListener('input', function () {
        var curEdit = _notesEditLang || (getActiveLang() === 'es' ? 'es' : 'en');
        if (curEdit === 'es') window.state.notesEs = notesEl.value;
        else window.state.notesEn = notesEl.value;
        window.state.notes = resolveNotesForLang(window.state, getActiveLang());
        if (typeof window.persistState === 'function') window.persistState();
        if (typeof window.renderInvoice === 'function') window.renderInvoice();
        enhanceComposerNotesBar();
      });
    }
  }

  function switchNotesLang(lang) {
    _notesEditLang = lang;
    var el = document.getElementById('f_notes');
    if (!el || !window.state) return;
    el.value = String((lang === 'es' ? window.state.notesEs : window.state.notesEn) || '');
    el.placeholder = lang === 'es' ? DEFAULT_NOTES_ES : DEFAULT_NOTES_EN;
    enhanceComposerNotesBar();
    el.focus();
  }

  /* ==================== 3. PATCH REAL V2C MODALS (ITEMS, TERMS, PAYMENT PROFILES) ==================== */
  function patchPresetModals() {
    var V2C = window.RichmanV2C;
    if (!V2C || V2C.__v170BiPatched) return;
    V2C.__v170BiPatched = true;

    /* ---------- A. SAVED ITEMS MODAL (`#c_it_title`, `#c_it_desc`) ---------- */
    var prevOpenItem = V2C.openItemModal.bind(V2C);
    V2C.openItemModal = function (itemId) {
      prevOpenItem(itemId);
      var data = loadPresets();
      var it = itemId ? data.items.find(function (x) { return x.id === itemId; }) : null;
      if (it) ensureItemBilingualFields(it);

      var body = document.getElementById('p2-modal-body');
      if (!body || document.getElementById('v161_it_title_en')) return;

      var baseTitle = document.getElementById('c_it_title');
      var baseDesc = document.getElementById('c_it_desc');
      if (baseTitle && baseTitle.closest('.field')) baseTitle.closest('.field').classList.add('v161-hide-legacy-input');
      if (baseDesc && baseDesc.closest('.field')) baseDesc.closest('.field').classList.add('v161-hide-legacy-input');

      var block = document.createElement('div');
      block.className = 'v161-bi-panel';
      block.style.marginTop = '0';
      block.style.marginBottom = '10px';
      block.innerHTML =
        '<div class="v161-bi-head"><span class="v161-bi-label">Unified Bilingual Item (Shared Price &amp; SAC)</span></div>' +
        '<div class="v161-bi-grid">' +
          '<div class="v161-lang-box">' +
            '<span class="v161-lang-tag en">ENGLISH (EN)</span>' +
            '<input id="v161_it_title_en" type="text" placeholder="Item Header (EN) — e.g. Website Design & Build" value="' + safeEsc(it ? (it.titleEn || '') : '') + '" />' +
            '<textarea id="v161_it_desc_en" placeholder="Description (EN) — optional scope details">' + safeEsc(it ? (it.descEn || '') : '') + '</textarea>' +
          '</div>' +
          '<div class="v161-lang-box">' +
            '<span class="v161-lang-tag es">ESPAÑOL (ES)</span>' +
            '<input id="v161_it_title_es" type="text" placeholder="Encabezado (ES) — ej. Diseño y Desarrollo Web" value="' + safeEsc(it ? (it.titleEs || '') : '') + '" />' +
            '<textarea id="v161_it_desc_es" placeholder="Descripción (ES) — detalles opcionales">' + safeEsc(it ? (it.descEs || '') : '') + '</textarea>' +
          '</div>' +
        '</div>';

      body.insertBefore(block, body.firstChild);

      function syncBase() {
        var te = (document.getElementById('v161_it_title_en') || {}).value || '';
        var ts = (document.getElementById('v161_it_title_es') || {}).value || '';
        var de = (document.getElementById('v161_it_desc_en') || {}).value || '';
        var ds = (document.getElementById('v161_it_desc_es') || {}).value || '';
        if (baseTitle) baseTitle.value = te.trim() || ts.trim();
        if (baseDesc) baseDesc.value = de.trim() || ds.trim();
      }
      ['v161_it_title_en', 'v161_it_title_es', 'v161_it_desc_en', 'v161_it_desc_es'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener('input', syncBase);
      });
      syncBase();
    };

    var prevSubmitItem = V2C.submitItem.bind(V2C);
    V2C.submitItem = function (itemId) {
      var titleEn = ((document.getElementById('v161_it_title_en') || {}).value || '').trim();
      var titleEs = ((document.getElementById('v161_it_title_es') || {}).value || '').trim();
      var descEn = ((document.getElementById('v161_it_desc_en') || {}).value || '').trim();
      var descEs = ((document.getElementById('v161_it_desc_es') || {}).value || '').trim();

      var bt = document.getElementById('c_it_title');
      var bd = document.getElementById('c_it_desc');
      if (bt) bt.value = titleEn || titleEs || bt.value;
      if (bd) bd.value = descEn || descEs || bd.value;

      var beforeIds = loadPresets().items.map(function (x) { return x.id; });
      prevSubmitItem(itemId);

      var data = loadPresets();
      var target = itemId
        ? data.items.find(function (x) { return x.id === itemId; })
        : data.items.find(function (x) { return beforeIds.indexOf(x.id) < 0; }) || data.items[0];
      if (target) {
        target.titleEn = titleEn;
        target.titleEs = titleEs;
        target.descEn = descEn;
        target.descEs = descEs;
        target.title = titleEn || titleEs || target.title || '';
        target.desc = descEn || descEs || target.desc || '';
        savePresets(data);
        setTimeout(enhanceSavedItemsBilingualCards, 40);
      }
    };

    /* ---------- B. INSERT SAVED ITEM -> CARRY EN + ES INTO COMPOSER `.item-row` ---------- */
    var prevInsert = V2C.insertSavedItem.bind(V2C);
    V2C.insertSavedItem = function (itemId) {
      var data = loadPresets();
      var itm = data.items.find(function (x) { return x.id === itemId; });
      var prevLen = (window.state && window.state.items) ? window.state.items.length : 0;
      var wasBlankFirst = prevLen === 1 &&
        !String(window.state.items[0].title || '').trim() &&
        !String(window.state.items[0].titleEn || '').trim() &&
        !String(window.state.items[0].titleEs || '').trim() &&
        Number(window.state.items[0].rate || 0) === 0;

      prevInsert(itemId);

      if (itm && window.state && Array.isArray(window.state.items) && window.state.items.length) {
        ensureItemBilingualFields(itm);
        var idx = wasBlankFirst ? 0 : (window.state.items.length - 1);
        var line = window.state.items[idx];
        line.titleEn = itm.titleEn || '';
        line.titleEs = itm.titleEs || '';
        line.descEn = itm.descEn || '';
        line.descEs = itm.descEs || '';
        var resolved = resolveItemForLang(line, getActiveLang());
        line.title = resolved.title;
        line.desc = resolved.desc;
        if (typeof window.persistState === 'function') window.persistState();
        if (typeof window.renderItemsEditor === 'function') window.renderItemsEditor();
        if (typeof window.renderInvoice === 'function') window.renderInvoice();
      }
    };

    /* ---------- C. TERMS TEMPLATE MODAL (REAL `#c_trm_notes` + `RichmanV2C.applyTerms`) ---------- */
    var prevOpenTerm = V2C.openTermModal.bind(V2C);
    V2C.openTermModal = function (termId) {
      prevOpenTerm(termId);
      var data = loadPresets();
      var t = termId ? data.terms.find(function (x) { return x.id === termId; }) : null;
      var body = document.getElementById('p2-modal-body');
      var baseTa = document.getElementById('c_trm_notes');
      if (!body || !baseTa || document.getElementById('v161_term_en')) return;

      var raw = String((t && t.notes) || baseTa.value || '').trim();
      var enVal = (t && t.notesEn !== undefined) ? t.notesEn : (looksSpanish(raw) ? '' : raw);
      var esVal = (t && t.notesEs !== undefined) ? t.notesEs : (looksSpanish(raw) ? raw : '');

      if (baseTa.closest('.field')) baseTa.closest('.field').classList.add('v161-hide-legacy-input');

      var box = document.createElement('div');
      box.className = 'v161-bi-panel';
      box.style.marginBottom = '10px';
      box.innerHTML =
        '<div class="v161-bi-head"><span class="v161-bi-label">Bilingual Terms &amp; Payment Notes</span></div>' +
        '<div class="v161-bi-grid">' +
          '<div class="v161-lang-box">' +
            '<span class="v161-lang-tag en">ENGLISH (EN)</span>' +
            '<textarea id="v161_term_en" placeholder="' + safeEsc(DEFAULT_NOTES_EN) + '">' + safeEsc(enVal) + '</textarea>' +
          '</div>' +
          '<div class="v161-lang-box">' +
            '<span class="v161-lang-tag es">ESPAÑOL (ES)</span>' +
            '<textarea id="v161_term_es" placeholder="' + safeEsc(DEFAULT_NOTES_ES) + '">' + safeEsc(esVal) + '</textarea>' +
          '</div>' +
        '</div>';

      var btn = body.querySelector('button.btn-primary');
      if (btn) body.insertBefore(box, btn);
      else body.appendChild(box);

      function syncBaseTerm() {
        var te = ((document.getElementById('v161_term_en') || {}).value || '').trim();
        var ts = ((document.getElementById('v161_term_es') || {}).value || '').trim();
        baseTa.value = te || ts;
      }
      ['v161_term_en', 'v161_term_es'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener('input', syncBaseTerm);
      });
      syncBaseTerm();
    };

    var prevSubmitTerm = V2C.submitTerm.bind(V2C);
    V2C.submitTerm = function (termId) {
      var notesEn = ((document.getElementById('v161_term_en') || {}).value || '').trim();
      var notesEs = ((document.getElementById('v161_term_es') || {}).value || '').trim();
      var baseTa = document.getElementById('c_trm_notes');
      if (baseTa) baseTa.value = notesEn || notesEs || baseTa.value;

      var beforeIds = loadPresets().terms.map(function (x) { return x.id; });
      prevSubmitTerm(termId);

      var data = loadPresets();
      var target = termId
        ? data.terms.find(function (x) { return x.id === termId; })
        : data.terms.find(function (x) { return beforeIds.indexOf(x.id) < 0; }) || data.terms[data.terms.length - 1];

      if (target) {
        target.notesEn = notesEn;
        target.notesEs = notesEs;
        target.notes = notesEn || notesEs || target.notes || '';
        savePresets(data);
      }
    };

    var prevApplyTerms = V2C.applyTerms.bind(V2C);
    V2C.applyTerms = function (termId, silent) {
      prevApplyTerms(termId, silent);
      var data = loadPresets();
      var t = data.terms.find(function (x) { return x.id === termId; });
      if (t && window.state) {
        var raw = String(t.notes || '').trim();
        window.state.notesEn = t.notesEn !== undefined ? t.notesEn : (looksSpanish(raw) ? '' : raw);
        window.state.notesEs = t.notesEs !== undefined ? t.notesEs : (looksSpanish(raw) ? raw : '');
        var resolved = resolveNotesForLang(window.state, getActiveLang());
        window.state.notes = resolved;
        _notesEditLang = getActiveLang() === 'es' ? 'es' : 'en';
        var el = document.getElementById('f_notes');
        if (el) el.value = String((_notesEditLang === 'es' ? window.state.notesEs : window.state.notesEn) || resolved || '');
        enhanceComposerNotesBar();
        if (typeof window.persistState === 'function') window.persistState();
        if (typeof window.renderInvoice === 'function') window.renderInvoice();
      }
    };

    /* ---------- D. PAYMENT PROFILE MODAL (REAL `#c_pay_type`, `#c_pay_wise`, `#c_pay_custom`) ---------- */
    var _refreshPayTypeUi = null;
    if (typeof V2C.toggleProfileFields === 'function') {
      var prevToggle = V2C.toggleProfileFields.bind(V2C);
      V2C.toggleProfileFields = function () {
        prevToggle();
        if (typeof _refreshPayTypeUi === 'function') _refreshPayTypeUi();
      };
    }

    var prevOpenPay = V2C.openPaymentProfileModal.bind(V2C);
    V2C.openPaymentProfileModal = function (profileId) {
      prevOpenPay(profileId);
      var data = loadPresets();
      var p = profileId ? data.payments.find(function (x) { return x.id === profileId; }) : null;
      var body = document.getElementById('p2-modal-body');
      if (!body || document.getElementById('v161_pay_wise_en')) return;

      var baseWise = document.getElementById('c_pay_wise');
      var baseCust = document.getElementById('c_pay_custom');
      var rawWise = (p && p.wiseNote) || (baseWise ? baseWise.value : '') || '';
      var rawCust = (p && p.customDetails) || (baseCust ? baseCust.value : '') || '';

      var wiseEn = (p && p.wiseNoteEn !== undefined) ? p.wiseNoteEn : (looksSpanish(rawWise) ? '' : rawWise);
      var wiseEs = (p && p.wiseNoteEs !== undefined) ? p.wiseNoteEs : (looksSpanish(rawWise) ? rawWise : '');
      var custEn = (p && p.customDetailsEn !== undefined) ? p.customDetailsEn : (looksSpanish(rawCust) ? '' : rawCust);
      var custEs = (p && p.customDetailsEs !== undefined) ? p.customDetailsEs : (looksSpanish(rawCust) ? rawCust : '');

      if (baseWise && baseWise.closest('.field')) baseWise.closest('.field').classList.add('v161-hide-legacy-input');
      if (baseCust && baseCust.closest('.field')) baseCust.closest('.field').classList.add('v161-hide-legacy-input');

      var box = document.createElement('div');
      box.id = 'v161-pay-bi-box';
      box.className = 'v161-bi-panel';
      box.style.marginBottom = '10px';
      box.innerHTML =
        '<div class="v161-bi-head"><span class="v161-bi-label">Bilingual Payment Notes (EN + ES in One Profile)</span></div>' +
        '<div class="v161-bi-grid">' +
          '<div class="v161-lang-box">' +
            '<span class="v161-lang-tag en">ENGLISH NOTE (EN)</span>' +
            '<textarea id="v161_pay_wise_en" placeholder="' + safeEsc(DEFAULT_WISE_EN) + '">' + safeEsc(wiseEn) + '</textarea>' +
            '<textarea id="v161_pay_cust_en" style="margin-top:6px;" placeholder="Custom Payment Instructions (EN)">' + safeEsc(custEn) + '</textarea>' +
          '</div>' +
          '<div class="v161-lang-box">' +
            '<span class="v161-lang-tag es">NOTA EN ESPAÑOL (ES)</span>' +
            '<textarea id="v161_pay_wise_es" placeholder="' + safeEsc(DEFAULT_WISE_ES) + '">' + safeEsc(wiseEs) + '</textarea>' +
            '<textarea id="v161_pay_cust_es" style="margin-top:6px;" placeholder="Instrucciones de Pago Personalizadas (ES)">' + safeEsc(custEs) + '</textarea>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="v161-prefill-btn" onclick="RichmanV161.prefillWiseNotes()">Fill Standard EN + ES Wise Notes</button>';

      var btn = body.querySelector('button.btn-primary');
      if (btn) body.insertBefore(box, btn);
      else body.appendChild(box);

      function syncBaseNotes() {
        var we = ((document.getElementById('v161_pay_wise_en') || {}).value || '').trim();
        var ws = ((document.getElementById('v161_pay_wise_es') || {}).value || '').trim();
        if (baseWise) baseWise.value = we || ws;
        var ce = ((document.getElementById('v161_pay_cust_en') || {}).value || '').trim();
        var cs = ((document.getElementById('v161_pay_cust_es') || {}).value || '').trim();
        if (baseCust) baseCust.value = ce || cs;
      }

      _refreshPayTypeUi = function () {
        var typeEl = document.getElementById('c_pay_type');
        var tp = typeEl ? String(typeEl.value || 'ach') : 'ach';
        var isAch = tp === 'ach';
        var isCustom = tp === 'custom';
        var isIndian = tp === 'indian';

        box.style.display = isIndian ? 'none' : '';
        ['v161_pay_wise_en', 'v161_pay_wise_es'].forEach(function (id) {
          var el = document.getElementById(id);
          if (el) el.style.display = isAch ? '' : 'none';
        });
        ['v161_pay_cust_en', 'v161_pay_cust_es'].forEach(function (id) {
          var el = document.getElementById(id);
          if (el) el.style.display = isCustom ? '' : 'none';
        });
        var prefillBtn = box.querySelector('.v161-prefill-btn');
        if (prefillBtn) prefillBtn.style.display = isAch ? '' : 'none';
      };

      ['v161_pay_wise_en', 'v161_pay_wise_es', 'v161_pay_cust_en', 'v161_pay_cust_es'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener('input', syncBaseNotes);
      });
      _refreshPayTypeUi();
      syncBaseNotes();
    };

    var prevSubmitPay = V2C.submitPaymentProfile.bind(V2C);
    V2C.submitPaymentProfile = function (profileId) {
      var wiseEn = ((document.getElementById('v161_pay_wise_en') || {}).value || '').trim();
      var wiseEs = ((document.getElementById('v161_pay_wise_es') || {}).value || '').trim();
      var custEn = ((document.getElementById('v161_pay_cust_en') || {}).value || '').trim();
      var custEs = ((document.getElementById('v161_pay_cust_es') || {}).value || '').trim();

      var beforeIds = loadPresets().payments.map(function (x) { return x.id; });
      prevSubmitPay(profileId);

      var data = loadPresets();
      var target = profileId
        ? data.payments.find(function (x) { return x.id === profileId; })
        : data.payments.find(function (x) { return beforeIds.indexOf(x.id) < 0; }) || data.payments[data.payments.length - 1];

      if (target) {
        target.wiseNoteEn = wiseEn;
        target.wiseNoteEs = wiseEs;
        target.wiseNote = resolvePaymentNoteForLang(target, 'wiseNote', getActiveLang());
        target.customDetailsEn = custEn;
        target.customDetailsEs = custEs;
        target.customDetails = resolvePaymentNoteForLang(target, 'customDetails', getActiveLang());
        savePresets(data);
        syncActiveStateToLanguage(getActiveLang());
        if (typeof window.renderInvoice === 'function') window.renderInvoice();
        setTimeout(upgradeCopyControlsEverywhere, 50);
      }
    };

    var prevApplyPay = V2C.applyPaymentProfile.bind(V2C);
    V2C.applyPaymentProfile = function (profileId, silent) {
      prevApplyPay(profileId, silent);
      syncActiveStateToLanguage(getActiveLang());
      if (typeof window.renderInvoice === 'function') window.renderInvoice();
    };
  }

  /* ==================== 4. UPGRADE CARDS & SPLIT `Copy EN` / `Copy ES` ==================== */
  function enhanceSavedItemsBilingualCards() {
    var pane = document.getElementById('v2c-pane-items');
    if (!pane) return;
    var data = loadPresets();
    pane.querySelectorAll('.v2c-preset-card').forEach(function (card) {
      var id = card.getAttribute('data-v160-id');
      var it = id ? data.items.find(function (x) { return x.id === id; }) : null;
      if (!it) return;
      ensureItemBilingualFields(it);

      var hasEn = !!String(it.titleEn || '').trim();
      var hasEs = !!String(it.titleEs || '').trim();
      var badgeText = (hasEn && hasEs) ? 'EN+ES' : (hasEs ? 'ES' : 'EN');

      var titleEl = card.querySelector('.v2c-preset-title');
      if (titleEl) {
        var oldBi = titleEl.querySelector('.v161-bi-badge');
        if (oldBi) oldBi.textContent = badgeText;
        else {
          var b = document.createElement('span');
          b.className = 'v161-bi-badge';
          b.textContent = badgeText;
          titleEl.appendChild(b);
        }
      }

      var oldPrev = card.querySelector('.v161-es-subpreview');
      if (oldPrev) oldPrev.remove();
      if (hasEn && hasEs && it.titleEs.toLowerCase() !== it.titleEn.toLowerCase()) {
        var sub = card.querySelector('.v2c-preset-sub') || titleEl;
        if (sub && sub.parentNode) {
          var esLine = document.createElement('div');
          esLine.className = 'v161-es-subpreview';
          esLine.textContent = 'ES: ' + it.titleEs;
          sub.parentNode.insertBefore(esLine, sub.nextSibling);
        }
      }
    });
  }

  function upgradeCopyControlsEverywhere() {
    var payBox = document.getElementById('v2c-pay-profiles-box');
    if (payBox) {
      var data = loadPresets();
      payBox.querySelectorAll('.v2c-preset-card').forEach(function (card) {
        var pid = card.getAttribute('data-v160-id');
        var p = pid ? data.payments.find(function (x) { return x.id === pid; }) : null;
        if (!p) return;

        var titleEl = card.querySelector('.v2c-preset-title');
        if (titleEl && (p.wiseNoteEn || p.wiseNoteEs)) {
          var txt = (p.wiseNoteEn && p.wiseNoteEs) ? 'EN+ES' : (p.wiseNoteEs ? 'ES' : 'EN');
          var oldB = titleEl.querySelector('.v161-bi-badge');
          if (oldB) oldB.textContent = txt;
          else {
            var b = document.createElement('span');
            b.className = 'v161-bi-badge';
            b.textContent = txt;
            titleEl.appendChild(b);
          }
        }

        var actions = card.querySelector('.v2c-preset-actions');
        if (!actions || actions.querySelector('.v161-copy-split')) return;
        var oldSingle = actions.querySelector('.v2d-copy-prof-btn');
        if (oldSingle) oldSingle.remove();

        var split = document.createElement('span');
        split.className = 'v161-copy-split';
        split.innerHTML =
          '<button type="button" class="v161-copy-sm" onclick="RichmanV161.copyAccount(\'' + safeEsc(p.id) + '\',\'en\')">Copy EN</button>' +
          '<button type="button" class="v161-copy-sm es" onclick="RichmanV161.copyAccount(\'' + safeEsc(p.id) + '\',\'es\')">Copy ES</button>';
        actions.insertBefore(split, actions.firstChild);
      });
    }

    var compBox = document.getElementById('v2c-composer-presets');
    if (compBox) {
      var sel = compBox.querySelector('select');
      if (sel && !compBox.querySelector('.v161-composer-copy-split')) {
        var oldBtn = compBox.querySelector('.v2d-composer-copy-btn');
        if (oldBtn) oldBtn.remove();
        var wrap = sel.closest('.v2d-copy-row, .field');
        if (wrap) {
          wrap.className = 'v2d-copy-row';
          var splitC = document.createElement('span');
          splitC.className = 'v161-copy-split v161-composer-copy-split';
          splitC.innerHTML =
            '<button type="button" class="v161-copy-chip" onclick="RichmanV161.copySelectedComposer(\'en\')">Copy EN</button>' +
            '<button type="button" class="v161-copy-chip es" onclick="RichmanV161.copySelectedComposer(\'es\')">Copy ES</button>';
          wrap.appendChild(splitC);
        }
      }
    }

    var preview = document.getElementById('screen-preview');
    if (preview) {
      var bar = preview.querySelector('.action-bar');
      if (bar && !document.getElementById('v161-preview-copy-en')) {
        var oldPrevBtn = document.getElementById('v2d-preview-copy-btn');
        if (oldPrevBtn) oldPrevBtn.remove();

        var btnEn = document.createElement('button');
        btnEn.id = 'v161-preview-copy-en';
        btnEn.type = 'button';
        btnEn.className = 'btn-outline';
        btnEn.textContent = 'Copy Bank (EN)';
        btnEn.onclick = function () { copyAccount('', 'en'); };

        var btnEs = document.createElement('button');
        btnEs.id = 'v161-preview-copy-es';
        btnEs.type = 'button';
        btnEs.className = 'btn-outline';
        btnEs.textContent = 'Copy Bank (ES)';
        btnEs.onclick = function () { copyAccount('', 'es'); };

        bar.appendChild(btnEn);
        bar.appendChild(btnEs);
      }
    }
  }

  function copyAccount(profileId, lang) {
    if (window.RichmanV140 && typeof window.RichmanV140.copyAccountDetails === 'function') {
      window.RichmanV140.copyAccountDetails(profileId, lang);
    }
  }

  /* ==================== 5. PAGE-AWARE INVOICE SHEET WISE NOTE ==================== */
  function enhanceInvoiceSheetBilingual() {
    var sheet = document.getElementById('invoice-sheet');
    if (!sheet || !window.state) return;
    var activeProf = (window.RichmanV140 && window.RichmanV140.getActivePaymentProfile)
      ? window.RichmanV140.getActivePaymentProfile()
      : window.state.paymentProfileSnapshot;
    if (!activeProf) return;

    var fieldKey = activeProf.type === 'custom' ? 'customDetails' : 'wiseNote';
    var splitPages = sheet.querySelectorAll('.ra-pdf-page');
    if (splitPages && splitPages.length > 0) {
      splitPages.forEach(function (pg) {
        var pgLang = pg.getAttribute('data-lang') || 'en';
        var payBox = pg.querySelector('.inv-pay-box');
        var wiseNode = payBox ? payBox.querySelector('.inv-wise-note') : null;
        var resolved = resolvePaymentNoteForLang(activeProf, fieldKey, pgLang);
        if (wiseNode && resolved) wiseNode.textContent = resolved;
      });
      return;
    }

    var payBox = sheet.querySelector('.inv-pay-box');
    var wiseNode = payBox ? payBox.querySelector('.inv-wise-note') : null;
    var resolved = resolvePaymentNoteForLang(activeProf, fieldKey, getActiveLang());
    if (wiseNode && resolved) wiseNode.textContent = resolved;
  }

  /* ==================== 6. REGISTER RELOAD / INVOICE SWITCH REFRESH ==================== */
  function refreshEditorsAfterInvoiceLoad(ev) {
    if (!window.state) return;
    var s = window.state;
    _composerItemSlotLang = Object.create(null);

    if (Array.isArray(s.items)) {
      s.items.forEach(ensureItemBilingualFields);
    }

    // If loaded invoice had no saved notesEn/notesEs, seed from its own s.notes (never leak previous invoice!)
    if (s.notesEn === undefined && s.notesEs === undefined) {
      var raw = String(s.notes || '').trim();
      if (raw) {
        if (looksSpanish(raw)) { s.notesEs = raw; s.notesEn = ''; }
        else { s.notesEn = raw; s.notesEs = ''; }
      } else {
        s.notesEn = ''; s.notesEs = '';
      }
    }

    var activeL = getActiveLang();
    _notesEditLang = activeL === 'es' ? 'es' : 'en';
    var notesEl = document.getElementById('f_notes');
    if (notesEl) {
      notesEl.value = String((_notesEditLang === 'es' ? s.notesEs : s.notesEn) || s.notes || '');
    }
    enhanceComposerNotesBar();
    enhanceComposerItemRows();
  }

  /* ==================== INSTALL HOOKS & OBSERVERS ==================== */
  function installHooks() {
    // 0. Wrap syncState so #f_notes always writes into the selected EN/ES slot & preserves active invoice language
    if (typeof window.syncState === 'function' && !window.syncState.__v173BiWrapped) {
      var prevSyncState = window.syncState;
      var wrappedSyncState = function () {
        var notesEl = document.getElementById('f_notes');
        var curEdit = _notesEditLang || (getActiveLang() === 'es' ? 'es' : 'en');
        if (notesEl && window.state) {
          if (curEdit === 'es') window.state.notesEs = notesEl.value;
          else window.state.notesEn = notesEl.value;
        }
        prevSyncState.apply(this, arguments);
        if (window.state && (window.state.notesEn !== undefined || window.state.notesEs !== undefined)) {
          window.state.notes = resolveNotesForLang(window.state, getActiveLang());
          if (typeof window.persistState === 'function') window.persistState();
          if (typeof window.renderInvoice === 'function') window.renderInvoice();
        }
      };
      wrappedSyncState.__v173BiWrapped = true;
      window.syncState = wrappedSyncState;
    }

    // 1. Wrap setLang to swap items, notes & payment notes cleanly
    if (typeof window.setLang === 'function' && !window.setLang.__v170BiWrapped) {
      var prevSetLang = window.setLang;
      var wrappedSetLang = function (l) {
        syncActiveStateToLanguage(l);
        if (l === 'en' || l === 'es') _notesEditLang = l;
        prevSetLang(l);
        if (typeof window.renderItemsEditor === 'function') window.renderItemsEditor();
        var notesEl = document.getElementById('f_notes');
        if (notesEl) {
          notesEl.value = String((l === 'es' ? window.state.notesEs : window.state.notesEn) || window.state.notes || '');
        }
        enhanceComposerNotesBar();
        enhanceInvoiceSheetBilingual();
      };
      wrappedSetLang.__v170BiWrapped = true;
      window.setLang = wrappedSetLang;
    }

    // 2. Wrap renderItemsEditor
    if (typeof window.renderItemsEditor === 'function' && !window.renderItemsEditor.__v170BiWrapped) {
      var prevItems = window.renderItemsEditor;
      var wrappedItems = function () {
        prevItems();
        enhanceComposerItemRows();
      };
      wrappedItems.__v170BiWrapped = true;
      window.renderItemsEditor = wrappedItems;
    }

    // 3. Wrap renderInvoice
    if (typeof window.renderInvoice === 'function' && !window.renderInvoice.__v170BiWrapped) {
      var prevRender = window.renderInvoice;
      var wrappedRender = function () {
        prevRender();
        enhanceInvoiceSheetBilingual();
      };
      wrappedRender.__v170BiWrapped = true;
      window.renderInvoice = wrappedRender;
    }

    // 4. Listen to ra:invoice-loaded (dispatched by Phase 1 phase2-ledgers.js on Register edit / New invoice)
    window.addEventListener('ra:invoice-loaded', function (ev) {
      setTimeout(function () { refreshEditorsAfterInvoiceLoad(ev); }, 20);
    });

    // Clear stale notesEn/notesEs right before openInvoiceFromRegister merges payloadJson
    if (window.RichmanP2 && typeof window.RichmanP2.openInvoiceFromRegister === 'function' && !window.RichmanP2.openInvoiceFromRegister.__v170BiWrapped) {
      var prevOpenReg = window.RichmanP2.openInvoiceFromRegister.bind(window.RichmanP2);
      var wrOpenReg = function () {
        if (window.state) {
          delete window.state.notesEn;
          delete window.state.notesEs;
        }
        return prevOpenReg.apply(null, arguments);
      };
      wrOpenReg.__v170BiWrapped = true;
      window.RichmanP2.openInvoiceFromRegister = wrOpenReg;
    }

    // 5. Observe Setup & Composer preset containers
    var itemsPane = document.getElementById('v2c-pane-items');
    if (itemsPane && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () { setTimeout(enhanceSavedItemsBilingualCards, 40); }).observe(itemsPane, { childList: true });
    }
    var payBox = document.getElementById('v2c-pay-profiles-box');
    if (payBox && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () { setTimeout(upgradeCopyControlsEverywhere, 40); }).observe(payBox, { childList: true });
    }
    var compBox = document.getElementById('v2c-composer-presets');
    if (compBox && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () { setTimeout(upgradeCopyControlsEverywhere, 40); }).observe(compBox, { childList: true });
    }
  }

  /* ==================== PUBLIC API ==================== */
  window.RichmanV161 = {
    resolveItemForLang: resolveItemForLang,
    resolveNotesForLang: resolveNotesForLang,
    resolvePaymentNoteForLang: resolvePaymentNoteForLang,
    syncActiveStateToLanguage: syncActiveStateToLanguage,
    refreshAllPresetsUI: function () {
      migratePresetsToBilingualOnce();
      enhanceSavedItemsBilingualCards();
      upgradeCopyControlsEverywhere();
    },
    setItemEditMode: function (idx, mode) {
      _composerItemSlotLang[idx] = mode;
      if (typeof window.renderItemsEditor === 'function') window.renderItemsEditor();
    },
    updateComposerItemField: function (idx, field, val) {
      if (!window.state || !Array.isArray(window.state.items) || !window.state.items[idx]) return;
      var item = window.state.items[idx];
      ensureItemBilingualFields(item);
      item[field] = String(val || '');
      var resolved = resolveItemForLang(item, getActiveLang());
      item.title = resolved.title;
      item.desc = resolved.desc;
      if (typeof window.persistState === 'function') window.persistState();
      if (typeof window.renderInvoice === 'function') window.renderInvoice();
    },
    switchNotesLang: switchNotesLang,
    prefillWiseNotes: function () {
      var enEl = document.getElementById('v161_pay_wise_en');
      var esEl = document.getElementById('v161_pay_wise_es');
      if (enEl && !enEl.value.trim()) {
        enEl.value = DEFAULT_WISE_EN;
        enEl.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (esEl && !esEl.value.trim()) {
        esEl.value = DEFAULT_WISE_ES;
        esEl.dispatchEvent(new Event('input', { bubbles: true }));
      }
      toast('Standard EN + ES Wise notes filled');
    },
    copyAccount: copyAccount,
    copySelectedComposer: function (lang) {
      var compBox = document.getElementById('v2c-composer-presets');
      var sel = compBox ? compBox.querySelector('select') : null;
      copyAccount(sel ? sel.value : '', lang);
    }
  };

  /* ==================== BOOT (STRICTLY AFTER PHASE D & PHASE F) ==================== */
  function boot(tries) {
    if (window.__RA_V170_D_READY__ && window.__RA_V170_F_READY__ && window.RichmanV2C && document.getElementById('v2c-composer-presets')) {
      migratePresetsToBilingualOnce();
      patchPresetModals();
      installHooks();
      syncActiveStateToLanguage(getActiveLang());
      refreshEditorsAfterInvoiceLoad();
      enhanceSavedItemsBilingualCards();
      upgradeCopyControlsEverywhere();
      enhanceInvoiceSheetBilingual();
      window.__RA_V161_G_READY__ = true;
      window.__RA_V170_G_READY__ = true;
    } else if (tries < 130) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);
})();
