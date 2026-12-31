import json
import sqlite3
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCHEMA_PATH = ROOT / "node-red" / "database" / "schema.sql"
EXPECTED_COLUMNS = [
    "id",
    "device_id",
    "sequence",
    "ph",
    "turbidity",
    "tds",
    "chlorine",
    "temperature",
    "water_status",
    "device_status",
    "assessment_complete",
    "fault_code",
    "recorded_at",
]
INSERT_SQL = """
INSERT INTO sensor_readings (
    device_id, sequence, ph, turbidity, tds, chlorine, temperature,
    water_status, device_status, assessment_complete, fault_code
) VALUES (
    :device_id, :sequence, :ph, :turbidity, :tds, :chlorine, :temperature,
    :water_status, :device_status, :assessment_complete, :fault_code
)
"""


def representative_reading(**overrides):
    reading = {
        "device_id": "tank01",
        "sequence": 1,
        "ph": 7.2,
        "turbidity": 0.5,
        "tds": 300.0,
        "chlorine": 0.3,
        "temperature": 23.0,
        "water_status": "NORMAL",
        "device_status": "HEALTHY",
        "assessment_complete": 1,
        "fault_code": None,
    }
    reading.update(overrides)
    return reading


def observed_flow_validation(payload):
    """Mirror the checks visible in the current Validate Data Function node."""
    if not payload or not isinstance(payload, dict):
        return False, "invalid JSON payload"

    if payload.get("device_id") != "tank01" or type(payload.get("sequence")) is not int:
        return False, "invalid device information"

    sensors = ("ph", "turbidity", "tds", "chlorine", "temperature")
    for sensor in sensors:
        value = payload.get(sensor)
        if sensor not in payload:
            return False, f"invalid sensor value: {sensor} (missing/undefined)"
        if value is not None and (type(value) not in (int, float)):
            return False, f"invalid sensor value: {sensor}"

    if payload.get("water_status") not in ("NORMAL", "WARNING", "CRITICAL", "UNKNOWN"):
        return False, "invalid status"
    if payload.get("device_status") not in ("HEALTHY", "SENSOR_FAULT"):
        return False, "invalid status"
    if type(payload.get("assessment_complete")) is not bool:
        return False, "invalid assessment or fault information"
    fault_code = payload.get("fault_code")
    if "fault_code" not in payload or (fault_code is not None and not isinstance(fault_code, str)):
        return False, "invalid assessment or fault information"
    return True, "accepted"


class BackendSQLiteTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory(prefix="aquaguard-sqlite-test-")
        self.addCleanup(self.temp_dir.cleanup)
        self.database_path = Path(self.temp_dir.name) / "test.db"
        self.connection = sqlite3.connect(self.database_path)
        self.connection.row_factory = sqlite3.Row
        self.addCleanup(self.connection.close)

    def apply_schema(self):
        schema = SCHEMA_PATH.read_text(encoding="utf-8")
        self.connection.executescript(schema)

    def test_schema_is_idempotent_and_has_expected_columns(self):
        self.apply_schema()
        self.apply_schema()
        columns = self.connection.execute("PRAGMA table_info(sensor_readings)").fetchall()
        self.assertEqual([row["name"] for row in columns], EXPECTED_COLUMNS)
        self.assertEqual(columns[0]["pk"], 1)
        self.assertEqual(columns[1]["notnull"], 1)
        self.assertEqual(columns[2]["type"].upper(), "INTEGER")
        self.assertEqual(columns[10]["type"].upper(), "INTEGER")
        self.assertEqual(columns[11]["notnull"], 0)

    def test_normal_insert_select_null_fault_and_integer_assessment(self):
        self.apply_schema()
        self.connection.execute(INSERT_SQL, representative_reading())
        row = self.connection.execute(
            "SELECT device_id, sequence, ph, water_status, device_status, assessment_complete, fault_code "
            "FROM sensor_readings"
        ).fetchone()
        self.assertEqual(row["device_id"], "tank01")
        self.assertEqual(row["sequence"], 1)
        self.assertEqual(row["ph"], 7.2)
        self.assertEqual(row["assessment_complete"], 1)
        self.assertIs(type(row["assessment_complete"]), int)
        self.assertIsNone(row["fault_code"])

    def test_sensor_fault_and_incomplete_assessment_store_zero(self):
        self.apply_schema()
        values = representative_reading(
            sequence=2,
            device_status="SENSOR_FAULT",
            water_status="UNKNOWN",
            assessment_complete=0,
            fault_code="PH_SENSOR_ERROR",
            ph=None,
        )
        self.connection.execute(INSERT_SQL, values)
        row = self.connection.execute(
            "SELECT ph, device_status, assessment_complete, fault_code FROM sensor_readings"
        ).fetchone()
        self.assertIsNone(row["ph"])
        self.assertEqual(row["device_status"], "SENSOR_FAULT")
        self.assertEqual(row["assessment_complete"], 0)
        self.assertIs(type(row["assessment_complete"]), int)
        self.assertEqual(row["fault_code"], "PH_SENSOR_ERROR")

    def test_repeated_readings_are_inserted_as_separate_rows(self):
        self.apply_schema()
        reading = representative_reading()
        self.connection.execute(INSERT_SQL, reading)
        self.connection.execute(INSERT_SQL, reading)
        rows = self.connection.execute(
            "SELECT id, device_id, sequence FROM sensor_readings ORDER BY id"
        ).fetchall()
        self.assertEqual(len(rows), 2)
        self.assertNotEqual(rows[0]["id"], rows[1]["id"])
        self.assertEqual([row["sequence"] for row in rows], [1, 1])

    def test_missing_sensor_is_rejected_by_observed_validation_rules(self):
        payload = representative_reading(assessment_complete=True)
        del payload["ph"]
        self.assertEqual(
            observed_flow_validation(payload),
            (False, "invalid sensor value: ph (missing/undefined)"),
        )

    def test_explicit_null_sensor_is_accepted_by_observed_validation_rules(self):
        payload = representative_reading(assessment_complete=True, ph=None)
        self.assertEqual(observed_flow_validation(payload), (True, "accepted"))

    def test_invalid_sensor_type_is_rejected_by_observed_validation_rules(self):
        payload = representative_reading(assessment_complete=True, ph="7.2")
        self.assertEqual(
            observed_flow_validation(payload),
            (False, "invalid sensor value: ph"),
        )

    def test_missing_and_invalid_required_fields_are_rejected(self):
        missing_status = representative_reading(assessment_complete=True)
        del missing_status["water_status"]
        self.assertEqual(observed_flow_validation(missing_status), (False, "invalid status"))

        invalid_assessment = representative_reading(assessment_complete=1)
        self.assertEqual(
            observed_flow_validation(invalid_assessment),
            (False, "invalid assessment or fault information"),
        )

        missing_fault = representative_reading(assessment_complete=True)
        del missing_fault["fault_code"]
        self.assertEqual(
            observed_flow_validation(missing_fault),
            (False, "invalid assessment or fault information"),
        )

    def test_sample_payload_matches_contract_field_names(self):
        contract = (ROOT / "docs" / "mqtt-contract.md").read_text(encoding="utf-8")
        marker = "## JSON Payload"
        section = contract.split(marker, 1)[1].split("```json", 1)[1].split("```", 1)[0]
        sample = json.loads(section)
        expected = {
            "device_id", "sequence", "ph", "turbidity", "tds", "chlorine",
            "temperature", "water_status", "device_status", "assessment_complete", "fault_code",
        }
        self.assertEqual(set(sample), expected)
        self.assertEqual(set(sample) - {"device_id", "sequence"}, set(representative_reading()) - {"device_id", "sequence"})


if __name__ == "__main__":
    unittest.main(verbosity=2)


