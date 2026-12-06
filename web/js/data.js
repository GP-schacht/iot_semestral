/* ============================================================
   Capa de datos — Mining Safety IoT
   ------------------------------------------------------------
   Replica la lógica de seguridad.py del proyecto MicroPython y
   genera datos simulados para la demo. Para conectar datos reales
   basta con usar `crearFuenteDatos({ modo: "http", url: ... })`.

   Contrato de una lectura (JSON):
   {
     "temperatura": 28.5,   // °C o null si el sensor falla
     "humedad": 65.0,       // % o null
     "gas": 22.1,           // índice 0-100 o null
     "luminosidad": 44.0    // índice 0-100 o null
   }
   ============================================================ */

export const CONFIG = Object.freeze({
  UMBRAL_GAS_PRECAUCION: 40,
  UMBRAL_GAS_CRITICO: 70,
  UMBRAL_TEMP_PRECAUCION: 35,
  UMBRAL_TEMP_CRITICA: 45,
  UMBRAL_HUMEDAD_PRECAUCION: 85,
  UMBRAL_LUZ_PRECAUCION: 25,
});

export const NIVELES = Object.freeze(['NORMAL', 'PRECAUCION', 'CRITICO']);

export const DESCRIPCIONES = Object.freeze([
  'Operación normal. Todas las variables están dentro de rango seguro.',
  'Algún sensor supera el umbral de precaución. La ventilación se activa.',
  'Riesgo crítico o sensor inválido. Alarma y ventilación activas (fail-safe).',
]);

/** Devuelve un número finito o null (equivalente a _numero de seguridad.py). */
export function normalizarNumero(valor) {
  if (valor === null || valor === undefined || typeof valor === 'boolean') {
    return null;
  }
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : null;
}

/**
 * Evalúa el nivel de riesgo con la misma lógica que seguridad.py.
 * @param {object} lecturas
 * @param {boolean} emergencia
 * @returns {{nivel:number, nombre:string, ventilacion:number, alarma:number, emergencia:number}}
 */
