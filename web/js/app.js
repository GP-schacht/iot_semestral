/* ============================================================
   Panel Mining Safety IoT — lógica de la interfaz
   ============================================================ */

import {
  CONFIG,
  DESCRIPCIONES,
  evaluarRiesgo,
  generarHistorico,
  crearFuenteDatos,
  normalizarNumero,
} from './data.js';
import { LineChart } from './charts.js';

// M4: control remoto local mediante API y confirmación del dispositivo.
const parametros = new URLSearchParams(window.location.search);
const modoApi = parametros.get('source') === 'http';
const apiBase = (parametros.get('api') || 'http://127.0.0.1:8000').replace(/\/+$/, '');
let apiDemo = null;
let vistaPublica = false;
let eventosApi = [];
let apiTimer = null;
let controlDisponible = false;
let comandoEnCurso = false;
let sesionActiva = null;
const COMANDOS_REMOTOS = new Set(['VENTILACION_ON','VENTILACION_OFF','AUTO','RESET_EMERGENCIA']);
const esLocal = (host) => ['localhost','127.0.0.1','[::1]'].includes(host);
const controlLocal = (() => {
  try { return esLocal(window.location.hostname) && esLocal(new URL(apiBase).hostname); }
  catch { return false; }
})();
const STORAGE_KEY = 'mining-safety-iot:historial:v1';
const MAX_REGISTROS = 1500;
const PUNTOS_GRAFICA = 240;
const POR_PAGINA = 25;

