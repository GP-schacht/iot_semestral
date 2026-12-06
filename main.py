# ==================================================
# Mining Safety IoT - DS8
# Integracion M1 + M2 (sensores, riesgo, actuadores,
# display y boton de emergencia)
# Raspberry Pi Pico W - MicroPython
#
# Ejecutar en la placa: main.py
# Ejecutar en PC (sin hardware): python main.py
#   -> detecta la ausencia de `machine` y usa sensores simulados.
# ==================================================

import asyncio
import os
import sys


# --------------------------------------------------
# Rutas: localizar los modulos de M1
# --------------------------------------------------
try:
    RAIZ = os.path.dirname(os.path.abspath(__file__))
except Exception:
    RAIZ = ""

M1_DIR = RAIZ + "/M1_Hardware_Sensores" if RAIZ else "M1_Hardware_Sensores"
if M1_DIR not in sys.path:
    sys.path.insert(0, M1_DIR)

try:
    from config import SENSOR_MS
except ImportError:
    SENSOR_MS = 2000

# --------------------------------------------------
# Sensores de M1 (o simulacion si no hay hardware)
# --------------------------------------------------
try:
    from sensores import Sensores
    MODO_HARDWARE = True
except ImportError:
    MODO_HARDWARE = False

    class Sensores:
        """Sustituto de M1 para ejecutar el sistema en PC.

        Recorre un guion de escenarios para ejercitar los cuatro niveles
        de la logica de seguridad sin hardware fisico.
        """

        _ESCENARIOS = (
            {"temperatura": 28.5, "humedad": 65.0,
             "gas": 20.0, "luminosidad": 40.0},
            {"temperatura": 33.0, "humedad": 70.0,
             "gas": 45.0, "luminosidad": 20.0},
            {"temperatura": 47.0, "humedad": 75.0,
             "gas": 85.0, "luminosidad": 10.0},
            {"temperatura": 30.0, "humedad": 60.0,
             "gas": 30.0, "luminosidad": 50.0},
            {"temperatura": None, "humedad": None,
             "gas": None, "luminosidad": None},
        )

        def __init__(self):
            self.sensor_ms = SENSOR_MS
            self._indice = 0

        def leer(self):
            datos = dict(self._ESCENARIOS[
                self._indice % len(self._ESCENARIOS)
            ])
            self._indice += 1
            return datos


# --------------------------------------------------
# Modulos de M2 (singletons configurados por config.py)
# --------------------------------------------------
from seguridad import seguridad
from actuadores import actuadores
from display import pantalla
from emergencia import boton


try:
    _sleep_ms = asyncio.sleep_ms
except AttributeError:
    async def _sleep_ms(ms):
        await asyncio.sleep(ms / 1000)


# Ultimas lecturas compartidas entre tareas.
_ultimas_lecturas = {}


# --------------------------------------------------
# Utilidades
# --------------------------------------------------
def _aplicar_estado():
    """Refleja el ultimo estado de seguridad en actuadores y pantalla."""
    estado = seguridad.ultimo_estado
    if estado is None:
        return
    actuadores.aplicar(estado)
    pantalla.actualizar(_ultimas_lecturas, estado)


def _imprimir(lecturas, estado):
    print("------------------------")
    print("T: %s C | H: %s %% | Gas: %s | Luz: %s" % (
        _texto(lecturas.get("temperatura")),
        _texto(lecturas.get("humedad")),
        _texto(lecturas.get("gas")),
        _texto(lecturas.get("luminosidad")),
    ))
    print("Riesgo: %s | Vent: %s | Alarma: %s | Emergencia: %s" % (
        estado["nombre_riesgo"],
        "ON" if estado["ventilacion"] else "OFF",
        "ON" if estado["alarma"] else "OFF",
        "ON" if estado["emergencia"] else "OFF",
    ))


def _texto(valor):
    return "--" if valor is None else valor


def _procesar_comando(texto):
    aceptado, motivo = seguridad.comando(texto)
    if aceptado:
        print("CMD %s -> OK" % texto.strip().upper())
    else:
        print("CMD %s -> RECHAZADO (%s)" % (texto.strip().upper(), motivo))
    _aplicar_estado()


def _crear_lector_stdin():
    """Devuelve una funcion no bloqueante que entrega un caracter o None.

    En MicroPython/Unix se usa `select.poll`; en Windows `msvcrt`.
    Si la plataforma no lo permite, se desactiva el lector (devuelve None).
    """
    try:
        import select

        if hasattr(select, "poll") and hasattr(sys.stdin, "read"):
            poller = select.poll()
            poller.register(sys.stdin, select.POLLIN)

            def leer():
                if poller.poll(0):
                    return sys.stdin.read(1)
                return None

            return leer
    except Exception:
        pass

    try:
        import msvcrt

        def leer():
            if msvcrt.kbhit():
                return msvcrt.getwch()
            return None

        return leer
    except Exception:
        return None


# --------------------------------------------------
# Tareas asincronas
# --------------------------------------------------
async def tarea_sensores():
    global _ultimas_lecturas

    sensores = Sensores()
    intervalo = getattr(sensores, "sensor_ms", SENSOR_MS)

    while True:
        _ultimas_lecturas = sensores.leer()
        estado = seguridad.evaluar(_ultimas_lecturas)
        actuadores.aplicar(estado)
        pantalla.actualizar(_ultimas_lecturas, estado)
        _imprimir(_ultimas_lecturas, estado)
        await _sleep_ms(intervalo)


async def tarea_boton():
    while True:
        if await boton.esperar():
            seguridad.activar_emergencia()
            _aplicar_estado()
            print("BOTON: emergencia activada")


async def tarea_comandos(leer_caracter):
    buffer = ""
    while True:
        try:
            caracter = leer_caracter()
        except Exception:
            return

        if caracter is None:
            await _sleep_ms(50)
            continue

        if caracter in ("\r", "\n"):
            linea = buffer.strip()
            buffer = ""
            if linea:
                _procesar_comando(linea)
        elif caracter not in ("\x00", "\x1b"):
            buffer += caracter


async def main():
    print("M2 - Mining Safety IoT")
    print("Integracion M1 + M2 sin Internet")
    if MODO_HARDWARE:
        print("Hardware detectado: sensores de M1")
    else:
        print("MODO SIMULACION: sin hardware, usando lecturas de prueba")

    actuadores.inicializar()
    pantalla.limpiar()

    tareas = [tarea_sensores(), tarea_boton()]

    lector = _crear_lector_stdin()
    if lector is not None:
        tareas.append(tarea_comandos(lector))

    await asyncio.gather(*tareas)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
    finally:
        try:
            actuadores.apagar()
        except Exception:
            pass
