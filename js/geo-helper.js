/* =====================================================================
 * EventLogix — geo-helper.js
 * Responsable: Integrante 3 — Diego Adir Mesino Escobar
 * ---------------------------------------------------------------------
 * Basado en el patrón modular de pwa-geo-modular:
 *  - traducirErrorGeolocalizacion(error) (códigos 1, 2, 3)
 *  - evaluarCalidadSenal(precisionMetros) (< 30 m alta, >= 30 m aprox.)
 *  - obtenerUbicacionActual(opciones) con reintento adaptativo
 *  - consultarEstadoPermisoGeo() protegido para Safari/iOS
 *  - Validación RN-04 (puerta/muelle de descarga):
 *      * Exterior: Haversine vs (latitudRef, longitudRef), > 100 m ->
 *        'fuera_zona_descarga'.
 *      * Interior (esInteriorSinGPS: true) o error/TIMEOUT GPS ->
 *        Plan B manual solicitando número de andén/puerta física.
 *  - 100% JS Vanilla, CERO async/await (solo Promises).
 * ===================================================================== */

(function (scope) {
  'use strict';

  var RADIO_TIERRA_METROS = 6371000;

  function obtenerConfigGeo() {
    var cfg = (scope.APP_CONFIG && scope.APP_CONFIG.geo) || {};
    return {
      maxDistanciaMetros: typeof cfg.maxDistanciaMetros === 'number' ? cfg.maxDistanciaMetros : 100,
      timeoutMs: typeof cfg.timeoutMs === 'number' ? cfg.timeoutMs : 8000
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

  /* ------------------------------------------------------------------ */
  /* Traducción de códigos numéricos nativos (1, 2, 3)                  */
  /* ------------------------------------------------------------------ */
  function traducirErrorGeolocalizacion(error) {
    if (!error || typeof error.code !== 'number') {
      return 'Ocurrió un error inesperado al consultar la ubicación.';
    }

    switch (error.code) {
      case 1: // error.PERMISSION_DENIED
        return 'Permiso de ubicación denegado. Puedes ingresar el andén manualmente.';
      case 2: // error.POSITION_UNAVAILABLE
        return 'No fue posible determinar tu ubicación (señal GPS o Wi-Fi no disponible).';
      case 3: // error.TIMEOUT
        return 'Se agotó el tiempo de espera intentando obtener las coordenadas.';
      default:
        return 'Ocurrió un error inesperado al consultar la ubicación.';
    }
  }

  /* ------------------------------------------------------------------ */
  /* Evaluación de calidad de señal según coords.accuracy               */
  /* ------------------------------------------------------------------ */
  function evaluarCalidadSenal(precisionMetros) {
    var esAlta = typeof precisionMetros === 'number' && precisionMetros < 30;
    return {
      etiqueta: esAlta ? 'Precisión GPS Alta' : 'Ubicación Aproximada (Wi-Fi / IP)',
      esAltaPrecision: esAlta
    };
  }

  /* ------------------------------------------------------------------ */
  /* Encapsulamiento promisificado de getCurrentPosition con respaldo   */
  /* ------------------------------------------------------------------ */
  function obtenerUbicacionActual(opcionesPersonalizadas) {
    var cfg = obtenerConfigGeo();
    var opciones = Object.assign(
      {
        enableHighAccuracy: true,
        timeout: cfg.timeoutMs,
        maximumAge: 30000
      },
      opcionesPersonalizadas
    );

    return new Promise(function (resolve, reject) {
      if (!('geolocation' in navigator)) {
        reject(new Error('Este navegador no soporta la API de Geolocalización.'));
        return;
      }

      function procesarExito(posicion) {
        var precisionRedondeada = Math.round(posicion.coords.accuracy);
        var calidad = evaluarCalidadSenal(precisionRedondeada);

        resolve({
          latitud: posicion.coords.latitude,
          longitud: posicion.coords.longitude,
          precisionMetros: precisionRedondeada,
          timestamp: posicion.timestamp,
          calidadSenal: calidad.etiqueta,
          esAltaPrecision: calidad.esAltaPrecision
        });
      }

      navigator.geolocation.getCurrentPosition(
        procesarExito,
        function (error) {
          // Si falla por TIMEOUT o POSITION_UNAVAILABLE con enableHighAccuracy: true
          // (común en laptops sin chip GPS o interiores), reintentamos en baja precisión.
          if (opciones.enableHighAccuracy && (error.code === 3 || error.code === 2)) {
            var opcionesRespaldo = {
              enableHighAccuracy: false,
              timeout: 6000,
              maximumAge: 60000
            };

            navigator.geolocation.getCurrentPosition(
              procesarExito,
              function (errorFinal) {
                var err = new Error(traducirErrorGeolocalizacion(errorFinal));
                err.code = errorFinal.code;
                reject(err);
              },
              opcionesRespaldo
            );
            return;
          }

          var err = new Error(traducirErrorGeolocalizacion(error));
          err.code = error.code;
          reject(err);
        },
        opciones
      );
    });
  }

  /* ------------------------------------------------------------------ */
  /* Inspección previa del permiso mediante Permissions API (safe iOS)  */
  /* ------------------------------------------------------------------ */
  function consultarEstadoPermisoGeo() {
    if (!('permissions' in navigator) || typeof navigator.permissions.query !== 'function') {
      return Promise.resolve('prompt');
    }

    return navigator.permissions.query({ name: 'geolocation' })
      .then(function (resultado) {
        if (resultado && resultado.state) {
          return resultado.state; // 'granted', 'denied' o 'prompt'
        }
        return 'prompt';
      })
      .catch(function () {
        return 'prompt';
      });
  }

  /* ------------------------------------------------------------------ */
  /* Cálculo de distancia en metros (Haversine)                         */
  /* ------------------------------------------------------------------ */
  function aRadianes(grados) {
    return (grados * Math.PI) / 180;
  }

  function calcularDistanciaMetros(lat1, lon1, lat2, lon2) {
    var dLat = aRadianes(lat2 - lat1);
    var dLon = aRadianes(lon2 - lon1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(aRadianes(lat1)) * Math.cos(aRadianes(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(RADIO_TIERRA_METROS * c);
  }

  /* ------------------------------------------------------------------ */
  /* Pre-Permiso ético UX                                               */
  /* ------------------------------------------------------------------ */
  function solicitarPrePermiso(puerta) {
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

      var nombrePuerta = (puerta && puerta.nombrePuerta) ? puerta.nombrePuerta : 'el muelle de descarga';
      if (titleEl) titleEl.textContent = 'Validar ubicación del muelle';
      if (descEl) {
        descEl.textContent = 'EventLogix consultará tu ubicación GPS una sola vez para confirmar que la recepción ocurre cerca de ' +
          nombrePuerta + ' (tolerancia de ' + obtenerConfigGeo().maxDistanciaMetros + ' m).';
      }
      if (notaEl) {
        notaEl.textContent = 'No rastreamos tu ubicación en segundo plano. Si no hay señal GPS podrás registrar el andén manualmente.';
      }
      btnAccept.textContent = 'Permitir GPS';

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

  /* ------------------------------------------------------------------ */
  /* Plan B manual (interior sin GPS o fallo/timeout de señal)          */
  /* ------------------------------------------------------------------ */
  function solicitarPlanBManual(motivo, puerta) {
    return new Promise(function (resolve, reject) {
      var sheet = document.getElementById('geo-planb-sheet');
      var reasonEl = document.getElementById('geo-planb-reason');
      var form = document.getElementById('geo-planb-form');
      var input = document.getElementById('geo-planb-input');
      var btnCancel = document.getElementById('geo-planb-cancel');

      if (!sheet || !form || !input || !btnCancel) {
        reject(new Error('Falta el modal de Plan B manual en el DOM.'));
        return;
      }

      if (reasonEl) {
        reasonEl.textContent = motivo || 'Sin señal GPS disponible. Ingresa el andén o puerta física de descarga.';
      }
      input.value = (puerta && puerta.nombrePuerta) ? puerta.nombrePuerta : '';

      function limpiar() {
        form.removeEventListener('submit', onSubmit);
        btnCancel.removeEventListener('click', onCancel);
        sheet.removeEventListener('click', onBackdrop);
        cerrarHoja('geo-planb-sheet');
      }

      function onSubmit(event) {
        event.preventDefault();
        var anden = input.value.trim();
        if (!anden) {
          input.focus();
          return;
        }
        limpiar();
        resolve({
          coordenadasPuerta: { lat: null, lng: null, precisionMetros: null },
          distanciaMetros: null,
          calidadSenal: 'Registro manual (Plan B)',
          esAltaPrecision: false,
          estatusZona: 'plan_b_manual',
          metodo: 'manual',
          andenManual: anden,
          puertaId: puerta ? puerta.idPuerta : null,
          motivoPlanB: motivo || 'interior_sin_gps'
        });
      }

      function onCancel() {
        limpiar();
        reject(new Error('Registro manual de andén cancelado.'));
      }

      function onBackdrop(e) {
        if (e.target === sheet) onCancel();
      }

      form.addEventListener('submit', onSubmit);
      btnCancel.addEventListener('click', onCancel);
      sheet.addEventListener('click', onBackdrop);
      abrirHoja('geo-planb-sheet');
      input.focus();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Validación completa de zona de descarga (RN-04)                    */
  /* ------------------------------------------------------------------ */
  function validarZonaDescarga(puerta) {
    var cfg = obtenerConfigGeo();

    // Si es muelle techado/subterráneo o sin coordenadas de referencia -> Plan B directo
    var sinReferencia = !puerta ||
      puerta.esInteriorSinGPS === true ||
      typeof puerta.latitudRef !== 'number' ||
      typeof puerta.longitudRef !== 'number';

    if (sinReferencia) {
      var nombre = (puerta && puerta.nombrePuerta) ? puerta.nombrePuerta : 'esta zona';
      return solicitarPlanBManual(
        'Muelle interior o sin cobertura GPS (' + nombre + '). Indica el número de andén o puerta física.',
        puerta
      );
    }

    return consultarEstadoPermisoGeo().then(function (estadoPermiso) {
      if (estadoPermiso === 'denied') {
        return solicitarPlanBManual(
          'Permiso de ubicación bloqueado en el navegador. Indica el andén físico manualmente.',
          puerta
        );
      }

      return solicitarPrePermiso(puerta).then(function (acepto) {
        if (!acepto) {
          return Promise.reject(new Error('Validación de ubicación cancelada por el usuario.'));
        }

        return obtenerUbicacionActual({ timeout: cfg.timeoutMs }).then(function (ubicacion) {
          var distancia = calcularDistanciaMetros(
            ubicacion.latitud,
            ubicacion.longitud,
            puerta.latitudRef,
            puerta.longitudRef
          );
          var fueraDeZona = distancia > cfg.maxDistanciaMetros;

          return {
            coordenadasPuerta: {
              lat: ubicacion.latitud,
              lng: ubicacion.longitud,
              precisionMetros: ubicacion.precisionMetros
            },
            distanciaMetros: distancia,
            calidadSenal: ubicacion.calidadSenal,
            esAltaPrecision: ubicacion.esAltaPrecision,
            estatusZona: fueraDeZona ? 'fuera_zona_descarga' : 'en_zona',
            metodo: 'gps',
            andenManual: null,
            puertaId: puerta.idPuerta || null,
            motivoPlanB: null
          };
        }).catch(function (gpsErr) {
          // TIMEOUT GPS o fallo de señal -> activar Plan B manual (RN-04)
          return solicitarPlanBManual(gpsErr.message, puerta);
        });
      });
    });
  }

  scope.EventLogixGeo = Object.freeze({
    traducirErrorGeolocalizacion: traducirErrorGeolocalizacion,
    evaluarCalidadSenal: evaluarCalidadSenal,
    obtenerUbicacionActual: obtenerUbicacionActual,
    consultarEstadoPermisoGeo: consultarEstadoPermisoGeo,
    calcularDistanciaMetros: calcularDistanciaMetros,
    solicitarPlanBManual: solicitarPlanBManual,
    validarZonaDescarga: validarZonaDescarga
  });
})(window);
