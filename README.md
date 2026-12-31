# AquaGuard

A university IoT project that monitors pH, turbidity, TDS, free chlorine and temperature using an ESP32 simulated in Wokwi.

**Data flow:** ESP32/Wokwi → MQTT → Node-RED → dashboard, ThingSpeak, SQLite and email notifications.

The ESP32 publishes telemetry every five seconds. Demonstration thresholds classify readings as NORMAL, WARNING or CRITICAL. Sensor faults are reported separately, and Node-RED marks the device offline after 20 seconds without valid telemetry. These readings do not certify drinking-water safety.

## Final report and presentation

- [Final IoT Project Report (Google Docs)](https://docs.google.com/document/d/1WjDi-yKXTceGHUUSRRCo6md2Vk4hZnj96yaPEstAwOc/edit?tab=t.0)
- [Project Presentation (Google Slides)](https://docs.google.com/presentation/d/195O9s-hs2FPSUKKylTJiw3uVlXNTc_2G3y0yP8gMhlI/edit?slide=id.h332a6198f85e1cbd_3_336#slide=id.h332a6198f85e1cbd_3_336)

## Project structure

| Folder | Contents |
| --- | --- |
| `firmware/` | ESP32 sketch, Wokwi wiring, libraries and project link |
| `node-red/` | Flows, settings and npm dependencies |
| `docs/` | MQTT and ThingSpeak contracts, results, checklist and selected screenshots |
| `testing/` | Reusable automated checks and the captured telemetry fixture they require |
| `cloud/` | Existing project placeholder |

## Running the project

1. Open the [existing Wokwi simulation](https://wokwi.com/projects/479136917701703681). Firmware and wiring are in `firmware/`.
2. Use Node.js 22 or later. The recorded checks used Node 24.18.1 and npm 11.16.0.
3. Copy `.env.example` to a local `.env` and configure the ThingSpeak values. Keep all real keys and credentials out of Git.
4. From `node-red/`, run `npm ci`, then `npm start`.
5. Open the editor at `http://localhost:1880/`, the overview at `http://localhost:1880/dashboard/Overview`, or history at `http://localhost:1880/dashboard/history`.

Sidra’s local email node must remain disabled. Lana sends notifications from her own instance; Sidra is a recipient only and does not need to configure Gmail credentials. Keep the local disabled-email edit out of shared commits.

SQLite uses Lana’s existing insert flow and `./database/aquaguard.db`, relative to the process working directory. Her matching schema/initializer was unavailable during testing, so database-dependent checks remain blocked. The dashboard history currently reads ThingSpeak, not SQLite.

## Testing and current status

The completed real Wokwi run recorded 68 MQTT messages and 20 matching accepted ThingSpeak entries. It covered water classifications, sensor faults, network pauses and recovery. Final isolated checks recorded **17 passed, 0 failed and 5 SQLite-blocked integration checks**, **10 targeted regression groups passed**, and **47 firmware assertions passed**.

Implemented fixes cover consistent telemetry validation, critical status and alerts during sensor faults, N/A displays, legitimate zero readings, the 0–1500 ppm TDS range, ThingSpeak field/status mappings and the missing lockfile entry. Clean `npm ci` succeeds; `npm ls` still reports an upstream bundled semver range mismatch in the email package.

See [test results](docs/testing/test-results.md), [completion checklist](docs/testing/completion-checklist.md), [screenshots](docs/screenshots/README.md) and [automated test instructions](testing/README.md). The report distinguishes actual Wokwi testing from isolated generated-data regressions. Repository cleanup did not repeat tests.

## Integration references

- [MQTT payload, units and status rules](docs/mqtt-contract.md)
- [ThingSpeak field meanings, encoding and historical data](docs/thingspeak-contract.md)

The corrected ThingSpeak mapping was verified against isolated HTTP fixtures. Existing shared history is unchanged. SQLite setup, Lana-owned email delivery and coordinated live cloud acceptance remain outstanding. Approve live deployment and shared writes separately.
