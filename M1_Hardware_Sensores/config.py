
# Mining Safety IoT - DS8
# Configuracion comun

SENSOR_MS = 2000

# --------------------------------------------------
# Pines (Raspberry Pi Pico W)
# --------------------------------------------------
PIN_BOTON = 16
PIN_LED_R = 10
PIN_LED_G = 11
PIN_LED_B = 12
PIN_BUZZER = 13
PIN_RELE = 14

# LCD I2C
PIN_LCD_SDA = 0
PIN_LCD_SCL = 1
I2C_FRECUENCIA = 100000
LCD_ADDR = 0x27
LCD_COLUMNAS = 20
LCD_FILAS = 4

# --------------------------------------------------
# Umbrales de riesgo (M2)
# --------------------------------------------------
UMBRAL_GAS_PRECAUCION = 40
UMBRAL_GAS_CRITICO = 70
UMBRAL_TEMP_PRECAUCION = 35
UMBRAL_TEMP_CRITICA = 45
UMBRAL_HUMEDAD_PRECAUCION = 85
UMBRAL_LUZ_PRECAUCION = 25

# --------------------------------------------------
# Actuadores (M2)
# --------------------------------------------------
BUZZER_FRECUENCIA = 2000
BUZZER_DUTY = 32768
RELE_ACTIVO_ALTO = True
LED_CATODO_COMUN = True

# --------------------------------------------------
# Boton de emergencia (M2)
# --------------------------------------------------
ANTIRREBOTE_MS = 250
BOTON_EMERGENCIA_AL_ARRANQUE = True
