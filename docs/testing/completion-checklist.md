# AquaGuard Project Completion Checklist

This checklist records the available AquaGuard test evidence and the remaining project work. A PASS applies only to the scope named in that item. Isolated regression and integration tests do not establish that the complete deployed system is working end to end.

**Status key:** PASS = verified by the stated evidence; PARTIAL = some behavior is verified but a known gap remains; BLOCKED = attempted or planned work could not be completed; NOT STARTED = no completion evidence is available.

## 1. Firmware and Wokwi

- [x] **PASS — Real sensor readings and LED behavior.** Sidra's real Wokwi/ESP32 tests verified sensor readings and corresponding LED behavior.
- [x] **PASS — Water status classifications.** Normal, warning, and critical classifications were exercised in Sidra's Wokwi/ESP32 tests.
- [x] **PASS — Sensor fault and recovery.** Sensor-fault behavior and recovery were exercised in Sidra's Wokwi/ESP32 tests.
- [x] **PASS — Firmware assertions.** 47 firmware assertions passed.

These are hardware/simulation test results reported for Sidra's Wokwi/ESP32 setup. They are distinct from the isolated backend tests below.

## 2. MQTT and connectivity

- [x] **PASS — Real MQTT communication and recovery.** Sidra performed real MQTT communication and recovery tests successfully.
- [x] **PASS — Offline timeout boundary.** The offline timeout boundary was verified at 20,000 ms.
- [ ] **BLOCKED — Local isolated MQTT broker test.** Not run because no local broker was available. This does not negate or replace Sidra's successful real MQTT communication and recovery tests.
- [ ] **PARTIAL — Full deployed path.** SQLite in Sidra's deployed/live flow was blocked/not integrated in that run. Isolated SQLite results are recorded separately and do not complete this deployed-flow check.

The successful Sidra MQTT tests are real MQTT tests. The unavailable local broker prevented only the separate isolated broker test.

## 3. ThingSpeak

- [x] **PASS — Corrected mapping regression.** All 7 isolated regression cases passed against a local HTTP mock.
- [x] **PASS — Live integration write.** Exactly one write request was sent; ThingSpeak returned HTTP 200 and a positive entry ID.
- [x] **PASS — Fields 1–6.** The live entry's pH, turbidity, TDS, temperature, free chlorine, and numeric NORMAL status were verified in fields 1–6.
- [x] **PASS — Status marker.** `AquaGuard:v2` was verified by a readback request that included `status=true`.
- [x] **PASS — Fields 7 and 8.** They were absent from the write and unpopulated in the readback.
- [x] **PASS — Readback procedure.** Future marker readback verification must include `status=true`; no upload-function correction was required for this readback issue.

The seven-case regression was isolated; the single accepted write and channel readback were live integration evidence.

## 4. SQLite

- [x] **PASS — Python SQLite suite.** 9/9 isolated tests passed using temporary databases.
- [x] **PASS — JavaScript Function harness.** 14/14 tests passed while executing the actual Validation and Prepare SQLite Data function source extracted from the project flow.
- [x] **PASS — Actual Node-RED runtime and SQLite node.** 9/9 isolated integration checks passed using a disposable runtime and database.
- [x] **PASS — Persistence and restart.** Readings remained present with unchanged values after a clean runtime stop and restart using the same temporary database; a later insert also passed the stated ID, timestamp, and sequence checks.
- [ ] **BLOCKED — SQLite in Sidra's deployed/live flow.** SQLite was blocked/not integrated in that run. The isolated runtime and database tests above do not establish SQLite operation in Sidra's deployed flow.
- [ ] **PARTIAL — Validation/contract alignment review.** The actual JavaScript accepts an explicitly `null` unavailable sensor value and rejects a missing sensor property. The MQTT contract says unavailable readings must be `null`; the behavior for publishers that omit the property remains a review item.

All passing SQLite checks above are isolated tests. They used disposable databases and do not claim production database or Sidra live-flow verification.

## 5. Email

- [ ] **BLOCKED — SMTP verification.** Controlled SMTP verification timed out.
- [ ] **BLOCKED — Email delivery.** No test email was sent. Email delivery is not verified and must not be marked PASS.

## 6. Regression testing

- [x] **PASS — Targeted regression groups.** 10 targeted regression groups passed.
- [x] **PASS — ThingSpeak mapping regression.** 7/7 isolated cases passed; see the ThingSpeak section.
- [x] **PASS — Backend and SQLite suites.** The Python, JavaScript harness, and isolated Node-RED runtime counts are listed in the SQLite section.
- [ ] **PARTIAL — Validation/contract alignment.** Missing sensor properties are rejected while explicit `null` values are accepted. Keep this issue open until the contract and publisher behavior are reviewed; passing tests describe current implementation behavior, not a resolved contract decision.

## 7. Academic deliverables

Status below reflects files visible in the current repository. A missing repository artifact is not evidence that no copy exists elsewhere.

- [ ] **NOT STARTED — Project report PDF.** No project report PDF is present in the repository.
- [ ] **NOT STARTED — Architecture diagram.** No system architecture diagram is present. The firmware simulation diagram is not counted as an architecture diagram.
- [ ] **NOT STARTED — Presentation.** No presentation file is present in the repository.
- [ ] **PARTIAL — README and setup instructions.** The root `README.md` is empty. Node-RED database setup instructions exist in `node-red/database/README.md`; complete project-level setup instructions remain outstanding.
- [ ] **PARTIAL — Source code and simulation files/link.** Firmware source and Wokwi simulation files are present. A complete handoff with an accessible simulation link has not been verified here.
- [ ] **NOT STARTED — Screenshots and supporting test evidence.** No screenshots or packaged supporting evidence are present in the repository.
- [ ] **NOT STARTED — Final ZIP archive.** No final submission ZIP is present in the repository.

## Remaining work

1. Complete and review the project report PDF, architecture diagram, presentation, and project-level README/setup instructions.
2. Confirm the simulation link and collect/package screenshots and supporting test evidence.
3. Build and inspect the final ZIP archive.
4. Resolve the missing-versus-`null` sensor-property contract question with the backend owner.
5. Coordinate a safe integration run for SQLite in Sidra's deployed/live flow if that evidence is required.
6. Complete email delivery testing only after SMTP verification can be performed safely; no email delivery result is currently available.
