/* =====================================================================
 * EventLogix — Configuración compartida
 * Responsable: Integrante 1
 * ===================================================================== */

const APP_CONFIG = {
  version: 'v1',
  // Rutas relativas: obligatorio para GitHub Pages
  shell: {
    root: './',
    index: './index.html'
  },
  // TTL de datos dinámicos (deben coincidir con sw.js)
  ttl: {
    agenda: 24 * 60 * 60 * 1000,
    salas: 24 * 60 * 60 * 1000,
    proveedores: 24 * 60 * 60 * 1000,
    asistentes: 12 * 60 * 60 * 1000
  },
  // Endpoints de la API (simulada) — los consumen los módulos
  api: {
    agenda: './data/agenda.json',
    salas: './data/salas.json',
    proveedores: './data/proveedores.json',
    asistentes: './data/asistentes.json',
    metrics: './data/metrics.json',
    // Endpoint REST opcional para Background Sync (Integrante 3).
    // Si es null, sw.js y el respaldo online verifican red real y simulan el ACK.
    syncEndpoint: null
  },
  // Parámetros de sincronización y hardware (Integrante 3)
  sync: {
    tag: 'sync-outbox',
    pingUrl: './manifest.json'
  },
  camera: {
    retratoMaxWidth: 600,
    logisticaMaxWidth: 800,
    jpegQuality: 0.7
  },
  geo: {
    maxDistanciaMetros: 100,
    timeoutMs: 10000
  }
};

window.APP_CONFIG = APP_CONFIG;