const FMT_HORA = new Intl.DateTimeFormat('es-PA', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
const FMT_FECHA = new Intl.DateTimeFormat('es-PA', {
  day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const estadoApp = {
  historial: [],
  vivo: null,
  emergencia: false,
  modo: 'AUTO',
  filtroRiesgo: 'todos',
  pagina: 1,
  logsFiltrados: [],
};

let fuente = null;
let charts = null;
let vistaActiva = 'panel';
let guardadoTimer = null;
let toastTimer = null;

document.addEventListener('DOMContentLoaded', iniciar);

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

function iniciar() {
  estadoApp.historial = modoApi ? [] : cargarHistorial();
  estadoApp.vivo = estadoApp.historial[estadoApp.historial.length - 1] || null;

  configurarTabs();
  configurarControles();
  configurarLogs();
  configurarBotonesGlobales();

  const hash = (window.location.hash || '#panel').replace('#', '');
  activarVista(['panel', 'historico', 'logs'].includes(hash) ? hash : 'panel');
  renderTodo();

  if (modoApi) prepararModoApi();
  iniciarFuente();
}

function prepararModoApi() {
  for (const boton of [$('#btn-emergency'), $('#btn-demo'), $('#btn-clear')]) {
    boton.disabled = true;
    boton.title = 'Disponible únicamente en la demostración local de datos ficticios.';
  }
  $('.brand .muted').textContent = controlLocal ? '· API local' : '· Vista pública (solo lectura)';
  $('.footer .muted').textContent = 'Datos desde SQLite · prototipo académico; no usar en minas reales';
  const controles = $('#view-panel .controls');
  const estado = document.createElement('p');
  estado.id = 'estado-comando-api';
  estado.className = 'hint';
  estado.setAttribute('role','status');
  estado.setAttribute('aria-live','polite');
  estado.textContent = controlLocal ? 'Ninguna orden enviada desde esta página.' : 'Los comandos se ejecutan únicamente desde la estación local.';
  controles.after(estado);
  $('#risk-hero').removeAttribute('data-level');
  actualizarControlesApi();
  actualizarBotonEmergencia();
}

function actualizarControlesApi() {
  if (!modoApi) return;
  const habilitado = controlDisponible && !comandoEnCurso;
  for (const boton of $$('[data-command]')) {
    boton.disabled = !habilitado;
    boton.title = habilitado ? 'Enviar orden al dispositivo; este decide si la ejecuta.' :
      'Control no disponible o esperando confirmación.';
  }
  $('#view-panel .layout-2 .card-sub').textContent = comandoEnCurso ? 'Esperando resultado del dispositivo…' :
    controlDisponible ? 'Control remoto MQTT disponible' : (!controlLocal || vistaPublica) ? 'Vista pública: solo lectura' : 'Control remoto no disponible (requiere sesión activa y NTP)';
}

function estadoComando(mensaje, tipo = 'warn') {
  $('#estado-comando-api').textContent = mensaje;
  toast(mensaje, tipo);
}

// Nunca cambia los actuadores en JavaScript ni reenvía un POST automáticamente.
async function enviarComandoApi(nombre) {
  const comando = String(nombre).trim().toUpperCase();
  if (!COMANDOS_REMOTOS.has(comando) || !controlDisponible || comandoEnCurso) return;
  comandoEnCurso = true;
  actualizarControlesApi();
  estadoComando(`${comando}: enviando solicitud…`);
  let cid = null;
  try {
    const res = await fetch(apiBase + '/commands', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({comando}), signal: AbortSignal.timeout(6000), cache: 'no-store'
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      estadoComando(`${comando}: HTTP ${res.status}. ${typeof error.detalle === 'string' ? error.detalle : typeof error.detail === 'string' ? error.detail : 'Solicitud no confirmada.'}`, 'error');
      return;
    }
    const solicitud = await res.json();
    if (res.status !== 202 || typeof solicitud.command_id !== 'string') throw new Error('Respuesta inesperada');
    cid = solicitud.command_id;
    estadoComando(`${comando}: PENDIENTE · esperando confirmación de Wokwi.`);
    const limite = Date.now() + 45000;
    while (Date.now() < limite) {
      try {
        const filas = await leerApi('/commands?limite=100');
        const fila = filas.find(f => f.command_id === cid);
        if (fila && ['ejecutado','rechazado'].includes(fila.resultado)) {
          estadoComando(`${comando}: ${fila.resultado.toUpperCase()} · ${fila.detalle || ''}`, fila.resultado === 'ejecutado' ? 'ok' : 'error');
          return;
        }
      } catch { /* La lectura de estado puede reintentarse; el comando no. */ }
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
    estadoComando(`${comando}: SIN CONFIRMACIÓN todavía. Revisa Últimos eventos o SQLite antes de repetir. ID: ${cid}`, 'warn');
  } catch (error) {
    estadoComando(`${comando}: envío o respuesta no confirmados. Revisa SQLite antes de repetir.`, 'error');
  } finally {
    comandoEnCurso = false;
    actualizarControlesApi();
  }
}

function estadoConexion(texto, conectado) {
  $('#conn-text').textContent = texto;
  $('#conn-dot').classList.toggle('is-live', conectado);
}

async function leerApi(ruta, admitirVacio = false) {
  const respuesta = await fetch(apiBase + ruta, { cache: 'no-store', signal: AbortSignal.timeout(4500) });
  if (admitirVacio && respuesta.status === 404) return null;
  if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
  return respuesta.json();
}

function adaptarLectura(r) {
  const timestamp = Date.parse(r.hora_valida === 1 ? r.ts : r.ts_recibido);
  if (!Number.isFinite(timestamp) || ![0,1,2].includes(r.nivel_riesgo)) throw new Error('Lectura inválida');
  return { ...r, timestamp, nivel: r.nivel_riesgo,
    nombre: ['NORMAL','PRECAUCION','CRITICO'][r.nivel_riesgo] };
}

async function actualizarApi() {
  try {
    const [salud, lecturas, eventos, ultima] = await Promise.all([
      leerApi('/health'), leerApi('/telemetry/history?limite=1000'), leerApi('/events?limite=5'), leerApi('/telemetry/latest', true)
    ]);
    const historial = lecturas.map(adaptarLectura);
    apiDemo = salud.demo === true;
    vistaPublica = salud.solo_lectura === true || !controlLocal;
    sesionActiva = salud.diagnostico?.sesion || null;
    controlDisponible = controlLocal && !apiDemo && salud.mqtt_habilitado === true &&
      salud.diagnostico?.dispositivo_activo === true && salud.diagnostico?.ntp_valido === true && Boolean(sesionActiva);
    actualizarControlesApi();
    $('.brand .muted').textContent = apiDemo ? '· API demo (datos de prueba)' : vistaPublica ? '· Vista pública / SQLite (solo lectura)' : '· API / SQLite';
    $('.footer .muted').textContent = (apiDemo ? 'Datos ficticios de SQLite temporal' : vistaPublica ? 'Datos de SQLite · Solo lectura' : 'Datos de SQLite') + ' · prototipo académico';
    estadoApp.historial = historial;
    estadoApp.vivo = ultima ? adaptarLectura(ultima) : null;
    eventosApi = eventos;
    estadoApp.modo = estadoApp.vivo?.modo || '--';
    estadoApp.emergencia = Boolean(estadoApp.vivo?.emergencia);
    if (!estadoApp.vivo) {
      $('#risk-hero').removeAttribute('data-level');
      $('#risk-name').textContent = '--';
      $('#risk-desc').textContent = 'Sin lecturas en SQLite.';
      for (const id of ['temperatura','humedad','gas','luminosidad']) $('#val-'+id).textContent = '--';
      for (const [id, etiqueta] of [['emergency','Emergencia'],['mode','Modo'],['vent','Ventilación'],['alarm','Alarma']]) {
        $('#pill-'+id).textContent = etiqueta + ': --';
        $('#pill-'+id).removeAttribute('data-state');
      }
      $('#last-update').textContent = '--:--:--';
    }
    renderTodo();
    const vivo = estadoApp.vivo;
    const atrasado = vivo && !apiDemo && (Date.now() - Date.parse(vivo.ts_recibido) > 20000 ||
      (vivo.hora_valida === 1 && Date.now() - vivo.timestamp > 25000));
    estadoConexion(historial.length ? (apiDemo ? 'API demo' : atrasado ? 'API conectada · dato atrasado' : 'API conectada') : 'API sin lecturas', !atrasado);
    $('#last-update').title = 'Hora de la lectura mostrada, no un reloj en vivo';
  } catch (error) {
    controlDisponible = false;
    actualizarControlesApi();
    estadoConexion(estadoApp.vivo ? 'API sin conexión · último dato' : 'API sin conexión', false);
    if (!estadoApp.vivo) $('#risk-desc').textContent = 'No se pudieron obtener datos de la API.';
  } finally {
    apiTimer = setTimeout(actualizarApi, 2000);
  }
}

function iniciarFuente() {
  if (modoApi) { actualizarApi(); return; }
  const params = new URLSearchParams(window.location.search);
  const modo = params.get('source') === 'http' ? 'http' : 'simulado';
  const url = params.get('url') || '';

  fuente = crearFuenteDatos({ modo, url, intervalo: 2000 });
  fuente.iniciar((lecturas) => agregarLectura(lecturas));
}

/* ------------------------------------------------------------------ */
/* Datos y persistencia                                                */
/* ------------------------------------------------------------------ */

function cargarHistorial() {
  try {
    const crudo = localStorage.getItem(STORAGE_KEY);
    if (crudo) {
      const datos = JSON.parse(crudo);
      if (Array.isArray(datos) && datos.length && datos.every(esRegistroValido)) {
        return datos.slice(-MAX_REGISTROS);
      }
    }
  } catch (error) {
    // localStorage no disponible o JSON corrupto: se regenera la demo.
  }
  return generarHistorico({ count: 360, intervalMs: 2 * 60 * 1000, endMs: Date.now() });
}

function esRegistroValido(registro) {
  return registro
    && Number.isFinite(registro.timestamp)
    && Number.isInteger(registro.nivel)
    && registro.nivel >= 0
    && registro.nivel <= 2;
}

function programarGuardado() {
  clearTimeout(guardadoTimer);
  guardadoTimer = setTimeout(guardarHistorial, 700);
}

function guardarHistorial() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(estadoApp.historial));
  } catch (error) {
    // Cuota superada o modo privado: la demo sigue funcionando en memoria.
  }
}

function agregarLectura(lecturas) {
  const riesgo = evaluarRiesgo(lecturas, estadoApp.emergencia);

  // Igual que seguridad.py: el riesgo cancela un MANUAL_OFF.
  if (riesgo.nivel > 0 && estadoApp.modo === 'MANUAL_OFF') {
    estadoApp.modo = 'AUTO';
  }

  const ventilacion = (riesgo.nivel > 0 || estadoApp.modo === 'MANUAL_ON') ? 1 : 0;

  const registro = {
    timestamp: Date.now(),
    temperatura: normalizarNumero(lecturas.temperatura),
    humedad: normalizarNumero(lecturas.humedad),
    gas: normalizarNumero(lecturas.gas),
    luminosidad: normalizarNumero(lecturas.luminosidad),
    nivel: riesgo.nivel,
    nombre: riesgo.nombre,
    ventilacion,
    alarma: riesgo.alarma,
    emergencia: riesgo.emergencia,
  };

  estadoApp.historial.push(registro);
  if (estadoApp.historial.length > MAX_REGISTROS) {
    estadoApp.historial.splice(0, estadoApp.historial.length - MAX_REGISTROS);
  }
  estadoApp.vivo = registro;

  programarGuardado();
  renderLive();
  renderEventos();

  if (vistaActiva === 'historico') renderHistorico();
  if (vistaActiva === 'logs') renderLogs();
}

/** Re-emite el estado actual (para reflejar comandos sin esperar al sensor). */
function emitirEstadoActual() {
  if (!estadoApp.vivo) return;
  agregarLectura({
    temperatura: estadoApp.vivo.temperatura,
    humedad: estadoApp.vivo.humedad,
    gas: estadoApp.vivo.gas,
    luminosidad: estadoApp.vivo.luminosidad,
  });
}

/* ------------------------------------------------------------------ */
/* Navegación                                                          */
/* ------------------------------------------------------------------ */

function configurarTabs() {
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => activarVista(tab.dataset.view));
  });
}

