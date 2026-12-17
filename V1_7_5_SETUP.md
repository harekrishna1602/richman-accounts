# Richman Accounts — v1.7.5 (Spanish Footer & Clean 2-Page Banners)

Small incremental polish patch on top of `v1.7.4`. Extract directly into your `richman-accounts` repo root and **overwrite** the 2 JS files:
- `app/src/main/assets/js/v2-phaseD-patch.js` *(shows `Emitida vía Richman Accounts por Studio Mogli ↗` on Spanish invoices/proformas, `Emitido...` on Spanish receipts, and `Issued via Richman Accounts by Studio Mogli ↗` on English invoices & Page 2)*
- `app/src/main/assets/js/v2-phaseH-splitpdf.js` *(trims 2-Page PDF banners to clean `ESPAÑOL · PÁGINA 1 DE 2` and `ENGLISH REFERENCE COPY · PAGE 2 OF 2`)*

**No changes needed** to `index.html`, `MainActivity.kt`, CSS, or `google-script/Code.gs`. Commit to `main` and trigger **Actions -> Build & Release Richman Accounts APK** with **`v1.7.5`**.
