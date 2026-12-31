# AquaGuard screenshot evidence

All images are genuine captured interfaces from 31 December 2026. Actual Wokwi evidence and later isolated regressions are separated below. Simulator/cloud frames were cropped only to remove surrounding UI; no readings or interface content were generated or replaced. Private originals and detailed capture records are preserved in a local backup outside the repository.

## Actual Wokwi run

These show the existing ESP32 simulation publishing through MQTT to the local Node-RED dashboard and existing automatic ThingSpeak uploader. Wokwi sensors are simulated, not physical water measurements.

| Scenario | Simulator / Serial | Dashboard | Notes |
| --- | --- | --- | --- |
| Normal | [Wokwi](actual-wokwi/normal/wokwi.png) | [Dashboard](actual-wokwi/normal/dashboard.png) | NORMAL, green LED, healthy complete assessment |
| Warning | [Wokwi](actual-wokwi/warning/wokwi.png) | [Dashboard](actual-wokwi/warning/dashboard.png) | Chlorine 1.50 mg/L, WARNING/yellow |
| Critical | [Wokwi](actual-wokwi/critical/wokwi.png) | [Dashboard](actual-wokwi/critical/dashboard.png) | Separate adjustment samples: 5.98 and 5.28 NTU; CRITICAL/red |
| Sensor fault | [Wokwi](actual-wokwi/sensor-fault/wokwi.png) | [Dashboard](actual-wokwi/sensor-fault/dashboard.png) | PH_SENSOR_ERROR; historical null-as-zero display predates the fix |
| Network pause / offline | [Wokwi](actual-wokwi/network-failure/wokwi.png) | [Dashboard](actual-wokwi/network-failure/dashboard.png) | Local sensing continues; dashboard OFFLINE at 34 s, not an exact timeout measurement |
| Final recovery | [Wokwi](actual-wokwi/recovery/wokwi.png) | [Dashboard](actual-wokwi/recovery/dashboard.png) | Later healthy/ONLINE state after fault release |
| Historical charts | — | [History](actual-wokwi/history/dashboard.png) | ThingSpeak history, including older entries; four complete charts visible; not SQLite |
| ThingSpeak visualization | — | [Cloud charts](actual-wokwi/thingspeak/charts.png) | Includes old and run-window data; original mapping issues are documented |

## Isolated regressions after fixes

These show the corrected dashboard on loopback port 1881 using generated MQTT and local HTTP fixtures. They are not fresh Wokwi or shared-cloud evidence.

| Scenario | Screenshot | What it shows |
| --- | --- | --- |
| Critical plus fault | [Dashboard](regression-isolated/regression-critical-fault.png) | CRITICAL with SENSOR_FAULT/INCOMPLETE and pH N/A |
| Valid zero | [Dashboard](regression-isolated/regression-valid-zero.png) | Turbidity/TDS numeric zero retained; lower gauges are below the fold |
| TDS range | [Dashboard](regression-isolated/regression-tds-1500.png) | 1500 ppm reading displayed; range also verified in source/accessibility |

No SQLite stored-reading screenshot is presented because persistence was blocked. See [test results](../testing/test-results.md) for outcomes and limitations.
