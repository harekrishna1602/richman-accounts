/**
 * Richman Accounts — V1.6.1 Phase 2 Unified Bilingual (EN + ES) Master Engine
 *
 * Delivers:
 * 1. Unified Saved Items & Composer Line Items:
 *    - Enter Price, Qty & SAC ONCE; store both EN (titleEn / descEn) and ES (titleEs / descEs)
 *      side-by-side inside a single item.
 *    - Clean auto-fallback when only one language is filled.
 * 2. Unified Terms & Conditions (Saved Terms Templates + Composer Terms):
 *    - Store termsEn + termsEs inside one template and switch live on any invoice.
 * 3. Unified Invoice Notes / Subject (Optional Editable Text):
 *    - Store notesEn + notesEs on any invoice and auto-swap when language switches.
 * 4. Unified Payment Profiles (Single Bank Profile -> Dual EN & ES Notes):
 *    - Store wiseNoteEn + wiseNoteEs (and customDetailsEn + customDetailsEs) inside one profile.
 *    - Replaces single Copy button with 1-tap "Copy EN" / "Copy ES" WhatsApp buttons everywhere.
 * 5. Automatic Language Switch Sync:
 *    - Calling setLang('en' | 'es' | 'dual') swaps all item headers, descriptions, terms,
 *      notes, and payment notes live without losing either language.
 * 6. Exposes window.RichmanV161 resolver helpers ready for Phase 3 (v1.6.2 2-Page Split PDF).
 */
