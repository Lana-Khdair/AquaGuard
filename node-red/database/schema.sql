CREATE TABLE IF NOT EXISTS sensor_readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL,
    sequence INTEGER,
    ph REAL,
    turbidity REAL,
    tds REAL,
    chlorine REAL,
    temperature REAL,
    water_status TEXT,
    device_status TEXT,
    assessment_complete INTEGER,
    fault_code TEXT,
    recorded_at TEXT DEFAULT CURRENT_TIMESTAMP
);
