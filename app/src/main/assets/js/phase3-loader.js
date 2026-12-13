/**
 * Richman Accounts — Phase 3 Modular Loader
 * Add ONE line right after phase2-loader.js (before </body>) in index.html:
 *   <script src="js/phase3-loader.js"></script>
 */
(function () {
  if (window.__RA_PHASE3_LOADED__) return;
  window.__RA_PHASE3_LOADED__ = true;

  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/phase3.css';
  document.head.appendChild(css);

  function loadScript(src, next) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = function () { if (next) next(); };
    s.onerror = function () { console.error('Failed to load Phase 3 module:', src); };
    document.body.appendChild(s);
  }

  function bootWhenReady(attempts) {
    if (window.RichmanDB && window.RichmanP2) {
      loadScript('js/phase3-backup.js', function () {
        loadScript('js/phase3-itr.js');
      });
    } else if (attempts < 40) {
      setTimeout(function () { bootWhenReady(attempts + 1); }, 100);
    } else {
      console.warn('Phase 3 waited for Phase 2 modules but could not detect them.');
      loadScript('js/phase3-backup.js', function () {
        loadScript('js/phase3-itr.js');
      });
    }
  }

  bootWhenReady(0);
})();
