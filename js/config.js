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
    metrics: './data/metrics.json'
  }
};

window.APP_CONFIG = APP_CONFIG;
