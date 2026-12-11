
/*
  AquaGuard - Smart Water Quality Monitoring
  Board: ESP32
  Simulation: Wokwi
  Communication: Wi-Fi + MQTT

  Sensors:
    pH           GPIO 34 (potentiometer)
    Turbidity    GPIO 35 (potentiometer)
    TDS          GPIO 32 (potentiometer)
    Chlorine     GPIO 33 (potentiometer)
    Temperature  GPIO 4  (DS18B20)

  LEDs:
    Green        GPIO 21
    Yellow       GPIO 19
    Red          GPIO 18

  Sensor fault button:
    GPIO 25 -> Button -> GND

  MQTT -> Node-RED -> ThingSpeak / Dashboard / Email
*/

#include <WiFi.h>
#include <PubSubClient.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <math.h>

// ---------- CONFIG ----------

const char* WIFI_SSID = "Wokwi-GUEST";
const char* WIFI_PASS = "";

const char* MQTT_SERVER = "broker.hivemq.com";
const int MQTT_PORT = 1883;

const char* MQTT_TOPIC =
  "aquaguard/team-7q42/tank01/telemetry";

const char* MQTT_CLIENT_ID = "aquaguard-esp32";

const unsigned long MQTT_INTERVAL = 5000;
const unsigned long SENSOR_INTERVAL = 2000;
const unsigned long MQTT_RETRY_INTERVAL = 5000;
const unsigned long BLINK_INTERVAL = 500;


const unsigned long WIFI_RETRY_INTERVAL = 5000;

unsigned long lastWiFiAttempt = 0;

bool networkFaultActive = false;
bool previousNetworkFault = false;

WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);

unsigned long lastMQTT = 0;
unsigned long lastSensorRead = 0;
unsigned long lastMQTTAttempt = 0;
unsigned long sequence = 0;

bool firstReading = true;
bool firstMQTTAttempt = true;

// ---------- PINS ----------

#define PH_PIN    34
#define TURB_PIN  35
#define TDS_PIN   32
#define CL_PIN    33
#define TEMP_PIN  4

#define SENSOR_FAULT_BTN 25
#define NETWORK_FAULT_BTN 26

// LEDs: Preserve your existing wiring
#define GREEN_LED  21
#define YELLOW_LED 19
#define RED_LED    18

OneWire oneWire(TEMP_PIN);
DallasTemperature tempSensor(&oneWire);

// ---------- STATUS LEVELS ----------

enum Level {
  NORMAL = 0,
  WARNING = 1,
  CRITICAL = 2
};

const char* levelName(Level level) {
  switch (level) {
    case NORMAL:   return "NORMAL";
    case WARNING:  return "WARNING";
    case CRITICAL: return "CRITICAL";
  }

  return "UNKNOWN";
}

// ---------- STORED SENSOR DATA ----------

// Latest sensor readings
float ph = NAN;
float turb = NAN;
float tds = NAN;
float cl = NAN;
float temp = NAN;

// Latest sensor/device states
bool phFault = false;
bool tempFault = false;
bool sensorFault = false;

Level overall = NORMAL;

const char* waterStatus = "UNKNOWN";
const char* deviceStatus = "HEALTHY";
const char* faultCode = nullptr;

bool assessmentComplete = false;

// ---------- SENSOR HELPERS ----------

// Average 10 analog readings
int readRaw(int pin) {
  long sum = 0;

  for (int i = 0; i < 10; i++) {
    sum += analogRead(pin);
    delay(5);
  }

  return sum / 10;
}

// Map ADC reading into simulated sensor range
float mapRaw(int raw, float lo, float hi) {
  return lo + (raw / 4095.0f) * (hi - lo);
}

// ---------- CLASSIFICATION ----------

// These thresholds are demonstration assumptions.

Level classifyPH(float v) {
  if (v >= 6.5 && v <= 8.5) return NORMAL;
  if (v >= 6.0 && v <= 9.0) return WARNING;
  return CRITICAL;
}

Level classifyTurbidity(float v) {
  if (v <= 4.0) return NORMAL;
  if (v <= 5.0) return WARNING;
  return CRITICAL;
}

Level classifyTDS(float v) {
  if (v <= 500) return NORMAL;
  if (v <= 900) return WARNING;
  return CRITICAL;
}

Level classifyTemp(float v) {
  if (v >= 10 && v <= 25) return NORMAL;
  if (v >= 5 && v <= 30) return WARNING;
  return CRITICAL;
}

Level classifyChlorine(float v) {
  if (v >= 0.2 && v <= 1.0) return NORMAL;

  if ((v >= 0.1 && v < 0.2) ||
      (v > 1.0 && v <= 5.0)) {
    return WARNING;
  }

  return CRITICAL;
}

Level worst(Level a, Level b) {
  return (a > b) ? a : b;
}

// ---------- LED CONTROL ----------

