# EventLogix

**Plataforma PWA de Acreditación, Control de Acceso y Logística de Eventos Masivos**

Asignatura: *Desarrollo de Aplicaciones Web Progresivas (PWA)* · Modalidad: equipo de 4 integrantes · Desarrollo offline-first.

---

## Equipo

| Integrante | Nombre | Responsabilidad |
|---|---|---|
| **Integrante 1** | Sergio Jhoel Garduño Cruz | Arquitectura base, Cache API e instalabilidad |
| **Integrante 2** | Jose Eduardo Casarrubias Aleman | Persistencia con IndexedDB y patrón Outbox |
| **Integrante 3** | Diego Adir Mesino Escobar | Sincronización en segundo plano y módulos de hardware |
| **Integrante 4** | Miguel Angel Sanchez Perez | Lógica de negocio, control de acceso, entregas y tablero |

---

## Restricciones arquitectónicas (no negociables)

- **100% JavaScript Vanilla.** Prohibido React, Angular, Vue y librerías de PWA o base de datos (Workbox, Dexie, PouchDB, idb).
- **Cero `async` / `await`.** Toda la asincronía con `new Promise()`, `.then()`, `.catch()` y `Promise.all()`.
- **GitHub Pages con rutas relativas (`./`).** Verificable en computadora y en dispositivos móviles físicos (Android e iOS).

---

## Módulos y reparto

### Integrante 1 — Sergio Jhoel Garduño Cruz
Arquitectura base, Cache API e instalabilidad:
- App Shell ágil para operación en puerta.
- `manifest.json` completo (`display: standalone`, `start_url: ./index.html`, `scope: ./`, iconos 192/512) + guía manual para iOS.
- Estrategias de caché diferenciadas:
  - **Cache First con TTL**: agenda del evento, salas, proveedores y padrón de asistentes.
  - **Network First con fallback**: métricas globales / tablero.
- Gestión de cuotas con expulsión **FIFO** (30 registros para métricas).
- Captura de `beforeinstallprompt` para botón de instalación propio en Android/Chrome.

### Módulo de Lalo — Integrante 2

Las puertas de demostración en `data/agenda.json` forman parte de este módulo.

El arranque carga el padrón, los proveedores, las salas y el evento desde los JSON que
sirve la PWA. IndexedDB guarda los cuatro catálogos en una transacción y conserva
el ingreso, la foto local y el aforo entre recargas. Para una primera carga
se necesita que los JSON estén disponibles en red o caché.

`js/db-helper.js` expone `EventLogixDB` en la página. El Service Worker
puede cargar el mismo archivo con `importScripts('./js/db-helper.js')` cuando
se integre Background Sync. Estas operaciones devuelven promesas:

| Operación | Contrato |
|---|---|
| `obtenerRegistro(store, clave)` | Devuelve un registro o `undefined`. |
| `obtenerEventoConSalas(idEvento)` | Devuelve los datos del evento, sus puertas y las salas con aforo local. La agenda incluye dos puertas ficticias para pruebas. |
| `registrarAcceso(folioBoleto, idSala)` | Para asistentes ya acreditados con foto. Guarda el acceso, actualiza el padrón e incrementa el aforo en una sola transacción. |
| `obtenerTodos(store)` | Devuelve los registros de un store. |
| `buscarPorIndice(store, indice, clave)` | Devuelve coincidencias, por ejemplo accesos por `folioBoleto`. |
| `encolar(store, registro)` | Guarda un registro nuevo con su folio y estado `pendiente`. Confirma al terminar la transacción. |
| `obtenerPendientes()` | Devuelve `{ accesos, logisticaEncuestas }`, con una lista por cola. |
| `actualizarEstado(store, clave, estado)` | Cambia un pendiente a `sincronizado` o `duplicado_bloqueado`. Repetir la misma confirmación devuelve el registro existente. |

Los nombres de los stores están en `EventLogixDB.STORES`. El índice
`yaIngreso` se consulta con `1` o `0`. El campo de negocio `yaIngreso`
sigue siendo booleano. Los folios de la cola son únicos y los estados
finales quedan protegidos.

