# Requisitos — Mining Safety IoT (M1–M4)

**Proyecto:** IOT-Semestral — Sistema de seguridad y monitoreo ambiental para entornos mineros.
**Plataforma:** Raspberry Pi Pico W + MicroPython + Wokwi (prototipo académico).
**Materia:** Desarrollo de Software VIII.
**Versión de este documento:** 1.1
**Estado global:** M1 entregado · M2 implementado y probado en PC · M3 y M4 pendientes · panel web de demostración implementado.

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
| M4 | Coordinación asíncrona definitiva y cierre de integración | Pendiente |

Además de los hitos anteriores, `web/` contiene un **panel de demostración**
(HTML + CSS + JS estático, desplegable en Vercel) que presenta telemetría en
vivo y dashboards históricos. Es una capa de presentación con datos simulados;
no forma parte del firmware ni del sistema de seguridad.

Los requisitos técnicos obligatorios de la consigna (mínimo de sensores y
actuadores, cliente MQTT, base de datos y plataforma en la nube) se conservan en
`requisitos-tecnicos.md`. El estado actual cubre sensores, actuadores, lógica de
riesgo y el panel web de demostración; la integración MQTT, la base de datos y
la telemetría real en la nube quedan como trabajo pendiente.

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

### 3.8 M4 — Coordinación asíncrona (pendiente)

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-M4-01 | Coordinar sensores, botón, comandos y persistencia con asyncio. | Must | Tareas conviven sin bloquearse. | Pendiente |
| RF-M4-02 | Mantener un periodo de muestreo estable (≈ `SENSOR_MS`). | Should | No hay esperas bloqueantes largas en el ciclo. | Parcial |
| RF-M4-03 | Definir reconexión/estado offline (GP17) de forma definitiva. | Should | El estado offline se refleja en el sistema. | Pendiente |

### 3.9 Panel web de demostración (complementario)

| ID | Requisito | Prioridad | Criterio de aceptación | Estado |
|----|-----------|-----------|------------------------|--------|
| RF-WEB-01 | Presentar en tiempo real las lecturas de temperatura, humedad, gas y luminosidad. | Must | Panel en vivo actualizado cada 2 s con datos simulados. | Implementado |
| RF-WEB-02 | Calcular y mostrar el nivel de riesgo con los mismos umbrales de `seguridad.py`. | Must | NORMAL / PRECAUCIÓN / CRÍTICO y fail-safe ante `null`. | Implementado |
| RF-WEB-03 | Ofrecer dashboards históricos con gráficas y estadísticas por variable. | Must | Gráficas de línea, mín/máx/promedio y conteo por nivel. | Implementado |
| RF-WEB-04 | Permitir consultar, filtrar y exportar el histórico de lecturas. | Should | Tabla paginada, filtro por riesgo y exportación CSV. | Implementado |
| RF-WEB-05 | Simular los comandos de M2 y la emergencia desde la interfaz. | Should | Ventilación, modo AUTO y reset con las mismas reglas del firmware. | Implementado |
| RF-WEB-06 | Mantener la fuente de datos desacoplada para conectar un backend real. | Should | `crearFuenteDatos({ modo: 'http', url })` con contrato JSON documentado. | Implementado |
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
| RF-M4-* | `main.py` (parcial) | Pendiente |
| RF-WEB-01…07 | `web/` (`data.js`, `charts.js`, `app.js`) | Verificación de DOM en navegador + pruebas de `data.js` |

---

## 6. Fuera de alcance

- Calibración real del MQ-2 (ppm) y del LDR (lux).
- Conectividad de red, nube o telemetría remota **en el firmware** (el panel web
  es una capa de presentación separada y no altera la operación offline).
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

---

## 8. Criterios de aceptación global (M2)

1. `python -m unittest pruebas.test_m2_pc -v` termina en **OK**.
2. El `main.py` arranca en PC en modo simulación y muestra el ciclo completo.
3. En hardware, una lectura inválida activa alarma y ventilación (fail-safe).
4. El botón activa la emergencia una sola vez por pulsación.
5. Los comandos respetan las reglas de rechazo documentadas.
6. El sistema funciona sin conexión a Internet.
