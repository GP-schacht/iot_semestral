Requisitos Técnicos Obligatorios 
Mínimo 3 sensores diferentes (ejemplo: temperatura/humedad DHT22, movimiento PIR, luz 
LDR, potenciómetro analógico ADC). 
Mínimo 3 actuadores diferentes (ejemplo: LEDs indicadoras/RGB, buzzer piezoeléctrico en 
PWM, servomotor, módulo relé industrial, display LCD 16x2 I2C). 
Código en Python modular y Orientada a Eventos bien documentado 
Manejo de GPIO usando librerías apropiadas 
Lectura de sensores en tiempo real 
Control de actuadores 
Implementar cliente MQTT en el dispositivo [HiveMQ, Mosquitto, o EMQX (Cloud gratuito)]. 
Conectar con una base de datos (SQLite local o MySQL/PostgreSQL remota). Almacenar 
lecturas de sensores con timestamp. Registrar eventos y comandos ejecutados. Implementar 
consultas para recuperar históricos. 
Plataforma en la Nube, Usar UNA de estas opciones: ThingSpeak (recomendado para 
comenzar), Adafruit IO, AWS, Azure IoT Hub, Google Cloud IoT. Dashboard de visualización en 
tiempo real. Recepción de comandos desde la nube hacia el dispositivo.