La versión 2 incorpora el almacén de eventos y conserva las colas de la versión 1.
El módulo de Lalo permite buscar un folio y elegir **Dar de alta en sitio** si
aún no existe. El alta guarda nombre, correo, pase general y retrato después
de la captura. Busca el folio de nuevo para mostrar su credencial offline con
código de barras Code 39. Un acceso conserva el origen `alta_sitio` o `padron_local`.
Las recepciones nuevas usan `recepcion_proveedor`. Las antiguas de tipo
`entrega_logistica` se siguen sincronizando desde la misma cola.
Puerta registra accesos de asistentes previamente acreditados. Encuesta guarda
la calificación y reinicia el formulario al confirmar la escritura. Tablero
muestra cuántos registros quedan pendientes en cada cola. La acreditación con cámara y la recepción con evidencia se integran con los módulos de hardware; el envío al servidor utiliza el endpoint simulado de sincronización.

### Integrante 3 — Diego Adir Mesino Escobar
Sincronización en segundo plano y módulos de hardware ético (100% Vanilla JS, cero `async`/`await`):

- **Background Sync API y `postMessage` (`sw.js` + `js/app.js`)**:
  - `sw.js` importa `./js/db-helper.js` mediante `importScripts` y atiende el evento `sync` (`tag: 'sync-outbox'`) ejecutando `sincronizarPendientesSW()` dentro de `event.waitUntil(...)` (relanzando errores para reintento automático).
  - Procesa en paralelo ambos Object Stores (`outbox_accesos` y `outbox_logistica_encuestas`) con `Promise.all()`, actualiza estados a `sincronizado` (o `duplicado_bloqueado` ante `409`) y avisa a las pestañas activas vía `notificarClientesActualizacion()` (`tipo: 'OUTBOX_SINCRONIZADO'`).
  - Respaldo condicional exclusivo para navegadores sin `SyncManager` (Safari/iOS) mediante `window.addEventListener('online')` → `sincronizarPendientesFallback()`, expuesto en `window.EventLogixSync` (`registrarSync()`, `sincronizarPendientesFallback()`, `soportaBackgroundSync()`).
  - Envía los registros pendientes por `POST` a la API REST simulada (`https://jsonplaceholder.typicode.com/posts`), configurable en `APP_CONFIG.api.syncEndpoint` y `SYNC_ENDPOINT` en `sw.js`.
- **Cámara ética y compresión (`js/camera-helper.js` → `window.EventLogixCamera`)**:
  - Cero permisos automáticos al arrancar; muestra tarjeta de Pre-Permiso ético (`#permiso-sheet`) antes de invocar `getUserMedia()`.
  - `iniciarCamara(modo)`, `alternarCamara()` y `detenerCamaraActiva()` alternan limpiamente entre cámara frontal (`user`, RN-03) y trasera (`environment`, RN-05) garantizando siempre la liberación previa del sensor con `track.stop()`.
  - Compresión en `<canvas>` oculto (RN-06): máx. **600 px** para retratos (`capturarRetrato()`), **800 px** para logística (`capturarEvidenciaLogistica()`), JPEG calidad `0.7`.
  - Usa `<video id="camera-preview" autoplay playsinline muted>` para compatibilidad con iOS/WebKit.
- **Geolocalización ética y Plan B (`js/geo-helper.js` → `window.EventLogixGeo`)**:
  - Incluye `consultarEstadoPermisoGeo()` (protegido para Safari/iOS), `traducirErrorGeolocalizacion(error)`, `evaluarCalidadSenal(precisionMetros)` (`< 30 m` alta / `>= 30 m` aproximada) y `obtenerUbicacionActual()` con reintento adaptativo de baja precisión.
  - `validarZonaDescarga(puerta)` calcula distancia Haversine respecto a `(latitudRef, longitudRef)`: si supera **100 m** marca `fuera_zona_descarga` (RN-04).
  - Si `esInteriorSinGPS: true`, el permiso está denegado o ocurre `TIMEOUT` / fallo de señal GPS, activa automáticamente el **Plan B manual** (`#geo-planb-sheet`) solicitando el número de andén/puerta física.

### Integrante 4 — Lógica de negocio y tablero

- Acreditación local por folio con fotografía frontal y consentimiento mediante el módulo de cámara.
- Control transaccional de duplicados y aforo, con sugerencia de salas disponibles.
- Recepción de proveedores con cantidad, condición, evidencia obligatoria cuando hay faltantes o daños y validación de zona o andén manual.
- Tablero con aforo y satisfacción locales, separados de las métricas globales simuladas.
- Las entregas se guardan en la cola logística y utilizan la sincronización existente.

---

## Objetos de negocio y almacenamiento