function activarVista(nombre) {
  vistaActiva = nombre;

  $$('.tab').forEach((tab) => tab.classList.toggle('is-active', tab.dataset.view === nombre));
  $$('.view').forEach((vista) => vista.classList.toggle('is-active', vista.id === `view-${nombre}`));

  if (nombre === 'historico') renderHistorico();
  if (nombre === 'logs') renderLogs();

  if (window.location.hash !== `#${nombre}`) {
    window.history.replaceState(null, '', `#${nombre}`);
  }
}

/* ------------------------------------------------------------------ */
/* Controles y comandos                                                */
/* ------------------------------------------------------------------ */

function configurarControles() {
  $$('[data-command]').forEach((boton) => {
    boton.addEventListener('click', () => ejecutarComando(boton.dataset.command));
  });
}

function configurarBotonesGlobales() {
  $('#btn-emergency').addEventListener('click', alternarEmergencia);
  $('#btn-demo').addEventListener('click', regenerarDemo);
}

function alternarEmergencia() {
  if (modoApi) return;
  if (estadoApp.emergencia) {
    ejecutarComando('RESET_EMERGENCIA');
    return;
  }
  if (!estadoApp.vivo) {
    toast('Esperando la primera lectura…', 'warn');
    return;
  }
  estadoApp.emergencia = true;
  emitirEstadoActual();
  toast('Emergencia activada (simulación)', 'error');
}

