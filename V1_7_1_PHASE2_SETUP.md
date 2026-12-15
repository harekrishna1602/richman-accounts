# Richman Accounts — v1.7.1 (Phase 2 of 3: Rewired Guardrails, Composer SAC & Unified Bilingual Master Fields)

Extract this ZIP into your `richman-accounts` repo root (on top of Phase 1 `v1.7.0`) and **overwrite** existing files:
- `app/src/main/assets/js/v2-phaseD-patch.js` *(real `.item-row` SAC, permanent clickable deep-blue Studio Mogli footer, Bank & Beneficiary addresses above `.inv-ach-warn`, legacy ACH form hidden, real cloud preset sync, offline PDF register save)*
- `app/src/main/assets/js/v2-phaseF-guardrails.js` *(real `#f_voucher`/`#f_date` chronological lock, mid-sequence delete block + Void recommendation + paid-invoice guard on `RichmanP2.deleteInvoiceConfirm` / `voidInvoiceConfirm`)*
- `app/src/main/assets/js/v2-phaseG-bilingual.js` *(real `.item-row` EN+ES panels, `#f_notes` & `RichmanV2C.applyTerms` EN/ES slots, `#c_pay_type`/`#c_pay_wise`/`#c_pay_custom` live bilingual payment profile notes, `Copy EN` / `Copy ES`, Register invoice-switch refresh)*
- `app/src/main/assets/css/v2-phaseD.css`, `v2-phaseF.css`, `v2-phaseG.css`

Next up: **Phase 3 (`v1.7.2`)** aligns `v2-phaseA-hotfix.js`, `v2-phaseH-splitpdf.js`, and `MainActivity.kt` for crisp 2-Page Split PDF export and Preview zoom, ready for your single final APK build.