| Entidad | Atributos clave | Almacenamiento |
|---|---|---|
| **EventosYSalas** | `idEvento`, `nombreEvento`, `fecha`, `sede`, `salas[]` (`idSala`, `cupoMaximo`, `aforoActual`), `puertasAcceso[]` (`latitudRef`, `longitudRef`, `esInteriorSinGPS`) | Cache API (TTL 24 h) + IndexedDB |
| **Asistentes** | `folioBoleto`, `nombreCompleto`, `correo`, `tipoPase`, `fotoCredencialBase64`, `yaIngreso` | Cache API (TTL 12 h) + IndexedDB |
| **ProveedoresLogistica** | `idProveedor`, `empresa`, `contacto`, `recursoEntregado`, `cantidadPactada`, `horaPactada` | Cache API (TTL 24 h) + IndexedDB |
| **RegistroAcceso** | `folioCheckIn`, `folioBoleto`, `idSala`, `timestampIngreso`, `fotoGafeteBase64`, `metodoValidacion`, `estatusSync` | IndexedDB (`outbox_accesos`) |
| **EntregaLogisticaYEvaluacion** | `folioRegistro`, `tipoRegistro`, `idProveedor`, `cantidadRecibida`, `condicionEntrega`, `coordenadasPuerta`, `evidenciaFotoBase64`, `calificacionEstrellas`, `estatusSync` | IndexedDB (`outbox_logistica_encuestas`) |

### Esquema de Object Stores (IndexedDB)

| Object Store | keyPath | Índices |
|---|---|---|
| `padron_asistentes` | `folioBoleto` | `nombreCompleto`, `tipoPase`, `yaIngreso` |
| `proveedores_logistica` | `idProveedor` | `empresa`, `horaPactada` |
| `salas` | `idSala` | |
| `eventos` | `idEvento` | — |
| `outbox_accesos` | `folioCheckIn` | `folioBoleto`, `idSala`, `estatusSync` |
| `outbox_logistica_encuestas` | `folioRegistro` | `tipoRegistro`, `idProveedor`, `estatusSync` |

Estados de sincronización: `pendiente`, `sincronizado`, `duplicado_bloqueado`.

---

## Reglas de negocio (RN-01 a RN-07)

1. **RN-01** Doble check-in offline: si `yaIngreso === true`, bloquear y alertar hora previa.
2. **RN-02** Aforo máximo por sala: si `aforoActual >= cupoMaximo`, bloquear y sugerir sala alterna.
3. **RN-03** Credencial digital en sitio con cámara frontal (`user`) + consentimiento ético.
4. **RN-04** Validación de zona de descarga: >100 m fuera de `latitudRef/longitudRef` -> `fuera_zona_descarga`; interior sin GPS -> Plan B manual (andén).
5. **RN-05** Evidencia fotográfica obligatoria en entregas incompletas/dañadas (cámara trasera).
6. **RN-06** Compresión con `<canvas>`: retratos máx. 600 px, logística 800 px, JPEG calidad 0.7.
7. **RN-07** Encuesta kiosco autorreset e inmutabilidad tras `sincronizado`.

---

## Estrategias de caché e instalabilidad (Service Worker)

### App Shell — Cache First
Se precarga en `SHELL_CACHE`: `index.html`, `manifest.json`, CSS, fuentes, iconos y módulos JS (`config.js`, `db-helper.js`, `camera-helper.js`, `geo-helper.js`, `app.js`).

### Datos del evento — Cache First con TTL
`agenda`, `salas`, `proveedores` y `padrón` se guardan en `DATA_CACHE` con sello de tiempo `x-sw-timestamp`:

| Recurso | TTL |
|---|---|
| Agenda | 24 h |
| Salas | 24 h |
| Proveedores | 24 h |
| Padrón de asistentes | 12 h |

Si el dato caduca, va a red; si no hay red, sirve la copia anterior. El **padrón se precarga al instalar** para validar en puerta aunque no haya internet.

### Reportes / tablero — Network First con fallback
Intenta la red primero; si falla, sirve la copia cacheada. La caché dinámica está limitada a **30 registros** con **expulsión FIFO**.

### Gestión de cuotas
Se consulta `navigator.storage.estimate()` para vigilar el uso y se recorta la caché de métricas con FIFO.

