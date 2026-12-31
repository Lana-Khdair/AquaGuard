# ThingSpeak integration

The existing channel has six fields. The final source preserves their established meanings; no channel configuration or stored history was changed during the fixes.

| Field | Measurement | Unit / encoding |
| --- | --- | --- |
| 1 | pH | Unitless |
| 2 | Turbidity | NTU |
| 3 | TDS | ppm, firmware range 0–1500 |
| 4 | Temperature | °C |
| 5 | Free chlorine | mg/L |
| 6 | Water status | 0 = NORMAL, 1 = WARNING, 2 = CRITICAL |

UNKNOWN has no configured numeric code, so field 6 is omitted. Unavailable sensor readings are omitted; numeric zero is preserved. Unconfigured fields 7/8 are unnecessary for the current chart design and are no longer uploaded. Full fault/assessment metadata remains in MQTT and Lana’s unchanged SQLite insert mapping; database persistence still requires verification.

## Historical data

Older uploads reversed temperature/chlorine and used text status. Corrected uploads include `status: AquaGuard:v2`; history requests include `status=true`.

Only marked entries contribute to the corrected temperature/chlorine charts. Existing fields 1/2/3 retain their original meanings. Marked field 6 values decode to NORMAL/WARNING/CRITICAL; missing, unrecognized or legacy status is UNKNOWN. Existing rows are not deleted, migrated or silently relabeled. Temperature/chlorine charts may therefore lack legacy points until corrected uploads are available.

Server averaging was removed to avoid mixing field meanings or losing per-entry markers. Requests return at most 8000 raw readings, so long selected ranges may be truncated. Upload rate limiting remains one per 20 seconds.

The mapping is verified with isolated HTTP fixtures. Coordinate all shared upload writers and obtain approval before live deployment, shared writes or channel configuration changes. See [test results](testing/test-results.md).

API references: [read feeds/status](https://www.mathworks.com/help/thingspeak/readdata.html), [write data](https://www.mathworks.com/help/thingspeak/writedata.html), [channel fields](https://www.mathworks.com/help/thingspeak/users.html).
