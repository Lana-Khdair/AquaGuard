# AquaGuard Backend and SQLite Test Report

**Date:** 2026-12-31  
**Branch:** `fix/sqlite-schema-setup`  
**Scope:** Read-only backend review and isolated SQLite/validation checks. No production database, Node-RED flow, notifications, or MQTT messages were used.

## Summary

| Area | Result | Evidence |
|---|---|---|
| Repository state | PASS | Initial Git status was clean on `fix/sqlite-schema-setup`, tracking `origin/fix/sqlite-schema-setup`. |
| SQLite dependency and project files | PASS | `node-red/package.json` declares `node-red-node-sqlite`; schema and setup README exist. |
| Database ignore/path review | PASS | `.gitignore` excludes database extensions; configured `./database/aquaguard.db` resolves correctly when the documented Node-RED command runs from `node-red`. Existing local DB was ignored/untracked and not opened. |
| Isolated SQLite automated tests | PASS | 9 tests passed using a unique temporary database per test. |
| Static backend review | PASS with finding | MQTT, validation, preparation, and SQL insert config were inspected without changing the flow. Missing sensor key is rejected, while explicit null is accepted. |
| Live MQTT / hardware end-to-end | NOT TESTED | No MQTT publish/subscription or hardware/simulator run was performed. |
| Email / external notification behavior | NOT TESTED | No email or external service call was made. |

## Tests performed

### Automated isolated tests

Command:

```powershell
python -m unittest discover -s tests -p "backend_sqlite_test.py" -v
```

Actual final output:

```text
test_explicit_null_sensor_is_accepted_by_observed_validation_rules (backend_sqlite_test.BackendSQLiteTests.test_explicit_null_sensor_is_accepted_by_observed_validation_rules) ... ok
test_invalid_sensor_type_is_rejected_by_observed_validation_rules (backend_sqlite_test.BackendSQLiteTests.test_invalid_sensor_type_is_rejected_by_observed_validation_rules) ... ok
test_missing_and_invalid_required_fields_are_rejected (backend_sqlite_test.BackendSQLiteTests.test_missing_and_invalid_required_fields_are_rejected) ... ok
test_missing_sensor_is_rejected_by_observed_validation_rules (backend_sqlite_test.BackendSQLiteTests.test_missing_sensor_is_rejected_by_observed_validation_rules) ... ok
test_normal_insert_select_null_fault_and_integer_assessment (backend_sqlite_test.BackendSQLiteTests.test_normal_insert_select_null_fault_and_integer_assessment) ... ok
test_repeated_readings_are_inserted_as_separate_rows (backend_sqlite_test.BackendSQLiteTests.test_repeated_readings_are_inserted_as_separate_rows) ... ok
test_sample_payload_matches_contract_field_names (backend_sqlite_test.BackendSQLiteTests.test_sample_payload_matches_contract_field_names) ... ok
test_schema_is_idempotent_and_has_expected_columns (backend_sqlite_test.BackendSQLiteTests.test_schema_is_idempotent_and_has_expected_columns) ... ok
test_sensor_fault_and_incomplete_assessment_store_zero (backend_sqlite_test.BackendSQLiteTests.test_sensor_fault_and_incomplete_assessment_store_zero) ... ok

----------------------------------------------------------------------
Ran 9 tests in 0.049s

OK
```

Each test creates its own SQLite database inside `tempfile.TemporaryDirectory`; cleanup is registered with unittest. The script reads only the schema text and never opens `node-red/database/aquaguard.db`.

| Check | Result | Actual observation |
|---|---|---|
| Schema applied twice | PASS | Second execution succeeds; `CREATE TABLE IF NOT EXISTS` leaves the expected table intact. |
| Table metadata | PASS | `PRAGMA table_info` reports `id`, device and sensor fields, status fields, integer `assessment_complete`, nullable `fault_code`, and `recorded_at`; key/nullability checks pass. |
| Representative INSERT / SELECT | PASS | Stored and retrieved representative telemetry, including device ID, sequence, pH, and status. |
| NULL fault code | PASS | SQLite readback returns Python `None` for `fault_code`. |
| Assessment storage | PASS | Values `1` and `0` read back as Python integers for complete and incomplete assessments. |
| Sensor fault sample | PASS | A `SENSOR_FAULT` row with nullable pH, incomplete assessment (`0`), and a sample fault code inserts and reads back. |
| Repeated reading | PASS | Two identical sample inserts produce two separate rows with distinct generated IDs. No deduplication constraint is present in the schema. |
| MQTT contract field names | PASS | Sample JSON field set matches the expected telemetry names used by the test fixture and backend mapping. |
| Missing sensor field behavior | PASS (observed static rule) | If `ph` is absent, the current validation rule sees `undefined` and rejects it as an invalid sensor value. |
| Explicit null sensor behavior | PASS (observed static rule) | If `ph` is present with JSON `null`, the current validation rule accepts that sensor value. |
| Invalid sensor type behavior | PASS (observed static rule) | A string such as `"7.2"` for `ph` is rejected because it is not a finite numeric value. |
| Other required fields | PASS (observed static rule) | Missing/unsupported status values, non-boolean `assessment_complete`, and missing/non-string non-null `fault_code` are rejected. |

