/* =====================================================================
 * EventLogix — App Shell / Instalabilidad / Caché
 * Responsable: Integrante 1
 * ---------------------------------------------------------------------
 *  - Registro y actualización del Service Worker
 *  - beforeinstallprompt (botón propio) + guía manual en iOS
 *  - Indicador de red
 *  - Estado de caché y almacenamiento (cuotas)
 *  - Pre-carga del padrón y datos base para operar offline
 *  - Navegación del App Shell
 * Cero async/await: todo con Promises.
 * ===================================================================== */

(function () {
  'use strict';

  var deferredPrompt = null;
  var refreshing = false;

  /* ================================================================ */
  /* Utilidades                                                        */
  /* ================================================================ */
  function $(sel) { return document.querySelector(sel); }

  function formatBytes(bytes) {
    if (!bytes || bytes < 0) return '—';
    var units = ['B', 'KB', 'MB', 'GB'];
    var i = 0;
    var n = bytes;
    while (n >= 1024 && i < units.length - 1) { n = n / 1024; i++; }
    return (n >= 10 ? Math.round(n) : n.toFixed(1)) + ' ' + units[i];
  }

  /* ================================================================ */
  /* Service Worker                                                    */
  /* ================================================================ */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;

    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then(function (reg) {
        // ¿Ya hay una versión esperando?
        if (reg.waiting) showUpdateToast(reg);

        reg.addEventListener('updatefound', function () {
          var nuevo = reg.installing;
          if (!nuevo) return;
          nuevo.addEventListener('statechange', function () {
            if (nuevo.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdateToast(reg);
            }
          });
        });

        return reg;
      })
      .catch(function (err) {
        console.warn('[PWA] Fallo al registrar SW:', err);
      });

    // Al cambiar el controlador (nuevo SW activo), recargamos una vez
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }

  function showUpdateToast(reg) {
    var toast = $('#toast');
    var text = $('#toast-text');
    var action = $('#toast-action');
    if (!toast || !action) return;

    if (text) text.textContent = 'Hay una nueva versión disponible.';
    toast.hidden = false;

    action.onclick = function () {
      if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      toast.hidden = true;
    };
  }

  /* ================================================================ */
  /* Instalación                                                       */
  /* ================================================================ */
  function isIOS() {
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  }

  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
  }

  function setupInstall() {
    var btn = $('#install-btn');
    var sheet = $('#ios-sheet');
    var close = $('#ios-close');

    function openSheet() { if (sheet) sheet.hidden = false; }
    function closeSheet() { if (sheet) sheet.hidden = true; }

    if (close) close.addEventListener('click', closeSheet);
    if (sheet) {
      sheet.addEventListener('click', function (e) {
        if (e.target === sheet) closeSheet();
      });
    }

    // Ya instalada: no mostramos nada
    if (isStandalone()) return;

    // iOS / Safari: no existe beforeinstallprompt -> guía manual
    if (isIOS()) {
      if (btn) {
        btn.hidden = false;
        btn.addEventListener('click', openSheet);
      }
      return;
    }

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
  }

  /* ================================================================ */
  /* Red                                                               */
  /* ================================================================ */
  function setupNetwork() {
    var badge = $('#net-badge');
    var label = $('#net-label');
    var banner = $('#offline-banner');
    var statNet = $('#stat-net');

    function render() {
      var online = navigator.onLine;
      var text = online ? 'En línea' : 'Sin conexión';
      if (badge) {
        badge.classList.toggle('is-online', online);
        badge.classList.toggle('is-offline', !online);
        badge.setAttribute('aria-label', text);
        badge.setAttribute('title', text);
      }
      if (label) label.textContent = text;
      if (banner) banner.hidden = online;
      if (statNet) {
        statNet.textContent = online ? 'Conectada' : 'Offline';
        statNet.className = 'stat-value ' + (online ? 'is-ok' : 'is-warn');
      }
    }

    window.addEventListener('online', render);
    window.addEventListener('offline', render);
    render();
  }

  /* ================================================================ */
  /* Estado de caché y cuotas                                          */
  /* ================================================================ */
  function updateCacheStat() {
    var el = $('#stat-cache');
    if (!el || !('caches' in window)) return;

    caches.keys()
      .then(function (names) {
        return Promise.all(names.map(function (n) {
          return caches.open(n).then(function (c) { return c.keys(); });
        })).then(function (lists) {
          var total = lists.reduce(function (acc, l) { return acc + l.length; }, 0);
          el.textContent = total + ' en caché';
          el.className = 'stat-value ' + (total > 0 ? 'is-ok' : 'is-warn');
        });
      })
      .catch(function () {
        el.textContent = '—';
      });
  }

  function updateStorageStat() {
    var el = $('#stat-storage');
    if (!el || !navigator.storage || !navigator.storage.estimate) return;

    navigator.storage.estimate()
      .then(function (est) {
        var used = est.usage || 0;
        var quota = est.quota || 0;
        var pct = quota > 0 ? (used / quota) * 100 : 0;
        el.textContent = formatBytes(used);
        el.title = 'Uso: ' + formatBytes(used) + ' de ' + formatBytes(quota) +
          ' (' + pct.toFixed(1) + '%)';
        el.className = 'stat-value ' + (pct > 80 ? 'is-bad' : pct > 50 ? 'is-warn' : 'is-ok');
      })
      .catch(function () {
        el.textContent = '—';
      });
  }

  /* ================================================================ */
  /* Módulo de Lalo — Integrante 2: precarga para caché e IndexedDB.    */
  /* ================================================================ */
  function prefetchCoreData() {
    if (!window.APP_CONFIG || !window.APP_CONFIG.api) return;
    var api = window.APP_CONFIG.api;

    prepararCatalogos(api).catch(function (error) {
      console.warn('[EventLogix] No se pudieron actualizar los catálogos locales:', error);
    }).then(function () {
      cargarSalasLocales();
      window.dispatchEvent(new Event('eventlogix:catalogos'));
      updateCacheStat();
      updateStorageStat();
    });
  }

  /* Módulo de Lalo — Integrante 2: guardar los catálogos que sirve la PWA. */
  function prepararCatalogos(api) {
    var urls = [api.asistentes, api.proveedores, api.salas, api.agenda];
    return Promise.all(urls.map(function (url) {
      return fetch(url).then(function (response) {
        if (!response.ok) throw new Error(url + ' respondió HTTP ' + response.status);
        return response.json();
      });
    })).then(function (catalogos) {
      return window.EventLogixDB.cargarCatalogos(catalogos[0], catalogos[1], catalogos[2], catalogos[3]);
    });
  }

  // Módulo de Lalo: usar IndexedDB también cuando la actualización de red falla.
  function cargarSalasLocales() {
    var selector = document.querySelector('select[name="sala"]');
    if (!selector || !window.EventLogixDB) return;
    window.EventLogixDB.obtenerTodos('salas').then(function (salas) {
      var seleccionado = selector.value;
      selector.replaceChildren();
      salas.forEach(function (sala) { selector.add(new Option(sala.nombreSala, sala.idSala)); });
      if (salas.some(function (sala) { return sala.idSala === seleccionado; })) selector.value = seleccionado;
      selector.dispatchEvent(new Event('change'));
    }).catch(function () { $('#form-acceso output').textContent = 'No se pudieron leer las salas.'; });
  }

  // Módulo de Lalo: las pantallas confirman el guardado al completar la transacción.
  // Integrante 3: se conecta el disparo de Background Sync / respaldo online tras encolar.
  function refrescarColasLocales() {
    var db = window.EventLogixDB;
    var accesos = $('#cola-accesos');
    var logistica = $('#cola-logistica');
    if (!db || !accesos || !logistica) return Promise.resolve();
    return db.obtenerPendientes().then(function (p) {
      accesos.textContent = String(p.accesos.length);
      logistica.textContent = String(p.logisticaEncuestas.length);
      return p;
    }).catch(function () {
      accesos.textContent = '—';
      logistica.textContent = '—';
    });
  }

  function conectarCapturaLocal() {
    var db = window.EventLogixDB;
    function conectar(form, guardar) {
      if (!form) return;
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        // Módulo de Lalo: bloquear el envío y limpiar cualquier alerta anterior.
        var boton = event.submitter || form.querySelector('button[type="submit"],button:not([type])');
        var alerta = form.id === 'form-acceso' && $('#alerta-duplicado');
        if (alerta) alerta.textContent = '';
        var alertaSala = $('#alerta-sala');
        if (alertaSala) alertaSala.hidden = true;
        if (boton.disabled) return;
        boton.disabled = true;
        Promise.resolve().then(function () { return guardar(form.elements); }).then(function () {
          form.reset();
          form.querySelector('output').textContent = 'Guardado en este dispositivo. Pendiente de sincronizar.';
          window.dispatchEvent(new Event('eventlogix:datos'));
          return refrescarColasLocales().then(function () {
            if (window.EventLogixSync) {
              return window.EventLogixSync.registrarSync().catch(function () {});
            }
          });
        }).catch(function (error) {
          if (alerta && error.name === 'IngresoDuplicado') {
            form.querySelector('output').textContent = '';
            alerta.textContent = error.message;
          } else {
            form.querySelector('output').textContent = error.message;
          }
          if (form.id === 'form-acceso' && error.message.indexOf('Sala llena') !== -1) {
            db.obtenerTodos(db.STORES.SALAS).then(function (salas) {
              var disponibles = salas.filter(function (sala) { return sala.aforoActual < sala.cupoMaximo; });
              var caja = $('#alerta-sala');
              var textoSala = $('#alerta-sala-texto');
              var cambiar = $('#btn-cambiar-sala');
              if (!caja || !textoSala) return;
              form.querySelector('output').textContent = '';
              textoSala.textContent = error.message + (disponibles.length
                ? ' Hay lugar en ' + disponibles.map(function (sala) { return sala.nombreSala; }).join(', ') + '.'
                : ' No hay salas disponibles.');
              caja.hidden = false;
              if (cambiar) {
                cambiar.hidden = !disponibles.length;
                cambiar.onclick = function () {
                  var select = document.querySelector('select[name="sala"]');
                  if (!select || !disponibles.length) return;
                  select.value = disponibles[0].idSala;
                  select.dispatchEvent(new Event('change'));
                  caja.hidden = true;
                };
              }
            });
          }
        }).then(function () { boton.disabled = false; });
      });
    }
    conectar($('#form-acceso'), function (campos) {
      return db.registrarAcceso(campos.folio.value.trim(), campos.sala.value);
    });
    conectar($('#form-encuesta'), function (campos) {
      var calificacion = Number(campos.estrellas.value);
      if (!Number.isInteger(calificacion) || calificacion < 1 || calificacion > 5) {
        return Promise.reject(new Error('Elige una calificación de 1 a 5.'));
      }
      return db.encolar(db.STORES.LOGISTICA, { folioRegistro: crypto.randomUUID(),
        tipoRegistro: 'encuesta_salida', calificacionEstrellas: calificacion });
    });
    var rating = $('#rating-encuesta');
    var encuesta = $('#form-encuesta');
    if (rating && encuesta && window.UI && typeof window.UI.rating === 'function') {
      window.UI.rating(rating, function (valor) {
        encuesta.elements.estrellas.value = String(valor);
      });
      encuesta.addEventListener('reset', function () {
        window.setTimeout(function () {
          encuesta.elements.estrellas.value = '';
          Array.prototype.forEach.call(rating.querySelectorAll('button'), function (boton) {
            boton.classList.remove('is-active');
          });
        }, 0);
      });
    }
    refrescarColasLocales();
    window.addEventListener('eventlogix:datos', refrescarColasLocales);
  }

  /* ================================================================ */
  /* Integrante 3 (Diego Adir Mesino Escobar):                        */
  /* Background Sync, postMessage, respaldo Safari/iOS y pruebas HW   */
  /* ================================================================ */
  var syncEnCurso = false;

  function soportaBackgroundSync() {
    return ('serviceWorker' in navigator) && ('SyncManager' in window);
  }

  function actualizarEstadoSyncUI(resumen) {
    var msgEl = $('#sync-status-msg');
    if (msgEl && resumen) {
      var hora = new Date(resumen.timestamp || Date.now()).toLocaleTimeString();
      var via = resumen.origen === 'background-sync' ? 'Background Sync' : 'Respaldo online';
      msgEl.textContent = 'Última sincronización (' + via + ' · ' + hora + '): ' +
        resumen.accesos + ' accesos y ' + resumen.logisticaEncuestas + ' logística/encuestas.';
    }
    refrescarColasLocales();
  }

  function verificarRedOEnviarCliente(store, registro) {
    var api = (window.APP_CONFIG && window.APP_CONFIG.api) || {};
    var syncCfg = (window.APP_CONFIG && window.APP_CONFIG.sync) || {};
    var endpoint = api.syncEndpoint || null;

    if (endpoint) {
      return fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: store, payload: registro })
      }).then(function (response) {
        if (response.status === 409) return 'duplicado_bloqueado';
        if (!response.ok) throw new Error('HTTP ' + response.status + ' al sincronizar ' + store);
        return 'sincronizado';
      });
    }

    var pingUrl = (syncCfg.pingUrl || './manifest.json') + '?sync_ping=' + Date.now();
    return fetch(pingUrl, { method: 'HEAD', cache: 'no-store' }).then(function (response) {
      if (!response.ok) throw new Error('Sin conexión real al servidor.');
      return 'sincronizado';
    });
  }

  function sincronizarPendientesFallback(origen) {
    if (syncEnCurso) return Promise.resolve({ total: 0, omitido: true });
    if (!navigator.onLine) return Promise.reject(new Error('Sin conexión a internet.'));
    if (!window.EventLogixDB) return Promise.reject(new Error('EventLogixDB no disponible.'));

    console.log('[App] Conexión detectada. Ejecutando sincronización de respaldo...');
    syncEnCurso = true;
    var db = window.EventLogixDB;
    var STORES = db.STORES;

    return db.obtenerPendientes().then(function (pendientes) {
      var accesos = pendientes.accesos || [];
      var logistica = pendientes.logisticaEncuestas || [];

      if (accesos.length === 0 && logistica.length === 0) {
        return {
          origen: origen || 'online-fallback',
          accesos: 0,
          logisticaEncuestas: 0,
          total: 0,
          timestamp: Date.now()
        };
      }

      var promesasAccesos = accesos.map(function (item) {
        return verificarRedOEnviarCliente(STORES.ACCESOS, item).then(function (estadoFinal) {
          return db.actualizarEstado(STORES.ACCESOS, item.folioCheckIn, estadoFinal);
        });
      });

      var promesasLogistica = logistica.map(function (item) {
        return verificarRedOEnviarCliente(STORES.LOGISTICA, item).then(function (estadoFinal) {
          return db.actualizarEstado(STORES.LOGISTICA, item.folioRegistro, estadoFinal);
        });
      });

      return Promise.all([
        Promise.all(promesasAccesos),
        Promise.all(promesasLogistica)
      ]).then(function (res) {
        var resumen = {
          tipo: 'OUTBOX_SINCRONIZADO',
          origen: origen || 'online-fallback',
          accesos: res[0].length,
          logisticaEncuestas: res[1].length,
          total: res[0].length + res[1].length,
          timestamp: Date.now()
        };
        actualizarEstadoSyncUI(resumen);
        if (window.UI && typeof window.UI.toast === 'function') {
          window.UI.toast('Sincronizados ' + resumen.total + ' registro(s) pendientes.');
        }
        return resumen;
      });
    }).finally(function () {
      syncEnCurso = false;
    });
  }

  function registrarSync() {
    var syncCfg = (window.APP_CONFIG && window.APP_CONFIG.sync) || {};
    var tag = syncCfg.tag || 'sync-outbox';

    if (soportaBackgroundSync()) {
      return navigator.serviceWorker.ready.then(function (swReg) {
        console.log('[App] Registrando tarea de sync en SW:', tag);
        return swReg.sync.register(tag);
      }).catch(function () {
        if (navigator.onLine) return sincronizarPendientesFallback('online-fallback');
      });
    }

    // Navegadores sin SyncManager (Safari/iOS): sincronizar si hay red o esperar evento online
    if (navigator.onLine) {
      return sincronizarPendientesFallback('safari-online-fallback');
    }
    return Promise.resolve({ diferidoParaOnline: true });
  }

  function setupSyncAndHardware() {
    var modeChip = $('#sync-mode-chip');
    var soportaSync = soportaBackgroundSync();

    if (modeChip && window.UI && typeof window.UI.setChip === 'function') {
      window.UI.setChip(
        modeChip,
        soportaSync ? 'ok' : 'warn',
        soportaSync ? 'Background Sync' : 'Respaldo online (iOS)'
      );
    }

    // Cuando el SW termina de sincronizar en segundo plano, actualizamos la vista
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', function (evento) {
        var data = evento.data;
        if (!data || data.tipo !== 'OUTBOX_SINCRONIZADO') return;
        actualizarEstadoSyncUI(data);
        window.dispatchEvent(new Event('eventlogix:datos'));
        if (window.UI && typeof window.UI.toast === 'function' && data.total > 0) {
          window.UI.toast('Sync en segundo plano: ' + data.total + ' registro(s) enviados.');
        }
      });
    }

    window.addEventListener('online', function () {
      var pendiente = soportaBackgroundSync()
        ? registrarSync()
        : sincronizarPendientesFallback('safari-online-fallback');
      Promise.resolve(pendiente).catch(function (error) {
        console.error('[App] Error al sincronizar pendientes al reconectar:', error);
      });
    });

    if (!soportaBackgroundSync() && navigator.onLine) {
      sincronizarPendientesFallback('safari-online-fallback').catch(function (error) {
        console.error('[App] Error al sincronizar pendientes al abrir:', error);
      });
    }

    // Controles de verificación del módulo de Integrante 3 (Tablero)
    var previewBox = $('#hw-preview-box');
    var previewMedia = $('#hw-preview-media');
    var previewImg = $('#hw-preview-img');
    var previewTitle = $('#hw-preview-title');
    var previewSub = $('#hw-preview-sub');

    function mostrarResultadoHW(titulo, subtitulo, imagenBase64) {
      if (!previewBox) return;
      previewBox.hidden = false;
      if (previewTitle) previewTitle.textContent = titulo;
      if (previewSub) previewSub.textContent = subtitulo;
      if (previewMedia && previewImg) {
        if (imagenBase64) {
          previewImg.src = imagenBase64;
          previewMedia.hidden = false;
        } else {
          previewImg.removeAttribute('src');
          previewMedia.hidden = true;
        }
      }
    }

    var btnSync = $('#btn-sync-now');
    if (btnSync) {
      btnSync.addEventListener('click', function () {
        btnSync.disabled = true;
        var accion = navigator.onLine
          ? sincronizarPendientesFallback('manual')
          : registrarSync();
        Promise.resolve(accion).then(function (res) {
          if (res && res.total === 0) {
            if (window.UI) window.UI.toast('No hay registros pendientes por sincronizar.');
          } else if (res && res.diferidoParaOnline) {
            if (window.UI) window.UI.toast('Sin red: se sincronizará al recuperar conexión.');
          }
        }).catch(function (err) {
          if (window.UI) window.UI.toast(err.message || 'Sin conexión: pendiente para sincronizar.');
        }).finally(function () {
          btnSync.disabled = false;
        });
      });
    }

    var btnCamUser = $('#btn-test-cam-user');
    if (btnCamUser && window.EventLogixCamera) {
      btnCamUser.addEventListener('click', function () {
        window.EventLogixCamera.capturarRetrato().then(function (foto) {
          var kb = (foto.bytesApprox / 1024).toFixed(1);
          mostrarResultadoHW(
            'Retrato capturado (' + foto.facingMode + ')',
            foto.width + '×' + foto.height + ' px · JPEG ~' + kb + ' KB',
            foto.base64
          );
        }).catch(function (err) {
          if (window.UI) window.UI.toast(err.message);
        });
      });
    }

    var btnCamEnv = $('#btn-test-cam-env');
    if (btnCamEnv && window.EventLogixCamera) {
      btnCamEnv.addEventListener('click', function () {
        window.EventLogixCamera.capturarEvidenciaLogistica().then(function (foto) {
          var kb = (foto.bytesApprox / 1024).toFixed(1);
          mostrarResultadoHW(
            'Evidencia logística (' + foto.facingMode + ')',
            foto.width + '×' + foto.height + ' px · JPEG ~' + kb + ' KB',
            foto.base64
          );
        }).catch(function (err) {
          if (window.UI) window.UI.toast(err.message);
        });
      });
    }

    function probarPuerta(indice) {
      if (!window.EventLogixDB || !window.EventLogixGeo) return;
      window.EventLogixDB.obtenerEventoConSalas('EVT-2026-001').then(function (evento) {
        var puerta = (evento && evento.puertasAcceso && evento.puertasAcceso[indice]) || null;
        return window.EventLogixGeo.validarZonaDescarga(puerta);
      }).then(function (res) {
        if (res.metodo === 'manual') {
          mostrarResultadoHW(
            'Plan B manual · ' + res.andenManual,
            'Estado: ' + res.estatusZona + ' (' + res.motivoPlanB + ')',
            null
          );
        } else {
          mostrarResultadoHW(
            'GPS validado · ' + res.estatusZona,
            'Distancia: ' + Math.round(res.distanciaMetros) + ' m · ' + res.calidadSenal +
              ' (±' + res.coordenadasPuerta.precisionMetros + ' m)',
            null
          );
        }
      }).catch(function (err) {
        if (window.UI) window.UI.toast(err.message);
      });
    }

    var btnGeoExt = $('#btn-test-geo-ext');
    if (btnGeoExt) {
      btnGeoExt.addEventListener('click', function () { probarPuerta(0); });
    }

    var btnGeoInt = $('#btn-test-geo-int');
    if (btnGeoInt) {
      btnGeoInt.addEventListener('click', function () { probarPuerta(1); });
    }

    window.EventLogixSync = Object.freeze({
      soportaBackgroundSync: soportaBackgroundSync,
      registrarSync: registrarSync,
      sincronizarPendientesFallback: sincronizarPendientesFallback
    });
  }

  /* ================================================================ */
  /* Navegación del App Shell                                          */
  /* ================================================================ */
  function setupNav() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.dock-item'));
    var views = Array.prototype.slice.call(document.querySelectorAll('.view'));

    function activate(target) {
      views.forEach(function (v) {
        v.hidden = v.getAttribute('data-view') !== target;
      });
      tabs.forEach(function (t) {
        var active = t.getAttribute('data-target') === target;
        t.classList.toggle('is-active', active);
        if (active) t.setAttribute('aria-current', 'page');
        else t.removeAttribute('aria-current');
      });
      window.scrollTo(0, 0);
    }

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        activate(tab.getAttribute('data-target'));
      });
    });
  }

  /* ================================================================ */
  /* Splash / pantalla de carga                                        */
  /* ================================================================ */
  function setupSplash() {
    var splash = document.getElementById('splash');
    if (!splash) return;

    var MIN = 850;
    var start = (window.performance && performance.now) ? performance.now() : Date.now();
    var done = false;
    var fallback = setTimeout(hide, 2600);

    function hide() {
      if (done) return;
      done = true;
      clearTimeout(fallback);
      var elapsed = ((window.performance && performance.now) ? performance.now() : Date.now()) - start;
      var wait = Math.max(0, MIN - elapsed);
      setTimeout(function () {
        splash.classList.add('is-hidden');
      }, wait);
    }

    if (document.readyState === 'complete') hide();
    else window.addEventListener('load', hide);
  }

  /* ================================================================ */
  /* Arranque                                                          */
  /* ================================================================ */
  function init() {
    // Estado inicial limpio: nada de avisos abiertos al arrancar
    var sheet = $('#ios-sheet');
    var toast = $('#toast');
    if (sheet) sheet.hidden = true;
    if (toast) toast.hidden = true;

    setupSplash();
    setupNav();
    // Integrante 3: configurar Background Sync, postMessage, respaldo Safari y pruebas HW.
    setupSyncAndHardware();
    // Módulo de Lalo: conectar los formularios con las colas locales.
    conectarCapturaLocal();
    setupNetwork();
    setupInstall();
    registerServiceWorker();
    updateCacheStat();
    updateStorageStat();
    prefetchCoreData();

    // Refresca métricas de almacenamiento cada 30 s (barato)
    setInterval(function () {
      updateCacheStat();
      updateStorageStat();
    }, 30000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
