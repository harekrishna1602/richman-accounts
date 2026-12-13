# Richman Accounts — V2 Phase A Drop-In Setup (Release v1.1.0)

Extract this ZIP straight into the root of your `richman-accounts` repository (overwrite `MainActivity.kt` and `google-script/Code.gs` when prompted — they are full drop-in upgrades).

## 1. Hook Phase A into `app/src/main/assets/index.html` (1 line)
At the very bottom right before `</body>`, add `v2-phaseA-hotfix.js` after your existing loaders:
```html
<script src="js/phase2-loader.js"></script>
<script src="js/phase3-loader.js"></script>
<script src="js/patch-guide-team.js"></script>
<script src="js/v2-phaseA-hotfix.js"></script>
```

## 2. Update Your Google Apps Script (`Code.gs` v2.1.0)
1. Open your Google Sheet -> **Extensions -> Apps Script**.
2. Replace the old script with the new `google-script/Code.gs` from this ZIP and hit **Save**.
3. Click **Deploy -> Manage deployments -> Edit (pencil icon) -> Version: New version -> Deploy**.
   *(Updating the existing deployment keeps your exact same Web App URL!)*
4. Trash the old empty duplicate `Richman Accounts` folders in Google Drive once — from now on `LockService` guarantees only ONE folder is ever created.

## 3. Release `v1.1.0` on GitHub Actions
Commit your files to `main`, open **Actions -> Build & Release Richman Accounts APK -> Run workflow**, enter **`v1.1.0`**, and run. Your existing `v1.0.0` app on your phone will pop up the update alert automatically!
