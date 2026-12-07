# Requisitos — Mining Safety IoT (M1–M4)

**Proyecto:** IOT-Semestral — Sistema de seguridad y monitoreo ambiental para entornos mineros.
**Plataforma:** Raspberry Pi Pico W + MicroPython + Wokwi (prototipo académico).
**Materia:** Desarrollo de Software VIII.
**Versión de este documento:** 1.2
**Estado global:** M1 entregado · M2 implementado y probado en PC · M3 pendiente · M4 con integración API/MQTT en la rama `M4-Integracion-Final` · panel web con modo demo y modo API.

> Este documento formaliza el alcance que ya describen `DOCUMENTACION.md` y
> `M1_Hardware_Sensores/Documentacion.md`. Sustituye al archivo vacío
> `requsitos.md` (nombre con error de tipeo).

---

## 1. Alcance

El sistema lee variables ambientales (temperatura, humedad, gas y luminosidad),
calcula un nivel de riesgo (**NORMAL / PRECAUCIÓN / CRÍTICO**), gestiona una
emergencia mediante botón físico, muestra el estado en una LCD 20×4 y actúa
sobre LED RGB, buzzer y relé de ventilación. Debe operar de forma autónoma,
**sin conexión a Internet**.

El proyecto se entrega por hitos:

| Hito | Alcance | Estado |
|------|---------|--------|
| M1 | Hardware, pines, sensores, LCD y pruebas de componentes | Entregado |
| M2 | Lógica de riesgo, botón de emergencia, display, actuadores e integración | Implementado |
| M3 | Persistencia en MicroSD (montaje, lectura/escritura) | Pendiente |
| M4 | Coordinación asíncrona e integración con API REST/MQTT | Parcial (`M4-Integracion-Final`) |

Además de los hitos anteriores, `web/` contiene un **panel de demostración**
(HTML + CSS + JS estático, desplegable en Vercel) con dos modos: demo local con
datos simulados y **API REST/SQLite** con control MQTT. Es una capa de
presentación separada del firmware.

Los requisitos técnicos obligatorios de la consigna (mínimo de sensores y
actuadores, cliente MQTT, base de datos y plataforma en la nube) se conservan en
`requisitos-tecnicos.md`. La rama `M4-Integracion-Final` implementa la integración
del panel con la API REST, el historial SQLite y los comandos MQTT con
confirmación. El backend/API, SQLite y el bridge MQTT son un servicio aparte; la
persistencia M3 en MicroSD y la coordinación asíncrona M4 en el firmware siguen
pendientes.

---

## 2. Definiciones

- **Índice de gas / luz:** valor 0–100 derivado del ADC (`100 × ADC/65535` y su
  complemento para luz). No representa ppm ni porcentajes calibrados.
- **Nivel de riesgo:** `NORMAL = 0`, `PRECAUCION = 1`, `CRITICO = 2`.
- **Emergencia enclavada:** una vez activada, permanece activa hasta un
  `RESET_EMERGENCIA` válido.
- **Fail-safe:** ante un dato inválido o ausente, el sistema asume el estado más
  seguro (CRÍTICO, ventilación y alarma activas).

---

## 3. Requisitos funcionales

