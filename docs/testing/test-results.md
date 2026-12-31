# AquaGuard test results

Recorded on **31 December 2026**. The Wokwi run used the real ESP32 simulation, MQTT broker and local Node-RED dashboard. Final regressions used generated MQTT and mock HTTP on loopback services. Tests were not repeated during repository cleanup.

## Actual Wokwi run

Capture: **02:03:14–02:12:50 UTC**, 68 messages, sequences 1–73. The observer missed sequences 34–38 during reconnect; that gap is not counted as a device failure. Original outcome: **13 PASS, 2 PARTIAL, 1 BLOCKED**.

| ID | Objective / expected result | Actual result | Status |
| --- | --- | --- | --- |
| REAL-01 | Existing simulation boots | ESP32 boot, advancing clock and Serial output observed | PASS |
| REAL-02 | Receive real MQTT telemetry | 68 messages correlated with sensor changes and dashboard | PASS |
| REAL-03 | Normal readings / green LED | NORMAL, HEALTHY, COMPLETE; pH 6.98, turbidity 1.00 NTU, TDS 299.3 ppm, chlorine 0.50 mg/L, temperature 23.7°C | PASS |
| REAL-04 | Warning readings / yellow LED | Chlorine 1.50 mg/L produced WARNING | PASS |
| REAL-05 | Critical readings / red LED | Turbidity 5.28 NTU during adjustment, then 5.98 NTU; CRITICAL | PASS |
| REAL-06 | Sensor failure is explicit | pH null, PH_SENSOR_ERROR, SENSOR_FAULT, incomplete assessment | PASS |
| REAL-07 | Sensor recovery | Sequences 55–56 and final release returned NORMAL/HEALTHY | PASS |
| REAL-08 | Network pause preserves local sensing | Consecutive-sequence pauses of 110.655 s and 36.962 s; local monitoring continued | PASS |
| REAL-09 | Offline after configured 20 s | OFFLINE observed; selected screenshot shows 34 s. Exact live transition was not sampled | PARTIAL |
| REAL-10 | Automatic network recovery | MQTT and ONLINE resumed without restart | PASS |
| REAL-11 | LEDs and Serial agree | Green/yellow/red classifications and fault blinking observed; blink frequency not measured | PASS |
| REAL-12 | Correct cloud persistence | 20 accepted entries matched sensor vectors; old field labels/status encoding were inconsistent | PARTIAL |
| REAL-13 | Historical charts render | Actual ThingSpeak history displayed, including older entries; not SQLite history | PASS |
| REAL-14 | SQLite stores/retrieves readings | Matching schema/setup unavailable; live instance had no deployed SQLite nodes | BLOCKED |
| REAL-15 | Local email stays disabled | Disabled before and after testing; no local email sent | PASS |
| REAL-16 | Preserve live/source configuration | No unapproved deployment, merge or push | PASS |

Screenshots are grouped in the [evidence index](../screenshots/README.md). The critical Wokwi/dashboard images show separate samples during adjustment. The final recovery pair shows the later healthy state; no dedicated sensor-only recovery screenshot is claimed. The historical image contains four complete charts; temperature is below the fold. Shared-channel entries cannot be attributed exclusively to one uploader.

The original fault gauge displayed null as zero. That defect is visible in historical evidence and was corrected in the later isolated regressions. Frames incorrectly named as recovery but still showing faults were excluded from the selected evidence.

## Final regression results

| Check | Earlier result | Final recorded result |
| --- | --- | --- |
| Existing integration matrix | 14 PASS, 8 FAIL | **17 PASS, 0 FAIL, 5 SQLite-BLOCKED** |
| Targeted regression groups | Validation/critical handling defects reported | **10 PASS** |
| Host firmware assertions | 47 PASS | **47 PASS**, unchanged firmware |
| Clean dependency install | `npm ci` failed: missing semver 5.3.0 lock entry | **PASS**, 410 packages installed; module smoke checks passed |

SQLite failures are now reported as blocked pending Lana’s setup; they were not fixed by inventing a schema. The final integration run recorded zero unexpected application errors and eight separately identified missing-table errors. The runner completed with exit code 0.

| Regression IDs | Expected / observed result | Status |
| --- | --- | --- |
| VALID-02; REG-VALID-01 | Reject contradictory null/health/status payloads; 26 inconsistent variants rejected, valid faults accepted | PASS |
| REG-VALID-02 | Preserve firmware rounding behavior; 20 boundary payloads accepted | PASS |
| REG-VALID-03 | Accept saved real payloads; all 68 captured Wokwi messages remained valid when checked locally, without republication | PASS |
| FAULT-01; REG-CRITICAL-01 | CRITICAL remains visible with SENSOR_FAULT/INCOMPLETE; offline remains UNKNOWN | PASS |
| FAULT-02; REG-ALERT-01/02 | Critical and fault events coexist, repeats are suppressed, recovery and network transitions are preserved | PASS |
| REG-GAUGE-01 | Unavailable values show N/A, numeric zero stays zero, TDS range is 0–1500 ppm | PASS |
| CLOUD-01; REG-CLOUD-01 | Field 4 temperature, field 5 chlorine, numeric status, unavailable fields omitted | PASS |
| HISTORY-01; REG-HISTORY-01 | Correctly marked new rows use new mappings; ambiguous legacy temperature/chlorine rows are excluded | PASS |
| OFFLINE-01/02; REG-OFFLINE-01 | ONLINE at 19,999 ms, OFFLINE at 20,000 ms; isolated real-time observation 20,636 ms; recovery succeeds | PASS |
| EMAIL-01; RUNTIME-01 | Email disabled; no unexpected application exceptions | PASS |
| DB-01–05 | Initialization, schema, insertion/timestamps and persistent retrieval require Lana’s existing setup | BLOCKED |

New [regression screenshots](../screenshots/README.md#isolated-regressions-after-fixes) show critical-plus-fault/N/A, valid zeros and TDS at 1500 ppm. They use generated loopback data, not a new Wokwi run. Lower chlorine/temperature zero readings were confirmed through accessibility but are below the saved screenshot fold.

## Remaining acceptance items

- Lana supplies the existing SQLite setup and verifies stored values, NULLs, timestamps, sequence restart and retrieval.
- Lana verifies notification delivery from her instance; Sidra’s local sender remains disabled.
- Coordinate upload writers and approve live deployment/external verification of the corrected ThingSpeak contract. No new shared writes were made during final regressions.
- `npm ls` still flags bundled utf7’s semver range mismatch. Clean installation and Node-RED/native SQLite/UTF-7 smoke checks pass; no dependency upgrade was adopted.
- History requests return at most 8000 raw readings, so long selected ranges may be truncated. Legacy temperature/chlorine are not silently reinterpreted.

See the [completion checklist](completion-checklist.md), [ThingSpeak contract](../thingspeak-contract.md) and [test instructions](../../testing/README.md).
