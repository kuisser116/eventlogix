/* =====================================================================
 * EventLogix — App Shell / Instalabilidad
 * Responsable: Integrante 1
 * ---------------------------------------------------------------------
 *  - Registro del Service Worker
 *  - beforeinstallprompt (botón de instalación propio en Android/Chrome)
 *  - Guía manual de instalación en iOS/Safari
 *  - Indicador de conectividad
 *  - Navegación entre vistas del shell
 * Cero async/await: todo con Promises.
 * ===================================================================== */

(function () {
  'use strict';

  /* ---------------------------------------------------------------- */
  /* Service Worker                                                    */
  /* ---------------------------------------------------------------- */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then(function (reg) {
        console.log('[PWA] SW registrado:', reg.scope);
      })
      .catch(function (err) {
        console.warn('[PWA] Fallo al registrar SW:', err);
      });
  }

  /* ---------------------------------------------------------------- */
  /* Instalación                                                       */
  /* ---------------------------------------------------------------- */
  var deferredPrompt = null;

  function setupInstall() {
    var btn = document.getElementById('install-btn');
    var hint = document.getElementById('ios-hint');

    // Android / Chrome / Edge
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      if (btn) btn.hidden = false;
    });

    if (btn) {
      btn.addEventListener('click', function () {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function (choice) {
          console.log('[PWA] Instalación:', choice.outcome);
          deferredPrompt = null;
          btn.hidden = true;
        });
      });
    }

    window.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      if (btn) btn.hidden = true;
    });

    // iOS / Safari: mostrar guía manual
    if (isIOS() && !isStandalone()) {
      if (hint) hint.hidden = false;
    }
  }

  function isIOS() {
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  }

  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
  }

  /* ---------------------------------------------------------------- */
  /* Conectividad                                                      */
  /* ---------------------------------------------------------------- */
  function setupNetworkBadge() {
    var badge = document.getElementById('net-badge');
    if (!badge) return;

    function render() {
      var online = navigator.onLine;
      badge.textContent = online ? 'En línea' : 'Sin red';
      badge.classList.toggle('badge-online', online);
      badge.classList.toggle('badge-offline', !online);
    }

    window.addEventListener('online', render);
    window.addEventListener('offline', render);
    render();
  }

  /* ---------------------------------------------------------------- */
  /* Navegación del App Shell                                          */
  /* ---------------------------------------------------------------- */
  function setupNav() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
    var views = Array.prototype.slice.call(document.querySelectorAll('.view'));

    function activate(target) {
      views.forEach(function (v) {
        v.hidden = v.getAttribute('data-view') !== target;
      });
      tabs.forEach(function (t) {
        t.classList.toggle('is-active', t.getAttribute('data-target') === target);
      });
    }

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        activate(tab.getAttribute('data-target'));
      });
    });
  }

  /* ---------------------------------------------------------------- */
  /* Arranque                                                          */
  /* ---------------------------------------------------------------- */
  function init() {
    registerServiceWorker();
    setupInstall();
    setupNetworkBadge();
    setupNav();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