### 3.1 M1 — Hardware y sensores

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-M1-01 | Leer temperatura y humedad del DHT22 (GP15). | Must | `Sensores().leer()` devuelve ambos valores redondeados a 1 decimal. | Implementado |
| RF-M1-02 | Leer el MQ-2 (GP26/ADC0) y normalizarlo a índice 0–100. | Must | `gas = round(100 × ADC / 65535, 1)`. | Implementado |
| RF-M1-03 | Leer el LDR (GP27/ADC1) y normalizarlo a índice 0–100. | Must | `luz = round(100 × (1 − ADC / 65535), 1)`. | Implementado |
| RF-M1-04 | Devolver `None` (nunca `0`) cuando un sensor falla. | Must | Excepción de lectura → ese campo vale `None`. | Implementado |
| RF-M1-05 | Respetar el mapa de pines documentado (DHT22, MQ-2, LDR, RGB, buzzer, relé, LCD, botón, SD, offline). | Must | Pines coinciden con `M1_Hardware_Sensores/Documentacion.md`. | Implementado |
| RF-M1-06 | Mostrar 4 filas × 20 columnas en LCD I2C 0x27. | Must | `LCD(i2c, 0x27, 4, 20)` escribe las cuatro filas. | Implementado |
| RF-M1-07 | Probar por separado RGB, buzzer, relé, I2C, LCD, botón, SD y offline. | Should | Existen `test_*.py` ejecutables sobre Wokwi. | Implementado |
| RF-M1-08 | Mantener una prueba general que muestre lecturas y actuadores. | Must | `test_general.py` lee sensores y actualiza LCD/consola. | Implementado |

### 3.2 M2 — Evaluación de riesgo

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-M2-01 | Evaluar riesgo con umbrales configurables de gas, temperatura, humedad y luz. | Must | Umbrales por defecto: gas 40/70, temp 35/45, humedad 85, luz 25. | Implementado |
| RF-M2-02 | Devolver un estado con `nivel_riesgo`, `nombre_riesgo`, `ventilacion`, `alarma` y `emergencia`. | Must | `evaluar()` retorna el diccionario documentado. | Implementado |
| RF-M2-03 | Asumir CRÍTICO si falta cualquier lectura, es no numérica o es `NaN`/`inf`. | Must | Todos esos casos dan nivel 2 y alarma 1. | Implementado |
| RF-M2-04 | Activar ventilación con cualquier nivel > 0 y alarma solo en CRÍTICO. | Must | PRECAUCIÓN → ventilación 1/alarma 0; CRÍTICO → ambos 1. | Implementado |
| RF-M2-05 | Enclavar la emergencia y forzar CRÍTICO mientras esté activa. | Must | Tras `activar_emergencia()`, toda evaluación es CRÍTICA. | Implementado |
| RF-M2-06 | Validar que precaución < crítico; si no, restaurar valores de diseño. | Should | Umbrales incoherentes no silencian la precaución. | Implementado |

### 3.3 M2 — Comandos

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-M2-07 | Aceptar `VENTILACION_ON` y pasar a modo `MANUAL_ON`. | Must | Retorna `(True, "ok")` y ventilación activa. | Implementado |
| RF-M2-08 | Aceptar `VENTILACION_OFF` solo sin riesgo y con evaluación previa. | Must | Si no, `(False, "sin_evaluacion_previa"/"riesgo_ambiental")`. | Implementado |
| RF-M2-09 | Aceptar `AUTO` para volver al control automático. | Must | Retorna `(True, "ok")`. | Implementado |
| RF-M2-10 | Aceptar `RESET_EMERGENCIA` solo con lecturas válidas y sin riesgo crítico. | Must | Si no, `(False, "sin_emergencia"/"lecturas_invalidas"/"riesgo_critico")`. | Implementado |
| RF-M2-11 | Cancelar `MANUAL_OFF` automáticamente cuando aparece riesgo. | Must | El modo vuelve a `AUTO` y la ventilación se enciende. | Implementado |
| RF-M2-12 | Comandos insensibles a mayúsculas y aceptar `bytes`; desconocidos → `(False, "comando_desconocido")`. | Should | `" auto "` y `b"auto"` funcionan. | Implementado |

### 3.4 M2 — Botón de emergencia

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-M2-13 | Detectar la pulsación por IRQ de flanco descendente (GP16, PULL_UP). | Must | La ISR solo hace `flag.set()`. | Implementado |
| RF-M2-14 | Aplicar antirrebote configurable (250 ms por defecto). | Must | Rebotes dentro de la ventana se ignoran. | Implementado |
| RF-M2-15 | Garantizar “una pulsación = una activación”, exigiendo soltar el botón. | Must | Mantener pulsado no reactiva. | Implementado |
| RF-M2-16 | Si el botón está pulsado al energizar, encolar la emergencia (fail-safe configurable). | Should | `BOTON_EMERGENCIA_AL_ARRANQUE=True` encola un evento. | Implementado |
| RF-M2-17 | Permitir desactivar el botón y despertar a la corrutina en espera. | Should | `desactivar()` → `esperar()` retorna `False`. | Implementado |

