/**
 * Richman Accounts — Phase 3 Rollback Backup & Cloud Settings Sync
 * Protects brand headers, ACH details, stamp config, and Google Sheet link
 * across Android APK rollbacks or phone switches.
 */
(function () {
  var DB = window.RichmanDB;

  function toast(msg) {
    if (typeof window.notify === 'function') window.notify(msg);
    else alert(msg);
  }

  function safeBtoa(str) {
    return btoa(unescape(encodeURIComponent(str)));
  }

  function safeAtob(b64) {
    return decodeURIComponent(escape(atob(b64.trim())));
  }

  function copyToClipboard(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast(okMsg || 'Copied to clipboard');
      }).catch(function () {
        fallbackCopy(text, okMsg);
      });
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast(okMsg || 'Copied to clipboard');
    } catch (e) {
      toast('Copy failed — please select and copy manually from the box.');
    }
    document.body.removeChild(ta);
  }

  var RichmanBackup = {
    buildPayload: function (includeLedgers) {
      var payload = {
        app: 'RichmanAccounts',
        schema: 3,
        createdAt: new Date().toISOString(),
        brandState: JSON.parse(localStorage.getItem('ra_state_v1') || '{}'),
        syncConfig: DB ? DB.getConfig() : JSON.parse(localStorage.getItem('ra_p2_sync_config') || '{}'),
        itrPrefs: JSON.parse(localStorage.getItem('ra_p3_itr_prefs') || '{}'),
        v2cPresets: JSON.parse(localStorage.getItem('ra_v2c_presets_v1') || '{}')
      };
      if (includeLedgers && DB) {
        payload.ledgers = {
          invoices: DB.getInvoices(),
          payments: DB.getPayments(),
          clients: DB.getClients(),
          expenses: DB.getExpenses()
        };
      }
      return payload;
    },

    exportKey: function (includeLedgers, targetTextareaId) {
      try {
        var payload = this.buildPayload(includeLedgers);
        var encoded = 'RA3:' + safeBtoa(JSON.stringify(payload));
        if (targetTextareaId) {
          var el = document.getElementById(targetTextareaId);
          if (el) el.value = encoded;
        }
        copyToClipboard(
          encoded,
          includeLedgers
            ? 'Full Snapshot Backup Key copied! Paste it into Notes or WhatsApp Saved Messages.'
            : 'Lite Settings Backup Key copied! Safe for APK rollback.'
        );
        return encoded;
      } catch (err) {
        toast('Backup failed: ' + err.message);
        return '';
      }
    },

    restoreFromInput: function (sourceTextareaId) {
      var el = document.getElementById(sourceTextareaId);
      var raw = el ? el.value.trim() : '';
      if (!raw) {
        toast('Paste a Backup Key (starts with RA3:) or JSON snapshot first.');
        return;
      }

      try {
        var jsonStr = raw.indexOf('RA3:') === 0 ? safeAtob(raw.slice(4)) : raw;
        var data = JSON.parse(jsonStr);
        if (!data || data.app !== 'RichmanAccounts') {
          throw new Error('Not a valid Richman Accounts backup key.');
        }

        if (data.brandState && Object.keys(data.brandState).length) {
          localStorage.setItem('ra_state_v1', JSON.stringify(data.brandState));
          if (typeof window.state === 'object' && window.state) {
            Object.assign(window.state, data.brandState);
          }
          if (typeof window.hydrateForm === 'function') window.hydrateForm();
        }

        if (data.syncConfig && DB) {
          DB.saveConfig(data.syncConfig);
        }

        if (data.itrPrefs) {
          localStorage.setItem('ra_p3_itr_prefs', JSON.stringify(data.itrPrefs));
        }
        if (data.v2cPresets && Object.keys(data.v2cPresets).length) {
          localStorage.setItem('ra_v2c_presets_v1', JSON.stringify(data.v2cPresets));
          if (window.RichmanV161 && typeof window.RichmanV161.refreshAllPresetsUI === 'function') window.RichmanV161.refreshAllPresetsUI();
        }

        if (data.ledgers && DB) {
          if (Array.isArray(data.ledgers.invoices)) DB.setInvoices(data.ledgers.invoices);
          if (Array.isArray(data.ledgers.payments)) DB.setPayments(data.ledgers.payments);
          if (Array.isArray(data.ledgers.clients)) DB.setClients(data.ledgers.clients);
          if (Array.isArray(data.ledgers.expenses)) DB.setExpenses(data.ledgers.expenses);
        }

        if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') {
          window.RichmanITR.refresh();
        }
        toast('Backup restored successfully!');
      } catch (err) {
        toast('Restore failed: ' + err.message);
      }
    },

    pushSettingsToSheet: async function () {
      if (!DB || !DB.getConfig().scriptUrl) {
        toast('Connect your Google Apps Script URL first.');
        return;
      }
      try {
        var brandState = localStorage.getItem('ra_state_v1') || '{}';
        var itrPrefs = localStorage.getItem('ra_p3_itr_prefs') || '{}';
        var v2cPresets = localStorage.getItem('ra_v2c_presets_v1') || '{}';
        await DB.postToScript({
          action: 'saveSettings',
          settings: {
            brandStateJson: brandState,
            itrPrefsJson: itrPrefs,
            v2cPresetsJson: v2cPresets
          }
        });
        toast('Brand headers, ACH & stamp settings backed up to Google Sheet!');
      } catch (err) {
        toast('Sheet settings backup failed: ' + err.message);
      }
    },

    pullSettingsFromSheet: async function () {
      if (!DB || !DB.getConfig().scriptUrl) {
        toast('Connect your Google Apps Script URL first.');
        return;
      }
      try {
        var res = await DB.postToScript({ action: 'syncAll' });
        var settings = res && res.data && res.data.settings ? res.data.settings : {};
        var restored = false;
        if (settings.brandStateJson) {
          var parsed = JSON.parse(settings.brandStateJson);
          localStorage.setItem('ra_state_v1', JSON.stringify(parsed));
          if (typeof window.state === 'object' && window.state) Object.assign(window.state, parsed);
          if (typeof window.hydrateForm === 'function') window.hydrateForm();
          restored = true;
        }
        if (settings.itrPrefsJson) {
          localStorage.setItem('ra_p3_itr_prefs', settings.itrPrefsJson);
          restored = true;
        }
        if (settings.v2cPresetsJson) {
          localStorage.setItem('ra_v2c_presets_v1', settings.v2cPresetsJson);
          if (window.RichmanV161 && typeof window.RichmanV161.refreshAllPresetsUI === 'function') window.RichmanV161.refreshAllPresetsUI();
          restored = true;
        }
        if (window.RichmanITR && typeof window.RichmanITR.refresh === 'function') {
          window.RichmanITR.refresh();
        }
        toast(restored ? 'Brand settings restored from Google Sheet!' : 'No saved brand settings found in Sheet yet.');
      } catch (err) {
        toast('Restore from Sheet failed: ' + err.message);
      }
    },

    buildCardHtml: function (idPrefix) {
      var taId = idPrefix + '_bk_input';
      return (
        '<div class="card p3-backup-box">' +
        '  <div class="card-title"><span>1-Tap Rollback &amp; Phone Switch Backup</span></div>' +
        '  <p style="font-size:12px;color:#52525b;margin:0 0 8px;line-height:1.5;">' +
        '    Before uninstalling to roll back to an older APK (or switching phones), tap <strong>Copy Lite Key</strong> to back up your brand header, ACH details, vector stamp, and Google Sheet link.' +
        '  </p>' +
        '  <div class="p3-btn-grid">' +
        '    <button class="p2-btn-sm p2-btn-dark" style="padding:10px;" onclick="RichmanBackup.exportKey(false, \'' + taId + '\')">Copy Lite Key</button>' +
        '    <button class="p2-btn-sm p2-btn-light" style="padding:10px;" onclick="RichmanBackup.exportKey(true, \'' + taId + '\')">Copy Full Snapshot</button>' +
        '  </div>' +
        '  <div class="p3-btn-grid">' +
        '    <button class="p2-btn-sm p2-btn-light" style="padding:9px;" onclick="RichmanBackup.pushSettingsToSheet()">Save Setup to Sheet</button>' +
        '    <button class="p2-btn-sm p2-btn-light" style="padding:9px;" onclick="RichmanBackup.pullSettingsFromSheet()">Restore Setup from Sheet</button>' +
        '  </div>' +
        '  <textarea id="' + taId + '" placeholder="Paste Backup Key (RA3:...) here to restore..."></textarea>' +
        '  <button class="btn-outline" onclick="RichmanBackup.restoreFromInput(\'' + taId + '\')">Restore Backup Key</button>' +
        '</div>'
      );
    },

    mountCards: function () {
      var updatesScreen = document.getElementById('screen-updates');
      if (updatesScreen && !document.getElementById('p3-updates-backup')) {
        var wrap1 = document.createElement('div');
        wrap1.id = 'p3-updates-backup';
        wrap1.innerHTML = this.buildCardHtml('upd');
        var listEl = document.getElementById('releases-list');
        if (listEl) updatesScreen.insertBefore(wrap1, listEl);
        else updatesScreen.appendChild(wrap1);
      }

      var cloudScreen = document.getElementById('screen-cloud');
      if (cloudScreen && !document.getElementById('p3-cloud-backup')) {
        var wrap2 = document.createElement('div');
        wrap2.id = 'p3-cloud-backup';
        wrap2.innerHTML = this.buildCardHtml('cld');
        cloudScreen.appendChild(wrap2);
      }
    }
  };

  window.RichmanBackup = RichmanBackup;
  RichmanBackup.mountCards();
})();
