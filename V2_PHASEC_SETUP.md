# Richman Accounts — V2 Phase C Drop-In Setup (Release v1.3.0 — Final V2)

Drop the `app/` folder from this ZIP straight into your `richman-accounts` repository root. Zero edits needed to `MainActivity.kt`, Gradle, `Code.gs`, Phase 1–3, Phase A, or Phase B files.

## 1. Hook Phase C into `app/src/main/assets/index.html` (1 line)
At the very bottom right before `</body>`, add `v2-phaseC-presets.js` right after `v2-phaseB-ui.js`:
```html
<script src="js/phase2-loader.js"></script>
<script src="js/phase3-loader.js"></script>
<script src="js/patch-guide-team.js"></script>
<script src="js/v2-phaseA-hotfix.js"></script>
<script src="js/v2-phaseB-ui.js"></script>
<script src="js/v2-phaseC-presets.js"></script>
```

## 2. What Ships in v1.3.0
- **Saved Items Catalog:** Manage pre-filled services/rates in **Setup -> Saved Items Catalog**, and insert any item onto an invoice in 1 tap from the Composer's **Line Items** card.
- **Switchable Terms Templates:** Comes pre-loaded with **50% Advance / 50% Delivery**, **100% Upfront**, and **Pay on Completion (Net 7)** — add or edit unlimited custom presets in **Setup -> Terms & Advance Templates** and flip between them in 1 tap inside the Composer.
- **Multiple Payment Profiles:** Save and switch between **US ACH (Infinity/Wise)**, **Indian Bank / UPI (IFSC + UPI ID)**, and **Custom Payment Links** in **Setup -> Payment Methods** or right inside the Composer. The invoice PDF payment block adapts automatically to the selected profile type (hiding US ACH / Fedwire rows on Indian Bank or Custom invoices).
- **Cloud Sheet & Team Sync Included:** All Phase C presets automatically travel inside your Rollback Backup Key, Google Sheet Settings backup, and Team Share sync.

## 3. Release `v1.3.0` on GitHub Actions
Commit to `main`, open **Actions -> Build & Release Richman Accounts APK -> Run workflow**, enter **`v1.3.0`**, and run.
