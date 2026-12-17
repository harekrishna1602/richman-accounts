# Richman Accounts — v1.7.4 (App-Wide FY Switcher, April-1 Auto-Rollover & Setup FY Override)

Extract this ZIP directly into your `richman-accounts` repo root (on top of `v1.7.3`) and **overwrite** the 5 JS/CSS files:
- `app/src/main/assets/js/phase2-sync.js` *(shared FY store: `getAvailableFYs`, `getWorkingFYOverride`, `setWorkingFYOverride`, `getSelectedViewFY`, `setSelectedViewFY`, `getDefaultDateForFY`)*
- `app/src/main/assets/js/phase2-ledgers.js` *(FY switcher dropdown on Documents and Money tabs filtering KPIs, documents, payments, and expenses)*
- `app/src/main/assets/js/phase3-itr.js` *(bi-directional FY sync with Documents/Money + dynamic Playbook FY title)*
- `app/src/main/assets/js/v2-phaseA-hotfix.js` *(automatic April-1 FY voucher rollover preserving custom studio prefix `SM/27-28/001`, auto-update when Issue Date crosses March 31 / April 1 on unsaved drafts, and Working FY override support)*
- `app/src/main/assets/js/v2-phaseB-ui.js` & `css/v2-phaseB.css` *(Financial Year & Rollover card in Setup -> Visibility & Defaults + compact FY switcher styling)*

**No changes needed** to `index.html`, `MainActivity.kt`, or `google-script/Code.gs`. Commit to `main` and run **Actions -> Build & Release Richman Accounts APK** with **`v1.7.4`**.