function ejecutarComando(nombre) {
  if (modoApi) return enviarComandoApi(nombre);
  const comando = String(nombre).trim().toUpperCase();
  const vivo = estadoApp.vivo;

  if (!vivo) {
    toast('Esperando la primera lectura…', 'warn');
    return;
  }

  if (comando === 'VENTILACION_ON') {
    estadoApp.modo = 'MANUAL_ON';
  } else if (comando === 'VENTILACION_OFF') {
    if (vivo.nivel > 0) {
      toast('Rechazado: riesgo ambiental', 'error');
      return;
    }
    estadoApp.modo = 'MANUAL_OFF';
  } else if (comando === 'AUTO') {
    estadoApp.modo = 'AUTO';
  } else if (comando === 'RESET_EMERGENCIA') {
    if (!estadoApp.emergencia) {
      toast('No hay emergencia activa', 'warn');
      return;
    }
    const faltantes = ['temperatura', 'humedad', 'gas', 'luminosidad']
      .some((clave) => vivo[clave] === null || vivo[clave] === undefined);
    if (faltantes) {
      toast('Rechazado: lecturas inválidas', 'error');
      return;
    }
    if (vivo.gas >= CONFIG.UMBRAL_GAS_CRITICO || vivo.temperatura >= CONFIG.UMBRAL_TEMP_CRITICA) {
      toast('Rechazado: riesgo crítico', 'error');
      return;
    }
    estadoApp.emergencia = false;
  } else {
    toast('Comando desconocido', 'error');
    return;
  }

  emitirEstadoActual();
  toast(`Comando ${comando} aplicado`, 'ok');
}

