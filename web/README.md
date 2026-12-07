# Web — Panel Mining Safety IoT

Frontend estático (HTML + CSS + JavaScript puro, sin dependencias ni build) para
presentar el estado del sistema, dashboards históricos y logs.

El panel tiene dos modos:

- **Demo local (por defecto):** datos simulados en el navegador y persistencia en
  `localStorage`.
- **API REST / SQLite:** lecturas y eventos reales desde un backend local,
  historial en SQLite y control remoto por MQTT con confirmación del dispositivo.

## Estructura

```
web/
├── index.html        # Estructura del panel (Panel / Histórico / Logs)
├── styles.css        # Tema oscuro industrial y responsive
├── vercel.json       # Configuración mínima para Vercel
└── js/
    ├── app.js        # UI, modo demo y cliente de la API REST / comandos MQTT
    ├── charts.js     # Gráficas de línea en <canvas> (sin librerías)
    └── data.js       # Umbrales, evaluación de riesgo, simulador y fuente HTTP simple
```

## Ejecutar en local

El front usa módulos ES, así que necesita servirse por HTTP (no abrir
`index.html` con doble clic). Desde la carpeta `web/`:

```bash
python -m http.server 5173
```

Luego abrir <http://localhost:5173>.

## Desplegar en Vercel

1. En el proyecto de Vercel: **Settings → General → Root Directory** = `web`.
2. **Framework Preset** = `Other`.
3. **Build Command** = vacío. **Output Directory** = vacío (o `.`).
4. Redeploy.

Al ser un sitio estático, Vercel sirve `web/index.html` directamente.

## Modo demo (por defecto)

Sin parámetros en la URL, el panel usa **datos simulados** (actualización cada
2 s) y guarda el histórico en `localStorage` (máximo 1500 registros). Al recargar
se conserva; con **Regenerar demo** se recrean ~12 h de histórico.

La lógica de riesgo replica `seguridad.py`:

| Variable | Precaución | Crítico |
|---|---|---|
| Gas (índice 0–100) | ≥ 40 | ≥ 70 |
| Temperatura | ≥ 35 °C | ≥ 45 °C |
| Humedad | ≥ 85 % | — |
| Luminosidad | < 25 | — |

Un sensor con valor `null` se considera **CRÍTICO** (fail-safe), igual que en el
firmware. La ventilación se activa con cualquier riesgo y la alarma solo en
CRÍTICO.

## Modo API REST / MQTT

Se activa agregando `source=http` a la URL y, opcionalmente, la base de la API:

```text
http://localhost:5173/?source=http&api=http://127.0.0.1:8000
```

- `api` es opcional; por defecto es `http://127.0.0.1:8000`.
- Se eliminan las barras finales de la URL.
- En este modo el historial **no** se guarda en `localStorage`: se lee de SQLite
  a través de la API (`limite=1000`).
- El panel consulta la API cada 2 s y muestra el estado de conexión.
- Si la API no responde, conserva el último dato y marca **“API sin conexión”**.

### Control local y vista pública

Los comandos **no** se ejecutan desde JavaScript ni modifican los actuadores
directamente. El navegador solo envía una solicitud; el backend publica el
comando por MQTT y el dispositivo decide si lo ejecuta con las mismas reglas de
`seguridad.py`.

El control remoto se habilita únicamente cuando:

- la página y la API se abren desde `localhost`, `127.0.0.1` o `[::1]`;
- la API no está en modo demo (`demo: false`);
- `mqtt_habilitado` es `true`;
- `diagnostico.dispositivo_activo` es `true`;
- `diagnostico.ntp_valido` es `true`;
- existe una sesión activa (`diagnostico.sesion`).

En un dominio público como Vercel el panel queda en **solo lectura**. Para usar
el control hay que abrir el panel localmente (`http://localhost:5173`) con la API
también local. La API debe permitir CORS desde el origen del panel.

### Endpoints esperados

| Método | Ruta | Uso |
|---|---|---|
| GET | `/health` | Estado de la API, MQTT, sesión, NTP y modo demo. |
| GET | `/telemetry/history?limite=1000` | Historial de lecturas desde SQLite. |
| GET | `/telemetry/latest` | Última lectura. Puede devolver `404` si no hay datos. |
| GET | `/events?limite=5` | Últimos eventos para el panel. |
| POST | `/commands` | Envía `{ "comando": "..." }`; responde `202` con `command_id`. |
| GET | `/commands?limite=100` | Estado/resultado de los comandos enviados. |

