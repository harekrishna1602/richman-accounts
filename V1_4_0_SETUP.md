# Richman Accounts — v1.4.0 Patch Setup

1. Extract this ZIP into your `richman-accounts` repo root (overwrite `MainActivity.kt` when prompted).
2. Add ONE line at the very bottom of `app/src/main/assets/index.html` right before `</body>`:
```html
<script src="js/v2-phaseD-patch.js"></script>
```
3. Commit to `main`, open **Actions -> Build & Release Richman Accounts APK -> Run workflow**, enter **`v1.4.0`**, and run.