function regenerarDemo() {
  if (modoApi) return;
  if (!window.confirm('¿Regenerar el histórico de demostración? Se reemplazará el actual.')) {
    return;
  }
  estadoApp.historial = generarHistorico({ count: 360, intervalMs: 2 * 60 * 1000, endMs: Date.now() });
  estadoApp.emergencia = false;
  estadoApp.modo = 'AUTO';
  estadoApp.vivo = estadoApp.historial[estadoApp.historial.length - 1] || null;
  estadoApp.pagina = 1;
  guardarHistorial();
  renderTodo();
  toast('Histórico de demostración regenerado', 'ok');
}

/* ------------------------------------------------------------------ */
/* Render: panel en vivo                                               */
/* ------------------------------------------------------------------ */

function renderTodo() {
  renderLive();
  renderEventos();
  if (vistaActiva === 'historico') renderHistorico();
  if (vistaActiva === 'logs') renderLogs();
}

function renderLive() {
  const vivo = estadoApp.vivo;
  if (!vivo) return;

  const hero = $('#risk-hero');
  hero.dataset.level = String(vivo.nivel);
  $('#risk-name').textContent = vivo.nombre;
  $('#risk-desc').textContent = DESCRIPCIONES[vivo.nivel] || '';

  const pillEmergencia = $('#pill-emergency');
  pillEmergencia.textContent = `Emergencia: ${vivo.emergencia ? 'ACTIVA' : 'sin emergencia'}`;
  pillEmergencia.dataset.state = vivo.emergencia ? 'on' : 'off';

  $('#pill-mode').textContent = `Modo: ${estadoApp.modo}`;

  const pillVent = $('#pill-vent');
  pillVent.textContent = `Ventilación: ${vivo.ventilacion ? 'ON' : 'OFF'}`;
  pillVent.dataset.state = vivo.ventilacion ? 'on' : 'off';

  const pillAlarma = $('#pill-alarm');
  pillAlarma.textContent = `Alarma: ${vivo.alarma ? 'ON' : 'OFF'}`;
  pillAlarma.dataset.state = vivo.alarma ? 'on' : 'off';

  actualizarKpi('temperatura', vivo.temperatura, '°C');
  actualizarKpi('humedad', vivo.humedad, '%');
  actualizarKpi('gas', vivo.gas, 'idx');
  actualizarKpi('luminosidad', vivo.luminosidad, 'idx');

  $('#last-update').textContent = FMT_HORA.format(new Date(vivo.timestamp)) + (modoApi && vivo.hora_valida !== 1 ? ' (recepción)' : '');
  if (!modoApi) estadoConexion('En vivo', true);

  actualizarBotonEmergencia();
}

function actualizarKpi(clave, valor, unidad) {
  const card = $(`#kpi-${clave}`);
  const valorEl = $(`#val-${clave}`);
  const unidadEl = $(`#unit-${clave}`);
  if (!card || !valorEl) return;

  const estado = estadoSensor(clave, valor);
  card.dataset.status = estado;

  const valido = valor !== null && valor !== undefined && Number.isFinite(Number(valor));
  valorEl.textContent = valido ? Number(valor).toFixed(1) : '--';
  if (unidadEl) unidadEl.textContent = valido ? unidad : '';
}

function estadoSensor(clave, valor) {
  const numero = normalizarNumero(valor);
  if (numero === null) return 'critico';

  if (clave === 'temperatura') {
    if (numero >= CONFIG.UMBRAL_TEMP_CRITICA) return 'critico';
    if (numero >= CONFIG.UMBRAL_TEMP_PRECAUCION) return 'precaucion';
    return 'ok';
  }
  if (clave === 'gas') {
    if (numero >= CONFIG.UMBRAL_GAS_CRITICO) return 'critico';
    if (numero >= CONFIG.UMBRAL_GAS_PRECAUCION) return 'precaucion';
    return 'ok';
  }
  if (clave === 'humedad') {
    if (numero >= CONFIG.UMBRAL_HUMEDAD_PRECAUCION) return 'precaucion';
    return 'ok';
  }
  if (clave === 'luminosidad') {
    if (numero < CONFIG.UMBRAL_LUZ_PRECAUCION) return 'precaucion';
    return 'ok';
  }
  return 'ok';
}

