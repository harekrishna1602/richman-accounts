# Richman Accounts — v1.6.3 (Complete Cumulative Bug-Fix Release)

Includes all `v1.4.0`–`v1.6.2` features PLUS all 9 audit bug fixes (strict deterministic boot order `C -> D -> G -> H`, clean Page 2 ES/EN Wise note isolation, zero double-padding on 2-page PDFs, Register invoice-switch bilingual refresh, paid-invoice void protection, live Payment Profile type switcher, legacy input hiding, offscreen height clipping fix, and batched single-RPC `Code.gs` Settings upsert).

## Step 1 — Extract into Repo Root (Zero `index.html` Edits if on `v1.4.0+`)
Extract this ZIP into your `richman-accounts` repo root and **overwrite** existing files when prompted.

## Step 2 — Update Google Apps Script (`Code.gs`)
1. Open your Richman Accounts Google Sheet → **Extensions → Apps Script**.
2. Replace `Code.gs` with `google-apps-script/Code.gs` and click **Save**.
3. Click **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**.

## Step 3 — Build & Release `v1.6.3` APK
Commit to `main`, open **Actions → Build & Release Richman Accounts APK → Run workflow**, enter **`v1.6.3`**, and run.