Validation cases in this test suite mirror the checks visible in the existing Node-RED `Validate Data` function. They do not execute that Node-RED function runtime.

The Python validation mirror is not fully equivalent to JavaScript: it rejects `sequence: 1.0` because Python parses it as a float and the mirror requires `int`, while the actual JavaScript accepts it because `Number.isInteger(1.0)` is true. Also, Python may accept non-finite floats such as `NaN` or infinity in the mirror, while the actual JavaScript `Number.isFinite` validation rejects them.

### Static inspection

Commands and methods used:

```powershell
git status --short --branch
git branch --show-current
rg --files -g "!node-red/database/aquaguard.db" -g "!node-red/database/*.db-*"
Get-Content node-red/package.json
Get-Content node-red/database/schema.sql
Get-Content node-red/database/README.md
Get-Content .gitignore
git check-ignore -v node-red/database/aquaguard.db
git ls-files --error-unmatch node-red/database/aquaguard.db
```

The flow was parsed as JSON and relevant MQTT broker/input, validation, parameter-preparation, SQLite config, and INSERT node settings were inspected. No flow code was edited. The MQTT input is configured for `broker.hivemq.com:1883` and topic `aquaguard/team-7q42/tank01/telemetry`. SQLite uses `./database/aquaguard.db` with RWC mode. The INSERT names all expected columns except generated `id` and defaulted `recorded_at`, and binds all corresponding prepared parameters. `assessment_complete` is explicitly mapped to `1`/`0`; `fault_code` is passed as null when absent or null.

The database path is consistent when Node-RED is launched using the project’s `node-red/package.json` start command from the `node-red` directory, since Node-RED’s user directory is `.` there. The existing DB is ignored by `.gitignore` and was not opened or modified during this task.

## Bugs and risks found

1. **Missing versus null sensor values:** the MQTT contract says unavailable readings should be `null`. The validator allows explicit null sensor values, but rejects omitted sensor keys because `undefined !== null` and `Number.isFinite(undefined)` is false. This mismatch needs backend-owner review. No flow change was made.
2. **Repeated readings:** the schema permits repeated device/sequence values and stores them as separate rows. This may be intended telemetry history behavior; no uniqueness or idempotency policy is defined in the inspected schema.
3. **Runtime behavior is not proven:** the SQLite checks use Python’s SQLite library with the project schema and equivalent named parameters. They do not launch the installed Node-RED SQLite node or prove Node-RED runtime behavior.
4. **Input range policy:** static validation checks numeric type/finite values and enumerated status values, but no sensor-specific physical range checks were observed in the inspected validation function. Whether range checks belong here requires project requirements review.

## Files created

- `tests/backend_sqlite_test.py` — standard-library unittest suite; isolated temporary SQLite DBs and sample validation behavior.
- `docs/backend-test-report.md` — this report.

No existing project files were modified. No dependencies were installed. No commit or push was made.

## Manual tests still required

- Run Node-RED with a local/simulated telemetry source and confirm the SQLite node writes to the intended runtime database path. Use a disposable local runtime database, not the existing database.
- Verify valid sample telemetry and sensor-fault telemetry through Node-RED end to end, including null sensor values and prepared SQLite parameters.
- Review the omitted-sensor behavior with the backend owner and decide whether the contract or validation should change; this report does not authorize or implement a change.
- Verify ESP32/Wokwi publishing and broker subscription in a controlled setup. The shared public topic was not used here.
- If notification paths need verification, use a non-delivery test sink or mocks; real warning/critical emails were not sent.

## Recommended next steps

1. Have the backend owner review the missing-key versus explicit-null mismatch and the duplicate-reading policy.
2. Run the manual Node-RED checks against a disposable database and mocked/non-delivering notification paths.
3. Perform controlled Wokwi/MQTT integration verification only when a safe isolated topic or broker is available.

## Phase 2: Actual Node-RED Function JavaScript tests

**Command:**

```powershell
node tests/backend_node_red_test.js
```