function actualizarBotonEmergencia() {
  const boton = $('#btn-emergency');
  if (!boton) return;
  if (modoApi) {
    boton.textContent = 'Emergencia desde Wokwi';
    boton.title = 'Pulsa el botón rojo del circuito. Para restablecer, usa Reset emergencia.';
    boton.disabled = true;
    return;
  }

  if (estadoApp.emergencia) {
    boton.textContent = 'Reset emergencia';
    boton.classList.add('is-active');
  } else {
    boton.textContent = 'Simular emergencia';
    boton.classList.remove('is-active');
  }
}

function renderEventos() {
  const lista = $('#event-list');
  if (!lista) return;

  if (modoApi) {
    lista.replaceChildren();
    if (!eventosApi.length) {
      const li = document.createElement('li'); li.className = 'event-empty'; li.textContent = 'Sin eventos aún.'; lista.append(li);
    }
    for (const evento of eventosApi) {
      const li = document.createElement('li'); li.className = 'event-item';
      const hora = document.createElement('span'); hora.className = 'event-time mono';
      const ms = Date.parse(evento.hora_valida === 1 ? evento.ts : evento.ts_recibido);
      hora.textContent = Number.isFinite(ms) ? FMT_HORA.format(new Date(ms)) + (evento.hora_valida !== 1 ? ' (recepción)' : '') : '--';
      const tipo = document.createElement('span'); tipo.className = 'badge'; tipo.textContent = evento.tipo;
      const detalle = document.createElement('span'); detalle.className = 'event-desc'; detalle.textContent = evento.detalle;
      li.append(hora,tipo,detalle); lista.append(li);
    }
    return;
  }
  const ultimos = estadoApp.historial.slice(-5).reverse();
  if (!ultimos.length) {
    lista.innerHTML = '<li class="event-empty">Sin eventos aún.</li>';
    return;
  }

  lista.innerHTML = ultimos.map((registro) => `
    <li class="event-item">
      <span class="event-time mono">${FMT_HORA.format(new Date(registro.timestamp))}</span>
      <span class="badge" data-level="${registro.nivel}">${registro.nombre}</span>
      <span class="event-desc">T ${formatear(registro.temperatura)} °C · Gas ${formatear(registro.gas)} · Luz ${formatear(registro.luminosidad)}</span>
    </li>
  `).join('');
}

/* ------------------------------------------------------------------ */
/* Render: histórico                                                   */
/* ------------------------------------------------------------------ */

function renderHistorico() {
  asegurarCharts();

  const historial = estadoApp.historial;
  const puntos = historial.slice(-PUNTOS_GRAFICA);

  charts.temperatura.setData(puntos.map((r) => ({ timestamp: r.timestamp, value: r.temperatura })));
  charts.humedad.setData(puntos.map((r) => ({ timestamp: r.timestamp, value: r.humedad })));
  charts.gas.setData(puntos.map((r) => ({ timestamp: r.timestamp, value: r.gas })));
  charts.luminosidad.setData(puntos.map((r) => ({ timestamp: r.timestamp, value: r.luminosidad })));

  const vivo = estadoApp.vivo;
  $('#chart-temp-now').textContent = textoUnidad(vivo && vivo.temperatura, '°C');
  $('#chart-humidity-now').textContent = textoUnidad(vivo && vivo.humedad, '%');
  $('#chart-gas-now').textContent = textoUnidad(vivo && vivo.gas, 'idx');
  $('#chart-light-now').textContent = textoUnidad(vivo && vivo.luminosidad, 'idx');

  renderResumen(historial);
}

function asegurarCharts() {
  if (charts) return;

  charts = {
    temperatura: new LineChart($('#chart-temp'), {
      color: '#fb7185',
      thresholds: [
        { value: CONFIG.UMBRAL_TEMP_PRECAUCION, color: 'rgba(245, 158, 11, 0.8)' },
        { value: CONFIG.UMBRAL_TEMP_CRITICA, color: 'rgba(239, 68, 68, 0.8)' },
      ],
    }),
    humedad: new LineChart($('#chart-humidity'), {
      color: '#38bdf8',
      thresholds: [{ value: CONFIG.UMBRAL_HUMEDAD_PRECAUCION, color: 'rgba(245, 158, 11, 0.8)' }],
    }),
    gas: new LineChart($('#chart-gas'), {
      color: '#a3e635',
      thresholds: [
        { value: CONFIG.UMBRAL_GAS_PRECAUCION, color: 'rgba(245, 158, 11, 0.8)' },
        { value: CONFIG.UMBRAL_GAS_CRITICO, color: 'rgba(239, 68, 68, 0.8)' },
      ],
    }),
    luminosidad: new LineChart($('#chart-light'), {
      color: '#fbbf24',
      thresholds: [{ value: CONFIG.UMBRAL_LUZ_PRECAUCION, color: 'rgba(245, 158, 11, 0.8)' }],
    }),
  };
}