### 3.5 M2 — Display y actuadores

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-M2-18 | Formatear 4 filas de 20 columnas con lecturas, riesgo, emergencia y salidas. | Must | Formato `T:…C H:…% / G:… L:… / R:… E:… / Vent:… Alarma:…`. | Implementado |
| RF-M2-19 | Actualizar solo las filas que cambiaron. | Should | Segunda actualización idéntica escribe 0 filas. | Implementado |
| RF-M2-20 | Soportar distintas APIs de driver LCD y no lanzar si falta o falla. | Should | Fallo I2C → 0 filas escritas, sin excepción. | Implementado |
| RF-M2-21 | LED RGB por nivel: verde / amarillo / rojo. | Must | Nivel 0→(0,1,0), 1→(1,1,0), 2→(1,0,0). | Implementado |
| RF-M2-22 | Relé de ventilación con polaridad configurable (activo alto por defecto). | Must | `RELE_ACTIVO_ALTO=False` invierte la salida. | Implementado |
| RF-M2-23 | Buzzer PWM con frecuencia y duty configurables; activo solo en alarma. | Must | CRÍTICO → duty configurado; resto → 0. | Implementado |
| RF-M2-24 | Escrituras idempotentes (no reescribir si el valor no cambió). | Should | Aplicar el mismo estado dos veces no genera escrituras extra. | Implementado |
| RF-M2-25 | Fail-safe ante estado inválido: CRÍTICO, ventilación y alarma activas. | Must | `aplicar(None)` enciende rojo, relé y buzzer. | Implementado |
| RF-M2-26 | Apagar todas las salidas al iniciar y al detener. | Must | `inicializar()` / `apagar()` dejan LED, relé y buzzer apagados. | Implementado |

### 3.6 M2 — Integración

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-M2-27 | Proveer un `main.py` que integre sensores → riesgo → actuadores → display → botón. | Must | Un solo arranque ejecuta el ciclo completo. | Implementado |
| RF-M2-28 | Operar sin Internet. | Must | No se usa red ni servicios externos. | Implementado |
| RF-M2-29 | Aceptar comandos por consola serial cuando la plataforma lo permita. | Should | `VENTILACION_ON`, `VENTILACION_OFF`, `AUTO`, `RESET_EMERGENCIA`. | Implementado |
| RF-M2-30 | Ejecutarse en PC sin hardware usando sensores simulados. | Should | Sin `machine`, el `main` corre en modo simulación. | Implementado |

### 3.7 M3 — Persistencia (pendiente)

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-M3-01 | Montar la MicroSD (`/sd`) sobre SPI0 (GP4/5/6/7). | Must | Montaje exitoso y listado del directorio. | Pendiente |
| RF-M3-02 | Persistir lecturas/eventos en un archivo. | Must | Lectura posterior recupera los registros. | Pendiente |
| RF-M3-03 | Tolerar ausencia o fallo de la SD sin detener el sistema. | Should | Sin SD, el sistema sigue monitoreando. | Pendiente |