**Actual final output:**

```text
ok - extracts the expected Function nodes by ID, name, and type
ok - accepts representative valid telemetry and forwards the message
ok - accepts explicit null sensor readings
ok - rejects a missing sensor property
ok - rejects invalid sensor types
ok - accepts sequence 1.0 because JavaScript Number.isInteger returns true
ok - rejects unsupported device ID and non-integer sequence
ok - rejects missing or unsupported required status fields
ok - rejects invalid assessment and fault values, including missing fault_code
ok - preparation returns every expected named parameter and telemetry value
ok - preparation maps assessment_complete false to integer zero
ok - preparation preserves null fault_code and maps an omitted fault_code to null
ok - actual SQLite SQL placeholders match prepared parameter names
ok - actual INSERT columns match schema telemetry columns

14 tests, 14 passed, 0 failed
```

### What these tests execute and inspect

The JavaScript harness reads `node-red/flows.json` and finds the Validation Function node by ID `7f07be22338ef623` and name `Validate Data`, and the Prepare SQLite Data Function node by ID `2c0b7b09801d0307` and name `Preaper SQLite Data`. It compiles each node’s current `func` source at test runtime with Node’s built-in `vm` module and invokes it with local message and node stubs. The source is not copied into the harness. The SQLite node is separately checked as ID `4f6501f0026f300d`, name `AquaGuard DB`, type `sqlite`.

The harness verifies successful valid telemetry and explicit null sensor readings; rejected missing sensor properties, string sensor values, wrong device ID, non-integer sequence, missing/unsupported statuses, invalid assessment types, and invalid/missing fault codes. It exercises `sequence: 1.0` as a JavaScript numeric value and confirms current `Number.isInteger` behavior accepts it.

The preparation tests execute the actual preparation function. They verify all 11 parameter names and representative values, true-to-1 and false-to-0 assessment mapping, and null mapping for both explicit null and absent fault code. Separately, the harness reads the actual SQLite node’s SQL, compares its `$name` placeholders with actual prepared parameter keys, parses the INSERT column list, and compares it with schema columns excluding generated `id` and defaulted `recorded_at`.

### Implementation behavior versus design/contract issues

- **Current implementation:** omitted sensor properties are rejected; explicit `null` values are accepted. This matches the contract’s direction to represent invalid sensor readings as `null`, but means a publisher omitting an unavailable sensor causes the full message to be rejected.
- **Current implementation:** `sequence: 1.0` is accepted. JavaScript parses this JSON number as numeric `1`, for which `Number.isInteger` is true. The sample contract uses an integer-looking sequence, but does not explicitly say whether a JSON number written with a decimal point must be rejected. This is a policy question, not a demonstrated defect.
- **Current implementation:** omitted `fault_code` is rejected by the Validation Function node, even though the later preparation function alone maps an absent value to null via `?? null`. The preparation fallback does not run for a message dropped by validation. The contract’s sample includes `fault_code: null` and describes null or an error code, so producers should supply the field. Whether omission should be accepted is a contract/design decision.
- **Current implementation:** prepared values match the configured SQL placeholder names and expected telemetry columns. These tests establish function-to-SQL consistency statically/in-process; they do not execute the Node-RED SQLite node or perform a real database insert.

### Phase 2 limitations

- The `vm` context supplies only local `msg` and `node.warn` stubs. No Node-RED runtime, MQTT client, email node, ThingSpeak client, or SQLite node is loaded.
- SQL and schema consistency are parsed and compared; the JavaScript harness does not open any SQLite database.
- The existing Python tests remain in place and unchanged. Their validation cases still use a Python mirror. Phase 2 adds direct execution of the current JavaScript function source, but the harness is not a full Node-RED integration test.
- Tests identify nodes using the current IDs and names. A deliberate node rename or ID change will fail the harness and require updating its locator expectations.

No MQTT, email, ThingSpeak, hardware/simulation, or production database access occurred. No dependency or package files were changed.



## Phase 3: Node-RED runtime and SQLite integration

**Result: PASS** for the isolated runtime cases listed below. The actual Node-RED `5.0.10` runtime executed the project’s current Validation and Prepare SQLite Data Function source and the installed SQLite node (`node-red-node-sqlite` `3.0.0`).

### Isolated setup