function renderResumen(historial) {
  const total = historial.length;
  const conteo = [0, 0, 0];
  historial.forEach((registro) => {
    if (registro.nivel >= 0 && registro.nivel <= 2) conteo[registro.nivel] += 1;
  });

  const rango = total
    ? `${FMT_FECHA.format(new Date(historial[0].timestamp))} → ${FMT_FECHA.format(new Date(historial[total - 1].timestamp))}`
    : '--';
  $('#stats-rango').textContent = total ? `${total} registros · ${rango}` : 'Sin registros';

  $('#summary-grid').innerHTML = `
    <article class="card summary">
      <span class="summary-label">Registros</span>
      <strong class="summary-value">${total}</strong>
      <span class="summary-foot">en el histórico</span>
    </article>
    <article class="card summary summary-normal">
      <span class="summary-label">Normal</span>
      <strong class="summary-value">${conteo[0]}</strong>
      <span class="summary-foot">${porcentaje(conteo[0], total)}</span>
    </article>
    <article class="card summary summary-precaucion">
      <span class="summary-label">Precaución</span>
      <strong class="summary-value">${conteo[1]}</strong>
      <span class="summary-foot">${porcentaje(conteo[1], total)}</span>
    </article>
    <article class="card summary summary-critico">
      <span class="summary-label">Crítico</span>
      <strong class="summary-value">${conteo[2]}</strong>
      <span class="summary-foot">${porcentaje(conteo[2], total)}</span>
    </article>
  `;

  const variables = [
    ['Temperatura (°C)', 'temperatura'],
    ['Humedad (%)', 'humedad'],
    ['Gas (índice)', 'gas'],
    ['Luminosidad (índice)', 'luminosidad'],
  ];

  const filas = variables.map(([etiqueta, clave]) => {
    const valores = historial
      .map((registro) => registro[clave])
      .filter((valor) => Number.isFinite(valor));

    if (!valores.length) {
      return `<tr><td>${etiqueta}</td><td colspan="4" class="muted">Sin datos válidos</td></tr>`;
    }

    const minimo = Math.min(...valores);
    const maximo = Math.max(...valores);
    const promedio = valores.reduce((suma, valor) => suma + valor, 0) / valores.length;

    return `<tr>
      <td>${etiqueta}</td>
      <td class="mono">${minimo.toFixed(1)}</td>
      <td class="mono">${maximo.toFixed(1)}</td>
      <td class="mono">${promedio.toFixed(1)}</td>
      <td class="mono">${valores.length}</td>
    </tr>`;
  }).join('');

  $('#stats-table').innerHTML = `
    <thead><tr><th>Variable</th><th>Mín</th><th>Máx</th><th>Promedio</th><th>Válidos</th></tr></thead>
    <tbody>${filas}</tbody>
  `;
}

/* ------------------------------------------------------------------ */
/* Render: logs                                                        */
/* ------------------------------------------------------------------ */

function configurarLogs() {
  $('#filter-risk').addEventListener('change', (evento) => {
    estadoApp.filtroRiesgo = evento.target.value;
    estadoApp.pagina = 1;
    renderLogs();
  });

  $('#prev-page').addEventListener('click', () => {
    if (estadoApp.pagina > 1) {
      estadoApp.pagina -= 1;
      renderLogs();
    }
  });

  $('#next-page').addEventListener('click', () => {
    estadoApp.pagina += 1;
    renderLogs();
  });

  $('#btn-export').addEventListener('click', exportarCsv);
  $('#btn-clear').addEventListener('click', borrarHistorial);
}