Comandos aceptados: `VENTILACION_ON`, `VENTILACION_OFF`, `AUTO`,
`RESET_EMERGENCIA`.

### Flujo de un comando

1. El usuario pulsa un botón habilitado.
2. El panel hace `POST /commands` con `{ "comando": "..." }`.
3. La API responde `202 Accepted` con `{ "command_id": "..." }`.
4. El panel consulta `GET /commands?limite=100` cada 1,5 s.
5. Cuando el resultado es `ejecutado` o `rechazado`, muestra el detalle.
6. Si pasan 45 s sin confirmación, informa **“SIN CONFIRMACIÓN”** y pide revisar
   SQLite/eventos antes de repetir. **No reenvía el comando automáticamente.**

Un error HTTP se muestra con el detalle devuelto por la API (`detalle` o
`detail`). Los botones de demo, borrado y emergencia quedan deshabilitados en
este modo; la emergencia se activa físicamente desde el circuito/Wokwi.

### Contrato de datos

#### `GET /health`

```json
{
  "demo": false,
  "solo_lectura": false,
  "mqtt_habilitado": true,
  "diagnostico": {
    "sesion": "2026-12-06T20:00:00Z",
    "dispositivo_activo": true,
    "ntp_valido": true
  }
}
```

`solo_lectura: true` marca la vista como pública. `demo: true` indica datos
ficticios y deshabilita los comandos.

#### Lectura de telemetría

```json
{
  "hora_valida": 1,
  "ts": "2026-12-06T20:00:00Z",
  "ts_recibido": "2026-12-06T20:00:01Z",
  "temperatura": 28.5,
  "humedad": 65.0,
  "gas": 22.1,
  "luminosidad": 44.0,
  "nivel_riesgo": 0,
  "ventilacion": 0,
  "alarma": 0,
  "emergencia": 0,
  "modo": "AUTO"
}
```

- `hora_valida: 1` usa `ts` (hora de captura); `0` usa `ts_recibido`.
- `nivel_riesgo` debe ser `0`, `1` o `2`; el nombre se deriva de ese valor.
- Las fechas deben ser interpretables por `Date.parse` (se recomienda ISO 8601).
- `modo` es opcional; si falta se muestra `--`.

#### Evento

```json
{
  "hora_valida": 1,
  "ts": "2026-12-06T20:01:00Z",
  "ts_recibido": "2026-12-06T20:01:01Z",
  "tipo": "COMANDO",
  "detalle": "VENTILACION_ON ejecutado"
}
```

#### Resultado de comando

```json
{
  "command_id": "cmd-123",
  "resultado": "ejecutado",
  "detalle": "Ventilación activada"
}
```

### Marcas de tiempo y frescura

- Si `hora_valida` no es `1`, la interfaz agrega **“(recepción)”** a la hora.
- Se considera **dato atrasado** si pasaron más de 20 s desde `ts_recibido`, o
  más de 25 s desde `ts` cuando la hora de captura es válida.
- El CSV agrega la columna **Origen fecha** con `captura` o `recepcion` en este
  modo.
- Las gráficas usan los últimos 240 registros; la tabla pagina de a 25.

### Fuente HTTP simple (legacy)

`js/data.js` conserva `crearFuenteDatos({ modo: 'http', url })` y
`HttpPollingSource` para una API mínima que devuelva
`{temperatura, humedad, gas, luminosidad}`. Sin embargo, en esta versión
`source=http` siempre activa el modo API REST descrito arriba; el parámetro
`url=` ya no lo usa la interfaz.

## Notas

- Este repositorio contiene el **frontend**. La API en `:8000`, SQLite y el
  bridge MQTT son un servicio aparte que debe estar corriendo y accesible.
- En Vercel, para leer datos reales se necesita una API pública con HTTPS y CORS;
  el control seguirá deshabilitado por ser una vista pública.
- El firmware M2 opera sin Internet; este panel es una capa de presentación y
  demo. No usar como sistema real de seguridad minera.
