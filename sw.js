/* =====================================================================
 * EventLogix — Service Worker
 * Responsable: Integrante 1 (Arquitectura base, Cache API e Instalabilidad)
 * ---------------------------------------------------------------------
 * REGLAS DEL PROYECTO:
 *  - 100% JS Vanilla. Sin Workbox ni librerías de caché.
 *  - Cero async/await: todo con new Promise(), .then() y .catch().
 * ===================================================================== */

// Integrante 3 (Diego Adir Mesino Escobar): importar helper de IndexedDB para Background Sync.
importScripts('./js/db-helper.js');

// Módulo de Lalo — Integrante 2 / Integrante 3: renovar precaché (v13 conecta JSONPlaceholder).
const VERSION = 'v16';
const SYNC_TAG = 'sync-outbox';
// Endpoint REST simulado para Background Sync (Integrante 3).
const SYNC_ENDPOINT = 'https://jsonplaceholder.typicode.com/posts';
const SHELL_CACHE   = `eventlogix-shell-${VERSION}`;   // App Shell (Cache First)
// Módulo de Lalo: conservar las cachés de datos de v14 durante la actualización del shell.
const DATA_CACHE    = 'eventlogix-data-v14';
const METRICS_CACHE = 'eventlogix-metrics-v14';
const METRICS_LIMIT = 30;

// App Shell precargado (rutas relativas: obligatorio para GitHub Pages)
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './css/components.css',
  './css/fonts.css',
  './js/config.js',
  './js/ui.js',
  './js/db-helper.js',
  './js/camera-helper.js',
  './js/geo-helper.js',
  './js/app.js',
  './js/negocio.js',
  './fonts/Barlow-400-normal.woff2',
  './fonts/Barlow-500-normal.woff2',
  './fonts/Barlow-600-normal.woff2',
  './fonts/Barlow-700-normal.woff2',
  './fonts/BarlowCondensed-300-normal.woff2',
  './fonts/BarlowCondensed-400-normal.woff2',
  './fonts/BarlowCondensed-500-normal.woff2',
  './fonts/BarlowCondensed-600-normal.woff2',
  './fonts/Bungee-400-normal.woff2',
  './fonts/PressStart2P-400-normal.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

// Datos base que se precargan con TTL en la caché de datos
const CORE_DATA = [
  './data/agenda.json',
  './data/salas.json',
  './data/proveedores.json',
  './data/asistentes.json'
];

// TTL por tipo de dato dinámico (ms)
const TTL = {
  agenda:      24 * 60 * 60 * 1000,
  salas:       24 * 60 * 60 * 1000,
  proveedores: 24 * 60 * 60 * 1000,
  asistentes:  12 * 60 * 60 * 1000
};

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

// Estampa la respuesta con la hora de almacenamiento (x-sw-timestamp)
function stampResponse(response) {
  return new Promise(function (resolve, reject) {
    response.blob().then(function (body) {
      const headers = new Headers(response.headers);
      headers.set('x-sw-timestamp', String(Date.now()));
      resolve(new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: headers
      }));
    }).catch(reject);
  });
}

// ¿La respuesta cacheada sigue vigente para su TTL?
function isFresh(response, ttlMs) {
  if (!response) return false;
  const ts = response.headers.get('x-sw-timestamp');
  if (!ts) return false;
  const age = Date.now() - parseInt(ts, 10);
  return age >= 0 && age < ttlMs;
}

// Recorta una caché a N entradas con política FIFO
function trimFIFO(cacheName, maxEntries) {
  return caches.open(cacheName).then(function (cache) {
    return cache.keys().then(function (keys) {
      if (keys.length <= maxEntries) return 0;
      const removals = keys.slice(0, keys.length - maxEntries);
      return Promise.all(removals.map(function (req) {
        return cache.delete(req);
      })).then(function () { return removals.length; });
    });
  });
}

function ttlFor(url) {
  if (/\/agenda\b/.test(url)) return TTL.agenda;
  if (/\/salas\b/.test(url)) return TTL.salas;
  if (/\/proveedores\b/.test(url)) return TTL.proveedores;
  if (/\/asistentes\b|\/padron\b/.test(url)) return TTL.asistentes;
  return 0;
}