function renderLogs() {
  let filas = estadoApp.historial.slice().reverse();
  if (estadoApp.filtroRiesgo !== 'todos') {
    filas = filas.filter((registro) => String(registro.nivel) === String(estadoApp.filtroRiesgo));
  }

  const total = filas.length;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  estadoApp.pagina = Math.min(Math.max(1, estadoApp.pagina), paginas);

  const inicio = (estadoApp.pagina - 1) * POR_PAGINA;
  const pagina = filas.slice(inicio, inicio + POR_PAGINA);
  estadoApp.logsFiltrados = filas;

  const cuerpo = $('#logs-body');
  if (!pagina.length) {
    cuerpo.innerHTML = '<tr><td colspan="9" class="empty-cell">Sin registros para este filtro.</td></tr>';
  } else {
    cuerpo.innerHTML = pagina.map((registro) => `
      <tr>
        <td class="mono">${FMT_FECHA.format(new Date(registro.timestamp))}${modoApi && registro.hora_valida !== 1 ? " (recepción)" : ""}</td>
        <td><span class="badge" data-level="${registro.nivel}">${registro.nombre}</span></td>
        <td class="mono">${formatear(registro.temperatura)}</td>
        <td class="mono">${formatear(registro.humedad)}</td>
        <td class="mono">${formatear(registro.gas)}</td>
        <td class="mono">${formatear(registro.luminosidad)}</td>
        <td>${registro.ventilacion ? 'ON' : 'OFF'}</td>
        <td>${registro.alarma ? 'ON' : 'OFF'}</td>
        <td>${registro.emergencia ? 'ON' : 'OFF'}</td>
      </tr>
    `).join('');
  }

  $('#page-info').textContent = `Página ${estadoApp.pagina} de ${paginas} · ${total} registros`;
  $('#prev-page').disabled = estadoApp.pagina <= 1;
  $('#next-page').disabled = estadoApp.pagina >= paginas;
}

function exportarCsv() {
  const filas = vistaActiva === 'logs' ? estadoApp.logsFiltrados : estadoApp.historial;
  if (!filas.length) {
    toast('No hay registros para exportar', 'warn');
    return;
  }

  const encabezado = [
    'Fecha/hora', ...(modoApi ? ['Origen fecha'] : []), 'Riesgo', 'Temperatura (C)', 'Humedad (%)',
    'Gas (indice)', 'Luminosidad (indice)', 'Ventilacion', 'Alarma', 'Emergencia',
  ];

  const lineas = [encabezado.join(',')];
  filas.forEach((registro) => {
    lineas.push([
      new Date(registro.timestamp).toISOString(),
      ...(modoApi ? [registro.hora_valida === 1 ? "captura" : "recepcion"] : []),
      registro.nombre,
      csvValor(registro.temperatura),
      csvValor(registro.humedad),
      csvValor(registro.gas),
      csvValor(registro.luminosidad),
      registro.ventilacion ? 'ON' : 'OFF',
      registro.alarma ? 'ON' : 'OFF',
      registro.emergencia ? 'ON' : 'OFF',
    ].join(','));
  });

  const blob = new Blob([`\ufeff${lineas.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = `mining-safety-logs-${fechaArchivo()}.csv`;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  toast(`${filas.length} registros exportados`, 'ok');
}

function borrarHistorial() {
  if (modoApi) return;
  if (!window.confirm('¿Borrar todo el historial guardado? Esta acción no se puede deshacer.')) {
    return;
  }
  estadoApp.historial = [];
  estadoApp.pagina = 1;
  estadoApp.logsFiltrados = [];
  guardarHistorial();
  renderTodo();
  toast('Historial borrado', 'ok');
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function formatear(valor) {
  if (valor === null || valor === undefined) return '--';
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero.toFixed(1) : '--';
}

function textoUnidad(valor, unidad) {
  if (valor === null || valor === undefined) return '--';
  const numero = Number(valor);
  return Number.isFinite(numero) ? `${numero.toFixed(1)} ${unidad}` : '--';
}

function csvValor(valor) {
  if (valor === null || valor === undefined) return '';
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero.toFixed(1) : '';
}

function porcentaje(parte, total) {
  if (!total) return '0 %';
  return `${((parte / total) * 100).toFixed(1)} %`;
}

function fechaArchivo() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function toast(mensaje, tipo = 'ok') {
  const elemento = $('#toast');
  if (!elemento) return;
  elemento.textContent = mensaje;
  elemento.dataset.type = tipo;
  elemento.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elemento.classList.remove('is-visible'), 2800);
}