void updateLEDs() {

  // Immediately recognize a pressed fault button
  bool buttonPressed =
    digitalRead(SENSOR_FAULT_BTN) == LOW;

  // A sensor fault takes priority for local indication
  if (buttonPressed || sensorFault) {

    digitalWrite(GREEN_LED, LOW);
    digitalWrite(YELLOW_LED, LOW);

    // Blink red every 500 ms
    bool ledOn =
      (millis() / BLINK_INTERVAL) % 2 == 0;

    digitalWrite(RED_LED, ledOn ? HIGH : LOW);

    return;
  }

  // Normal water classification indication
  digitalWrite(
    GREEN_LED,
    overall == NORMAL ? HIGH : LOW
  );

  digitalWrite(
    YELLOW_LED,
    overall == WARNING ? HIGH : LOW
  );

  digitalWrite(
    RED_LED,
    overall == CRITICAL ? HIGH : LOW
  );
}

// ---------- WIFI ----------


void maintainWiFi() {

  // Nothing to do if connected
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  unsigned long now = millis();

  // Try again every 5 seconds
  if (now - lastWiFiAttempt < WIFI_RETRY_INTERVAL) {
    return;
  }

  lastWiFiAttempt = now;

  Serial.println("Attempting WiFi connection...");

  // Start/restart an asynchronous connection attempt
  WiFi.begin(WIFI_SSID, WIFI_PASS);
}


// ---------- MQTT CONNECTION ----------

void connectMQTT() {

  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  if (mqtt.connected()) {
    return;
  }

  unsigned long now = millis();

  if (!firstMQTTAttempt &&
      now - lastMQTTAttempt < MQTT_RETRY_INTERVAL) {
    return;
  }

  firstMQTTAttempt = false;
  lastMQTTAttempt = now;

  Serial.print("Connecting to MQTT... ");

  if (mqtt.connect(MQTT_CLIENT_ID)) {
    Serial.println("Connected!");
  } else {
    Serial.print("Failed, state: ");
    Serial.println(mqtt.state());
  }
}

// ---------- SENSOR READING ----------

void readSensors() {

  // Read the four analog sensors
  ph = mapRaw(readRaw(PH_PIN), 0.0, 14.0);

  turb = mapRaw(
    readRaw(TURB_PIN), 0.0, 10.0
  );

  tds = mapRaw(
    readRaw(TDS_PIN), 0.0, 1500.0
  );

  cl = mapRaw(
    readRaw(CL_PIN), 0.0, 5.0
  );

  // Simulate pH sensor failure using button
  phFault =
    digitalRead(SENSOR_FAULT_BTN) == LOW;

  if (phFault) {
    ph = NAN;
  }

  // Read DS18B20
  tempSensor.requestTemperatures();
  temp = tempSensor.getTempCByIndex(0);

  // DS18B20 disconnected/invalid response
  tempFault =
    isnan(temp) ||
    temp == DEVICE_DISCONNECTED_C ||
    temp < -55.0 ||
    temp > 125.0;

  if (tempFault) {
    temp = NAN;
  }

  sensorFault = phFault || tempFault;
}

// ---------- WATER ASSESSMENT ----------

void assessWater() {

  // Invalid sensors are excluded from the
  // worst-value calculation. NORMAL here is
  // a neutral placeholder, not a valid reading.

  Level lPH =
    phFault ? NORMAL : classifyPH(ph);

  Level lTurb = classifyTurbidity(turb);
  Level lTDS = classifyTDS(tds);
  Level lCl = classifyChlorine(cl);

  Level lTemp =
    tempFault ? NORMAL : classifyTemp(temp);

  overall = worst(
    worst(lPH, lTurb),
    worst(worst(lTDS, lCl), lTemp)
  );

  assessmentComplete = !sensorFault;

  if (sensorFault) {
    deviceStatus = "SENSOR_FAULT";

    // Retain CRITICAL if a valid sensor
    // independently detects a critical issue.
    if (overall == CRITICAL) {
      waterStatus = "CRITICAL";
    } else {
      waterStatus = "UNKNOWN";
    }

  } else {
    deviceStatus = "HEALTHY";
    waterStatus = levelName(overall);
  }

  if (phFault) {
    faultCode = "PH_SENSOR_ERROR";
  } else if (tempFault) {
    faultCode = "TEMP_SENSOR_ERROR";
  } else {
    faultCode = nullptr;
  }
}

// ---------- SERIAL MONITOR ----------

void printReadings() {

  Serial.println("--------------------------------------");

  if (phFault) {
    Serial.println("pH        : SENSOR FAULT");
  } else {
    Serial.printf("pH        : %.2f\n", ph);
  }

  Serial.printf("Turbidity : %.2f NTU\n", turb);
  Serial.printf("TDS       : %.0f mg/L\n", tds);
  Serial.printf("Chlorine  : %.2f mg/L\n", cl);

  if (tempFault) {
    Serial.println("Temperature: SENSOR FAULT");
  } else {
    Serial.printf("Temperature: %.1f C\n", temp);
  }

  Serial.printf(
    ">> WATER STATUS: %s\n", waterStatus
  );

  Serial.printf(
    ">> DEVICE STATUS: %s\n", deviceStatus
  );

  if (faultCode != nullptr) {
    Serial.printf(
      ">> FAULT CODE: %s\n", faultCode
    );
  }
}