function offlineJSON(message) {
  return new Response(
    JSON.stringify({ error: 'offline', message: message }),
    { status: 503, headers: { 'Content-Type': 'application/json' } }
  );
}

// Guarda de forma segura una respuesta no-opaca en caché
function safePut(cache, request, response) {
  if (!response || !response.ok || response.type === 'opaque') return Promise.resolve();
  return stampResponse(response.clone()).then(function (stamped) {
    return cache.put(request, stamped);
  }).catch(function () { return null; });
}

/* ------------------------------------------------------------------ */
/* Estrategias                                                         */
/* ------------------------------------------------------------------ */

// Cache First (assets estáticos)
function cacheFirst(request, cacheName) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(request).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (response) {
        safePut(cache, request, response);
        return response;
      });
    });
  });
}

// Cache First con TTL (datos del evento). Si caduca, va a red; si no hay red, sirve lo viejo.
function cacheFirstWithTTL(request, cacheName, ttlMs) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(request).then(function (cached) {
      if (cached && isFresh(cached, ttlMs)) return cached;

      return fetch(request).then(function (response) {
        safePut(cache, request, response);
        return response;
      }).catch(function () {
        if (cached) return cached;
        return offlineJSON('Sin red y sin caché disponible para este recurso');
      });
    });
  });
}

// Network First con fallback a caché y recorte FIFO (métricas / tablero)
function networkFirst(request, cacheName, limit) {
  return caches.open(cacheName).then(function (cache) {
    return fetch(request).then(function (response) {
      if (response && response.ok) {
        cache.put(request, response.clone()).then(function () {
          trimFIFO(cacheName, limit);
        }).catch(function () {});
        return response;
      }
      return cache.match(request).then(function (cached) {
        return cached || response;
      });
    }).catch(function () {
      return cache.match(request).then(function (cached) {
        if (cached) return cached;
        return offlineJSON('El tablero no está disponible sin red');
      });
    });
  });
}

/* ------------------------------------------------------------------ */
/* Ciclo de vida                                                       */
/* ------------------------------------------------------------------ */

self.addEventListener('install', function (event) {
  event.waitUntil(
    Promise.all([
      // 1) App Shell: HTML, CSS, fuentes, iconos y módulos JS
      caches.open(SHELL_CACHE).then(function (cache) {
        // Módulo de Lalo: activar la nueva interfaz solo con su shell completo y actualizado.
        return cache.addAll(PRECACHE_ASSETS.map(function (asset) {
          return new Request(new URL(asset, self.location.href), { cache: 'reload' });
        }));
      }),
      // 2) Datos base: padrón, salas, proveedores y agenda → DATA_CACHE con sello TTL
      caches.open(DATA_CACHE).then(function (cache) {
        return Promise.all(CORE_DATA.map(function (url) {
          return fetch(new Request(new URL(url, self.location.href), { cache: 'reload' })).then(function (response) {
            if (!response || !response.ok) throw new Error('No se pudo precargar ' + url);
            return stampResponse(response).then(function (stamped) {
              return cache.put(url, stamped);
            });
          });
        }));
      })
    ]).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  const keep = [SHELL_CACHE, DATA_CACHE, METRICS_CACHE];
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        if (/^eventlogix-(shell|data|metrics)-v\d+$/.test(name) && keep.indexOf(name) === -1) return caches.delete(name);
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

// Control de actualización desde la interfaz
self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/* ------------------------------------------------------------------ */
/* Enrutamiento de fetch                                               */
/* ------------------------------------------------------------------ */

self.addEventListener('fetch', function (event) {
  const request = event.request;

  // Solo GET. Las escrituras van al Outbox de IndexedDB (Integrante 2).
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Solo manejamos el mismo origen (GitHub Pages); lo externo pasa de largo
  if (url.origin !== self.location.origin) return;

  // Integrante 3: las sondas de conectividad para sync nunca usan caché
  if (url.searchParams.has('sync_ping')) return;

  // Navegación -> App Shell (Cache First con fallback)
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then(function (cached) {
        return cached || fetch(request).catch(function () {
          return caches.match('./');
        });
      })
    );
    return;
  }

  // Métricas / tablero -> Network First + FIFO
  if (/\/metrics\b|\/tablero\b|\/reportes\b/.test(url.pathname)) {
    event.respondWith(networkFirst(request, METRICS_CACHE, METRICS_LIMIT));
    return;
  }

  // Datos del evento -> Cache First + TTL
  const ttl = ttlFor(url.pathname);
  if (ttl > 0) {
    event.respondWith(cacheFirstWithTTL(request, DATA_CACHE, ttl));
    return;
  }

  // Assets estáticos -> Cache First
  event.respondWith(cacheFirst(request, SHELL_CACHE));
});

/* ------------------------------------------------------------------ */
/* Background Sync + postMessage (Integrante 3 — Diego Adir Mesino E.) */
/* Basado en el patrón de pwa-outbox-practica                         */
/* ------------------------------------------------------------------ */

function enviarRegistroAlServidor(store, registro) {
  if (SYNC_ENDPOINT) {
    return fetch(SYNC_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ store: store, payload: registro })
    }).then(function (respuesta) {
      if (respuesta.status === 409) return 'duplicado_bloqueado';
      if (!respuesta.ok) {
        throw new Error('Error HTTP ' + respuesta.status + ' al sincronizar ' + store);
      }
      return 'sincronizado';
    });
  }

  // Modo API REST simulada en GitHub Pages: confirmar conectividad real sin caché
  return fetch('./manifest.json?sync_ping=' + Date.now(), {
    method: 'HEAD',
    cache: 'no-store'
  }).then(function (respuesta) {
    if (!respuesta.ok) {
      throw new Error('Sin respuesta válida de red');
    }
    return 'sincronizado';
  });
}

