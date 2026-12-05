/* =====================================================================
 * EventLogix — Service Worker
 * Responsable: Integrante 1 (Arquitectura base, Cache API e Instalabilidad)
 * ---------------------------------------------------------------------
 * REGLAS DEL PROYECTO:
 *  - 100% JS Vanilla. Sin Workbox ni librerías de caché.
 *  - Cero async/await: todo con new Promise(), .then() y .catch().
 * ===================================================================== */

const VERSION = 'v1';

// Cachés diferenciadas por estrategia
const SHELL_CACHE = `eventlogix-shell-${VERSION}`;   // App Shell (Cache First)
const DATA_CACHE  = `eventlogix-data-${VERSION}`;    // Padrón / salas / proveedores (Cache First + TTL)
const METRICS_CACHE = `eventlogix-metrics-${VERSION}`; // Tablero (Network First + FIFO)

// Límite de registros para métricas (política FIFO)
const METRICS_LIMIT = 30;

// App Shell precargado (rutas relativas: obligatorio para GitHub Pages)
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './js/config.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

// TTL por tipo de dato dinámico (milisegundos)
const TTL = {
  agenda:       24 * 60 * 60 * 1000, // 24 h
  salas:        24 * 60 * 60 * 1000, // 24 h
  proveedores:  24 * 60 * 60 * 1000, // 24 h
  asistentes:   12 * 60 * 60 * 1000  // 12 h
};

/* ------------------------------------------------------------------ */
/* Utilidades de caché                                                 */
/* ------------------------------------------------------------------ */

// Estampa la respuesta con la hora de almacenamiento (x-sw-timestamp)
function stampResponse(response) {
  return new Promise(function (resolve) {
    response.blob().then(function (body) {
      const headers = new Headers(response.headers);
      headers.set('x-sw-timestamp', String(Date.now()));
      resolve(new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: headers
      }));
    });
  });
}

// Devuelve la edad (ms) de una respuesta cacheada, o null si no tiene sello
function ageOf(response) {
  if (!response) return null;
  const ts = response.headers.get('x-sw-timestamp');
  if (!ts) return null;
  return Date.now() - parseInt(ts, 10);
}

// ¿La respuesta sigue vigente para su TTL?
function isFresh(response, ttlMs) {
  const age = ageOf(response);
  if (age === null) return false;
  return age < ttlMs;
}

// Recorta una caché a N entradas con política FIFO (expulsa la más antigua)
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

// Deduce el TTL según la URL pedida
function ttlFor(url) {
  if (/\/agenda\b/.test(url)) return TTL.agenda;
  if (/\/salas\b/.test(url)) return TTL.salas;
  if (/\/proveedores\b/.test(url)) return TTL.proveedores;
  if (/\/asistentes\b|\/padron\b/.test(url)) return TTL.asistentes;
  return 0;
}

/* ------------------------------------------------------------------ */
/* Estrategias                                                         */
/* ------------------------------------------------------------------ */

// Cache First con fallback a red y re-estampado. Para datos estáticos.
function cacheFirst(request, cacheName) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(request).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (response) {
        if (response && response.ok) {
          const copy = response.clone();
          stampResponse(copy).then(function (stamped) {
            cache.put(request, stamped);
          });
        }
        return response;
      });
    });
  });
}

// Cache First con TTL. Si el dato caducó, intenta red; si falla, sirve lo viejo.
function cacheFirstWithTTL(request, cacheName, ttlMs) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(request).then(function (cached) {
      if (cached && isFresh(cached, ttlMs)) return cached;

      return fetch(request).then(function (response) {
        if (response && response.ok) {
          stampResponse(response.clone()).then(function (stamped) {
            cache.put(request, stamped);
          });
        }
        return response;
      }).catch(function () {
        // Sin red: sirve el dato viejo si existe (aunque esté vencido)
        if (cached) return cached;
        return new Response(
          JSON.stringify({ error: 'offline', message: 'Sin red y sin caché disponible' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      });
    });
  });
}

// Network First con fallback a caché y recorte FIFO. Para métricas globales.
function networkFirst(request, cacheName, limit) {
  return caches.open(cacheName).then(function (cache) {
    return fetch(request).then(function (response) {
      if (response && response.ok) {
        cache.put(request, response.clone()).then(function () {
          return trimFIFO(cacheName, limit);
        });
      }
      return response;
    }).catch(function () {
      return cache.match(request).then(function (cached) {
        if (cached) return cached;
        return new Response(
          JSON.stringify({ error: 'offline', message: 'Tablero no disponible sin red' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      });
    });
  });
}

/* ------------------------------------------------------------------ */
/* Ciclo de vida                                                       */
/* ------------------------------------------------------------------ */

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(function (cache) {
        return cache.addAll(PRECACHE_ASSETS);
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener('activate', function (event) {
  const keep = [SHELL_CACHE, DATA_CACHE, METRICS_CACHE];
  event.waitUntil(
    caches.keys()
      .then(function (names) {
        return Promise.all(names.map(function (name) {
          if (keep.indexOf(name) === -1) return caches.delete(name);
          return null;
        }));
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

/* ------------------------------------------------------------------ */
/* Enrutamiento de fetch                                               */
/* ------------------------------------------------------------------ */

self.addEventListener('fetch', function (event) {
  const request = event.request;

  // Solo GET. Las escrituras (POST) van al Outbox de IndexedDB (Integrante 2).
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Navegación: sirve el App Shell (Cache First)
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then(function (cached) {
        return cached || fetch(request);
      })
    );
    return;
  }

  // Métricas / tablero → Network First + FIFO
  if (/\/metrics\b|\/tablero\b|\/reportes\b/.test(url.pathname)) {
    event.respondWith(networkFirst(request, METRICS_CACHE, METRICS_LIMIT));
    return;
  }

  // Datos dinámicos con TTL → Cache First + TTL
  const ttl = ttlFor(url.pathname);
  if (ttl > 0) {
    event.respondWith(cacheFirstWithTTL(request, DATA_CACHE, ttl));
    return;
  }

  // Por defecto (assets estáticos) → Cache First
  event.respondWith(cacheFirst(request, SHELL_CACHE));
});

/* ------------------------------------------------------------------ */
/* Hook de Background Sync (lo implementa el Integrante 3)             */
/* ------------------------------------------------------------------ */
/*
self.addEventListener('sync', function (event) {
  if (event.tag === 'sync-outbox') {
    event.waitUntil(procesarOutbox());
  }
});
*/
