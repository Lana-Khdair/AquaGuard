'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const flowPath = path.join(root, 'node-red', 'flows.json');
const schemaPath = path.join(root, 'node-red', 'database', 'schema.sql');
const flow = JSON.parse(fs.readFileSync(flowPath, 'utf8'));
const schema = fs.readFileSync(schemaPath, 'utf8');

function getNode(id, expectedName, expectedType, requiresFunctionSource = true) {
    const matches = flow.filter((node) => node.id === id);
    assert.equal(matches.length, 1, `expected exactly one node with id ${id}`);
    const node = matches[0];
    assert.equal(node.name, expectedName, `unexpected name for node ${id}`);
    assert.equal(node.type, expectedType, `unexpected type for node ${id}`);
    if (requiresFunctionSource) {
        assert.equal(typeof node.func, 'string', `node ${id} has no Function source`);
    }
    return node;
}

const validationNode = getNode('7f07be22338ef623', 'Validate Data', 'function');
const prepareNode = getNode('2c0b7b09801d0307', 'Preaper SQLite Data', 'function');
const sqliteNode = getNode('4f6501f0026f300d', 'AquaGuard DB', 'sqlite', false);

function compileFunctionNode(node) {
    const source = `(function (msg, node) {\n${node.func}\n})`;
    return new vm.Script(source, { filename: `flows.json:${node.id}` })
        .runInNewContext(Object.create(null));
}

const validate = compileFunctionNode(validationNode);
const prepare = compileFunctionNode(prepareNode);

const baseTelemetry = Object.freeze({
    device_id: 'tank01',
    sequence: 1,
    ph: 7.2,
    turbidity: 0.5,
    tds: 300,
    chlorine: 0.3,
    temperature: 23,
    water_status: 'NORMAL',
    device_status: 'HEALTHY',
    assessment_complete: true,
    fault_code: null,
});

function runValidation(payload) {
    const warnings = [];
    const msg = { payload: structuredClone(payload) };
    const result = validate(msg, { warn: (warning) => warnings.push(warning) });
    return { result, msg, warnings };
}

const tests = [];
function test(name, fn) {
    try {
        fn();
        tests.push({ name, ok: true });
    } catch (error) {
        tests.push({ name, ok: false, error });
    }
}

function expectRejected(payload, warning) {
    const { result, warnings } = runValidation(payload);
    assert.equal(result, null);
    assert.ok(warnings.includes(warning), `expected warning ${JSON.stringify(warning)}, got ${JSON.stringify(warnings)}`);
}

// Verify the selected nodes before treating their source as the backend under test.
test('extracts the expected Function nodes by ID, name, and type', () => {
    assert.equal(validationNode.id, '7f07be22338ef623');
    assert.equal(prepareNode.id, '2c0b7b09801d0307');
    assert.equal(validationNode.name, 'Validate Data');
    assert.equal(prepareNode.name, 'Preaper SQLite Data');
});

test('accepts representative valid telemetry and forwards the message', () => {
    const { result, msg, warnings } = runValidation(baseTelemetry);
    assert.equal(result, msg);
    assert.deepEqual(warnings, []);
});

test('accepts explicit null sensor readings', () => {
    const payload = { ...baseTelemetry, ph: null, turbidity: null };
    assert.equal(runValidation(payload).result !== null, true);
});

test('rejects a missing sensor property', () => {
    const payload = { ...baseTelemetry };
    delete payload.ph;
    expectRejected(payload, 'Invalid sensor value: ph');
});

test('rejects invalid sensor types', () => {
    expectRejected({ ...baseTelemetry, ph: '7.2' }, 'Invalid sensor value: ph');
});

test('accepts sequence 1.0 because JavaScript Number.isInteger returns true', () => {
    const payload = JSON.parse('{"device_id":"tank01","sequence":1.0,"ph":7.2,"turbidity":0.5,"tds":300,"chlorine":0.3,"temperature":23,"water_status":"NORMAL","device_status":"HEALTHY","assessment_complete":true,"fault_code":null}');
    assert.equal(Number.isInteger(payload.sequence), true);
    assert.notEqual(runValidation(payload).result, null);
});

test('rejects unsupported device ID and non-integer sequence', () => {
    expectRejected({ ...baseTelemetry, device_id: 'tank02' }, 'Invalid device information');
    expectRejected({ ...baseTelemetry, sequence: 1.5 }, 'Invalid device information');
});

