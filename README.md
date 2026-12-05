# EventLogix

**Plataforma PWA de Acreditación, Control de Acceso y Logística de Eventos Masivos**

Asignatura: *Desarrollo de Aplicaciones Web Progresivas (PWA)* · Modalidad: equipo de 4 integrantes · Desarrollo offline-first.

---

## Equipo

| Integrante | Responsabilidad |
|---|---|
| **Integrante 1** — Sergio Jhoel Garduño Cruz | Arquitectura base, Cache API e instalabilidad |
| **Integrante 2** — Diego Adir Mesino Escobar | Motor de persistencia (IndexedDB + Outbox) |
| **Integrante 3** — José Eduardo Casarrubias Alemán | Sincronización en segundo plano y módulos de hardware |
| **Integrante 4** — Miguel Ángel Sánchez Pérez | Lógica de negocio, anti-duplicidad y tablero de aforo |

> _Ajusta los nombres a su módulo si el reparto del equipo fue distinto._

---

## Restricciones arquitectónicas (no negociables)

- **100% JavaScript Vanilla.** Prohibido React, Angular, Vue y librerías de PWA o base de datos (Workbox, Dexie, PouchDB, idb).
- **Cero `async` / `await`.** Toda la asincronía con `new Promise()`, `.then()`, `.catch()` y `Promise.all()`.
- **GitHub Pages con rutas relativas (`./`).** Verificable en computadora y en dispositivos móviles físicos (Android e iOS).

---

## Módulos y reparto

### Integrante 1 — Arquitectura base, Cache API e instalabilidad
- App Shell ágil para operación en puerta.
- `manifest.json` completo (`display: standalone`, `start_url: ./index.html`, `scope: ./`, iconos 192/512) + guía manual para iOS.
- Estrategias de caché diferenciadas:
  - **Cache First con TTL**: agenda del evento, salas, proveedores y padrón de asistentes.
  - **Network First con fallback**: métricas globales / tablero.
- Gestión de cuotas con expulsión **FIFO** (30 registros para métricas).
- Captura de `beforeinstallprompt` para botón de instalación propio en Android/Chrome.

### Integrante 2 — Motor de persistencia
- Mini-wrapper promisificado de IndexedDB con Object Stores: `padron_asistentes`, `proveedores_logistica`, `outbox_accesos`, `outbox_logistica_encuestas`.
- Control transaccional (`onupgradeneeded`, `tx.oncomplete`, `tx.onerror`) con estados `pendiente`, `sincronizado`, `duplicado_bloqueado`.

### Integrante 3 — Sincronización y hardware
- Background Sync API (`sync` en `sw.js`), notificación a la interfaz con `postMessage`, respaldo `window.addEventListener('online')` para Safari/iOS.
- `camera-helper.js` (cámara frontal para gafete, trasera para evidencia, con Pre-Permiso ético y `track.stop()`).
- `geo-helper.js` (validación de puerta/muelle de descarga).

### Integrante 4 — Lógica de negocio y tablero
- RN-01 a RN-07: doble check-in, aforo por sala, cupo, entregas de proveedores.
- Tablero resumen de aforo real y satisfacción del evento.

---

## Objetos de negocio y almacenamiento

| Entidad | Atributos clave | Almacenamiento |
|---|---|---|
| **EventosYSalas** | `idEvento`, `nombreEvento`, `fecha`, `sede`, `salas[]` (`idSala`, `cupoMaximo`, `aforoActual`), `puertasAcceso[]` (`latitudRef`, `longitudRef`, `esInteriorSinGPS`) | Cache API (TTL 24 h) + IndexedDB |
| **Asistentes** | `folioBoleto`, `nombreCompleto`, `correo`, `tipoPase`, `fotoCredencialBase64`, `yaIngreso` | Cache API (TTL 12 h) + IndexedDB |
| **ProveedoresLogistica** | `idProveedor`, `empresa`, `contacto`, `recursoEntregado`, `cantidadPactada`, `horaPactada` | Cache API (TTL 24 h) + IndexedDB |
| **RegistroAcceso** | `folioCheckIn`, `folioBoleto`, `idSala`, `timestampIngreso`, `fotoGafeteBase64`, `metodoValidacion`, `estatusSync` | IndexedDB (`outbox_accesos`) |
| **EntregaLogisticaYEvaluacion** | `folioRegistro`, `tipoRegistro`, `idProveedor`, `cantidadRecibida`, `condicionEntrega`, `coordenadasPuerta`, `evidenciaFotoBase64`, `calificacionEstrellas`, `estatusSync` | IndexedDB (`outbox_logistica_encuestas`) |

---

## Reglas de negocio (RN-01 a RN-07)

1. **RN-01** Doble check-in offline: si `yaIngreso === true`, bloquear y alertar hora previa.
2. **RN-02** Aforo máximo por sala: si `aforoActual >= cupoMaximo`, bloquear y sugerir sala alterna.
3. **RN-03** Credencial digital en sitio con cámara frontal (`user`) + consentimiento ético.
4. **RN-04** Validación de zona de descarga: >100 m fuera de `latitudRef/longitudRef` → `fuera_zona_descarga`; interior sin GPS → Plan B manual (andén).
5. **RN-05** Evidencia fotográfica obligatoria en entregas incompletas/dañadas (cámara trasera).
6. **RN-06** Compresión con `<canvas>`: retratos máx. 600 px, logística 800 px, JPEG calidad 0.7.
7. **RN-07** Encuesta kiosco autorreset e inmutabilidad tras `sincronizado`.

---

## Estructura del proyecto

```
eventlogix/
├── index.html              # App Shell
├── manifest.json           # Instalabilidad
├── sw.js                   # Service Worker: cache strategies (I1)
├── css/
│   └── styles.css
├── js/
│   ├── config.js           # Constantes y endpoints
│   └── app.js              # Registro SW, install prompt, nav (I1)
├── icons/                  # 192 / 512 / maskable / apple-touch
└── data/                   # API simulada (fixtures JSON)
```

---

## Ramas

- **main** — snapshot inicial (solo el primer commit, no se toca).
- **dev** — trabajo y pruebas del equipo.

---

## Despliegue en GitHub Pages

Settings → Pages → *Deploy from a branch* → **main** (o la rama que se acuerde) → carpeta **/ (root)**.
URL esperada: `https://kuisser116.github.io/eventlogix/`

---

## Cómo probar en local

```bash
# Servir con Python (necesario: el SW no funciona desde file://)
python3 -m http.server 8080
# Abrir http://localhost:8080
```

Para probar la instalación y el modo offline, sirve por **HTTPS** o `localhost`.
