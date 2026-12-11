# AquaGuard — MQTT Contract

## Architecture

ESP32 (Publisher) → HiveMQ (Broker) → Node-RED (Subscriber)

## MQTT Configuration

| Setting | Value |
|---|---|
| Broker | `broker.hivemq.com` |
| Port | `1883` |
| Topic | `aquaguard/team-7q42/tank01/telemetry` |
| Authentication | None |
| QoS | 0 |
| Retain | False |
| Publish interval | 5 seconds |
| Offline timeout | 20 seconds |
| Format | JSON |

## JSON Payload

```json
{
  "device_id": "tank01",
  "sequence": 1,
  "ph": 7.2,
  "turbidity": 0.5,
  "tds": 300,
  "chlorine": 0.3,
  "temperature": 23.0,
  "water_status": "NORMAL",
  "device_status": "HEALTHY",
  "assessment_complete": true,
  "fault_code": null
}
```

## Sensor Units

| Sensor | Unit |
|---|---|
| pH | Unitless |
| Turbidity | NTU |
| TDS | ppm |
| Chlorine | mg/L |
| Temperature | °C |

## Status Values

- `water_status`: NORMAL, WARNING, CRITICAL, UNKNOWN.
- `device_status`: HEALTHY, SENSOR_FAULT.
- `assessment_complete`: true or false.
- `fault_code`: null or a sensor error code.

## Integration Rules

- Both components must use identical MQTT topics and JSON field names.
- Invalid sensor readings must be `null`.
- If a sensor fails, mark the assessment incomplete but preserve any detected critical condition.
- Node-RED detects offline status after 20 seconds without valid telemetry.
- ESP32 handles local monitoring and automatic reconnection.
- Node-RED handles dashboard, ThingSpeak and email notifications.
- Never transmit sensitive information through the public broker.