// ---------- MQTT PUBLISHING ----------

void publishMQTT() {

  if (!mqtt.connected()) {
    return;
  }

  String payload = "{";

  payload += "\"device_id\":\"tank01\",";
  payload += "\"sequence\":";
  payload += String(sequence + 1) + ",";

  // pH: null if simulated sensor fails
  payload += "\"ph\":";
  if (isnan(ph)) {
    payload += "null,";
  } else {
    payload += String(ph, 2) + ",";
  }

  payload += "\"turbidity\":";
  payload += String(turb, 2) + ",";

  payload += "\"tds\":";
  payload += String(tds, 1) + ",";

  payload += "\"chlorine\":";
  payload += String(cl, 2) + ",";

  // Temperature: null if sensor fails
  payload += "\"temperature\":";
  if (isnan(temp)) {
    payload += "null,";
  } else {
    payload += String(temp, 1) + ",";
  }

  payload += "\"water_status\":\"";
  payload += waterStatus;
  payload += "\",";

  payload += "\"device_status\":\"";
  payload += deviceStatus;
  payload += "\",";

  payload += "\"assessment_complete\":";
  payload += assessmentComplete ? "true," : "false,";

  payload += "\"fault_code\":";

  if (faultCode != nullptr) {
    payload += "\"";
    payload += faultCode;
    payload += "\"";
  } else {
    payload += "null";
  }

  payload += "}";

  if (mqtt.publish(MQTT_TOPIC, payload.c_str())) {
    sequence++;

    Serial.println("MQTT published:");
    Serial.println(payload);

  } else {
    Serial.println("MQTT publish failed");
  }
}




void handleNetworkFault() {

  networkFaultActive =
    digitalRead(NETWORK_FAULT_BTN) == LOW;

  // Detect when the button is pressed
  if (networkFaultActive && !previousNetworkFault) {

    Serial.println("NETWORK FAILURE SIMULATED");

    // Disconnect only MQTT, not local sensors
    if (mqtt.connected()) {
      mqtt.disconnect();
    }
  }

  // Detect when the button is released
  if (!networkFaultActive && previousNetworkFault) {

    Serial.println("NETWORK FAILURE CLEARED");
    Serial.println("Attempting automatic recovery...");

    // Allow immediate MQTT reconnection
    firstMQTTAttempt = true;
  }

  previousNetworkFault = networkFaultActive;
}



// ---------- SETUP ----------


void setup() {

  Serial.begin(115200);

  // LEDs
  pinMode(GREEN_LED, OUTPUT);
  pinMode(YELLOW_LED, OUTPUT);
  pinMode(RED_LED, OUTPUT);

  digitalWrite(GREEN_LED, LOW);
  digitalWrite(YELLOW_LED, LOW);
  digitalWrite(RED_LED, LOW);

  // Failure simulation buttons
  pinMode(SENSOR_FAULT_BTN, INPUT_PULLUP);
  pinMode(NETWORK_FAULT_BTN, INPUT_PULLUP);

  // Temperature sensor
  tempSensor.begin();

  // WiFi configuration
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  lastWiFiAttempt = millis();

  // MQTT configuration
  mqtt.setServer(MQTT_SERVER, MQTT_PORT);
  mqtt.setBufferSize(512);

  Serial.println("AquaGuard started");
}


// ---------- MAIN LOOP ----------


void loop() {

  unsigned long now = millis();

  // 1. Check simulated network failure
  handleNetworkFault();

  // 2. Read and classify sensors every 2 seconds
  if (firstReading ||
      now - lastSensorRead >= SENSOR_INTERVAL) {

    firstReading = false;
    lastSensorRead = now;

    readSensors();
    assessWater();
    printReadings();
  }

  // 3. Update local LEDs, even during network failure
  updateLEDs();

  // 4. Maintain WiFi connection
  maintainWiFi();

  // 5. Handle MQTT only if network fault is inactive
  if (!networkFaultActive &&
      WiFi.status() == WL_CONNECTED) {

    if (!mqtt.connected()) {
      connectMQTT();
    }

    if (mqtt.connected()) {
      mqtt.loop();
    }
  }

  // 6. Publish telemetry every 5 seconds
  if (now - lastMQTT >= MQTT_INTERVAL) {

    lastMQTT = now;

    if (!networkFaultActive &&
        WiFi.status() == WL_CONNECTED &&
        mqtt.connected()) {

      publishMQTT();

    } else {
      Serial.println("MQTT unavailable - local monitoring continues");
    }
  }

  delay(20);
}