test('rejects missing or unsupported required status fields', () => {
    const missingStatus = { ...baseTelemetry };
    delete missingStatus.water_status;
    expectRejected(missingStatus, 'Invalid status');
    expectRejected({ ...baseTelemetry, device_status: 'UNKNOWN' }, 'Invalid status');
});

test('rejects invalid assessment and fault values, including missing fault_code', () => {
    expectRejected({ ...baseTelemetry, assessment_complete: 1 }, 'Invalid assessment or fault information');
    expectRejected({ ...baseTelemetry, fault_code: 7 }, 'Invalid assessment or fault information');
    const missingFault = { ...baseTelemetry };
    delete missingFault.fault_code;
    expectRejected(missingFault, 'Invalid assessment or fault information');
});

function preparedMessage(payload) {
    const msg = { payload: structuredClone(payload) };
    const result = prepare(msg, {});
    assert.equal(result, msg);
    return msg;
}

const parameterNames = [
    '$device_id', '$sequence', '$ph', '$turbidity', '$tds', '$chlorine',
    '$temperature', '$water_status', '$device_status',
    '$assessment_complete', '$fault_code',
];

test('preparation returns every expected named parameter and telemetry value', () => {
    const msg = preparedMessage(baseTelemetry);
    assert.deepEqual(Object.keys(msg.params).sort(), [...parameterNames].sort());
    assert.deepEqual({ ...msg.params }, {
        $device_id: 'tank01',
        $sequence: 1,
        $ph: 7.2,
        $turbidity: 0.5,
        $tds: 300,
        $chlorine: 0.3,
        $temperature: 23,
        $water_status: 'NORMAL',
        $device_status: 'HEALTHY',
        $assessment_complete: 1,
        $fault_code: null,
    });
});

test('preparation maps assessment_complete false to integer zero', () => {
    const msg = preparedMessage({ ...baseTelemetry, assessment_complete: false });
    assert.equal(msg.params.$assessment_complete, 0);
    assert.equal(typeof msg.params.$assessment_complete, 'number');
});

test('preparation preserves null fault_code and maps an omitted fault_code to null', () => {
    assert.equal(preparedMessage(baseTelemetry).params.$fault_code, null);
    const payload = { ...baseTelemetry };
    delete payload.fault_code;
    assert.equal(preparedMessage(payload).params.$fault_code, null);
});

test('actual SQLite SQL placeholders match prepared parameter names', () => {
    assert.equal(sqliteNode.sqlquery, 'prepared');
    const placeholders = [...sqliteNode.sql.matchAll(/\$[A-Za-z_][A-Za-z0-9_]*/g)].map(([name]) => name);
    assert.equal(new Set(placeholders).size, placeholders.length, 'SQL has duplicate placeholders');
    assert.deepEqual([...placeholders].sort(), [...parameterNames].sort());
    assert.deepEqual([...Object.keys(preparedMessage(baseTelemetry).params)].sort(), [...placeholders].sort());
});

test('actual INSERT columns match schema telemetry columns', () => {
    const insertMatch = sqliteNode.sql.match(/INSERT\s+INTO\s+sensor_readings\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
    assert.ok(insertMatch, 'could not parse sensor_readings INSERT');
    const insertColumns = insertMatch[1].split(',').map((column) => column.trim());
    const schemaMatch = schema.match(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+sensor_readings\s*\(([^;]+)\);/i);
    assert.ok(schemaMatch, 'could not parse sensor_readings schema');
    const schemaColumns = schemaMatch[1]
        .split(',')
        .map((definition) => definition.trim().split(/\s+/, 1)[0]);
    const expectedInsertColumns = schemaColumns.filter((column) => !['id', 'recorded_at'].includes(column));
    assert.deepEqual(insertColumns, expectedInsertColumns);
    assert.equal(insertMatch[2].split(',').length, insertColumns.length);
});

for (const result of tests) {
    if (result.ok) {
        process.stdout.write(`ok - ${result.name}\n`);
    } else {
        process.stderr.write(`not ok - ${result.name}\n${result.error.stack}\n`);
    }
}
process.stdout.write(`\n${tests.length} tests, ${tests.filter((result) => result.ok).length} passed, ${tests.filter((result) => !result.ok).length} failed\n`);
if (tests.some((result) => !result.ok)) process.exitCode = 1;