(function () {
  if (window.__RA_V161_G__) return;
  window.__RA_V161_G__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/v2-phaseG.css';
  document.head.appendChild(css);

  var DEFAULT_WISE_EN = 'Paying from outside the US? Use Wise to transfer directly to the US ACH details above for the lowest fee.';
  var DEFAULT_WISE_ES = '¿Pagas desde fuera de EE. UU.? Usa Wise para transferir directamente a los datos ACH de EE. UU. indicados arriba con la comisión más baja.';
  var DEFAULT_TERMS_EN = 'Full payment is due within 7 days of invoice issue date upon project delivery.';
  var DEFAULT_TERMS_ES = 'El pago total vence dentro de los 7 días posteriores a la fecha de emisión de la factura, una vez entregado el proyecto.';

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
    try {
      localStorage.setItem('ra_v2c_presets_v1', JSON.stringify(data));
    } catch (e) {}
  }

  function looksSpanish(str) {
    var s = String(str || '');
    if (!s.trim()) return false;
    return /[¿¡áéíóúñÁÉÍÓÚÑ]|\b(pago|factura|proyecto|diseño|desarrollo|servicios|comisión|comision|transferir|envía|envia|vence|días|dias|sitio web|página|pagina|español)\b/i.test(s);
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
    // Dual mode (1-page preview until Phase 3 split): show ES / EN when distinct
    if (en && es && en.toLowerCase() !== es.toLowerCase()) {
      return es + ' / ' + en;
    }
    return en || es || fb;
  }

  function ensureItemBilingualFields(item) {
    if (!item || typeof item !== 'object') return item;
    var rawTitle = String(item.title || item.name || '').trim();
    var rawDesc = String(item.desc !== undefined ? item.desc : (item.description || '')).trim();
    if (item.titleEn === undefined && item.titleEs === undefined) {
      if (looksSpanish(rawTitle)) {
        item.titleEs = rawTitle;
        item.titleEn = '';
      } else {
        item.titleEn = rawTitle;
        item.titleEs = '';
      }
    } else {
      if (item.titleEn === undefined) item.titleEn = '';
      if (item.titleEs === undefined) item.titleEs = '';
    }
    if (item.descEn === undefined && item.descEs === undefined) {
      if (looksSpanish(rawDesc)) {
        item.descEs = rawDesc;
        item.descEn = '';
      } else {
        item.descEn = rawDesc;
        item.descEs = '';
      }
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
      title: pickBiText(item.titleEn, item.titleEs, l, item.title || item.name || ''),
      desc: pickBiText(item.descEn, item.descEs, l, item.desc !== undefined ? item.desc : (item.description || '')),
      sac: String(item.sac || '').trim(),
      qty: Number(item.qty || 1),
      rate: Number(item.rate || item.price || 0)
    };
  }

  function resolveTermsForLang(st, lang) {
    var s = st || window.state || {};
    var l = lang || getActiveLang();
    var legacy = String(s.terms || s.paymentTerms || '').trim();
    return pickBiText(s.termsEn, s.termsEs, l, legacy);
  }

  function resolveNotesForLang(st, lang) {
    var s = st || window.state || {};
    var l = lang || getActiveLang();
    var legacy = String(s.notes || s.clientNote || s.subject || '').trim();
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
      var raw = String(t.body || t.text || t.terms || '').trim();
      if (t.bodyEn === undefined && t.bodyEs === undefined && raw) {
        if (looksSpanish(raw)) {
          t.bodyEs = raw;
          t.bodyEn = '';
        } else {
          t.bodyEn = raw;
          t.bodyEs = '';
        }
        changed = true;
      }
    });

    data.payments.forEach(function (p) {
      if (!p) return;
      if (p.wiseNoteEn === undefined && p.wiseNoteEs === undefined && p.wiseNote) {
        if (looksSpanish(p.wiseNote)) {
          p.wiseNoteEs = String(p.wiseNote).trim();
          p.wiseNoteEn = '';
        } else {
          p.wiseNoteEn = String(p.wiseNote).trim();
          p.wiseNoteEs = '';
        }
        changed = true;
      }
      if (p.customDetailsEn === undefined && p.customDetailsEs === undefined && p.customDetails) {
        if (looksSpanish(p.customDetails)) {
          p.customDetailsEs = String(p.customDetails).trim();
          p.customDetailsEn = '';
        } else {
          p.customDetailsEn = String(p.customDetails).trim();
          p.customDetailsEs = '';
        }
        changed = true;
      }
    });

    if (changed) {
      savePresets(data, true);
    }

    // Also initialize current invoice state bilingual fields cleanly
    if (window.state) {
      var s = window.state;
      if (Array.isArray(s.items)) {
        s.items.forEach(ensureItemBilingualFields);
      }
      if (s.termsEn === undefined && s.termsEs === undefined && s.terms) {
        if (looksSpanish(s.terms)) { s.termsEs = s.terms; s.termsEn = ''; }
        else { s.termsEn = s.terms; s.termsEs = ''; }
      }
      if (s.notesEn === undefined && s.notesEs === undefined && s.notes) {
        if (looksSpanish(s.notes)) { s.notesEs = s.notes; s.notesEn = ''; }
        else { s.notesEn = s.notes; s.notesEs = ''; }
      }
    }
  }

  /* ==================== APPLY LANGUAGE TO LIVE INVOICE STATE ==================== */
  function syncActiveStateToLanguage(targetLang, opts) {
    if (!window.state) return;
    var o = opts || {};
    var s = window.state;
    var lang = targetLang || s.lang || 'en';

    if (Array.isArray(s.items)) {
      s.items.forEach(function (it) {
        var resolved = resolveItemForLang(it, lang);
        it.title = resolved.title;
        if (it.desc !== undefined) it.desc = resolved.desc;
        if (it.description !== undefined) it.description = resolved.desc;
        if (it.desc === undefined && it.description === undefined) it.desc = resolved.desc;
      });
    }

    if (s.termsEn !== undefined || s.termsEs !== undefined) {
      var resTerms = resolveTermsForLang(s, lang);
      if (resTerms) {
        s.terms = resTerms;
        if (!o.skipDom) {
          var termsEl = findTermsTextarea();
          if (termsEl && termsEl.value !== resTerms) termsEl.value = resTerms;
        }
      }
    }

    if (s.notesEn !== undefined || s.notesEs !== undefined) {
      var resNotes = resolveNotesForLang(s, lang);
      if (resNotes || s.notesEn === '' || s.notesEs === '') {
        s.notes = resNotes;
        if (!o.skipDom) {
          var notesEl = findNotesTextarea();
          if (notesEl && notesEl.value !== resNotes) notesEl.value = resNotes;
        }
      }
    }

    // Update active paymentProfileSnapshot wiseNote/customDetails to match target language
    var activeProf = (window.RichmanV140 && window.RichmanV140.getActivePaymentProfile)
      ? window.RichmanV140.getActivePaymentProfile()
      : null;
    if (activeProf) {
      var snap = Object.assign({}, activeProf);
      snap.wiseNote = resolvePaymentNoteForLang(activeProf, 'wiseNote', lang);
      snap.customDetails = resolvePaymentNoteForLang(activeProf, 'customDetails', lang);
      s.paymentProfileSnapshot = snap;
    }

    if (!o.skipPersist && typeof window.persistState === 'function') window.persistState();
  }

  /* ==================== 1. COMPOSER LINE ITEMS BILINGUAL UI ==================== */
  var _composerItemSlotLang = Object.create(null); // per-item active editor tab ('en' | 'es' | 'both')

  function enhanceComposerItemBoxes() {
    var container = document.getElementById('items-editor');
    if (!container || !window.state || !Array.isArray(window.state.items)) return;

    var activeLang = getActiveLang();
    var boxes = container.querySelectorAll('.item-box');
    boxes.forEach(function (box, idx) {
      var item = window.state.items[idx];
      if (!item) return;
      ensureItemBilingualFields(item);

      // Hide raw legacy single-language title/desc inputs (including <input> without an explicit type attr)
      var allInputs = Array.prototype.slice.call(box.querySelectorAll('input'));
      var titleInp = null;
      for (var ti = 0; ti < allInputs.length; ti++) {
        var cand = allInputs[ti];
        if (cand.closest('.v161-bi-panel') || cand.closest('.v2d-sac-row')) continue;
        var tp = (cand.getAttribute('type') || 'text').toLowerCase();
        if (tp === 'number' || tp === 'hidden' || tp === 'checkbox' || tp === 'radio' || tp === 'date') continue;
        if (cand.getAttribute('list') === 'v2d-sac-list') continue;
        titleInp = cand;
        break;
      }
      var descInp = box.querySelector('textarea');
      if (titleInp && !titleInp.closest('.v161-bi-panel')) {
        titleInp.classList.add('v161-hide-legacy-input');
        var tLbl = titleInp.previousElementSibling;
        if (tLbl && tLbl.tagName === 'LABEL') tLbl.classList.add('v161-hide-legacy-input');
      }
      if (descInp && !descInp.closest('.v161-bi-panel')) {
        descInp.classList.add('v161-hide-legacy-input');
        var dLbl = descInp.previousElementSibling;
        if (dLbl && dLbl.tagName === 'LABEL') dLbl.classList.add('v161-hide-legacy-input');
      }

      if (box.querySelector('.v161-bi-panel')) return;

      var mode = _composerItemSlotLang[idx] || 'both';
      var panel = document.createElement('div');
      panel.className = 'v161-bi-panel';
      panel.setAttribute('data-item-idx', String(idx));

      var showEn = (mode === 'both' || mode === 'en');
      var showEs = (mode === 'both' || mode === 'es');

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
        '<div class="v161-mini-hint">Shared Price, Qty &amp; SAC below. Blank language auto-falls back to the filled one.</div>';

      // Insert panel right at the top of the item box (after its item header/delete row if any)
      var topRow = box.querySelector('.item-head, .item-top, .row-head');
      if (topRow && topRow.nextSibling) {
        box.insertBefore(panel, topRow.nextSibling);
      } else {
        box.insertBefore(panel, box.firstChild);
      }
    });
  }

  /* ==================== 2 & 3. COMPOSER TERMS & NOTES EN/ES SLOTS ==================== */
  function findTermsTextarea() {
    return document.getElementById('inp_terms') ||
      document.getElementById('terms') ||
      document.querySelector('#screen-editor textarea[id*="term"], #screen-compose textarea[id*="term"]');
  }

  function findNotesTextarea() {
    return document.getElementById('inp_notes') ||
      document.getElementById('notes') ||
      document.getElementById('inp_note') ||
      document.querySelector('#screen-editor textarea[id*="note"], #screen-compose textarea[id*="note"]');
  }

  var _termsEditLang = null;
  var _notesEditLang = null;

  function enhanceDualTextareaControl(textareaEl, kind) {
    if (!textareaEl || !window.state) return;
    var wrap = textareaEl.closest('.field') || textareaEl.parentNode;
    if (!wrap) return;

    var barId = 'v161-bar-' + kind;
    var s = window.state;
    var enKey = kind === 'terms' ? 'termsEn' : 'notesEn';
    var esKey = kind === 'terms' ? 'termsEs' : 'notesEs';
    var legacyKey = kind === 'terms' ? 'terms' : 'notes';

    if (s[enKey] === undefined && s[esKey] === undefined && s[legacyKey]) {
      if (looksSpanish(s[legacyKey])) { s[esKey] = s[legacyKey]; s[enKey] = ''; }
      else { s[enKey] = s[legacyKey]; s[esKey] = ''; }
    }

    var activeEditLang = (kind === 'terms' ? _termsEditLang : _notesEditLang) || (getActiveLang() === 'es' ? 'es' : 'en');
    var hasEn = !!String(s[enKey] || '').trim();
    var hasEs = !!String(s[esKey] || '').trim();
    var statusTxt = (hasEn && hasEs) ? 'EN + ES Ready' : (hasEn ? 'EN filled' : (hasEs ? 'ES filled' : 'Empty'));
    var statusCls = (hasEn && hasEs) ? 'v161-status-dot' : 'v161-status-dot partial';

    var bar = document.getElementById(barId);
    if (!bar) {
      bar = document.createElement('div');
      bar.id = barId;
      bar.className = 'v161-field-bar';
      wrap.insertBefore(bar, textareaEl);
    }

    bar.innerHTML =
      '<div style="display:flex;align-items:center;gap:6px;">' +
        '<span class="v161-field-bar-title">Editing ' + activeEditLang.toUpperCase() + '</span>' +
        '<span class="' + statusCls + '">' + statusTxt + '</span>' +
      '</div>' +
      '<div class="v161-bi-pills">' +
        '<button type="button" class="v161-pill-btn' + (activeEditLang === 'en' ? ' active' : '') + '" onclick="RichmanV161.switchFieldLang(\'' + kind + '\',\'en\')">EN</button>' +
        '<button type="button" class="v161-pill-btn' + (activeEditLang === 'es' ? ' active' : '') + '" onclick="RichmanV161.switchFieldLang(\'' + kind + '\',\'es\')">ES</button>' +
      '</div>';

    if (!textareaEl.__v161Bound) {
      textareaEl.__v161Bound = true;
      textareaEl.addEventListener('input', function () {
        var curEdit = (kind === 'terms' ? _termsEditLang : _notesEditLang) || (getActiveLang() === 'es' ? 'es' : 'en');
        var val = textareaEl.value;
        if (curEdit === 'es') window.state[esKey] = val;
        else window.state[enKey] = val;
        window.state[legacyKey] = (kind === 'terms')
          ? resolveTermsForLang(window.state, getActiveLang())
          : resolveNotesForLang(window.state, getActiveLang());
        if (typeof window.persistState === 'function') window.persistState();
        if (typeof window.renderInvoice === 'function') window.renderInvoice();
        enhanceDualTextareaControl(textareaEl, kind);
      });
    }
  }

  function switchFieldLang(kind, lang) {
    if (kind === 'terms') _termsEditLang = lang;
    else _notesEditLang = lang;

    var el = kind === 'terms' ? findTermsTextarea() : findNotesTextarea();
    if (!el || !window.state) return;
    var key = (kind === 'terms')
      ? (lang === 'es' ? 'termsEs' : 'termsEn')
      : (lang === 'es' ? 'notesEs' : 'notesEn');
    el.value = String(window.state[key] || '');
    el.placeholder = (kind === 'terms')
      ? (lang === 'es' ? DEFAULT_TERMS_ES : DEFAULT_TERMS_EN)
      : (lang === 'es' ? 'Notas del proyecto o mensaje adicional (ES)...' : 'Project notes or subject line (EN)...');
    enhanceDualTextareaControl(el, kind);
    el.focus();
  }

  /* ==================== 4. PATCH V2C MODALS (SAVED ITEMS, TERMS, PAYMENT PROFILES) ==================== */
  function patchPresetModalsForBilingual() {
    var V2C = window.RichmanV2C;
    if (!V2C || V2C.__v161BiPatched) return;
    V2C.__v161BiPatched = true;

    /* ---------- A. SAVED ITEMS MODAL (EN + ES HEADER & DESC, SHARED PRICE & SAC) ---------- */
    var prevOpenItem = V2C.openItemModal.bind(V2C);
    V2C.openItemModal = function (itemId) {
      prevOpenItem(itemId);
      var data = loadPresets();
      var it = itemId ? data.items.find(function (x) { return x.id === itemId; }) : null;
      if (it) ensureItemBilingualFields(it);

      var body = document.getElementById('p2-modal-body');
      if (!body || document.getElementById('v161_it_title_en')) return;

      var baseTitleInp = body.querySelector('#c_it_title, #c_it_name, input[id*="title"], input[id*="name"]');
      var baseDescInp = body.querySelector('#c_it_desc, textarea');

      var enTitleVal = it ? (it.titleEn || '') : (baseTitleInp ? baseTitleInp.value : '');
      var enDescVal = it ? (it.descEn || '') : (baseDescInp ? baseDescInp.value : '');
      var esTitleVal = it ? (it.titleEs || '') : '';
      var esDescVal = it ? (it.descEs || '') : '';

      // Hide raw single-language fields cleanly while keeping them in DOM synced for base submit validation
      if (baseTitleInp) {
        var f1 = baseTitleInp.closest('.field');
        if (f1) f1.classList.add('v161-hide-legacy-input');
      }
      if (baseDescInp) {
        var f2 = baseDescInp.closest('.field');
        if (f2) f2.classList.add('v161-hide-legacy-input');
      }

      var block = document.createElement('div');
      block.className = 'v161-bi-panel';
      block.style.marginTop = '0';
      block.style.marginBottom = '10px';
      block.innerHTML =
        '<div class="v161-bi-head">' +
          '<span class="v161-bi-label">Unified Bilingual Item (Shared Price &amp; SAC)</span>' +
        '</div>' +
        '<div class="v161-bi-grid">' +
          '<div class="v161-lang-box">' +
            '<span class="v161-lang-tag en">ENGLISH (EN)</span>' +
            '<input id="v161_it_title_en" type="text" placeholder="Item Header (EN) — e.g. Website Design & Build" value="' + safeEsc(enTitleVal) + '" />' +
            '<textarea id="v161_it_desc_en" placeholder="Description (EN) — optional scope details">' + safeEsc(enDescVal) + '</textarea>' +
          '</div>' +
          '<div class="v161-lang-box">' +
            '<span class="v161-lang-tag es">ESPAÑOL (ES)</span>' +
            '<input id="v161_it_title_es" type="text" placeholder="Encabezado (ES) — ej. Diseño y Desarrollo Web" value="' + safeEsc(esTitleVal) + '" />' +
            '<textarea id="v161_it_desc_es" placeholder="Descripción (ES) — detalles opcionales del servicio">' + safeEsc(esDescVal) + '</textarea>' +
          '</div>' +
        '</div>';

      body.insertBefore(block, body.firstChild);

      function syncBaseInputs() {
        var te = (document.getElementById('v161_it_title_en') || {}).value || '';
        var ts = (document.getElementById('v161_it_title_es') || {}).value || '';
        var de = (document.getElementById('v161_it_desc_en') || {}).value || '';
        var ds = (document.getElementById('v161_it_desc_es') || {}).value || '';
        if (baseTitleInp) baseTitleInp.value = te.trim() || ts.trim();
        if (baseDescInp) baseDescInp.value = de.trim() || ds.trim();
      }
      ['v161_it_title_en', 'v161_it_title_es', 'v161_it_desc_en', 'v161_it_desc_es'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener('input', syncBaseInputs);
      });
      syncBaseInputs();
    };

    var prevSubmitItem = V2C.submitItem.bind(V2C);
    V2C.submitItem = function (itemId) {
      var titleEn = ((document.getElementById('v161_it_title_en') || {}).value || '').trim();
      var titleEs = ((document.getElementById('v161_it_title_es') || {}).value || '').trim();
      var descEn = ((document.getElementById('v161_it_desc_en') || {}).value || '').trim();
      var descEs = ((document.getElementById('v161_it_desc_es') || {}).value || '').trim();

      var body = document.getElementById('p2-modal-body');
      if (body) {
        var bt = body.querySelector('#c_it_title, #c_it_name, input[id*="title"], input[id*="name"]');
        var bd = body.querySelector('#c_it_desc, textarea:not([id^="v161_"])');
        if (bt) bt.value = titleEn || titleEs || bt.value;
        if (bd) bd.value = descEn || descEs || bd.value;
      }

      var beforeIds = loadPresets().items.map(function (x) { return x.id; });
      prevSubmitItem(itemId);

      var data = loadPresets();
      var target = itemId
        ? data.items.find(function (x) { return x.id === itemId; })
        : data.items.find(function (x) { return beforeIds.indexOf(x.id) < 0; }) || data.items[data.items.length - 1];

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

    /* ---------- B. INSERT SAVED ITEM -> CARRY BOTH EN & ES INTO COMPOSER LINE ITEM ---------- */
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

    /* ---------- C. TERMS TEMPLATES MODAL (EN + ES TERMS IN ONE TEMPLATE) ---------- */
    if (typeof V2C.openTermModal === 'function') {
      var prevOpenTerm = V2C.openTermModal.bind(V2C);
      V2C.openTermModal = function (termId) {
        prevOpenTerm(termId);
        var data = loadPresets();
        var t = termId ? data.terms.find(function (x) { return x.id === termId; }) : null;
        var body = document.getElementById('p2-modal-body');
        if (!body || document.getElementById('v161_term_en')) return;

        var baseTa = body.querySelector('textarea');
        var rawVal = baseTa ? baseTa.value : '';
        var enVal = t ? (t.bodyEn !== undefined ? t.bodyEn : (looksSpanish(rawVal) ? '' : rawVal)) : '';
        var esVal = t ? (t.bodyEs !== undefined ? t.bodyEs : (looksSpanish(rawVal) ? rawVal : '')) : '';

        if (baseTa) {
          var f = baseTa.closest('.field');
          if (f) f.classList.add('v161-hide-legacy-input');
        }

        var box = document.createElement('div');
        box.className = 'v161-bi-panel';
        box.style.marginBottom = '10px';
        box.innerHTML =
          '<div class="v161-bi-head">' +
            '<span class="v161-bi-label">Bilingual Terms &amp; Conditions</span>' +
          '</div>' +
          '<div class="v161-bi-grid">' +
            '<div class="v161-lang-box">' +
              '<span class="v161-lang-tag en">ENGLISH (EN)</span>' +
              '<textarea id="v161_term_en" placeholder="' + safeEsc(DEFAULT_TERMS_EN) + '">' + safeEsc(enVal) + '</textarea>' +
            '</div>' +
            '<div class="v161-lang-box">' +
              '<span class="v161-lang-tag es">ESPAÑOL (ES)</span>' +
              '<textarea id="v161_term_es" placeholder="' + safeEsc(DEFAULT_TERMS_ES) + '">' + safeEsc(esVal) + '</textarea>' +
            '</div>' +
          '</div>';

        var btn = body.querySelector('button.btn-primary');
        if (btn) body.insertBefore(box, btn);
        else body.appendChild(box);

        function syncBaseTerm() {
          var te = ((document.getElementById('v161_term_en') || {}).value || '').trim();
          var ts = ((document.getElementById('v161_term_es') || {}).value || '').trim();
          if (baseTa) baseTa.value = te || ts;
        }
        ['v161_term_en', 'v161_term_es'].forEach(function (id) {
          var el = document.getElementById(id);
          if (el) el.addEventListener('input', syncBaseTerm);
        });
        syncBaseTerm();
      };
    }

    if (typeof V2C.submitTerm === 'function') {
      var prevSubmitTerm = V2C.submitTerm.bind(V2C);
      V2C.submitTerm = function (termId) {
        var bodyEn = ((document.getElementById('v161_term_en') || {}).value || '').trim();
        var bodyEs = ((document.getElementById('v161_term_es') || {}).value || '').trim();
        var body = document.getElementById('p2-modal-body');
        if (body) {
          var baseTa = body.querySelector('textarea:not([id^="v161_"])');
          if (baseTa) baseTa.value = bodyEn || bodyEs || baseTa.value;
        }
        var beforeIds = loadPresets().terms.map(function (x) { return x.id; });
        prevSubmitTerm(termId);

        var data = loadPresets();
        var target = termId
          ? data.terms.find(function (x) { return x.id === termId; })
          : data.terms.find(function (x) { return beforeIds.indexOf(x.id) < 0; }) || data.terms[data.terms.length - 1];

        if (target) {
          target.bodyEn = bodyEn;
          target.bodyEs = bodyEs;
          target.body = bodyEn || bodyEs || target.body || '';
          target.text = target.body;
          savePresets(data);
        }
      };
    }

    // Apply Saved Term Template -> loads BOTH termsEn & termsEs onto invoice
    ['applySavedTerm', 'insertSavedTerm', 'useSavedTerm', 'selectTermTemplate'].forEach(function (fnName) {
      if (typeof V2C[fnName] === 'function') {
        var origApply = V2C[fnName].bind(V2C);
        V2C[fnName] = function (termId) {
          var res = origApply(termId);
          var data = loadPresets();
          var t = data.terms.find(function (x) { return x.id === termId; });
          if (t && window.state) {
            var raw = String(t.body || t.text || t.terms || '').trim();
            window.state.termsEn = t.bodyEn !== undefined ? t.bodyEn : (looksSpanish(raw) ? '' : raw);
            window.state.termsEs = t.bodyEs !== undefined ? t.bodyEs : (looksSpanish(raw) ? raw : '');
            var resolved = resolveTermsForLang(window.state, getActiveLang());
            window.state.terms = resolved;
            var ta = findTermsTextarea();
            if (ta) {
              _termsEditLang = getActiveLang() === 'es' ? 'es' : 'en';
              ta.value = _termsEditLang === 'es' ? (window.state.termsEs || resolved) : (window.state.termsEn || resolved);
              enhanceDualTextareaControl(ta, 'terms');
            }
            if (typeof window.persistState === 'function') window.persistState();
            if (typeof window.renderInvoice === 'function') window.renderInvoice();
          }
          return res;
        };
      }
    });

    /* ---------- D. PAYMENT PROFILE MODAL (SHARED BANK DETAILS + EN & ES NOTES) ---------- */
    var prevOpenPay = V2C.openPaymentProfileModal.bind(V2C);
    V2C.openPaymentProfileModal = function (profileId) {
      prevOpenPay(profileId);
      var data = loadPresets();
      var p = profileId ? data.payments.find(function (x) { return x.id === profileId; }) : null;
      var body = document.getElementById('p2-modal-body');
      if (!body || document.getElementById('v161_pay_wise_en')) return;

      var baseWiseInp = body.querySelector('#c_pay_wise, input[id*="wise"], textarea[id*="wise"]');
      var baseCustomInp = body.querySelector('#c_pay_custom, textarea[id*="custom"]');
      var rawWise = (p && p.wiseNote) || (baseWiseInp ? baseWiseInp.value : '') || '';
      var rawCust = (p && p.customDetails) || (baseCustomInp ? baseCustomInp.value : '') || '';

      var wiseEnVal = (p && p.wiseNoteEn !== undefined) ? p.wiseNoteEn : (looksSpanish(rawWise) ? '' : rawWise);
      var wiseEsVal = (p && p.wiseNoteEs !== undefined) ? p.wiseNoteEs : (looksSpanish(rawWise) ? rawWise : '');
      var custEnVal = (p && p.customDetailsEn !== undefined) ? p.customDetailsEn : (looksSpanish(rawCust) ? '' : rawCust);
      var custEsVal = (p && p.customDetailsEs !== undefined) ? p.customDetailsEs : (looksSpanish(rawCust) ? rawCust : '');

      if (baseWiseInp) {
        var wf = baseWiseInp.closest('.field');
        if (wf) wf.classList.add('v161-hide-legacy-input');
      }
      if (baseCustomInp) {
        var cf = baseCustomInp.closest('.field');
        if (cf) cf.classList.add('v161-hide-legacy-input');
      }

      var box = document.createElement('div');
      box.className = 'v161-bi-panel';
      box.style.marginBottom = '10px';
      box.innerHTML =
        '<div class="v161-bi-head">' +
          '<span class="v161-bi-label">Bilingual Payment Notes (EN + ES in One Profile)</span>' +
        '</div>' +
        '<div class="v161-bi-grid">' +
          '<div class="v161-lang-box">' +
            '<span class="v161-lang-tag en">ENGLISH NOTE (EN)</span>' +
            '<textarea id="v161_pay_wise_en" placeholder="' + safeEsc(DEFAULT_WISE_EN) + '">' + safeEsc(wiseEnVal) + '</textarea>' +
            (baseCustomInp
              ? '<textarea id="v161_pay_cust_en" style="margin-top:6px;" placeholder="Custom Payment Instructions (EN)">' + safeEsc(custEnVal) + '</textarea>'
              : '') +
          '</div>' +
          '<div class="v161-lang-box">' +
            '<span class="v161-lang-tag es">NOTA EN ESPAÑOL (ES)</span>' +
            '<textarea id="v161_pay_wise_es" placeholder="' + safeEsc(DEFAULT_WISE_ES) + '">' + safeEsc(wiseEsVal) + '</textarea>' +
            (baseCustomInp
              ? '<textarea id="v161_pay_cust_es" style="margin-top:6px;" placeholder="Instrucciones de Pago Personalizadas (ES)">' + safeEsc(custEsVal) + '</textarea>'
              : '') +
          '</div>' +
        '</div>' +
        '<button type="button" class="v161-prefill-btn" onclick="RichmanV161.prefillWiseNotes()">' +
          'Fill Standard EN + ES Wise Notes' +
        '</button>';

      var btn = body.querySelector('button.btn-primary');
      if (btn) body.insertBefore(box, btn);
      else body.appendChild(box);

      function syncBasePayNotes() {
        var we = ((document.getElementById('v161_pay_wise_en') || {}).value || '').trim();
        var ws = ((document.getElementById('v161_pay_wise_es') || {}).value || '').trim();
        if (baseWiseInp) baseWiseInp.value = we || ws;
        var ce = ((document.getElementById('v161_pay_cust_en') || {}).value || '').trim();
        var cs = ((document.getElementById('v161_pay_cust_es') || {}).value || '').trim();
        if (baseCustomInp) baseCustomInp.value = ce || cs;
      }
      // Always render custom EN/ES textareas inside a toggleable wrapper so switching Profile Type to 'custom' works live
      if (!document.getElementById('v161_pay_cust_en')) {
        var enBox = document.getElementById('v161_pay_wise_en') && document.getElementById('v161_pay_wise_en').parentNode;
        var esBox = document.getElementById('v161_pay_wise_es') && document.getElementById('v161_pay_wise_es').parentNode;
        if (enBox) {
          var ceEl = document.createElement('textarea');
          ceEl.id = 'v161_pay_cust_en';
          ceEl.className = 'v163-cust-slot';
          ceEl.style.marginTop = '6px';
          ceEl.placeholder = 'Custom Payment Instructions (EN)';
          ceEl.value = custEnVal;
          enBox.appendChild(ceEl);
        }
        if (esBox) {
          var csEl = document.createElement('textarea');
          csEl.id = 'v161_pay_cust_es';
          csEl.className = 'v163-cust-slot';
          csEl.style.marginTop = '6px';
          csEl.placeholder = 'Instrucciones de Pago Personalizadas (ES)';
          csEl.value = custEsVal;
          esBox.appendChild(csEl);
        }
      }

      function refreshProfileTypeVisibility() {
        var typeSel = body.querySelector('select[id*="type"], #c_pay_type, select');
        var curType = typeSel ? String(typeSel.value || '').toLowerCase() : (p && p.type ? String(p.type).toLowerCase() : 'ach');
        var isCustom = (curType === 'custom');
        var isIndian = (curType === 'indian');

        // Re-hide any legacy wise/custom inputs if type switcher re-rendered them
        var curWise = body.querySelector('#c_pay_wise, input[id*="wise"], textarea[id*="wise"]');
        var curCust = body.querySelector('#c_pay_custom, textarea[id*="custom"]');
        if (curWise && curWise.closest('.field')) curWise.closest('.field').classList.add('v161-hide-legacy-input');
        if (curCust && curCust.closest('.field')) curCust.closest('.field').classList.add('v161-hide-legacy-input');

        var custSlots = body.querySelectorAll('#v161_pay_cust_en, #v161_pay_cust_es');
        custSlots.forEach(function (el) { el.style.display = isCustom ? '' : 'none'; });

        var wiseSlots = body.querySelectorAll('#v161_pay_wise_en, #v161_pay_wise_es');
        wiseSlots.forEach(function (el) { el.style.display = isIndian ? 'none' : ''; });

        var prefillBtn = box.querySelector('.v161-prefill-btn');
        if (prefillBtn) prefillBtn.style.display = (!isIndian && !isCustom) ? '' : 'none';

        box.style.display = isIndian ? 'none' : '';
      }

      ['v161_pay_wise_en', 'v161_pay_wise_es', 'v161_pay_cust_en', 'v161_pay_cust_es'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener('input', syncBasePayNotes);
      });
      var typeSelEl = body.querySelector('select[id*="type"], #c_pay_type, select');
      if (typeSelEl && !typeSelEl.__v163TypeBound) {
        typeSelEl.__v163TypeBound = true;
        typeSelEl.addEventListener('change', function () {
          setTimeout(refreshProfileTypeVisibility, 20);
        });
      }
      refreshProfileTypeVisibility();
      syncBasePayNotes();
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
        if (document.getElementById('v161_pay_cust_en')) {
          target.customDetailsEn = custEn;
          target.customDetailsEs = custEs;
          target.customDetails = resolvePaymentNoteForLang(target, 'customDetails', getActiveLang());
        }
        savePresets(data);
        syncActiveStateToLanguage(getActiveLang());
        if (typeof window.renderInvoice === 'function') window.renderInvoice();
        setTimeout(upgradeCopyControlsEverywhere, 50);
      }
    };
  }

  /* ==================== 5. UPGRADE CARDS & EN/ES COPY BUTTONS EVERYWHERE ==================== */
  function enhanceSavedItemsBilingualCards() {
    var pane = document.getElementById('v2c-pane-items');
    if (!pane) return;
    var data = loadPresets();
    var cards = pane.querySelectorAll('.v2c-preset-card');
    cards.forEach(function (card) {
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
    // 1. Setup -> Payment Profile Cards: replace single Copy Details with Copy EN + Copy ES
    var payBox = document.getElementById('v2c-pay-profiles-box');
    if (payBox) {
      var data = loadPresets();
      var cards = payBox.querySelectorAll('.v2c-preset-card');
      cards.forEach(function (card) {
        var pid = card.getAttribute('data-v160-id');
        var p = pid ? data.payments.find(function (x) { return x.id === pid; }) : null;
        if (!p) return;

        // Add EN+ES badge if both notes exist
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

    // 2. Composer Payment Method row: split Copy EN | Copy ES
    var compBox = document.getElementById('v2c-composer-presets');
    if (compBox) {
      var sel = compBox.querySelector('select');
      var oldBtn = compBox.querySelector('.v2d-composer-copy-btn');
      if (sel && !compBox.querySelector('.v161-composer-copy-split')) {
        if (oldBtn) oldBtn.remove();
        var wrap = sel.closest('.v2d-copy-row, .field');
        if (wrap) {
          var splitC = document.createElement('span');
          splitC.className = 'v161-copy-split v161-composer-copy-split';
          splitC.innerHTML =
            '<button type="button" class="v161-copy-chip" onclick="RichmanV161.copySelectedComposer(\'en\')">Copy EN</button>' +
            '<button type="button" class="v161-copy-chip es" onclick="RichmanV161.copySelectedComposer(\'es\')">Copy ES</button>';
          wrap.appendChild(splitC);
        }
      }
    }

    // 3. Preview action bar: split Copy Bank EN | Copy Bank ES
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

  /* ==================== INVOICE SHEET BILINGUAL RENDERING ==================== */
  function enhanceInvoiceSheetBilingual() {
    var sheet = document.getElementById('invoice-sheet');
    if (!sheet || !window.state) return;
    var activeProf = (window.RichmanV140 && window.RichmanV140.getActivePaymentProfile)
      ? window.RichmanV140.getActivePaymentProfile()
      : window.state.paymentProfileSnapshot;
    if (!activeProf) return;

    var splitPages = sheet.querySelectorAll('.ra-pdf-page');
    if (splitPages && splitPages.length > 0) {
      // Update each page's Wise note strictly in that page's own language ('es' on Page 1, 'en' on Page 2)
      splitPages.forEach(function (pg) {
        var pgLang = pg.getAttribute('data-lang') || 'en';
        var payBox = pg.querySelector('.inv-pay-box');
        var wiseNode = payBox ? payBox.querySelector('.inv-wise-note') : null;
        var resolvedWise = resolvePaymentNoteForLang(activeProf, 'wiseNote', pgLang);
        if (wiseNode && resolvedWise) {
          wiseNode.textContent = resolvedWise;
        }
      });
      return;
    }

    var lang = getActiveLang();
    var payBox = sheet.querySelector('.inv-pay-box');
    var wiseNode = payBox ? payBox.querySelector('.inv-wise-note') : null;
    var resolvedWise = resolvePaymentNoteForLang(activeProf, 'wiseNote', lang);
    if (wiseNode && resolvedWise) {
      wiseNode.textContent = resolvedWise;
    }
  }

  /* ==================== LOAD / SWITCH INVOICE STATE REFRESH (BUG 4 FIX) ==================== */
  var _lastLoadedInvSig = '';
  function refreshBilingualEditorsOnInvoiceSwitch(force) {
    if (!window.state) return;
    var s = window.state;
    var sig = String(s.invoiceNo || s.invNo || '') + '|' + String(s.issueDate || '') + '|' + String(s.clientName || '');
    if (!force && sig === _lastLoadedInvSig) return;
    _lastLoadedInvSig = sig;
    _composerItemSlotLang = Object.create(null);

    if (Array.isArray(s.items)) {
      s.items.forEach(ensureItemBilingualFields);
    }

    // Re-seed termsEn/termsEs from loaded invoice if missing (prevents stale previous-draft text!)
    if (s.termsEn === undefined && s.termsEs === undefined) {
      var rawT = String(s.terms || s.paymentTerms || '').trim();
      if (rawT) {
        if (looksSpanish(rawT)) { s.termsEs = rawT; s.termsEn = ''; }
        else { s.termsEn = rawT; s.termsEs = ''; }
      } else {
        s.termsEn = ''; s.termsEs = '';
      }
    }
    if (s.notesEn === undefined && s.notesEs === undefined) {
      var rawN = String(s.notes || s.clientNote || '').trim();
      if (rawN) {
        if (looksSpanish(rawN)) { s.notesEs = rawN; s.notesEn = ''; }
        else { s.notesEn = rawN; s.notesEs = ''; }
      } else {
        s.notesEn = ''; s.notesEs = '';
      }
    }

    var activeL = getActiveLang();
    _termsEditLang = (activeL === 'es') ? 'es' : 'en';
    _notesEditLang = (activeL === 'es') ? 'es' : 'en';

    var termsEl = findTermsTextarea();
    if (termsEl) {
      termsEl.value = String((_termsEditLang === 'es' ? s.termsEs : s.termsEn) || s.terms || '');
      enhanceDualTextareaControl(termsEl, 'terms');
    }
    var notesEl = findNotesTextarea();
    if (notesEl) {
      notesEl.value = String((_notesEditLang === 'es' ? s.notesEs : s.notesEn) || s.notes || '');
      enhanceDualTextareaControl(notesEl, 'notes');
    }
    enhanceComposerItemBoxes();
  }

  /* ==================== INSTALL HOOKS & OBSERVERS ==================== */
  function installBilingualHooks() {
    // Hook invoice load/edit functions across known namespaces so opening an older invoice refreshes EN/ES slots
    [
      { obj: window, fn: 'loadInvoice' },
      { obj: window, fn: 'editInvoice' },
      { obj: window, fn: 'openInvoice' },
      { obj: window, fn: 'loadInvoiceIntoEditor' },
      { obj: window.RichmanV2B, fn: 'loadInvoice' },
      { obj: window.RichmanV2B, fn: 'editInvoice' },
      { obj: window.RichmanV2B, fn: 'openInvoiceInEditor' },
      { obj: window.RichmanV2B, fn: 'createNewInvoice' }
    ].forEach(function (t) {
      if (!t.obj || typeof t.obj[t.fn] !== 'function' || t.obj[t.fn].__v163LoadWrapped) return;
      var orig = t.obj[t.fn].bind(t.obj);
      var wr = function () {
        // Clear previous draft's bilingual text caches before loading new/existing invoice
        if (window.state) {
          delete window.state.termsEn;
          delete window.state.termsEs;
          delete window.state.notesEn;
          delete window.state.notesEs;
        }
        var res = orig.apply(null, arguments);
        setTimeout(function () { refreshBilingualEditorsOnInvoiceSwitch(true); }, 35);
        return res;
      };
      wr.__v163LoadWrapped = true;
      t.obj[t.fn] = wr;
    });
    // 1. Wrap setLang so switching EN <-> ES <-> Dual swaps all items, terms, notes & payment notes
    if (typeof window.setLang === 'function' && !window.setLang.__v161Wrapped) {
      var prevSetLang = window.setLang;
      var wrappedSetLang = function (l) {
        syncActiveStateToLanguage(l);
        if (l === 'en' || l === 'es') {
          _termsEditLang = l;
          _notesEditLang = l;
        }
        prevSetLang(l);
        if (typeof window.renderItemsEditor === 'function') window.renderItemsEditor();
        var termsEl = findTermsTextarea();
        if (termsEl) {
          termsEl.value = String((l === 'es' ? window.state.termsEs : window.state.termsEn) || window.state.terms || '');
          enhanceDualTextareaControl(termsEl, 'terms');
        }
        var notesEl = findNotesTextarea();
        if (notesEl) {
          notesEl.value = String((l === 'es' ? window.state.notesEs : window.state.notesEn) || window.state.notes || '');
          enhanceDualTextareaControl(notesEl, 'notes');
        }
        enhanceInvoiceSheetBilingual();
      };
      wrappedSetLang.__v161Wrapped = true;
      window.setLang = wrappedSetLang;
    }

    // 2. Wrap renderItemsEditor
    if (typeof window.renderItemsEditor === 'function' && !window.renderItemsEditor.__v161Wrapped) {
      var prevItems = window.renderItemsEditor;
      var wrappedItems = function () {
        prevItems();
        refreshBilingualEditorsOnInvoiceSwitch(false);
        enhanceComposerItemBoxes();
      };
      wrappedItems.__v161Wrapped = true;
      window.renderItemsEditor = wrappedItems;
    }

    // 3. Wrap renderInvoice
    if (typeof window.renderInvoice === 'function' && !window.renderInvoice.__v161Wrapped) {
      var prevRender = window.renderInvoice;
      var wrappedRender = function () {
        prevRender();
        enhanceInvoiceSheetBilingual();
      };
      wrappedRender.__v161Wrapped = true;
      window.renderInvoice = wrappedRender;
    }

    // 4. Observe Setup cards & Composer controls
    var itemsPane = document.getElementById('v2c-pane-items');
    if (itemsPane && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        setTimeout(enhanceSavedItemsBilingualCards, 40);
      }).observe(itemsPane, { childList: true });
    }
    var payBox = document.getElementById('v2c-pay-profiles-box');
    if (payBox && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        setTimeout(upgradeCopyControlsEverywhere, 40);
      }).observe(payBox, { childList: true });
    }
    var compBox = document.getElementById('v2c-composer-presets');
    if (compBox && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        setTimeout(upgradeCopyControlsEverywhere, 40);
      }).observe(compBox, { childList: true });
    }
  }

  /* ==================== PUBLIC API (ALSO USED BY PHASE 3 2-PAGE PDF) ==================== */
  window.RichmanV161 = {
    resolveItemForLang: resolveItemForLang,
    resolveTermsForLang: resolveTermsForLang,
    resolveNotesForLang: resolveNotesForLang,
    resolvePaymentNoteForLang: resolvePaymentNoteForLang,
    syncActiveStateToLanguage: syncActiveStateToLanguage,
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
      if (item.description !== undefined) item.description = resolved.desc;
      if (typeof window.persistState === 'function') window.persistState();
      if (typeof window.renderInvoice === 'function') window.renderInvoice();
    },
    switchFieldLang: switchFieldLang,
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

  /* ==================== BOOT ==================== */
  function boot(tries) {
    if (window.__RA_V160_D_READY__ && window.RichmanV2C && document.getElementById('v2c-composer-presets')) {
      migratePresetsToBilingualOnce();
      patchPresetModalsForBilingual();
      installBilingualHooks();
      syncActiveStateToLanguage(getActiveLang());
      refreshBilingualEditorsOnInvoiceSwitch(true);
      enhanceSavedItemsBilingualCards();
      upgradeCopyControlsEverywhere();
      enhanceInvoiceSheetBilingual();
      window.__RA_V161_G_READY__ = true;
    } else if (tries < 120) {
      setTimeout(function () { boot(tries + 1); }, 100);
    }
  }

  boot(0);
})();