### 3.8 M4 — Coordinación e integración (parcial)

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-M4-01 | Coordinar sensores, botón, comandos y persistencia con asyncio. | Must | Tareas conviven sin bloquearse. | Pendiente |
| RF-M4-02 | Mantener un periodo de muestreo estable (≈ `SENSOR_MS`). | Should | No hay esperas bloqueantes largas en el ciclo. | Parcial |
| RF-M4-03 | Definir reconexión/estado offline (GP17) de forma definitiva. | Should | El estado offline se refleja en el sistema. | Pendiente |
| RF-M4-04 | Integrar el panel con una API REST para salud, telemetría, eventos y comandos. | Must | `?source=http&api=<base>` muestra datos de la API en Panel/Histórico/Logs. | Implementado (rama) |
| RF-M4-05 | Leer el histórico desde SQLite en modo API, sin `localStorage`. | Must | El historial y las gráficas usan `/telemetry/history?limite=1000`. | Implementado (rama) |
| RF-M4-06 | Enviar comandos por MQTT y esperar la confirmación del dispositivo. | Must | `POST /commands` → `202` con `command_id`; se consulta hasta `ejecutado`/`rechazado`. | Implementado (rama) |
| RF-M4-07 | No reenviar comandos ni accionar actuadores directamente desde JavaScript. | Must | Un solo POST; timeout de 45 s con aviso; el dispositivo decide. | Implementado (rama) |
| RF-M4-08 | Restringir el control a la estación local y ofrecer vista pública de solo lectura. | Must | Control solo con página/API locales y flags de salud; en Vercel es solo lectura. | Implementado (rama) |
| RF-M4-09 | Distinguir hora de captura vs recepción y señalar datos atrasados. | Should | Etiqueta “(recepción)” y aviso de atraso (20 s recepción / 25 s captura). | Implementado (rama) |
| RF-M4-10 | Exportar CSV con el origen de la fecha en modo API. | Should | Columna “Origen fecha” con `captura` o `recepcion`. | Implementado (rama) |

### 3.9 Panel web (demo y API REST)

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-WEB-01 | Presentar en tiempo real las lecturas de temperatura, humedad, gas y luminosidad. | Must | Panel en vivo actualizado cada 2 s con datos simulados o de la API. | Implementado |
| RF-WEB-02 | Calcular y mostrar el nivel de riesgo con los mismos umbrales de `seguridad.py`. | Must | NORMAL / PRECAUCIÓN / CRÍTICO y fail-safe ante `null`. | Implementado |
| RF-WEB-03 | Ofrecer dashboards históricos con gráficas y estadísticas por variable. | Must | Gráficas de línea, mín/máx/promedio y conteo por nivel. | Implementado |
| RF-WEB-04 | Permitir consultar, filtrar y exportar el histórico de lecturas. | Should | Tabla paginada, filtro por riesgo y exportación CSV. | Implementado |
| RF-WEB-05 | Simular los comandos de M2 y la emergencia desde la interfaz en modo demo. | Should | Ventilación, modo AUTO y reset con las mismas reglas del firmware. | Implementado |
| RF-WEB-06 | Mantener la fuente de datos desacoplada (demo simulada y API REST). | Should | Modo demo sin backend; modo API con `?source=http&api=...` y contrato documentado. | Implementado |
| RF-WEB-07 | Publicarse como sitio estático en Vercel. | Should | Root Directory = `web`, sin build ni dependencias. | Implementado |

---

## 4. Requisitos no funcionales

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RNF-01 | El mismo código debe funcionar en MicroPython y en PC. | Must | Importaciones de hardware protegidas con fallback. | Implementado |
| RNF-02 | Toda falla de sensor o estado debe degradar a un estado seguro. | Must | Dato inválido → CRÍTICO / salidas de alarma. | Implementado |
| RNF-03 | La configuración debe ser centralizada y sobreescribible. | Must | Pines, umbrales y tiempos viven en `config.py`. | Implementado |
| RNF-04 | Las pruebas unitarias deben correr en PC sin hardware. | Must | `python -m unittest pruebas.test_m2_pc` en verde. | Implementado |
| RNF-05 | El sistema debe operar offline. | Must | Sin dependencias de red. | Implementado |
| RNF-06 | La LCD debe tolerar fallos de bus sin tumbar el sistema. | Should | Excepción I2C capturada. | Implementado |
| RNF-07 | El código debe ser legible y documentado. | Should | Docstrings/comentarios y `DOCUMENTACION.md`. | Implementado |
| RNF-08 | No debe usarse como sistema real de seguridad minera. | Must | Advertencia en la documentación. | Implementado |

