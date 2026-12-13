# Richman Accounts — Phase 3 Drop-In Setup (Final V1)

Drop the `app/` folder from this ZIP straight into your `richman-accounts` GitHub repo root. None of your Phase 1, Phase 2, Kotlin, Gradle, or `Code.gs` files need rewriting.

## 1. Hook Phase 3 into `app/src/main/assets/index.html` (1 line)
Right after `<script src="js/phase2-loader.js"></script>` (before `</body>`), add:
```html
<script src="js/phase3-loader.js"></script>
```

## 2. What Gets Added Automatically
- **Top-Bar `ITR` Button** (with live pending e-FIRA counter badge) opening the **DIY Indian ITR Dashboard**:
  - Indian Financial Year selector (`Apr 1 – Mar 31`)
  - Actual bank-credited INR turnover, net cash surplus, and 12-month receipt chart
  - **GST Threshold & LUT Progress Meter** (₹20L standard / ₹10L special-category states toggle)
  - **e-FIRA Pending Alerts** with 1-tap `Upload e-FIRA` modal jump
  - Effective FX rate breakdown by currency & illustrative Sec 44ADA / 44AD estimator
  - 1-tap **Export ITR PDF** (native vector A4 summary dossier), **Copy CSV Ledger**, and interactive FY filing checklist
- **1-Tap Rollback & Phone-Switch Backup** (auto-mounted inside both **Cloud Sync** and **Updates & Rollback**):
  - Copy Lite Settings Key (`RA3:...`) or Full Snapshot before rolling back to an older APK
  - Push/restore your brand header, ACH details, and vector stamp directly to/from your Google Sheet `Settings` tab

## 3. Build & Release Final V1 (`v1.2.0` or `v1.0.0`)
If you haven't uploaded Phase 1 yet, drop Phase 1 + Phase 2 + Phase 3 together, apply the hooks, commit to `main`, and push tag `v1.0.0` (or `v1.2.0` if you already released earlier tags). GitHub Actions will build, sign, and publish your final APK to **Releases**.