- Runtime `userDir`, copied `flows.json`, and SQLite database were created under the OS temporary directory. The temporary SQLite path was printed and checked against the production database path before `RED.start()`.
- Temporary database path used: `C:\Users\User\AppData\Local\Temp\aquaguard-phase3-tRsLXZ\aquaguard-phase3.db` (removed after verification).
- The copied flow contained only four one-shot local Inject nodes, the actual project Validation and Prepare SQLite Data Function nodes, the actual SQLite node with its database config redirected to the temporary DB, and a local test observer.
- The project schema was initialized in the temporary DB. The Node-RED runtime used a temporary user directory and loaded only the installed SQLite module alongside Node-RED core nodes. No MQTT, email, ThingSpeak, dashboard, or production credentials were used.
- No original flow or Function source was edited. No package was installed.

### Test cases and results

| Case | Result | Runtime/database observation |
|---|---|---|
| Normal telemetry, `sequence=7301` | PASS | Reached the post-SQLite observer and was stored with pH `7.2`, `assessment_complete=1` as SQLite `integer`, and `fault_code=NULL`. |
| Explicit null sensor, `sequence=7302` | PASS | Reached SQLite; pH remained NULL, assessment remained integer `1`, and `fault_code` remained NULL. |
| `assessment_complete=false`, `sequence=7303` | PASS | Sensor-fault sample reached SQLite with assessment integer `0`, device status `SENSOR_FAULT`, and sample fault code `TEST_SENSOR_FAULT`. |
| Invalid string pH, `sequence=7304` | PASS | Actual validation function warned `Invalid sensor value: ph`; no row with sequence 7304 was stored. |
| Runtime SQLite/error handling | PASS | Runtime error count was `0`; `RED.stop()` resolved successfully. |
| Temporary artifact cleanup | PASS | The temporary database and user directory were removed after results were collected. |

Direct readback from the disposable database before cleanup:

```json
[
  {"sequence":7301,"ph":7.2,"assessment_complete":1,"fault_code":null,"device_status":"HEALTHY","water_status":"NORMAL","assessment_type":"integer"},
  {"sequence":7302,"ph":null,"assessment_complete":1,"fault_code":null,"device_status":"HEALTHY","water_status":"NORMAL","assessment_type":"integer"},
  {"sequence":7303,"ph":7.2,"assessment_complete":0,"fault_code":"TEST_SENSOR_FAULT","device_status":"SENSOR_FAULT","water_status":"UNKNOWN","assessment_type":"integer"}
]
```

The direct readback used `typeof(assessment_complete)` and confirmed SQLite stored all three assessment values as `integer`.

Runtime result lines:

```text
CONFIRMED_PRODUCTION_DB_NOT_TARGETED=true
TEMP_SCHEMA_INITIALIZED=true
PASS - normal telemetry inserted with assessment_complete=1 and NULL fault_code
PASS - explicit NULL sensor inserted and preserved; NULL fault_code preserved
PASS - assessment_complete=false inserted as integer 0
PASS - invalid telemetry was rejected and absent from SQLite
RUNTIME_ERROR_COUNT=0
RUNTIME_SHUTDOWN_CONFIRMED=true
TEMP_CLEANUP_CONFIRMED=True
```

The temporary runtime emitted the expected validation warning for the deliberately invalid pH sample. It also emitted generic startup warnings because the disposable user directory had no encrypted credentials file; the isolated flow contained no credentialed nodes and no credential values were read or exposed.

### Phase 3 limitations and remaining untested checks

This verifies local Node-RED runtime execution and SQLite insertion against a temporary database. It does not verify Wokwi or hardware telemetry, any broker connection, external service, or delivery behavior. **Live MQTT, Node-RED runtime integration with the real project flow, email delivery, and ThingSpeak delivery remain untested.**

## ThingSpeak live integration test

**Result: PASS.** One controlled write was sent to the existing shared AquaGuard channel using the corrected `Prepare ThingSpeak Data` function. No retry was made.

### HTTP write and readback

- Write request count: exactly **1** HTTP POST to the configured ThingSpeak update endpoint.
- HTTP response: `200`; ThingSpeak returned a positive entry ID and the entry appeared in the shared channel.
- Synthetic NORMAL payload values verified on readback: field1 pH `7.31`, field2 turbidity `0.43`, field3 TDS `317.42`, field4 temperature `22.73`, field5 free chlorine `0.37`, and field6 NORMAL `0`.
- Status marker: `AquaGuard:v2` was included in the upload and confirmed in the channel.
- Fields 7 and 8 were absent from the submitted body and unpopulated in the feed.

The initial readback did not include the marker because the feeds GET request omitted the optional `status=true` query parameter. A subsequent read-only GET with `status=true` found the same synthetic entry and confirmed the exact marker. Future readback verification must request `status=true`; no upload-function correction was necessary.

No additional writes were made during marker investigation. No project files were changed during the live test or investigation.
