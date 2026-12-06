# Web — Panel Mining Safety IoT

Frontend estático (HTML + CSS + JavaScript puro, sin dependencias ni build) para
presentar en tiempo real el estado del sistema y un dashboard histórico de logs.

## Estructura

```
web/
├── index.html        # Estructura del panel (Panel / Histórico / Logs)
├── styles.css        # Tema oscuro industrial y responsive
├── vercel.json       # Configuración mínima para Vercel
└── js/
    ├── app.js        # Navegación, KPIs, controles, tablas, CSV y persistencia
    ├── charts.js     # Gráficas de línea en <canvas> (sin librerías)
    └── data.js       # Umbrales, evaluación de riesgo y fuentes de datos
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

## Datos

Por defecto el panel usa **datos simulados** (actualización cada 2 s) y guarda el
histórico en `localStorage` del navegador (máximo 1500 registros). Al recargar se
conserva; con **Regenerar demo** se recrean ~12 h de histórico.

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

## Conectar datos reales

`js/data.js` expone `crearFuenteDatos({ modo, url, intervalo })`. La fuente HTTP
hace polling a una URL que debe devolver este JSON:

```json
{
  "temperatura": 28.5,
  "humedad": 65.0,
  "gas": 22.1,
  "luminosidad": 44.0
}
```

Para usarla, abrir el panel con:

```text
https://tu-proyecto.vercel.app/?source=http&url=https://tu-api/telemetry/latest
```

Si más adelante hay backend, se puede editar `iniciarFuente()` en `js/app.js`
para fijar el modo/URL o cambiar `HttpPollingSource` por SSE/WebSocket.

### Contrato de un registro histórico

Cada registro que guarda la app tiene:

```json
{
  "timestamp": 1730000000000,
  "temperatura": 28.5,
  "humedad": 65.0,
  "gas": 22.1,
  "luminosidad": 44.0,
  "nivel": 0,
  "nombre": "NORMAL",
  "ventilacion": 0,
  "alarma": 0,
  "emergencia": 0
}
```

## Notas

- Los históricos viven en el navegador (`localStorage`). Para persistencia
  compartida entre dispositivos hace falta una base de datos (Supabase, Vercel
  Postgres/KV, etc.).
- El firmware M2 opera sin Internet; este panel es una capa de presentación y
  demo. No usar como sistema real de seguridad minera.
