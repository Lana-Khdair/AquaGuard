# AquaGuard completion checklist

## Completed

- [x] ESP32/Wokwi sensing, classification, MQTT publishing and local LEDs.
- [x] Real Wokwi tests for normal, warning, critical, sensor fault, network pause and recovery.
- [x] Dashboard and historical charts, with selected genuine screenshot evidence.
- [x] Telemetry validation consistent with sensor health, missing values and firmware rounding.
- [x] CRITICAL status and deduplicated critical alerts preserved during another sensor fault.
- [x] N/A for unavailable readings, valid numeric zero retained and TDS range corrected to 1500 ppm.
- [x] ThingSpeak upload/history mapping corrected while preserving existing channel history.
- [x] Missing lockfile entry repaired; clean installation and module smoke checks recorded.
- [x] Final isolated integration, targeted regression and firmware checks recorded.
- [x] Firmware, the 20-second monitor and Lana’s SQLite/email implementations preserved.
- [x] Concise report, integration documentation, reusable tests and screenshot index prepared.

## Remaining before full acceptance

- [ ] **Lana — SQLite:** supply the existing schema/initializer, confirm database path, then verify initialization, insertion, NULLs, timestamps, sequence restart and persistent retrieval.
- [ ] **Lana — email:** verify sending/delivery and fault, critical, offline and recovery notifications from her instance. Sidra is a recipient only; keep the local sender disabled.
- [ ] **Team — cloud:** coordinate all upload writers and approve live validation of the corrected field mappings and schema marker.
- [ ] **Dependencies:** resolve or document acceptance of the upstream bundled semver warning from `npm ls`; clean `npm ci` already succeeds.
- [ ] **History:** account for the 8000-reading cap and deliberate exclusion of ambiguous legacy temperature/chlorine.
- [ ] Review the reduced submission file list before any commit, push, merge or live deployment.

Current evidence supports code review. Full project acceptance remains conditional on the items above. See [test results](test-results.md) and [ThingSpeak integration](../thingspeak-contract.md).
