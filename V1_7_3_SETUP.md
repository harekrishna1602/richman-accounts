# Richman Accounts — v1.7.3 (UI Overflow Fix, Zero Startup Flash, Proforma/Receipt Quick Actions, 2-Page Bottom Spacing & All 8 Audit Fixes)

Extract this ZIP directly into your `richman-accounts` repo root (on top of `v1.7.2`) and **overwrite** existing files:
- `app/src/main/assets/index.html` *(instant `#ra-boot-splash` launch curtain, `minmax(0,1fr)` mobile grid overflow fix, clean 2-col Dates + full-width Currency, IST-safe `todayStr()`, profile-aware WhatsApp share)*
- `app/src/main/assets/css/phase2.css` & `css/v2-phaseB.css` *(fixes `#p2-editor-bar` horizontal overflow, hides duplicate Save button, adds `+ New Proforma` & `+ New Receipt` strip styling)*
- `app/src/main/assets/js/v2-phaseB-ui.js` *(dismisses launch splash cleanly, adds `+ New Proforma` & `+ New Receipt` buttons on Home)*
- `app/src/main/assets/js/phase2-ledgers.js` *(Proforma/Receipt filter pills & badges, excludes Proformas from Open Invoices due count, 1-tap `Convert -> Invoice`, Edit Payment modal + live FX rate check, IST-safe `todayIso()`)*
- `app/src/main/assets/js/phase3-itr.js` & `js/phase3-backup.js` *(clean ITR PDF prep without double dialog, Lite & Cloud backup now includes `ra_v2c_presets_v1`)*
- `app/src/main/assets/js/v2-phaseA-hotfix.js` *(separate `SM/` · `PF/` · `RCP/` voucher series, auto-prefix switch on Document Type change, 2-Page flex bottom-anchoring, clean ITR PDF download)*
- `app/src/main/assets/js/v2-phaseD-patch.js`, `v2-phaseF-guardrails.js`, `v2-phaseG-bilingual.js` *(removed double offline save, full-width Date Guard banner, `syncState()` EN/ES notes protection)*
- `app/src/main/assets/css/v2-phaseH.css`, `js/v2-phaseH-splitpdf.js`, `MainActivity.kt` *(2-Page flex bottom-anchoring matching single-page spacing + unique per-page SVG stamp IDs)*

**No Google Apps Script (`Code.gs`) update needed** if already on `v2.2.0` from `v1.7.0`. Commit to `main` and trigger **Actions -> Build & Release Richman Accounts APK** with **`v1.7.3`**.