function notificarClientesActualizacion(resumen) {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(function (clientes) {
      clientes.forEach(function (cliente) {
        cliente.postMessage(Object.assign({
          tipo: 'OUTBOX_SINCRONIZADO',
          timestamp: Date.now()
        }, resumen));
      });
    });
}

function sincronizarPendientesSW() {
  console.log('[SW-Sync] Ejecutando barrido de transacciones pendientes...');

  if (!self.EventLogixDB) {
    return Promise.reject(new Error('EventLogixDB no disponible en Service Worker.'));
  }

  var STORES = self.EventLogixDB.STORES;

  return self.EventLogixDB.obtenerPendientes()
    .then(function (pendientes) {
      var accesos = pendientes.accesos || [];
      var logistica = pendientes.logisticaEncuestas || [];

      if (accesos.length === 0 && logistica.length === 0) {
        console.log('[SW-Sync] Cola limpia. Nada por sincronizar.');
        return { total: 0, accesos: 0, logisticaEncuestas: 0 };
      }

      var promesasAccesos = accesos.map(function (item) {
        return enviarRegistroAlServidor(STORES.ACCESOS, item)
          .then(function (estadoFinal) {
            return self.EventLogixDB.actualizarEstado(STORES.ACCESOS, item.folioCheckIn, estadoFinal);
          });
      });

      var promesasLogistica = logistica.map(function (item) {
        return enviarRegistroAlServidor(STORES.LOGISTICA, item)
          .then(function (estadoFinal) {
            return self.EventLogixDB.actualizarEstado(STORES.LOGISTICA, item.folioRegistro, estadoFinal);
          });
      });

      return Promise.all([
        Promise.all(promesasAccesos),
        Promise.all(promesasLogistica)
      ]).then(function (resultados) {
        var resumen = {
          origen: 'background-sync',
          accesos: resultados[0].length,
          logisticaEncuestas: resultados[1].length,
          total: resultados[0].length + resultados[1].length
        };
        return notificarClientesActualizacion(resumen).then(function () {
          return resumen;
        });
      });
    });
}

self.addEventListener('sync', function (event) {
  console.log('[SW-Sync] Evento sync disparado con etiqueta:', event.tag);

  if (event.tag === SYNC_TAG) {
    event.waitUntil(
      sincronizarPendientesSW()
        .catch(function (error) {
          console.error('[SW-Sync] Falla en sincronización; el navegador reintentará luego:', error);
          // Relanzar el error indica al navegador que debe reprogramar un reintento automático
          throw error;
        })
    );
  }
});
