# Richman Accounts — v1.7.0 (Phase 1 of 3: Real-Repo Backend, Sync & Unified ITR Alignment)

## Step 1 — Clean Up Stray Folder & Extract Phase 1 ZIP
1. Delete the duplicate `google-apps-script/` folder from your repo root (keep your original `google-script/` folder).
2. Extract this ZIP into your `richman-accounts` repo root and **overwrite** existing files:
   - `google-script/Code.gs` *(your original 566-line v2.1.0 script surgically upgraded to v2.2.0)*
   - `app/src/main/assets/js/patch-guide-team.js` *(embedded Code.gs updated + presets team sync)*
   - `app/src/main/assets/js/phase2-sync.js` *(IST FY math, domestic INR N/A, settings pull)*
   - `app/src/main/assets/js/phase2-ledgers.js` *(Bank UTR & RBI Purpose Code in Payment modal + N/A Domestic badges)*
   - `app/src/main/assets/js/phase3-itr.js` *(single unified ITR dashboard: Gross/Fees/Net, Cross-FY, PAN Meter, 21-Col CSV, Playbook)*
   - `app/src/main/assets/js/v2-phaseB-ui.js` *(domestic INR excluded from bottom nav badge + footer toggle locked)*
   - `app/src/main/assets/js/v2-phaseE-itr.js` *(duplicate ITR card removed; clean `#f_paid` safety lock)*

## Step 2 — Update Your Existing Google Apps Script Deployment
1. Open your Richman Accounts Google Sheet → **Extensions → Apps Script**.
2. Replace `Code.gs` with `google-script/Code.gs` from this ZIP and click **Save**.
3. Click **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy** *(keeps your exact Web App URL unchanged)*.

## Step 3 — Next Phases
You can either test Phase 1 now or wait until Phase 2 (`v1.7.1` — Guardrails + Real DOM Bilingual Items/Terms/Profiles) and Phase 3 (`v1.7.2` — 2-Page Split PDF & `v2-phaseA-hotfix.js`) are packed so you run one final APK build.
