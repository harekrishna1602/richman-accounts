# Richman Accounts — Phase 2 Drop-In Setup

Drop the folders from this ZIP directly into the root of your `richman-accounts` GitHub repository. None of your Phase 1 files are replaced—just add the two tiny hooks below.

## 1. Hook Phase 2 into `app/src/main/assets/index.html` (1 line)
Right before the closing `</body>` tag in `index.html`, add:
```html
<script src="js/phase2-loader.js"></script>
```

## 2. Enable Android File Picker for e-FIRA & Receipt Uploads (2 lines)
In `app/src/main/java/com/studiomogli/richmanaccounts/MainActivity.kt`:
- Add this property next to `private lateinit var webView: WebView`:
  ```kotlin
  private lateinit var filePicker: RichmanFilePicker
  ```
- Inside `onCreate()`, replace `webView.webChromeClient = WebChromeClient()` with:
  ```kotlin
  filePicker = RichmanFilePicker(this)
  webView.webChromeClient = filePicker.createWebChromeClient()
  ```

## 3. Set Up Your Universal 1-Link Google Sheet (60 seconds)
1. Create a blank Google Sheet in your Google Drive.
2. Open **Extensions -> Apps Script**, delete the default code, and paste `google-script/Code.gs`.
3. Click **Deploy -> New deployment -> Web app** (*Execute as: Me*, *Who has access: Anyone*).
4. Copy the generated Web App URL.
5. Open **Richman Accounts -> tap the top-bar sync pill (Cloud Setup)**, paste the URL (and an optional Drive Folder link), and tap **Save & Test Sync**.
   - All 5 tabs (`Invoices`, `Payments_Received`, `Clients`, `Expenses`, `Settings`) and auto FY Drive folders (`FY 2026-27 / Invoices`, `e-FIRA`, `Expenses`) are created automatically.

## 4. Build & Release v1.1.0 on GitHub
Commit your changes and push tag `v1.1.0` (or run the workflow manually from GitHub Actions with `v1.1.0`). Existing phones on `v1.0.0` will automatically show the update alert.