### Instalabilidad
- `manifest.json` con `display: standalone`, `start_url: ./index.html`, `scope: ./` e iconos exactos **192×192 y 512×512**.
- Botón propio con `beforeinstallprompt` (Android/Chrome).
- Guía manual en iOS/Safari (Compartir → Agregar a inicio), `apple-touch-icon` y `<video autoplay playsinline muted>` para la cámara.

---

## Cumplimiento — Integrante 1

- [x] App Shell ágil (HTML, CSS, JS, navegación entre vistas).
- [x] `manifest.json` completo (`standalone`, `start_url`, `scope`, iconos 192/512).
- [x] `beforeinstallprompt` → botón de instalación propio.
- [x] Detección iOS + instrucciones manuales + `apple-touch-icon`.
- [x] `<video>` de cámara con `autoplay playsinline muted`.
- [x] Cache First del App Shell con precache de CSS, fuentes, iconos y módulos JS.
- [x] Cache First + TTL para agenda, salas, proveedores y padrón (`x-sw-timestamp`).
- [x] Network First + fallback para métricas, con FIFO de 30 registros.
- [x] Gestión de cuotas con `storage.estimate()`.
- [x] Rutas relativas y despliegue en GitHub Pages.
- [x] 100% Vanilla y cero `async/await`.

---

## Estructura del proyecto

```
eventlogix/
├── index.html              # App Shell
├── components.html         # Catálogo visual del UI kit (referencia)
├── manifest.json           # Instalabilidad
├── sw.js                   # Service Worker: cache strategies (I1)
├── css/
│   ├── fonts.css           # @font-face self-hosted (offline)
│   ├── styles.css          # Sistema visual minimalista
│   └── components.css      # UI kit compartido (botones, chips, alertas...)
├── fonts/                  # Bungee, Press Start 2P, Barlow, Barlow Condensed (woff2)
├── js/
│   ├── config.js           # Constantes y endpoints
│   ├── ui.js               # Helpers de UI (toast, sheet, chips, rating)
│   ├── db-helper.js        # Persistencia IndexedDB y colas (módulo de Lalo)
│   ├── camera-helper.js    # Cámara frontal/trasera, Pre-Permiso ético y compresión canvas (I3)
│   ├── geo-helper.js       # GPS Haversine 100 m, Pre-Permiso ético y Plan B manual (I3)
│   ├── app.js              # Registro SW, install prompt, nav (I1), captura (I2), Sync/HW (I3)
│   └── negocio.js          # Acreditación, logística y tablero (I4)
├── icons/                  # 192 / 512 / maskable / apple-touch
└── data/                   # API simulada (fixtures JSON)
```

### Diseño
Interfaz **minimalista** de una sola columna, pensada para teléfono: fondo crema con un destello de atardecer, mucho aire y cero tarjetas. Tipografía display (Bungee), pixel para etiquetas (Press Start 2P) y condensed (Barlow Condensed / Barlow). Todas las fuentes son **self-hosted** para que se vean igual sin conexión; no se carga nada desde CDNs.

### UI kit compartido

Para que los módulos 2, 3 y 4 solo conecten lógica, el shell deja componentes neutrales:

- **CSS** (`css/components.css`): botones (primario, secundario, ghost, peligro, icono), inputs y buscador, chips de estado, alertas, tarjeta de resultado, listas, calificación con estrellas, stepper, medidor de aforo, marco de cámara y estado vacío.
- **JS** (`js/ui.js`): `UI.openSheet(id)`, `UI.closeSheet(id)`, `UI.toast(msg, {actionText, onAction, duration})`, `UI.setChip(el, estado, texto)` y `UI.rating(container, onChange)`.
- **Catálogo visual:** `components.html` (no forma parte del flujo de la app; es referencia de diseño).

---

## Ramas

- **main** — snapshot inicial (solo el primer commit, no se toca).
- **dev** — trabajo y pruebas del equipo.

---

## Despliegue en GitHub Pages

Publicado desde la rama **dev** (`main` queda como snapshot inicial).

- **URL en vivo:** https://kuisser116.github.io/eventlogix/
- Cada push a `dev` reconstruye el sitio automáticamente.
- Rutas relativas (`./`), por eso funciona bajo `/eventlogix/` sin configuración extra.

---

## Cómo probar en local

```bash
# Servir con Python (necesario: el SW no funciona desde file://)
python3 -m http.server 8080
# Abrir http://localhost:8080
```

Para probar la instalación y el modo offline, sirve por **HTTPS** o `localhost`.
