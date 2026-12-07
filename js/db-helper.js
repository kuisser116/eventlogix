/* Módulo de Lalo — Integrante 2: persistencia offline y patrón Outbox. */
(function (scope) {
  'use strict';

  const DB_NAME = 'eventlogix';
  const DB_VERSION = 2;
  const STORES = Object.freeze({
    PADRON: 'padron_asistentes',
    PROVEEDORES: 'proveedores_logistica',
    SALAS: 'salas',
    EVENTOS: 'eventos',
    ACCESOS: 'outbox_accesos',
    LOGISTICA: 'outbox_logistica_encuestas'
  });
  const SCHEMA = {
    [STORES.PADRON]: ['folioBoleto', 'nombreCompleto', 'tipoPase', 'yaIngreso'],
    [STORES.PROVEEDORES]: ['idProveedor', 'empresa', 'horaPactada'],
    [STORES.SALAS]: ['idSala'],
    [STORES.EVENTOS]: ['idEvento'],
    [STORES.ACCESOS]: ['folioCheckIn', 'folioBoleto', 'idSala', 'estatusSync'],
    [STORES.LOGISTICA]: ['folioRegistro', 'tipoRegistro', 'idProveedor', 'estatusSync']
  };
  const OUTBOXES = [STORES.ACCESOS, STORES.LOGISTICA];

  // Módulo de Lalo: abrir la base y actualizar su esquema.
  function abrirDB() {
    return new Promise(function (resolve, reject) {
      const request = scope.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = function () {
        const db = request.result;
        Object.keys(SCHEMA).forEach(function (nombre) {
          // Módulo de Lalo: conservar catálogos y pendientes durante la migración v1 → v2.
          if (db.objectStoreNames.contains(nombre)) return;
          const [keyPath, ...indices] = SCHEMA[nombre];
          const store = db.createObjectStore(nombre, { keyPath: keyPath });
          indices.forEach(function (indice) {
            // IndexedDB admite números como claves de índice. El registro conserva su booleano.
            store.createIndex(indice, indice === 'yaIngreso' ? 'yaIngresoIndice' : indice);
          });
        });
      };
      request.onsuccess = function () {
        const db = request.result;
        db.onversionchange = function () { db.close(); };
        resolve(db);
      };
      request.onerror = function () { reject(request.error); };
    });
  }

  // Módulo de Lalo: confirmar el resultado cuando IndexedDB completa la transacción.
  function conTransaccion(stores, modo, ejecutar) {
    return abrirDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        let tx;
        try {
          tx = db.transaction(stores, modo);
        } catch (error) {
          db.close();
          reject(error);
          return;
        }

        let resultado;
        let fallo;
        tx.oncomplete = function () {
          db.close();
          resolve(resultado);
        };
        tx.onerror = function (event) { fallo = event.target.error; };
        tx.onabort = function () {
          db.close();
          reject(fallo || tx.error || new Error('Transacción cancelada.'));
        };

        function cancelar(error) {
          fallo = error;
          tx.abort();
        }

        try {
          ejecutar(tx, function (valor) { resultado = valor; }, cancelar);
        } catch (error) {
          cancelar(error);
        }
      });
    });
  }

  // Módulo de Lalo: ejecutar una consulta de solo lectura.
  function consultar(store, leer) {
    return conTransaccion([store], 'readonly', function (tx, resultado) {
      const request = leer(tx.objectStore(store));
      request.onsuccess = function () { resultado(request.result); };
    });
  }

  // Módulo de Lalo: buscar un registro por su clave primaria.
  function obtenerRegistro(store, clave) {
    return consultar(store, function (origen) { return origen.get(clave); });
  }

  // Módulo de Lalo: leer un almacén completo.
  function obtenerTodos(store) {
    return consultar(store, function (origen) { return origen.getAll(); });
  }

  // Módulo de Lalo: consultar coincidencias mediante un índice.
  function buscarPorIndice(store, indice, clave) {
    return consultar(store, function (origen) { return origen.index(indice).getAll(clave); });
  }

  // Módulo de Lalo: guardar los catálogos juntos.
  function cargarCatalogos(padron, proveedores, salas, evento) {
    return conTransaccion([STORES.PADRON, STORES.PROVEEDORES, STORES.SALAS, STORES.EVENTOS], 'readwrite',
      function (tx, resultado, cancelar) {
        cargarCatalogo(tx.objectStore(STORES.PADRON), padron, cancelar);
        cargarCatalogo(tx.objectStore(STORES.PROVEEDORES), proveedores, cancelar);
        cargarCatalogo(tx.objectStore(STORES.SALAS), salas, cancelar);
        if (evento) tx.objectStore(STORES.EVENTOS).put(Object.assign({}, evento, {
          idsSalas: salas.map(function (sala) { return sala.idSala; })
        }));
      });
  }

  // Módulo de Lalo: leer evento, puertas y aforo actual bajo una misma transacción.
  function obtenerEventoConSalas(idEvento) {
    return conTransaccion([STORES.EVENTOS, STORES.SALAS], 'readonly', function (tx, resultado) {
      const req = tx.objectStore(STORES.EVENTOS).get(idEvento);
      req.onsuccess = function () {
        const evento = req.result;
        if (!evento) return;
        evento.salas = [];
        evento.idsSalas.forEach(function (id, i) {
          const sala = tx.objectStore(STORES.SALAS).get(id);
          sala.onsuccess = function () { evento.salas[i] = sala.result; };
        });
        resultado(evento);
      };
    });
  }

  // Módulo de Lalo: actualizar datos base conservando los cambios locales.
  function cargarCatalogo(store, registros, cancelar) {
    if (!Array.isArray(registros)) throw new TypeError('El catálogo debe ser un arreglo.');

    registros.forEach(function (registro) {
      const request = store.get(registro[store.keyPath]);
      request.onsuccess = function () {
        try {
          const previo = request.result;
          // Módulo de Lalo: un alta en sitio conserva su identidad al refrescar el padrón.
          if (store.name === STORES.PADRON && previo && previo.metodoValidacion === 'alta_sitio') return;
          const actualizado = Object.assign({}, previo, registro);

          if (store.name === STORES.PADRON) {
            actualizado.yaIngreso = registro.yaIngreso === true || Boolean(previo && previo.yaIngreso);
            actualizado.yaIngresoIndice = actualizado.yaIngreso ? 1 : 0;
            if (previo && previo.fotoCredencialBase64 && !registro.fotoCredencialBase64) {
              actualizado.fotoCredencialBase64 = previo.fotoCredencialBase64;
            }
            if (previo && previo.timestampIngreso) {
              actualizado.timestampIngreso = previo.timestampIngreso;
            }
          }
          if (store.name === STORES.SALAS && previo) {
            actualizado.aforoActual = previo.aforoActual;
          }
          store.put(actualizado);
        } catch (error) {
          cancelar(error);
        }
      };
    });
  }

  function guardarFotoCredencial(folio, foto) {
    if (!foto || !foto.startsWith('data:image/jpeg')) return Promise.reject(new Error('La fotografía no es válida.'));
    return conTransaccion([STORES.PADRON], 'readwrite', function (tx, resultado, cancelar) {
      const store = tx.objectStore(STORES.PADRON);
      const request = store.get(folio);
      request.onsuccess = function () {
        if (!request.result) return cancelar(new Error('No se encontró el boleto.'));
        const asistente = Object.assign({}, request.result, { fotoCredencialBase64: foto });
        store.put(asistente);
        resultado(asistente);
      };
    });
  }

  // Módulo de Lalo: el alta se confirma con retrato y folio único en una sola escritura.
  function altaEnSitio(folio, nombre, correo, foto) {
    return conTransaccion([STORES.PADRON], 'readwrite', function (tx, resultado) {
      if (!folio.trim() || !nombre.trim() || !correo.trim() || !foto || !foto.startsWith('data:image/jpeg;base64,')) {
        throw new Error('Completa los datos y captura el retrato.');
      }
      const persona = { folioBoleto: folio.trim(), nombreCompleto: nombre.trim(), correo: correo.trim(),
        tipoPase: 'general', metodoValidacion: 'alta_sitio', fotoCredencialBase64: foto,
        yaIngreso: false, yaIngresoIndice: 0 };
      tx.objectStore(STORES.PADRON).add(persona);
      resultado(persona);
    });
  }

  // Módulo de Lalo: insertar un pendiente en su cola.
  function encolar(store, registro) {
    if (!OUTBOXES.includes(store)) return Promise.reject(new Error('Cola inválida.'));
    return conTransaccion([store], 'readwrite', function (tx, resultado) {
      const pendiente = Object.assign({}, registro, { estatusSync: 'pendiente' });
      delete pendiente.fechaSincronizacion;
      // add() impide sobrescribir un folio existente, incluidos los sincronizados.
      const request = tx.objectStore(store).add(pendiente);
      request.onsuccess = function () { resultado(request.result); };
    });
  }

  // Módulo de Lalo: validar y confirmar padrón, sala y acceso como una sola escritura.
  function registrarAcceso(folioBoleto, idSala) {
    return conTransaccion([STORES.PADRON, STORES.SALAS, STORES.ACCESOS], 'readwrite',
      function (tx, resultado, cancelar) {
        const padron = tx.objectStore(STORES.PADRON);
        const salas = tx.objectStore(STORES.SALAS);
        const accesos = tx.objectStore(STORES.ACCESOS);
        const persona = padron.get(folioBoleto);
        const sala = salas.get(idSala);
        const previo = accesos.index('folioBoleto').getAll(folioBoleto);
        previo.onsuccess = function () {
          const asistente = persona.result;
          const destino = sala.result;
          if (!asistente || !destino) return cancelar(new Error('Verifica el boleto y la sala.'));
          const ingreso = previo.result.find(function (r) { return r.estatusSync !== 'duplicado_bloqueado'; });
          if (asistente.yaIngreso || ingreso) {
            const hora = (ingreso && ingreso.timestampIngreso) || asistente.timestampIngreso;
            // Módulo de Lalo: identificar el duplicado para anunciarlo en la interfaz.
            const error = new Error('Ingreso ya registrado' + (hora ? ' a las ' + new Date(hora).toLocaleTimeString() : ' (hora sin registrar en el padrón)') + '.');
            error.name = 'IngresoDuplicado';
            return cancelar(error);
          }
          if (destino.aforoActual >= destino.cupoMaximo) return cancelar(new Error('Sala llena. Selecciona otra sala.'));
          if (!asistente.fotoCredencialBase64) return cancelar(new Error('Primero se requiere la acreditación con fotografía.'));
          const fecha = Date.now();
          const folio = scope.crypto.randomUUID();
          accesos.add({ folioCheckIn: folio, folioBoleto: folioBoleto, idSala: idSala,
            timestampIngreso: fecha, fotoGafeteBase64: asistente.fotoCredencialBase64,
            metodoValidacion: asistente.metodoValidacion === 'alta_sitio' ? 'alta_sitio' : 'padron_local', estatusSync: 'pendiente' });
          padron.put(Object.assign({}, asistente, { yaIngreso: true, yaIngresoIndice: 1, timestampIngreso: fecha }));
          salas.put(Object.assign({}, destino, { aforoActual: destino.aforoActual + 1 }));
          resultado(folio);
        };
      });
  }

  // Módulo de Lalo: recuperar los pendientes de ambas colas.
  function obtenerPendientes() {
    return Promise.all(OUTBOXES.map(function (store) {
      return buscarPorIndice(store, 'estatusSync', 'pendiente');
    })).then(function (colas) {
      return { accesos: colas[0], logisticaEncuestas: colas[1] };
    });
  }

  // Módulo de Lalo: aplicar y proteger el estado final en una transacción.
  function actualizarEstado(store, clave, estado) {
    if (!OUTBOXES.includes(store)) return Promise.reject(new Error('Cola inválida.'));
    if (estado !== 'sincronizado' && estado !== 'duplicado_bloqueado') {
      return Promise.reject(new Error('Estado final inválido.'));
    }

    return conTransaccion([store], 'readwrite', function (tx, resultado, cancelar) {
      const cola = tx.objectStore(store);
      const request = cola.get(clave);
      request.onsuccess = function () {
        const registro = request.result;
        if (!registro) {
          cancelar(new Error('No existe el registro ' + clave + '.'));
          return;
        }
        // Una confirmación repetida devuelve el mismo registro sin volver a escribir.
        if (registro.estatusSync === estado) {
          resultado(registro);
          return;
        }
        if (registro.estatusSync !== 'pendiente') {
          cancelar(new Error('Solo se puede cambiar el estado de un registro pendiente.'));
          return;
        }
        registro.estatusSync = estado;
        if (estado === 'sincronizado') registro.fechaSincronizacion = Date.now();
        cola.put(registro);
        resultado(registro);
      };
    });
  }

  scope.EventLogixDB = Object.freeze({
    STORES: STORES,
    cargarCatalogos: cargarCatalogos,
    obtenerEventoConSalas: obtenerEventoConSalas,
    obtenerRegistro: obtenerRegistro,
    obtenerTodos: obtenerTodos,
    buscarPorIndice: buscarPorIndice,
    encolar: encolar,
    registrarAcceso: registrarAcceso,
    guardarFotoCredencial: guardarFotoCredencial,
    altaEnSitio: altaEnSitio,
    obtenerPendientes: obtenerPendientes,
    actualizarEstado: actualizarEstado
  });
})(globalThis);