---

## 5. Trazabilidad

| Requisito | Implementación | Prueba |
|-----------|----------------|--------|
| RF-M1-* | `M1_Hardware_Sensores/sensores.py`, `lcd.py`, `test_*.py` | Pruebas de hardware en Wokwi + evidencias |
| RF-M2-01…06 | `seguridad.py` | `TestSeguridad` |
| RF-M2-07…12 | `seguridad.py` | `TestSeguridad` (comandos y motivos) |
| RF-M2-13…17 | `emergencia.py` | `TestEmergencia` |
| RF-M2-18…20 | `display.py` | `TestDisplay` |
| RF-M2-21…26 | `actuadores.py` | `TestActuadores` |
| RF-M2-27…30 | `main.py` | Prueba de integración / ejecución manual |
| RF-M3-* | — | Pendiente |
| RF-M4-01…03 | `main.py` (parcial) | Pendiente |
| RF-M4-04…10 | `web/js/app.js` (rama `M4-Integracion-Final`) | Revisión de contrato; prueba con API/bridge real pendiente |
| RF-WEB-01…07 | `web/` (`data.js`, `charts.js`, `app.js`) | Verificación de DOM en navegador + pruebas de `data.js` |

---

## 6. Fuera de alcance

- Calibración real del MQ-2 (ppm) y del LDR (lux).
- Conectividad de red directa en el firmware del Pico W. La integración MQTT se
  realiza mediante un backend/bridge externo; el firmware sigue operando offline.
- Contactos del relé bajo carga real (no hay carga conectada).
- Uso como sistema de seguridad minera certificado.

---

## 7. Supuestos y restricciones

- Placa Raspberry Pi Pico W con MicroPython; simulación en Wokwi.
- LCD I2C en dirección `0x27`, 20 columnas × 4 filas, 100 kHz.
- Un único bus I2C(0) compartido; el `main` reutiliza la instancia del display.
- El botón usa PULL_UP: `0` = pulsado.
- El relé se asume activo en alto según la evidencia de M1 (configurable).
- Los archivos Python de M1 se mantienen en `M1_Hardware_Sensores/`; para Wokwi
  deben copiarse a la raíz del proyecto de simulación.
- El modo API espera un servicio en `http://127.0.0.1:8000` (o el indicado con
  `api=`) con CORS habilitado; la API, SQLite y el bridge MQTT no forman parte de
  este repositorio.
- El control remoto solo se habilita desde una estación local; en Vercel el panel
  queda en modo de solo lectura.

---

## 8. Criterios de aceptación global (M2)

1. `python -m unittest pruebas.test_m2_pc -v` termina en **OK**.
2. El `main.py` arranca en PC en modo simulación y muestra el ciclo completo.
3. En hardware, una lectura inválida activa alarma y ventilación (fail-safe).
4. El botón activa la emergencia una sola vez por pulsación.
5. Los comandos respetan las reglas de rechazo documentadas.
6. El sistema funciona sin conexión a Internet.

---

## 9. Criterios de aceptación del panel en modo API

1. `?source=http&api=<base>` muestra las lecturas de SQLite en Panel, Histórico y Logs.
2. El historial no se guarda en `localStorage`; al recargar se vuelve a leer de la API.
3. Un comando local recibe `202` + `command_id` y termina en `ejecutado` o `rechazado`.
4. No se reenvía un comando automáticamente después de un timeout.
5. En Vercel (vista pública) los botones de control están deshabilitados.
6. Un dato con más de 20 s desde la recepción o 25 s desde la captura se marca como atrasado, y la hora de recepción se distingue con “(recepción)”.
7. Si la API no responde, se conserva el último dato y se muestra “API sin conexión”.

> La verificación integrada con la API y el bridge MQTT reales queda pendiente.
