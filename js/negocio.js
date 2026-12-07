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
    texto('proveedor-detalle', proveedor ? proveedor.recursoEntregado + ' · Hora pactada: ' + proveedor.horaPactada : 'Selecciona un proveedor.');
    texto('cantidad-pactada', proveedor ? String(proveedor.cantidadPactada) : '—');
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

  function cifra(etiqueta, valor) {
    var article = document.createElement('article');
    article.className = 'card stat';
    var label = document.createElement('span');
    label.className = 'result-sub';
    label.textContent = etiqueta;
    var strong = document.createElement('strong');
    strong.textContent = valor;
    article.appendChild(label);
    article.appendChild(strong);
    return article;
  }

  function filaSala(sala) {
    var pct = sala.cupoMaximo ? Math.round((sala.aforoActual / sala.cupoMaximo) * 100) : 0;
    var bloque = document.createElement('div');
    bloque.className = 'stack';
    var fila = document.createElement('div');
    fila.className = 'row';
    var nombre = document.createElement('span');
    nombre.className = 'grow';
    nombre.textContent = sala.nombreSala;
    var ratio = document.createElement('span');
    ratio.className = 'result-sub';
    ratio.textContent = sala.aforoActual + '/' + sala.cupoMaximo + (pct >= 100 ? ' · Llena' : '');
    fila.appendChild(nombre);
    fila.appendChild(ratio);
    var meter = document.createElement('div');
    meter.className = 'meter';
    var fill = document.createElement('div');
    fill.className = 'meter-fill' + (pct >= 100 ? ' is-danger' : (pct >= 85 ? ' is-warn' : ''));
    fill.style.width = Math.min(pct, 100) + '%';
    meter.appendChild(fill);
    bloque.appendChild(fila);
    bloque.appendChild(meter);
    return bloque;
  }

  function parCifras(izquierda, derecha) {
    var par = document.createElement('div');
    par.className = 'pair';
    par.appendChild(izquierda);
    par.appendChild(derecha);
    return par;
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
        local.appendChild(parCifras(
          cifra('Ocupación', salas.length ? aforo + ' / ' + capacidad : 'Sin salas'),
          cifra('Satisfacción', encuestas.length ? (suma / encuestas.length).toFixed(1) + ' / 5' : 'Sin respuestas')
        ));
        if (!salas.length) {
          var vacio = document.createElement('p');
          vacio.className = 'result-sub';
          vacio.textContent = 'No hay salas disponibles en este dispositivo.';
          local.appendChild(vacio);
        } else {
          salas.forEach(function (sala) { local.appendChild(filaSala(sala)); });
        }
        pintarSala();
        pintarAccesos();
      }).catch(function () { local.textContent = 'No se pudieron leer los datos locales.'; });
  }

  function actualizarMetricasGlobales() {
    var global = document.getElementById('tablero-global');
    return fetch(window.APP_CONFIG.api.metrics).then(function (response) {
      if (!response.ok) throw new Error('No hay métricas disponibles.');
      return response.json();
    }).then(function (metricas) {
      global.replaceChildren();
      global.appendChild(parCifras(
        cifra('Aforo', metricas.aforoReal + ' / ' + metricas.capacidadTotal),
        cifra('Satisfacción', metricas.satisfaccionPromedio + ' / 5')
      ));
      var detalle = document.createElement('p');
      detalle.className = 'result-sub';
      detalle.textContent = 'Check-ins: ' + metricas.checkIns + ' · Encuestas: ' + metricas.encuestas;
      global.appendChild(detalle);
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
    var alertaSala = document.getElementById('alerta-sala');
    if (alertaSala) alertaSala.hidden = true;
  }
  acceso.elements.folio.addEventListener('input', limpiarConsulta);
  acceso.addEventListener('reset', function () {
    limpiarConsulta();
    window.setTimeout(pintarSala, 0);
  });

  function mostrarModo(modo) {
    var validar = modo !== 'alta';
    document.getElementById('panel-validar').hidden = !validar;
    document.getElementById('panel-alta').hidden = validar;
    document.getElementById('tab-validar').setAttribute('aria-selected', validar ? 'true' : 'false');
    document.getElementById('tab-alta').setAttribute('aria-selected', validar ? 'false' : 'true');
  }

  function abrirAlta() {
    var folio = acceso.elements.folio.value.trim();
    mostrarModo('alta');
    if (!folio) {
      alta.hidden = true;
      ofrecerAlta.hidden = true;
      texto('alta-ayuda', 'Escribe el folio en Validar boleto.');
      return;
    }
    texto('alta-ayuda', 'Pase general para un folio que no está en el padrón.');
    texto('alta-folio', folio);
    ofrecerAlta.hidden = true;
    alta.hidden = false;
    alta.elements.nombre.focus();
  }

  function pintarSala() {
    var selector = document.querySelector('select[name="sala"]');
    if (!selector) return;
    db.obtenerTodos(db.STORES.SALAS).then(function (salas) {
      var sala = salas.find(function (item) { return item.idSala === selector.value; });
      var cupo = document.getElementById('sala-cupo');
      var pctEl = document.getElementById('sala-pct');
      var fill = document.getElementById('sala-meter');
      if (!sala || !cupo || !pctEl || !fill) {
        if (cupo) cupo.textContent = '—';
        if (pctEl) pctEl.textContent = 'Elige una sala';
        if (fill) fill.style.width = '0%';
        return;
      }
      var pct = sala.cupoMaximo ? Math.round((sala.aforoActual / sala.cupoMaximo) * 100) : 0;
      cupo.textContent = sala.aforoActual + ' / ' + sala.cupoMaximo;
      pctEl.textContent = pct + '% ocupado';
      fill.style.width = Math.min(pct, 100) + '%';
      fill.classList.toggle('is-danger', pct >= 100);
      fill.classList.toggle('is-warn', pct >= 85 && pct < 100);
    }).catch(function () {});
  }

  function pintarAccesos() {
    var lista = document.getElementById('accesos-recientes');
    if (!lista) return;
    db.obtenerTodos(db.STORES.ACCESOS).then(function (accesos) {
      lista.replaceChildren();
      var recientes = accesos.slice().sort(function (a, b) {
        return (b.timestampIngreso || 0) - (a.timestampIngreso || 0);
      }).slice(0, 5);
      if (!recientes.length) {
        var vacio = document.createElement('li');
        vacio.className = 'list-sub';
        vacio.textContent = 'Todavía no hay accesos en este dispositivo.';
        lista.appendChild(vacio);
        return;
      }
      recientes.forEach(function (acceso) {
        var item = document.createElement('li');
        item.className = 'list-item';
        var cuerpo = document.createElement('div');
        cuerpo.className = 'list-main';
        var titulo = document.createElement('p');
        titulo.className = 'list-title';
        titulo.textContent = acceso.folioBoleto;
        var sub = document.createElement('p');
        sub.className = 'list-sub';
        sub.textContent = acceso.timestampIngreso ? new Date(acceso.timestampIngreso).toLocaleTimeString() : 'Sin hora';
        cuerpo.appendChild(titulo);
        cuerpo.appendChild(sub);
        var chip = document.createElement('span');
        var sincronizado = acceso.estatusSync === 'sincronizado';
        chip.className = 'chip ' + (sincronizado ? 'chip-ok' : 'chip-sync');
        chip.textContent = sincronizado ? 'Sincronizado' : 'Pendiente';
        item.appendChild(cuerpo);
        item.appendChild(chip);
        lista.appendChild(item);
      });
    }).catch(function () {});
  }

  document.getElementById('tab-validar').addEventListener('click', function () { mostrarModo('validar'); });
  document.getElementById('tab-alta').addEventListener('click', abrirAlta);
  document.querySelector('select[name="sala"]').addEventListener('change', pintarSala);
  Array.prototype.forEach.call(document.querySelectorAll('[data-folio]'), function (boton) {
    boton.addEventListener('click', function () {
      acceso.elements.folio.value = boton.getAttribute('data-folio');
      acceso.elements.folio.dispatchEvent(new Event('input'));
      acceso.elements.folio.focus();
    });
  });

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
        texto('acreditacion-estado', 'El folio no está en el padrón local.');
        abrirAlta();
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
  ofrecerAlta.addEventListener('click', abrirAlta);
  document.getElementById('cancelar-alta').addEventListener('click', function () {
    limpiarConsulta();
    mostrarModo('validar');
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

  var capturaEnCurso = false;

  function hayFaltante() {
    var proveedor = proveedorActual();
    var cantidad = Number(form.elements.cantidad.value);
    return Boolean(proveedor) && form.elements.cantidad.value !== '' && Number.isInteger(cantidad) && cantidad < proveedor.cantidadPactada;
  }

  function incidenciaVisible() {
    var condicion = form.elements.condicion.value;
    return condicion === 'incompleta' || condicion === 'danada' || hayFaltante();
  }

  function solicitarEvidencia() {
    if (capturaEnCurso) return;
    var boton = document.getElementById('btn-evidencia');
    capturaEnCurso = true;
    boton.disabled = true;
    window.EventLogixCamera.capturarEvidenciaLogistica().then(function (foto) {
      evidencia = foto.base64;
      texto('evidencia-estado', 'Fotografía capturada.');
      boton.textContent = 'Repetir evidencia';
    }).catch(function (error) { texto('evidencia-estado', error.message); })
      .finally(function () { capturaEnCurso = false; boton.disabled = false; });
  }

  function actualizarEvidencia(abrirCamara) {
    var bloque = document.getElementById('bloque-evidencia');
    var visible = incidenciaVisible();
    bloque.hidden = !visible;
    if (!visible) return;
    if (abrirCamara && !evidencia) solicitarEvidencia();
  }

  form.elements.proveedor.addEventListener('change', function () {
    evidencia = null;
    texto('evidencia-estado', 'Sin fotografía.');
    document.getElementById('btn-evidencia').textContent = 'Capturar evidencia';
    detalleProveedor();
    actualizarEvidencia(false);
  });
  form.elements.condicion.addEventListener('change', function () {
    var condicion = form.elements.condicion.value;
    actualizarEvidencia(condicion === 'incompleta' || condicion === 'danada');
  });
  form.elements.cantidad.addEventListener('input', function () { actualizarEvidencia(false); });

  document.getElementById('btn-evidencia').addEventListener('click', solicitarEvidencia);

  function mensajeZona(ubicacion) {
    if (!ubicacion) return '';
    if (ubicacion.metodo === 'manual' || ubicacion.estatusZona === 'plan_b_manual') {
      return ' Ubicación por Plan B' + (ubicacion.andenManual ? ': ' + ubicacion.andenManual : '') + '.';
    }
    if (ubicacion.estatusZona === 'fuera_zona_descarga') {
      return ' Quedó fuera de la zona de descarga (' + Math.round(ubicacion.distanciaMetros) + ' m).';
    }
    if (typeof ubicacion.distanciaMetros === 'number') {
      return ' En zona, a ' + Math.round(ubicacion.distanciaMetros) + ' m de la puerta.';
    }
    return ' En zona.';
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var salida = form.querySelector('output');
    var boton = form.querySelector('[type="submit"]');
    var proveedor = proveedorActual();
    var puerta = puertas.find(function (item) { return item.idPuerta === form.elements.puerta.value; });
    var cantidad = Number(form.elements.cantidad.value);
    var condicion = form.elements.condicion.value;
    if (!proveedor || !puerta || form.elements.cantidad.value === '' || !Number.isInteger(cantidad) || cantidad < 0 || ['completa', 'incompleta', 'danada'].indexOf(condicion) < 0) {
      salida.textContent = 'Completa los datos de la entrega.';
      return;
    }
    var faltante = cantidad < proveedor.cantidadPactada;
    var condicionGuardada = (faltante && condicion === 'completa') ? 'incompleta' : condicion;
    if ((condicionGuardada === 'incompleta' || condicionGuardada === 'danada') && !evidencia) {
      actualizarEvidencia(false);
      salida.textContent = 'Captura evidencia fotográfica para una entrega incompleta o dañada.';
      return;
    }
    var fotoEntrega = evidencia;
    boton.disabled = true;
    window.EventLogixGeo.validarZonaDescarga(puerta).then(function (ubicacion) {
      return db.encolar(db.STORES.LOGISTICA, {
        folioRegistro: crypto.randomUUID(), tipoRegistro: 'recepcion_proveedor', idProveedor: proveedor.idProveedor,
        cantidadRecibida: cantidad, cantidadPactada: proveedor.cantidadPactada,
        condicionEntrega: condicionGuardada,
        entregaIncompleta: faltante, idPuerta: puerta.idPuerta, coordenadasPuerta: ubicacion.coordenadasPuerta,
        ubicacion: ubicacion, estatusZona: ubicacion.estatusZona, evidenciaFotoBase64: fotoEntrega, timestampRegistro: Date.now()
      }).then(function () { return ubicacion; });
    }).then(function (ubicacion) {
      form.reset();
      evidencia = null;
      detalleProveedor();
      document.getElementById('bloque-evidencia').hidden = true;
      document.getElementById('btn-evidencia').textContent = 'Capturar evidencia';
      texto('evidencia-estado', 'Sin fotografía.');
      salida.textContent = 'Entrega guardada en este dispositivo. Pendiente de sincronizar.' + mensajeZona(ubicacion);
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
