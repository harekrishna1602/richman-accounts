/**
 * Richman Accounts — Phase 2 Modular Loader
 * Add ONE line before </body> in index.html:
 *   <script src="js/phase2-loader.js"></script>
 */
(function () {
  if (window.__RA_PHASE2_LOADED__) return;
  window.__RA_PHASE2_LOADED__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/phase2.css';
  document.head.appendChild(css);

  function loadScript(src, next) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = function () { if (next) next(); };
    s.onerror = function () { console.error('Failed to load module:', src); };
    document.body.appendChild(s);
  }

  loadScript('js/phase2-sync.js', function () {
    loadScript('js/phase2-ledgers.js');
  });
})();