export function evaluarRiesgo(lecturas, emergencia = false) {
  const datos = lecturas || {};
  const temperatura = normalizarNumero(datos.temperatura);
  const humedad = normalizarNumero(datos.humedad);
  const gas = normalizarNumero(datos.gas);
  const luminosidad = normalizarNumero(datos.luminosidad);

  let nivel;

  if (emergencia || temperatura === null || humedad === null
      || gas === null || luminosidad === null) {
    nivel = 2;
  } else if (gas >= CONFIG.UMBRAL_GAS_CRITICO
      || temperatura >= CONFIG.UMBRAL_TEMP_CRITICA) {
    nivel = 2;
  } else if (gas >= CONFIG.UMBRAL_GAS_PRECAUCION
      || temperatura >= CONFIG.UMBRAL_TEMP_PRECAUCION
      || humedad >= CONFIG.UMBRAL_HUMEDAD_PRECAUCION
      || luminosidad < CONFIG.UMBRAL_LUZ_PRECAUCION) {
    nivel = 1;
  } else {
    nivel = 0;
  }

  return {
    nivel,
    nombre: NIVELES[nivel],
    ventilacion: nivel > 0 ? 1 : 0,
    alarma: nivel === 2 ? 1 : 0,
    emergencia: emergencia ? 1 : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Simulación                                                          */
/* ------------------------------------------------------------------ */

const limite = (valor, minimo, maximo) => Math.min(maximo, Math.max(minimo, valor));
const unDecimal = (valor) => Math.round(valor * 10) / 10;

/**
 * Genera lecturas simuladas con paseo aleatorio y episodios ocasionales
 * de precaución/crítico y fallos de sensor. Pensado para la demo.
 */
export class SimuladorSensores {
  constructor({ intervalo = 2000 } = {}) {
    this.intervalo = intervalo;
    this._timer = null;
    this._base = { temperatura: 28, humedad: 64, gas: 22, luminosidad: 46 };
    this._episodio = null;
  }

  /** Devuelve una lectura nueva (no usa temporizadores). */
  paso() {
    const base = this._base;

    base.temperatura = limite(base.temperatura + (Math.random() * 2 - 1) * 0.5, 23, 33);
    base.humedad = limite(base.humedad + (Math.random() * 2 - 1) * 1.2, 50, 82);
    base.gas = limite(base.gas + (Math.random() * 2 - 1) * 1.6, 14, 35);
    base.luminosidad = limite(base.luminosidad + (Math.random() * 2 - 1) * 3, 25, 75);

    if (!this._episodio && Math.random() < 0.02) {
      const tipo = Math.random() < 0.6 ? 'gas' : 'temperatura';
      const severidad = Math.random() < 0.6 ? 'precaucion' : 'critico';
      this._episodio = {
        tipo,
        severidad,
        restante: 4 + Math.floor(Math.random() * 8),
      };
    }

    const lecturas = {
      temperatura: unDecimal(base.temperatura),
      humedad: unDecimal(base.humedad),
      gas: unDecimal(base.gas),
      luminosidad: unDecimal(base.luminosidad),
    };

    if (this._episodio) {
      const ep = this._episodio;
      if (ep.tipo === 'gas') {
        lecturas.gas = unDecimal(
          ep.severidad === 'critico' ? 72 + Math.random() * 12 : 42 + Math.random() * 8,
        );
      } else {
        lecturas.temperatura = unDecimal(
          ep.severidad === 'critico' ? 46 + Math.random() * 5 : 36 + Math.random() * 3.5,
        );
      }
      ep.restante -= 1;
      if (ep.restante <= 0) this._episodio = null;
    }

    // Fallo de sensor ocasional: exercise el fail-safe.
    if (Math.random() < 0.006) {
      const claves = ['temperatura', 'humedad', 'gas', 'luminosidad'];
      lecturas[claves[Math.floor(Math.random() * claves.length)]] = null;
    }

    return lecturas;
  }

  /** Inicia la emisión periódica. Llama al callback de inmediato. */
  iniciar(callback) {
    this.detener();
    const emitir = () => callback(this.paso());
    emitir();
    this._timer = setInterval(emitir, this.intervalo);
    return this;
  }

  detener() {
    if (this._timer !== null) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }
}

/**
 * Fuente de datos por polling HTTP. Útil cuando exista un backend.
 * Espera que `url` devuelva el contrato de lectura descrito arriba.
 */
export class HttpPollingSource {
  constructor({ url, intervalo = 2000 } = {}) {
    this.url = url;
    this.intervalo = intervalo;
    this._timer = null;
  }

  iniciar(callback) {
    this.detener();
    const emitir = async () => {
      try {
        const respuesta = await fetch(this.url, { cache: 'no-store' });
        if (respuesta.ok) callback(await respuesta.json());
      } catch (error) {
        // Se reintenta en el siguiente ciclo; el panel mantiene el último dato.
      }
    };
    emitir();
    this._timer = setInterval(emitir, this.intervalo);
    return this;
  }

  detener() {
    if (this._timer !== null) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }
}

/** Fábrica: modo "simulado" (demo) o "http" (backend real). */
export function crearFuenteDatos({ modo = 'simulado', intervalo = 2000, url } = {}) {
  if (modo === 'http' && url) return new HttpPollingSource({ url, intervalo });
  return new SimuladorSensores({ intervalo });
}

/**
 * Genera un histórico de demostración terminando en `endMs`.
 * Cada registro incluye la lectura y el estado de riesgo calculado.
 */
export function generarHistorico({ count = 360, intervalMs = 120000, endMs = Date.now() } = {}) {
  const simulador = new SimuladorSensores();
  const registros = [];

  for (let i = count - 1; i >= 0; i -= 1) {
    const timestamp = endMs - i * intervalMs;
    const lecturas = simulador.paso();
    const estado = evaluarRiesgo(lecturas, false);

    registros.push({
      timestamp,
      temperatura: lecturas.temperatura,
      humedad: lecturas.humedad,
      gas: lecturas.gas,
      luminosidad: lecturas.luminosidad,
      nivel: estado.nivel,
      nombre: estado.nombre,
      ventilacion: estado.ventilacion,
      alarma: estado.alarma,
      emergencia: estado.emergencia,
    });
  }

  return registros;
}
