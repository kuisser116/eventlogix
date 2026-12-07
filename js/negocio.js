(function () {
  'use strict';

  var db = window.EventLogixDB;
  var form = document.getElementById('form-logistica');
  var proveedores = [];
  var puertas = [];
  var evidencia = null;

  function texto(id, valor) { document.getElementById(id).textContent = valor; }

  function llenar(selector, datos, clave, nombre, titulo) {
    var seleccionado = selector.value;
    selector.replaceChildren(new Option(titulo, ''));
    datos.forEach(function (item) { selector.add(new Option(item[nombre], item[clave])); });
    if (datos.some(function (item) { return item[clave] === seleccionado; })) selector.value = seleccionado;
  }

  function proveedorActual() {
    return proveedores.find(function (item) { return item.idProveedor === form.elements.proveedor.value; });
  }

  function detalleProveedor() {
    var proveedor = proveedorActual();
    texto('proveedor-detalle', proveedor ? proveedor.recursoEntregado + ' · Cantidad pactada: ' + proveedor.cantidadPactada + ' · Hora: ' + proveedor.horaPactada : 'Selecciona un proveedor.');
  }

  function cargarCatalogos() {
    return Promise.all([db.obtenerTodos(db.STORES.PROVEEDORES), db.obtenerTodos(db.STORES.EVENTOS)])
      .then(function (datos) {
        proveedores = datos[0];
        puertas = datos[1].reduce(function (lista, evento) { return lista.concat(evento.puertasAcceso || []); }, []);
        llenar(form.elements.proveedor, proveedores, 'idProveedor', 'empresa', 'Selecciona proveedor');
        llenar(form.elements.puerta, puertas, 'idPuerta', 'nombrePuerta', 'Selecciona puerta');
        detalleProveedor();
      }).catch(function () { form.querySelector('output').textContent = 'No se pudieron cargar los proveedores y puertas.'; });
  }

  function linea(contenedor, contenido) {
    var p = document.createElement('p');
    p.textContent = contenido;
    contenedor.appendChild(p);
  }

  function actualizarTablero() {
    var local = document.getElementById('tablero-local');
    return Promise.all([db.obtenerTodos(db.STORES.SALAS), db.obtenerTodos(db.STORES.LOGISTICA)])
      .then(function (datos) {
        var salas = datos[0];
        var encuestas = datos[1].filter(function (r) {
          return r.tipoRegistro === 'encuesta_salida' && r.estatusSync !== 'duplicado_bloqueado' && Number.isInteger(r.calificacionEstrellas) && r.calificacionEstrellas >= 1 && r.calificacionEstrellas <= 5;
        });
        var aforo = salas.reduce(function (total, sala) { return total + sala.aforoActual; }, 0);
        var capacidad = salas.reduce(function (total, sala) { return total + sala.cupoMaximo; }, 0);
        var suma = encuestas.reduce(function (total, encuesta) { return total + encuesta.calificacionEstrellas; }, 0);
        local.replaceChildren();
        if (!salas.length) linea(local, 'No hay salas disponibles en este dispositivo.');
        else {
          linea(local, 'Aforo local: ' + aforo + ' / ' + capacidad);
          salas.forEach(function (sala) { linea(local, sala.nombreSala + ': ' + sala.aforoActual + ' / ' + sala.cupoMaximo); });
        }
        linea(local, 'Encuestas locales: ' + encuestas.length + ' · Satisfacción: ' + (encuestas.length ? (suma / encuestas.length).toFixed(1) + ' / 5' : 'Sin respuestas'));
      }).catch(function () { local.textContent = 'No se pudieron leer los datos locales.'; });
  }

  function actualizarMetricasGlobales() {
    var global = document.getElementById('tablero-global');
    return fetch(window.APP_CONFIG.api.metrics).then(function (response) {
      if (!response.ok) throw new Error('No hay métricas disponibles.');
      return response.json();
    }).then(function (metricas) {
      global.replaceChildren();
      linea(global, 'Aforo: ' + metricas.aforoReal + ' / ' + metricas.capacidadTotal + ' · Check-ins: ' + metricas.checkIns);
      linea(global, 'Encuestas: ' + metricas.encuestas + ' · Satisfacción: ' + metricas.satisfaccionPromedio + ' / 5');
    }).catch(function () { global.textContent = 'Métricas globales no disponibles; se necesita conexión o una copia en caché.'; });
  }

  document.getElementById('btn-acreditar').addEventListener('click', function () {
    var boton = this;
    var folio = document.querySelector('#form-acceso [name="folio"]').value.trim();
    if (!folio) { texto('acreditacion-estado', 'Ingresa un folio para buscar al asistente.'); return; }
    boton.disabled = true;
    db.obtenerRegistro(db.STORES.PADRON, folio).then(function (asistente) {
      if (!asistente) throw new Error('No se encontró el boleto en el padrón local.');
      texto('acreditacion-estado', 'Asistente: ' + asistente.nombreCompleto + '. Solicita su consentimiento para la fotografía.');
      return window.EventLogixCamera.capturarRetrato().then(function (foto) {
        return db.guardarFotoCredencial(folio, foto.base64);
      });
    }).then(function (asistente) {
      texto('acreditacion-estado', 'Fotografía guardada para ' + asistente.nombreCompleto + '.');
    }).catch(function (error) { texto('acreditacion-estado', error.message); })
      .finally(function () { boton.disabled = false; });
  });

  form.elements.proveedor.addEventListener('change', function () {
    evidencia = null;
    texto('evidencia-estado', 'Sin fotografía.');
    detalleProveedor();
  });

  document.getElementById('btn-evidencia').addEventListener('click', function () {
    var boton = this;
    boton.disabled = true;
    window.EventLogixCamera.capturarEvidenciaLogistica().then(function (foto) {
      evidencia = foto.base64;
      texto('evidencia-estado', 'Fotografía capturada.');
    }).catch(function (error) { texto('evidencia-estado', error.message); })
      .finally(function () { boton.disabled = false; });
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var salida = form.querySelector('output');
    var boton = form.querySelector('[type="submit"]');
    var proveedor = proveedorActual();
    var puerta = puertas.find(function (item) { return item.idPuerta === form.elements.puerta.value; });
    var cantidad = Number(form.elements.cantidad.value);
    var condicion = form.elements.condicion.value;
    if (!proveedor || !puerta || form.elements.cantidad.value === '' || !Number.isInteger(cantidad) || cantidad < 0 || ['completa', 'danada'].indexOf(condicion) < 0) {
      salida.textContent = 'Completa los datos de la entrega.';
      return;
    }
    var incompleta = cantidad < proveedor.cantidadPactada;
    if ((incompleta || condicion === 'danada') && !evidencia) {
      salida.textContent = 'Captura evidencia fotográfica para una entrega incompleta o dañada.';
      return;
    }
    var fotoEntrega = evidencia;
    boton.disabled = true;
    window.EventLogixGeo.validarZonaDescarga(puerta).then(function (ubicacion) {
      return db.encolar(db.STORES.LOGISTICA, {
        folioRegistro: crypto.randomUUID(), tipoRegistro: 'entrega_logistica', idProveedor: proveedor.idProveedor,
        cantidadRecibida: cantidad, cantidadPactada: proveedor.cantidadPactada, condicionEntrega: condicion,
        entregaIncompleta: incompleta, idPuerta: puerta.idPuerta, coordenadasPuerta: ubicacion.coordenadasPuerta,
        ubicacion: ubicacion, estatusZona: ubicacion.estatusZona, evidenciaFotoBase64: fotoEntrega, timestampRegistro: Date.now()
      }).then(function () { return ubicacion; });
    }).then(function (ubicacion) {
      form.reset();
      evidencia = null;
      detalleProveedor();
      texto('evidencia-estado', 'Sin fotografía.');
      salida.textContent = 'Entrega guardada en este dispositivo. Pendiente de sincronizar.' + (ubicacion.estatusZona === 'fuera_zona_descarga' ? ' Atención: fuera de la zona de descarga.' : '');
      window.dispatchEvent(new Event('eventlogix:datos'));
      if (window.EventLogixSync) window.EventLogixSync.registrarSync().catch(function () {});
    }).catch(function (error) { salida.textContent = error.message; })
      .finally(function () { boton.disabled = false; });
  });

  window.addEventListener('eventlogix:catalogos', function () { cargarCatalogos(); actualizarTablero(); });
  window.addEventListener('eventlogix:datos', actualizarTablero);
  document.querySelector('[data-target="tablero"]').addEventListener('click', function () { actualizarTablero(); actualizarMetricasGlobales(); });
  cargarCatalogos();
  actualizarTablero();
  actualizarMetricasGlobales();
})();
