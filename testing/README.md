# Automated tests

These scripts exercise the existing application without publishing to the shared MQTT broker, uploading to ThingSpeak or sending email. Recorded submission results are in the [test report](../docs/testing/test-results.md). Repository cleanup changed fixture/output paths only; it did not rerun the tests.

## Quick checks

```sh
python3 testing/firmware-classification.py
node testing/regressions.cjs
```

The firmware check requires Python 3 and a C++17 compiler. It compiles classification/assessment functions extracted from the actual sketch on the host; it is not an ESP32 or Wokwi execution. The targeted checks require Node.js and use the working-tree `node-red/flows.json`.

`fixtures/wokwi-telemetry.json` contains exactly the 68 payloads captured during the completed real Wokwi run on 31 December 2026. Session timestamps/topic wrappers were removed; payloads and sequences are unchanged. REG-VALID-03 validates them locally without republishing them. This fixture is required test input, not a generated report.

## Isolated integration suite

Use Node.js 22 or later. Prepare a disposable dependency directory with the application’s package files and the local broker dependency:

```sh
test_dir="$(mktemp -d "${TMPDIR:-/tmp}/aquaguard-tests.XXXXXX")"
cp node-red/package.json node-red/package-lock.json "$test_dir/"
npm ci --prefix "$test_dir" --no-audit --no-fund
npm install --prefix "$test_dir" --no-save --package-lock=false --no-audit --no-fund aedes@2.2.1
AQUAGUARD_TEST_WORKTREE=1 node testing/integration.cjs "$test_dir"
```

The suite starts Node-RED on 127.0.0.1:1881, mock HTTP on 1882 and MQTT on 1884. Keep these ports free. It uses a disposable copy of the flow, disables outbound email/shared-topic publishers and redirects cloud requests to the mock. It never reads `.env` or deploys to the live instance.

The email safety check reads `http://127.0.0.1:1880/flows`, so that check requires the existing local instance to be running with its email node disabled. SQLite-dependent checks are BLOCKED until Lana’s existing setup is available; the suite does not invent a schema. App failures produce a nonzero exit code; blocked database checks are reported separately.

Use `AQUAGUARD_TEST_WORKTREE=1` to test local fixes. Without it, the suite tests `origin/main`, or the revision named by `AQUAGUARD_TEST_REF`. Add `--serve` to retain the isolated dashboard for inspection; stop it with Ctrl-C afterward.

Generated JSON reports go into ignored `testing/results/`. They are not part of the submission. The firmware script prints its result and uses temporary compiler files. Clean installation succeeds with the repaired lockfile, although the email package’s upstream bundled semver range warning remains documented in the report.
