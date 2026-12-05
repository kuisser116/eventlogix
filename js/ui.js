/* =====================================================================
 * EventLogix — ui.js (helpers compartidos)
 * Responsable: Integrante 1 (sistema visual)
 * ---------------------------------------------------------------------
 * Utilidades neutrales de interfaz para que los módulos 2, 3 y 4
 * solo conecten su lógica. Sin frameworks y SIN async/await.
 * ===================================================================== */

(function () {
  'use strict';

  var UI = {};

  /* Abre una hoja/modal por id (atributo hidden) */
  UI.openSheet = function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.hidden = false;
    document.documentElement.style.overflow = 'hidden';
  };

  /* Cierra una hoja/modal por id */
  UI.closeSheet = function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.hidden = true;
    document.documentElement.style.overflow = '';
  };

  /* Muestra un aviso usando el toast del app shell.
   * opts = { actionText, onAction, duration } (duration 0 = no auto-ocultar)
   */
  UI.toast = function (message, opts) {
    opts = opts || {};
    var el = document.getElementById('toast');
    if (!el) return;

    var text = document.getElementById('toast-text');
    var action = document.getElementById('toast-action');

    if (text) text.textContent = message;

    if (action) {
      if (opts.actionText) {
        action.hidden = false;
        action.textContent = opts.actionText;
        action.onclick = function () {
          el.hidden = true;
          if (typeof opts.onAction === 'function') opts.onAction();
        };
      } else {
        action.hidden = true;
        action.onclick = null;
      }
    }

    el.hidden = false;
    if (el._uiTimer) clearTimeout(el._uiTimer);
    if (opts.duration !== 0) {
      el._uiTimer = setTimeout(function () { el.hidden = true; }, opts.duration || 3500);
    }
  };

  /* Cambia el estado visual de un chip (ok | warn | danger | info | sync) */
  UI.setChip = function (el, state, text) {
    if (!el) return;
    el.classList.remove('chip-ok', 'chip-warn', 'chip-danger', 'chip-info', 'chip-sync');
    if (state) el.classList.add('chip-' + state);
    if (typeof text === 'string') el.textContent = text;
  };

  /* Conecta un selector de estrellas. Llama onChange(valor) al elegir. */
  UI.rating = function (container, onChange) {
    if (!container) return;
    var buttons = Array.prototype.slice.call(container.querySelectorAll('button'));

    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var value = parseInt(btn.getAttribute('data-value'), 10) || 0;

        buttons.forEach(function (b) {
          var v = parseInt(b.getAttribute('data-value'), 10) || 0;
          b.classList.toggle('is-active', v <= value);
        });

        if (typeof onChange === 'function') onChange(value);
      });
    });
  };

  window.UI = UI;
})();
