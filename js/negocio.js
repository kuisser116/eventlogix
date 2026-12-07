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

  // Módulo de Lalo: consultar el gafete local y ofrecer alta explícita.
  var acceso = document.getElementById('form-acceso');
  var alta = document.getElementById('form-alta');
  var ofrecerAlta = document.getElementById('ofrecer-alta');
  var credencial = document.getElementById('credencial');
  var buscar = document.getElementById('btn-acreditar');

  function limpiarConsulta() {
    ofrecerAlta.hidden = true;
    alta.hidden = true;
    alta.reset();
    alta.querySelector('output').textContent = '';
    credencial.hidden = true;
    texto('acreditacion-estado', '');
    texto('alerta-duplicado', '');
    acceso.querySelector('output').textContent = '';
  }
  acceso.elements.folio.addEventListener('input', limpiarConsulta);
  acceso.addEventListener('reset', limpiarConsulta);

  function mostrarCredencial(asistente) {
    document.getElementById('credencial-foto').src = asistente.fotoCredencialBase64;
    texto('credencial-nombre', asistente.nombreCompleto);
    texto('credencial-folio', asistente.folioBoleto);
    dibujarCodigo(asistente.folioBoleto);
    credencial.hidden = false;
  }

  // Módulo de Lalo: Code 39 local. Los folios fuera de su alfabeto se codifican en hexadecimal UTF-8.
  function dibujarCodigo(folio) {
    var alfabeto = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%*';
    var patrones = [0x034,0x121,0x061,0x160,0x031,0x130,0x070,0x025,0x124,0x064,
      0x109,0x049,0x148,0x019,0x118,0x058,0x00d,0x10c,0x04c,0x01c,
      0x103,0x043,0x142,0x013,0x112,0x052,0x007,0x106,0x046,0x016,
      0x181,0x0c1,0x1c0,0x091,0x190,0x0d0,0x085,0x184,0x0c4,0x0a8,0x0a2,0x08a,0x02a,0x094];
    var contenido = folio;
    if (folio.startsWith('%') || !/^[A-Z0-9. $/+%\-]+$/.test(folio)) {
      contenido = '%' + Array.from(new TextEncoder().encode(folio), function (byte) {
        return byte.toString(16).padStart(2, '0');
      }).join('').toUpperCase();
    }
    var simbolos = '*' + contenido + '*';
    var canvas = document.getElementById('credencial-codigo');
    canvas.width = 40 + simbolos.length * 32;
    canvas.height = 48;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'black';
    var x = 20;
    for (var c of simbolos) {
      var patron = patrones[alfabeto.indexOf(c)];
      for (var bit = 8; bit >= 0; bit--) {
        var ancho = patron & (1 << bit) ? 6 : 2;
        if (bit % 2 === 0) ctx.fillRect(x, 0, ancho, canvas.height);
        x += ancho;
      }
      x += 2;
    }
  }

  buscar.addEventListener('click', function () {
    var boton = this;
    var folio = document.querySelector('#form-acceso [name="folio"]').value.trim();
    if (!folio) { texto('acreditacion-estado', 'Ingresa un folio para buscar al asistente.'); return; }
    limpiarConsulta();
    boton.disabled = true;
    acceso.elements.folio.readOnly = true;
    db.obtenerRegistro(db.STORES.PADRON, folio).then(function (asistente) {
      if (!asistente) {
        ofrecerAlta.hidden = false;
        texto('acreditacion-estado', 'El folio no está en el padrón local.');
        return;
      }
      if (asistente.fotoCredencialBase64) return asistente;
      texto('acreditacion-estado', 'Asistente: ' + asistente.nombreCompleto + '. Solicita su consentimiento para la fotografía.');
      return window.EventLogixCamera.capturarRetrato().then(function (foto) {
        return db.guardarFotoCredencial(folio, foto.base64);
      });
    }).then(function (asistente) {
      if (asistente && acceso.elements.folio.value.trim() === folio) {
        mostrarCredencial(asistente);
        texto('acreditacion-estado', 'Credencial disponible.');
      }
    }).catch(function (error) { texto('acreditacion-estado', error.message); })
      .finally(function () { boton.disabled = false; acceso.elements.folio.readOnly = false; });
  });

  // Módulo de Lalo: capturar antes de escribir para que cancelar nunca deje un alta parcial.
  ofrecerAlta.addEventListener('click', function () {
    texto('alta-folio', acceso.elements.folio.value.trim());
    alta.hidden = false;
    ofrecerAlta.hidden = true;
    alta.elements.nombre.focus();
  });
  document.getElementById('cancelar-alta').addEventListener('click', function () {
    limpiarConsulta();
    buscar.focus();
  });
  alta.addEventListener('submit', function (evento) {
    evento.preventDefault();
    var boton = alta.querySelector('[type=submit]');
    if (boton.disabled) return;
    var folio = acceso.elements.folio.value.trim();
    var nombre = alta.elements.nombre.value.trim();
    var correo = alta.elements.correo.value.trim();
    boton.disabled = true;
    acceso.elements.folio.readOnly = true;
    window.EventLogixCamera.capturarRetrato().then(function (foto) {
      return db.altaEnSitio(folio, nombre, correo, foto.base64);
    }).then(function (persona) {
      limpiarConsulta();
      mostrarCredencial(persona);
      texto('acreditacion-estado', 'Alta guardada en este dispositivo.');
    }).catch(function (error) {
      alta.querySelector('output').textContent = error.name === 'ConstraintError'
        ? 'El folio ya existe. Busca la credencial para consultarla.' : error.message;
    }).finally(function () { boton.disabled = false; acceso.elements.folio.readOnly = false; });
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
        // Módulo de Lalo: registrar la incidencia y conservar el faltante incluso con daños.
        folioRegistro: crypto.randomUUID(), tipoRegistro: 'recepcion_proveedor', idProveedor: proveedor.idProveedor,
        cantidadRecibida: cantidad, cantidadPactada: proveedor.cantidadPactada,
        condicionEntrega: condicion === 'danada' ? 'danada' : (incompleta ? 'incompleta' : 'completa'),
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
