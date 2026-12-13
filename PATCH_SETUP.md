# Richman Accounts — Patch: Built-In 60s Setup Guide + Unlimited Team Access

Drop the `app/` folder from this ZIP into your `richman-accounts` repo root. Zero changes needed to Phase 1 Kotlin/Gradle, Phase 2 `Code.gs`, or Phase 3 files.

## 1. Hook into `app/src/main/assets/index.html` (1 line)
Right after `<script src="js/phase3-loader.js"></script>` (before `</body>`), add:
```html
<script src="js/patch-guide-team.js"></script>
```

## 2. How Multi-User Team Sharing Works (Zero User Limit)
1. **You (Owner):** Set up your Google Sheet once in **Cloud Setup**, save your Studio Mogli brand header + ACH + stamp, then tap **Share My Account -> Copy 1-Line Team URL** (or **WhatsApp Invite**).
2. **Your Brother / Any Teammate:** Installs the APK, opens **Cloud Setup -> Join Team Account**, pastes that 1-line URL, and taps **Join Team & Pull All Data**.
   - Instantly pulls your brand header, ACH details, vector stamp, clients, invoices, payments, and Drive folder link.
   - All invoices & e-FIRAs they create save directly to **your** Google Sheet & Drive.
   - Smart Voucher Guard automatically picks the next free invoice number across all teammates and warns before duplicate collisions.
   - Auto-refreshes team data on launch + 1-tap **Refresh Team** button in Register.
3. **Revoking Access Later:** Archive or re-deploy the Web App in Google Apps Script — the old URL stops working immediately.
