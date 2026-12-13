# Richman Accounts — V2 Phase B Drop-In Setup (Release v1.2.0)

Drop the `app/` folder from this ZIP straight into your `richman-accounts` repository root. Zero edits needed to `MainActivity.kt`, Gradle, `Code.gs`, Phase 2, Phase 3, or Phase A files.

## 1. Hook Phase B into `app/src/main/assets/index.html` (1 line)
At the very bottom right before `</body>`, add `v2-phaseB-ui.js` after `v2-phaseA-hotfix.js`:
```html
<script src="js/phase2-loader.js"></script>
<script src="js/phase3-loader.js"></script>
<script src="js/patch-guide-team.js"></script>
<script src="js/v2-phaseA-hotfix.js"></script>
<script src="js/v2-phaseB-ui.js"></script>
```

## 2. What Changes in v1.2.0
- **Clean 4-Tab Home Navigation:** Launches directly onto **Invoices** (with a prominent **+ New Invoice** button), plus **Clients**, **Money**, and **ITR** (with live pending e-FIRA badge).
- **Minimal Topbar:** Removes scattered top-bar pills and replaces them with a single compact **Sync Status** chip and **`⚙ Setup`** button.
- **Dedicated `⚙ Setup Hub`:** Moves all one-time configuration into 6 clean sub-screens:
  1. **Business Profile & Tax IDs** (adds optional **GSTIN** & **PAN** fields + SAC code)
  2. **Payment Methods** (Infinity ACH + Wise fallback)
  3. **Vector Stamp & Signature** (with live mini preview)
  4. **Invoice Visibility & Defaults** (includes new GSTIN & PAN show/hide toggles)
  5. **Cloud Sync, Team Access & Backup**
  6. **App Updates & Version Rollback**
- **Focused 4-Card Daily Composer:** Only shows Voucher/Dates, Client, Line Items, and Terms/Notes, with a sticky **Save Invoice | Preview & Download** footer bar and inline EN/ES/Dual language switchers.

## 3. Release `v1.2.0` on GitHub Actions
Commit to `main`, open **Actions -> Build & Release Richman Accounts APK -> Run workflow**, type **`v1.2.0`**, and run.
