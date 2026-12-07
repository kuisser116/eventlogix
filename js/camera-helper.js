/* =====================================================================
 * EventLogix — camera-helper.js
 * Responsable: Integrante 3 — Diego Adir Mesino Escobar
 * ---------------------------------------------------------------------
 * Basado en el patrón modular de pwa-camara-instalable:
 *  - detenerCamaraActiva() con track.stop() antes de cada cambio o cierre
 *  - iniciarCamara(modo) con Promesas y diagnóstico NotAllowed/NotFound
 *  - Flujo de Consentimiento Previo (Pre-Permiso UX) sin permisos al inicio
 *  - Alternancia limpia frontal ('user', RN-03) / trasera ('environment', RN-05)
 *  - Compresión en <canvas> oculto (RN-06): 600 px retratos, 800 px logística,
 *    formato image/jpeg calidad 0.7
 *  - 100% JS Vanilla, CERO async/await (solo Promises).
 * ===================================================================== */

(function (scope) {
  'use strict';

  var streamActual = null;
  var modoCamaraActual = 'user'; // 'user' = frontal | 'environment' = trasera
  var generacionCamara = 0;

  function obtenerConfigCamara() {
    var cfg = (scope.APP_CONFIG && scope.APP_CONFIG.camera) || {};
    return {
      retratoMaxWidth: cfg.retratoMaxWidth || 600,
      logisticaMaxWidth: cfg.logisticaMaxWidth || 800,
      jpegQuality: typeof cfg.jpegQuality === 'number' ? cfg.jpegQuality : 0.7
    };
  }

  function abrirHoja(id) {
    if (scope.UI && typeof scope.UI.openSheet === 'function') {
      scope.UI.openSheet(id);
      return;
    }
    var el = document.getElementById(id);
    if (el) el.hidden = false;
  }

  function cerrarHoja(id) {
    if (scope.UI && typeof scope.UI.closeSheet === 'function') {
      scope.UI.closeSheet(id);
      return;
    }
    var el = document.getElementById(id);
    if (el) el.hidden = true;
  }

  // Liberación de hardware entre cambios de cámara o al cerrar
  function detenerCamaraActiva(visorVideo) {
    generacionCamara += 1;
    if (streamActual) {
      streamActual.getTracks().forEach(function (track) {
        track.stop();
      });
      streamActual = null;
    }

    var visor = visorVideo || document.getElementById('camera-preview');
    if (visor) {
      try {
        visor.pause();
      } catch (e) {
        /* ignorar */
      }
      visor.srcObject = null;
      visor.hidden = true;
      visor.setAttribute('aria-hidden', 'true');
    }
  }

  // Flujo de Consentimiento Previo (Pre-Permiso UX)
  function solicitarPrePermiso(opciones) {
    opciones = opciones || {};
    return new Promise(function (resolve) {
      var sheet = document.getElementById('permiso-sheet');
      var titleEl = document.getElementById('permiso-title');
      var descEl = document.getElementById('permiso-desc');
      var notaEl = document.getElementById('permiso-nota');
      var btnAccept = document.getElementById('permiso-accept');
      var btnCancel = document.getElementById('permiso-cancel');

      if (!sheet || !btnAccept || !btnCancel) {
        resolve(true);
        return;
      }

      var lenteTexto = opciones.facingMode === 'environment'
        ? 'Cámara Trasera (environment)'
        : 'Cámara Frontal (user)';

      if (titleEl) titleEl.textContent = opciones.titulo || 'Permiso de cámara';
      if (descEl) {
        descEl.textContent = opciones.descripcion ||
          'EventLogix solicita acceso a ' + lenteTexto + ' para capturar la fotografía requerida.';
      }
      if (notaEl) {
        notaEl.textContent = opciones.nota ||
          'Lente solicitado: ' + lenteTexto + '. El sensor se apaga automáticamente al terminar (track.stop).';
      }
      btnAccept.textContent = opciones.textoAceptar || 'Aceptar y encender cámara';

      function limpiar() {
        btnAccept.removeEventListener('click', onAccept);
        btnCancel.removeEventListener('click', onCancel);
        sheet.removeEventListener('click', onBackdrop);
        cerrarHoja('permiso-sheet');
      }

      function onAccept() {
        limpiar();
        resolve(true);
      }

      function onCancel() {
        limpiar();
        resolve(false);
      }

      function onBackdrop(e) {
        if (e.target === sheet) onCancel();
      }

      btnAccept.addEventListener('click', onAccept);
      btnCancel.addEventListener('click', onCancel);
      sheet.addEventListener('click', onBackdrop);
      abrirHoja('permiso-sheet');
    });
  }

  // Encendido de cámara con Promesas y diagnóstico de errores
  function iniciarCamara(modo, visorVideo) {
    var modoSolicitado = modo === 'environment' ? 'environment' : 'user';
    var visor = visorVideo || document.getElementById('camera-preview');

    detenerCamaraActiva(visor);
    var generacion = generacionCamara;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(
        new Error('API getUserMedia no disponible. Asegúrate de abrir la app bajo HTTPS.')
      );
    }

    var restricciones = {
      video: { facingMode: { ideal: modoSolicitado } },
      audio: false
    };

    return navigator.mediaDevices.getUserMedia(restricciones)
      .catch(function (error) {
        // Fallback si el equipo solo tiene una cámara (ej. laptop)
        if (error && (error.name === 'OverconstrainedError' || error.name === 'NotFoundError')) {
          return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        return Promise.reject(error);
      })
      .then(function (stream) {
        if (generacion !== generacionCamara) {
          stream.getTracks().forEach(function (track) { track.stop(); });
          return new Promise(function () {});
        }
        streamActual = stream;
        modoCamaraActual = modoSolicitado;

        if (!visor) return stream;

        // Atributos requeridos por iOS/WebKit para evitar pantalla completa automática
        visor.setAttribute('autoplay', '');
        visor.setAttribute('playsinline', '');
        visor.setAttribute('muted', '');
        visor.muted = true;
        visor.srcObject = stream;
        visor.hidden = false;
        visor.removeAttribute('aria-hidden');

        return new Promise(function (resolve, reject) {
          var resuelto = false;
          function listo() {
            if (resuelto) return;
            resuelto = true;
            var p = visor.play();
            if (p && typeof p.then === 'function') {
              p.then(function () { resolve(stream); })
                .catch(function () { resolve(stream); });
            } else {
              resolve(stream);
            }
          }

          if (visor.readyState >= 2) {
            listo();
            return;
          }

          visor.onloadedmetadata = listo;
          visor.onerror = function () {
            if (resuelto) return;
            resuelto = true;
            detenerCamaraActiva(visor);
            reject(new Error('No se pudo inicializar el flujo de video de la cámara.'));
          };
        });
      })
      .catch(function (error) {
        if (error && error.name === 'NotAllowedError') {
          return Promise.reject(
            new Error('Permiso denegado. Habilita el acceso a la cámara en los ajustes de tu navegador.')
          );
        }
        if (error && error.name === 'NotFoundError') {
          return Promise.reject(
            new Error('No se detectó el sensor de cámara solicitado en este dispositivo.')
          );
        }
        return Promise.reject(
          new Error('Error al acceder al hardware: ' + (error && error.message ? error.message : error))
        );
      })
      .finally(function () {
        console.log('[Cámara] Negociación de hardware finalizada (modo: ' + modoSolicitado + ').');
      });
  }

  function alternarCamara(visorVideo) {
    var nuevoModo = modoCamaraActual === 'environment' ? 'user' : 'environment';
    return iniciarCamara(nuevoModo, visorVideo).then(function () {
      return modoCamaraActual;
    });
  }

  // Compresión en <canvas> oculto (RN-06): 600 px retratos, 800 px logística, JPEG 0.7
  function comprimirDesdeVideo(visorVideo, maxWidth, quality) {
    var visor = visorVideo || document.getElementById('camera-preview');
    var canvas = document.getElementById('camera-canvas') || document.createElement('canvas');

    if (!visor || !visor.videoWidth || !visor.videoHeight) {
      throw new Error('La cámara aún no tiene un fotograma listo para capturar.');
    }

    var limite = maxWidth || 600;
    var calidad = typeof quality === 'number' ? quality : 0.7;
    var anchoOrigen = visor.videoWidth;
    var altoOrigen = visor.videoHeight;
    var escala = anchoOrigen > limite ? (limite / anchoOrigen) : 1;
    var anchoFinal = Math.max(1, Math.round(anchoOrigen * escala));
    var altoFinal = Math.max(1, Math.round(altoOrigen * escala));

    canvas.width = anchoFinal;
    canvas.height = altoFinal;

    var ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo obtener el contexto 2D del canvas.');

    ctx.drawImage(visor, 0, 0, anchoFinal, altoFinal);
    var base64 = canvas.toDataURL('image/jpeg', calidad);
    var bytesApprox = Math.round((base64.length * 3) / 4);

    return {
      base64: base64,
      width: anchoFinal,
      height: altoFinal,
      bytesApprox: bytesApprox
    };
  }

  // Flujo completo: Pre-Permiso -> iniciarCamara -> alternar/capturar -> detenerCamaraActiva
  function solicitarFoto(opciones) {
    opciones = opciones || {};
    var cfg = obtenerConfigCamara();
    var esLogistica = opciones.modo === 'logistica' || opciones.modo === 'evidencia';
    var modo = esLogistica ? 'logistica' : 'retrato';
    var facingInicial = opciones.facingMode || (esLogistica ? 'environment' : 'user');
    var maxWidth = opciones.maxWidth || (esLogistica ? cfg.logisticaMaxWidth : cfg.retratoMaxWidth);
    var quality = typeof opciones.quality === 'number' ? opciones.quality : cfg.jpegQuality;

    return solicitarPrePermiso({
      facingMode: facingInicial,
      titulo: opciones.tituloPermiso || (esLogistica
        ? 'Evidencia fotográfica de logística'
        : 'Fotografía para credencial digital'),
      descripcion: opciones.descripcionPermiso || (esLogistica
        ? 'Activaremos la cámara trasera para documentar el estado de la entrega del proveedor (máx. 800 px JPEG).'
        : 'Activaremos la cámara frontal para emitir el gafete digital verificable en sitio (máx. 600 px JPEG).'),
      textoAceptar: 'Aceptar y encender cámara'
    }).then(function (acepto) {
      if (!acepto) {
        return Promise.reject(new Error('Permiso de cámara cancelado por el usuario.'));
      }

      return new Promise(function (resolve, reject) {
        var sheet = document.getElementById('camera-sheet');
        var frame = document.getElementById('camera-frame');
        var visor = document.getElementById('camera-preview');
        var titleEl = document.getElementById('camera-sheet-title');
        var chipEl = document.getElementById('camera-mode-chip');
        var hintEl = document.getElementById('camera-sheet-hint');
        var btnCapture = document.getElementById('camera-capture');
        var btnSwitch = document.getElementById('camera-switch');
        var btnCancel = document.getElementById('camera-cancel');

        if (!sheet || !frame || !visor || !btnCapture || !btnCancel) {
          reject(new Error('Faltan elementos del modal de cámara en el DOM.'));
          return;
        }

        if (visor.parentNode !== frame) {
          frame.insertBefore(visor, frame.firstChild);
        }

        if (titleEl) {
          titleEl.textContent = opciones.titulo || (esLogistica
            ? 'Evidencia de proveedor'
            : 'Retrato de credencial');
        }
        if (hintEl) {
          hintEl.textContent = 'Compresión automática: máx. ' + maxWidth + ' px · JPEG ' + Math.round(quality * 100) + '%';
        }

        function actualizarChip(lente) {
          if (!chipEl) return;
          var texto = lente === 'environment' ? 'Trasera' : 'Frontal';
          if (scope.UI && typeof scope.UI.setChip === 'function') {
            scope.UI.setChip(chipEl, lente === 'environment' ? 'warn' : 'info', texto);
          } else {
            chipEl.textContent = texto;
          }
        }

        function cerrarTodo() {
          btnCapture.removeEventListener('click', onCapture);
          btnCancel.removeEventListener('click', onCancel);
          if (btnSwitch) btnSwitch.removeEventListener('click', onSwitch);
          detenerCamaraActiva(visor);
          cerrarHoja('camera-sheet');
        }

        function onCancel() {
          cerrarTodo();
          reject(new Error('Captura fotográfica cancelada.'));
        }

        function onSwitch() {
          if (!btnSwitch) return;
          btnSwitch.disabled = true;
          btnCapture.disabled = true;
          alternarCamara(visor).then(function (lente) {
            actualizarChip(lente);
          }).catch(function (err) {
            if (scope.UI && typeof scope.UI.toast === 'function') {
              scope.UI.toast(err.message || 'No se pudo alternar cámara.');
            }
          }).finally(function () {
            btnSwitch.disabled = false;
            btnCapture.disabled = false;
          });
        }

        function onCapture() {
          try {
            var foto = comprimirDesdeVideo(visor, maxWidth, quality);
            var resultado = {
              base64: foto.base64,
              width: foto.width,
              height: foto.height,
              bytesApprox: foto.bytesApprox,
              facingMode: modoCamaraActual,
              modo: modo
            };
            cerrarTodo();
            resolve(resultado);
          } catch (err) {
            if (scope.UI && typeof scope.UI.toast === 'function') {
              scope.UI.toast(err.message || 'No se pudo capturar la imagen.');
            }
          }
        }

        btnCapture.disabled = true;
        if (btnSwitch) btnSwitch.disabled = true;
        btnCapture.addEventListener('click', onCapture);
        btnCancel.addEventListener('click', onCancel);
        if (btnSwitch) btnSwitch.addEventListener('click', onSwitch);

        abrirHoja('camera-sheet');
        actualizarChip(facingInicial);

        iniciarCamara(facingInicial, visor).then(function () {
          actualizarChip(modoCamaraActual);
          btnCapture.disabled = false;
          if (btnSwitch) btnSwitch.disabled = false;
        }).catch(function (err) {
          cerrarTodo();
          reject(err);
        });
      });
    });
  }

  function capturarRetrato(opciones) {
    return solicitarFoto(Object.assign({}, opciones, {
      modo: 'retrato',
      facingMode: 'user'
    }));
  }

  function capturarEvidenciaLogistica(opciones) {
    return solicitarFoto(Object.assign({}, opciones, {
      modo: 'logistica',
      facingMode: 'environment'
    }));
  }

  scope.EventLogixCamera = Object.freeze({
    solicitarPrePermiso: solicitarPrePermiso,
    iniciarCamara: iniciarCamara,
    alternarCamara: alternarCamara,
    detenerCamaraActiva: detenerCamaraActiva,
    comprimirDesdeVideo: comprimirDesdeVideo,
    solicitarFoto: solicitarFoto,
    capturarRetrato: capturarRetrato,
    capturarEvidenciaLogistica: capturarEvidenciaLogistica
  });
})(window);
