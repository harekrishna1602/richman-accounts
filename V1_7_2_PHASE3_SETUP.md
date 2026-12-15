# Richman Accounts — v1.7.2 (Phase 3 of 3: Final 2-Page Split PDF & Preview Alignment)

Extract this ZIP into your `richman-accounts` repo root (on top of Phase 1 `v1.7.0` + Phase 2 `v1.7.1`) and **overwrite** existing files:
- `app/src/main/assets/js/v2-phaseA-hotfix.js` *(zero-double-padding `buildStandalonePdfHtml` for 2-Page split, local IST date on new invoices + `ra:invoice-loaded`, offline Register auto-save + chronological guard on Download Invoice, `RichmanV2A.refreshZoom()`, non-writable `@JavascriptInterface` safety)*
- `app/src/main/assets/js/v2-phaseH-splitpdf.js` & `css/v2-phaseH.css` *(real `state.voucher` ribbons, `#lang-dual` + `.v2b-lang-btn` labeled `2-Page`, Preview info pill mounted outside zoom sizer, auto zoom-sizer expansion for 2 pages)*
- `app/src/main/java/com/studiomogli/richmanaccounts/MainActivity.kt` *(exact per-page `.ra-pdf-page` A4 rendering with `overflow: visible` + independent per-page clickable `/Link` annotations)*

## Final Ship Checklist (All 3 Phases Complete)
1. Confirm the stray `google-apps-script/` folder is deleted (only `google-script/Code.gs` v2.2.0 remains).
2. Confirm `google-script/Code.gs` is deployed as a **New version** on your existing Apps Script Web App deployment.
3. Commit and push to `main`, open **Actions -> Build & Release Richman Accounts APK -> Run workflow**, enter **`v1.7.2`**, and run.
