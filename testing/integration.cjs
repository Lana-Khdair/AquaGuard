#!/usr/bin/env node
/* Runs Lana's remote flow in a disposable, loopback-only Node-RED runtime.
 * Usage: node testing/integration.cjs /absolute/test-dependencies [--serve]
 * The dependency directory needs the remote package dependencies plus aedes.
 * Never loads .env or credentials; never deploys to 1880. Working-tree mode is explicit.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createRequire} = require('node:module');
const {pathToFileURL} = require('node:url');
const root = path.resolve(__dirname, '..');
const dependencyDir = path.resolve(process.argv[2] || '.');
const req = createRequire(path.join(dependencyDir, 'package.json'));
const RED = req('node-red');
const express = req('express');
const mqtt = req('mqtt');
const sqlite = req('sqlite3');
const ref = process.env.AQUAGUARD_TEST_REF || 'origin/main';
const revision = execFileSync('git',['rev-parse',ref],{cwd:root,encoding:'utf8'}).trim();
const workingTree = process.env.AQUAGUARD_TEST_WORKTREE === '1';
const sourceBytes = workingTree ? fs.readFileSync(path.join(root,'node-red/flows.json'))
    : execFileSync('git',['show',`${revision}:node-red/flows.json`],{cwd:root});
const sourceHash = require('node:crypto').createHash('sha256').update(sourceBytes).digest('hex');
const original = JSON.parse(sourceBytes);
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(),'aquaguard-run-'));
const database = path.join(sandbox,'database','aquaguard.db');
const records = {validated:[],status:[],alerts:[],db:[],errors:[],upload:[],history:[]};
const results = [];
let schemaAvailable = false;
const clone = x => JSON.parse(JSON.stringify(x));
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function until(predicate, timeout=6000) {
    const start=Date.now();
    while (!predicate()) { if(Date.now()-start>timeout) throw Error('Timed out waiting for evidence'); await sleep(50); }
}
async function test(id, objective, expected, work) {
    if (id.startsWith('DB-') && !schemaAvailable) {
        results.push({id,objective,expected,status:'BLOCKED',actual:"Lana's existing sensor_readings schema/setup is unavailable; no replacement schema created"});
        console.log(id,'BLOCKED'); return;
    }
    try { const actual=await work(); results.push({id,objective,expected,status:'PASS',actual:actual||'Assertions passed'}); }
    catch(e) { results.push({id,objective,expected,status:'FAIL',actual:String(e.message)}); }
    console.log(id,results.at(-1).status,results.at(-1).actual);
}
function runFunction(name, msg, store={}, extra={}) {
    const node=original.find(n=>n.type==='function' && n.name===name);
    return vm.runInNewContext(`(function(){${node.func}\n})()`, {
        msg:clone(msg),context:{get:k=>store[k],set:(k,v)=>store[k]=v},
        flow:{get:k=>store[k],set:(k,v)=>store[k]=v},
        node:{warn(){},error(){},status(){}},env:{get:()=> 'isolated-placeholder'},...extra
    });
}
let seq=0, held='none';
function telemetry(kind='normal') {
    const p={device_id:'tank01',sequence:++seq,ph:7.2,turbidity:0.5,tds:300,chlorine:0.3,temperature:23,
        water_status:'NORMAL',device_status:'HEALTHY',assessment_complete:true,fault_code:null};
    if(kind==='warning'){p.ph=6.2;p.water_status='WARNING';}
    if(kind==='critical'){p.turbidity=6;p.water_status='CRITICAL';}
    if(kind==='zero'){p.turbidity=0;p.tds=0;p.chlorine=0;p.temperature=0;p.water_status='CRITICAL';}
    if(kind==='tds-range'){p.tds=1500;p.water_status='CRITICAL';}
    if(kind==='temp-fault'){p.temperature=null;p.water_status='UNKNOWN';p.device_status='SENSOR_FAULT';p.assessment_complete=false;p.fault_code='TEMP_SENSOR_ERROR';}
    if(kind==='fault'||kind==='critical-fault') {
        p.ph=null;p.water_status=kind==='critical-fault'?'CRITICAL':'UNKNOWN';p.device_status='SENSOR_FAULT';
        p.assessment_complete=false;p.fault_code='PH_SENSOR_ERROR';
        if(kind==='critical-fault') p.turbidity=6;
    }
    return p;
}
async function main(){
    // Reproduce the missing-table defect without creating a replacement schema.
    fs.mkdirSync(path.dirname(database));
    const db = new sqlite.Database(database);
    const query=(sql,params=[])=>new Promise((resolve,reject)=>db.all(sql,params,(e,rows)=>e?reject(e):resolve(rows)));
    schemaAvailable = (await query('PRAGMA table_info(sensor_readings)')).length > 0;
    await test('DB-01','Remote clean database initialization','Flow supplies schema/init',async()=>{
        assert(original.some(n=>/CREATE\s+TABLE/i.test(n.sql||n.func||n.topic||'')),
            'No CREATE TABLE or initialization in remote flow; fresh installation has no sensor_readings table');
    });
    await test('DB-02','Confirm clean database insertion failure','Missing schema reproduced safely',async()=>{
        try { await query('SELECT * FROM sensor_readings'); } catch(e){assert.match(e.message,/no such table/);return e.message;}
        throw Error('Expected missing table');
    });
    // Inspect the pulled implementation as-is. Never invent or initialize Lana's schema.
    await test('DB-03','Database schema availability','sensor_readings schema available from pulled implementation',async()=>{
        const info=await query('PRAGMA table_info(sensor_readings)'); assert(info.length>0, 'No sensor_readings schema in the pulled repository');
        return 'Existing schema inspected';
    });
    const {Aedes}=await import(pathToFileURL(path.join(dependencyDir,'node_modules/aedes/aedes.js')));
    const broker=await Aedes.createBroker();
    const brokerServer=net.createServer(broker.handle);
    await new Promise(resolve=>brokerServer.listen(1884,'127.0.0.1',resolve));
    const flows=clone(original);
    const byName=name=>flows.find(n=>n.name===name);
    flows.find(n=>n.type==='mqtt-broker').broker='127.0.0.1';
    flows.find(n=>n.type==='mqtt-broker').port=1884;
    flows.find(n=>n.type==='mqtt-broker').clientid='aquaguard-test-subscriber';
    flows.find(n=>n.type==='sqlitedb').db=database;
    // Outbound email and manual shared-topic publisher disabled only in test copy.
    for(const n of flows) if(n.type==='e-mail'||n.type==='mqtt out'||n.name==='Test Sensor Data') n.d=true;
    const topic='aquaguard/isolated/telemetry';
    byName('Receive Sensor Data').topic=topic;
    byName('Upload to ThingSpeak').url='http://127.0.0.1:1882/update.json';
    byName('Prepare History Request').wires=[['test-history-route']];
    flows.push({id:'test-history-route',type:'function',z:byName('Prepare History Request').z,
        name:'Isolated history route',func:"msg.url='http://127.0.0.1:1882/feeds.json'; return msg;",
        outputs:1,wires:[[byName('Read from ThingSpeak').id]]});
    flows.find(n=>n.type==='ui-base').name='AquaGuard — SIMULATED TEST DATA';
    function tap(name,channel) {
        const n=byName(name);const id='test-capture-'+channel;
        flows.push({id,type:'test-capture',channel,z:n.z,wires:[]});
        n.wires[0].push(id);
    }
    tap('Validate Data','validated');tap('Monitor Device Status','status');
    tap('Detect Status Changes','alerts');tap('AquaGuard DB','db');tap('Format Sensor History','history');
    const catchNode=flows.find(n=>n.type==='catch');
    flows.push({id:'test-capture-errors',type:'test-capture',channel:'errors',z:catchNode.z,wires:[]});
    catchNode.wires[0].push('test-capture-errors');
    fs.writeFileSync(path.join(sandbox,'flows.json'),JSON.stringify(flows));
    fs.writeFileSync(path.join(sandbox,'package.json'),fs.readFileSync(path.join(dependencyDir,'package.json')));
    fs.symlinkSync(path.join(dependencyDir,'node_modules'),path.join(sandbox,'node_modules'),'dir');
    const mock=express();mock.use(express.json());
    mock.post('/update.json',(request,response)=>{records.upload.push({time:Date.now(),fields:request.body});response.json({entry_id:records.upload.length});});
    mock.get('/feeds.json',async(request,response)=>{
        // Simulated feed fixtures are derived from captured MQTT messages, not SQLite.
        response.json({feeds:records.validated.map(r=>({created_at:new Date(r.time).toISOString(),
            field1:r.msg.payload.ph,field2:r.msg.payload.turbidity,field3:r.msg.payload.tds,
            field4:r.msg.payload.temperature,field5:r.msg.payload.chlorine,
            field6:({NORMAL:0,WARNING:1,CRITICAL:2})[r.msg.payload.water_status],status:'AquaGuard:v2'}))});
    });
    const mockServer=await new Promise(resolve=>{const server=mock.listen(1882,'127.0.0.1',()=>resolve(server));});
    const app=express();app.use(express.json());
    const server=http.createServer(app);
    RED.init(server,{userDir:sandbox,flowFile:'flows.json',uiHost:'127.0.0.1',httpAdminRoot:'/admin',httpNodeRoot:'/',
        functionGlobalContext:{},logging:{console:{level:'warn'}},
        env:{},editorTheme:{tours:false}});
    RED.nodes.registerType('test-capture',function(config){
        RED.nodes.createNode(this,config);
        this.on('input',(msg,send,done)=>{records[config.channel].push({time:Date.now(),msg:clone(msg)});done();});
    });
    // Explicit dummy environment values; do not inherit cloud/email secrets.
    for(const key of Object.keys(process.env)) if(/THINGSPEAK|GMAIL|EMAIL|ALERT_|SMTP/i.test(key)) delete process.env[key];
    process.env.THINGSPEAK_WRITE_KEY='isolated-placeholder';process.env.THINGSPEAK_READ_KEY='isolated-placeholder';
    process.env.THINGSPEAK_CHANNEL_ID='isolated';
    const client=mqtt.connect('mqtt://127.0.0.1:1884',{clientId:'aquaguard-test-publisher'});
    await new Promise(resolve=>client.once('connect',resolve));
    const publish=async kind=>{
        const count=records.validated.length;client.publish(topic,JSON.stringify(telemetry(kind)));
        await until(()=>records.validated.length>count);await sleep(150);
    };
    app.post('/test/scenario',async(request,response)=>{
        const kind=request.body.scenario;
        if(!['normal','warning','critical','fault','critical-fault','temp-fault','zero','tds-range','offline','recovery'].includes(kind)) return response.sendStatus(400);
        held=kind; if(kind!=='offline') await publish(kind==='recovery'?'normal':kind);
        response.json({scenario:kind,simulated:true});
    });
    app.get('/test/evidence',(request,response)=>response.json({revision,sandbox,held,results,records}));
    app.get('/test/readings',async(request,response)=>{
        try {
            const rows=await query('SELECT * FROM sensor_readings LIMIT 25');
            response.type('html').send('<!doctype html><title>AquaGuard SQLite evidence</title><h1>SQLite stored readings — SIMULATED TEST DATA</h1><p>Actual SELECT from disposable test database. Not Wokwi telemetry.</p><pre>'+JSON.stringify(rows,null,2).replaceAll('&','&amp;').replaceAll('<','&lt;')+'</pre>');
        } catch(e) {
            response.status(503).type('html').send('<!doctype html><title>AquaGuard SQLite blocked</title><h1>SQLite stored readings — BLOCKED</h1><p>Isolated test of the pulled flow. No replacement schema created.</p><p>SELECT failed: no such table: sensor_readings</p>');
        }
    });
    app.use('/admin',RED.httpAdmin);app.use('/',RED.httpNode);
    await new Promise(resolve=>server.listen(1881,'127.0.0.1',resolve));
    await RED.start();
    await until(()=>broker.connectedClients>=2);
    await sleep(1200);
    await test('UI-01','Dashboard setup endpoint','HTTP 200 and socket path supplied',async()=>{
        const response=await fetch('http://127.0.0.1:1881/dashboard/_setup');
        assert.equal(response.status,200);assert((await response.json()).socketio.path.includes('socket.io'));
        return 'Dashboard setup HTTP 200';
    });
    await test('MQTT-01','Local MQTT JSON reception through real Node-RED nodes','Valid telemetry reaches validator and status nodes',async()=>{
        await publish('normal');assert.equal(records.status.at(-1).msg.payload.connection_status,'ONLINE');
        return 'Broker → mqtt in → validation → ONLINE';
    });
    for(const kind of ['normal','warning','critical','fault','normal']) await test('STATE-'+(results.filter(x=>x.id.startsWith('STATE')).length+1),
        'Telemetry status '+kind,'Expected status and assessment forwarded',async()=>{
            await publish(kind);const s=records.status.at(-1).msg.payload;
            assert.equal(s.water_status,kind==='fault'?'UNKNOWN':kind.toUpperCase());
            assert.equal(s.device_status,kind==='fault'?'SENSOR_FAULT':'HEALTHY');
            return `${s.connection_status}, ${s.water_status}, ${s.device_status}`;
        });
    await test('VALID-01','Malformed telemetry rejection','Invalid data is dropped',async()=>{
        const good=telemetry();
        for(const p of [null,[],{}, {...good,ph:'7.2'},{...good,device_id:'other'},{...good,water_status:'bad'},
            {...good,sequence:1.5},{...good,assessment_complete:'true'},{...good,temperature:undefined}])
            assert.equal(runFunction('Validate Data',{payload:p}),null);
        return '9 malformed payloads rejected';
    });
    await test('VALID-02','Contradictory healthy null readings','Incomplete/invalid assessment rejected',async()=>{
        assert.equal(runFunction('Validate Data',{payload:{...telemetry(),ph:null}}),null,
            'Validator accepts HEALTHY + complete + NORMAL with ph=null');
    });
    await test('FAULT-01','Critical assessment survives another sensor fault in dashboard','CRITICAL remains visible',async()=>{
        const template=original.find(n=>n.name==='Water Quality Status').format;
        const script=template.match(/<script>([\s\S]*?)<\/script>/)[1].replace('export default','module.exports =');
        const box={module:{exports:{}}};vm.runInNewContext(script,box);
        assert.equal(box.module.exports.computed.status.call({msg:{payload:telemetry('critical-fault')}}),'CRITICAL',
            'Dashboard returns UNKNOWN for CRITICAL + incomplete assessment');
    });
    await test('FAULT-02','Critical alert during incomplete assessment','WATER_CRITICAL generated',async()=>{
        const s={...telemetry('critical-fault'),connection_status:'ONLINE'};
        const alerts=runFunction('Detect Status Changes',{topic:'system_status',payload:s})?.[0]||[];
        assert(alerts.some(a=>a.topic==='WATER_CRITICAL'),'No WATER_CRITICAL event; only SENSOR_FAULT');
    });
    await test('OFFLINE-01','Timeout boundary (actual function with controlled clock)','ONLINE at 19999 ms, OFFLINE at 20000 ms',async()=>{
        const state={};let time=100000;
        class Clock extends Date {static now(){return time;}}
        runFunction('Monitor Device Status',{topic:'telemetry',payload:telemetry()},state,{Date:Clock});
        time+=19999;assert.equal(runFunction('Monitor Device Status',{topic:'connection_check'},state,{Date:Clock}).payload.connection_status,'ONLINE');
        time+=1;assert.equal(runFunction('Monitor Device Status',{topic:'connection_check'},state,{Date:Clock}).payload.connection_status,'OFFLINE');
        return 'Exact 20,000 ms boundary passed';
    });
    await test('OFFLINE-02','Real-time offline and recovery','Offline after 20 seconds, ONLINE when MQTT resumes',async()=>{
        await publish('normal');const t=records.validated.at(-1).time;
        await until(()=>records.status.at(-1)?.msg.payload.connection_status==='OFFLINE',23000);
        const elapsed=records.status.at(-1).time-t;assert(elapsed>=19900&&elapsed<22000);
        const before=records.alerts.length;await publish('normal');
        assert.equal(records.status.at(-1).msg.payload.connection_status,'ONLINE');
        assert(records.alerts.slice(before).some(a=>a.msg.payload.event==='NETWORK_RECOVERY'));
        return `OFFLINE after ${elapsed} ms; MQTT recovery ONLINE with NETWORK_RECOVERY event`;
    });
    await test('DB-04','Prepared inserts, nulls, timestamps, restart-safe sequence','Stored values match; UTC timestamp; sequence may restart',async()=>{
        await publish('fault');
        const rows=await query('SELECT * FROM sensor_readings ORDER BY id');
        assert.equal(rows.length,records.validated.length);
        assert(rows.some(r=>r.ph===null&&r.assessment_complete===0&&r.fault_code==='PH_SENSOR_ERROR'));
        assert(rows.every(r=>/Z$/.test(r.received_at)&&Number.isFinite(Date.parse(r.received_at))));
        const count=rows.length;seq=0;await publish('normal');await until(()=>records.db.length===count+1);
        return `${count+1} rows stored; NULL preserved, boolean 0/1, UTC receipt times, sequence restart accepted`;
    });
    await test('DB-05','Persistence and history using a second read-only connection','Stored telemetry readable from a new connection',async()=>{
        const readOnly = new sqlite.Database(database,sqlite.OPEN_READONLY);
        try {
            const rows=await new Promise((resolve,reject)=>readOnly.all('SELECT * FROM sensor_readings',[],(e,r)=>e?reject(e):resolve(r)));
            assert(rows.length>0);return `${rows.length} stored rows retrieved`;
        } finally {readOnly.close();}
    });
    await test('CLOUD-01','ThingSpeak field mapping and local HTTP transport','Existing fields1–6; field4 temperature, field5 chlorine; numeric status; schema marker; omit unavailable values',async()=>{
        const m=runFunction('Prepare ThingSpeak Data',{payload:telemetry('fault')});
        const fields=JSON.parse(m.payload);assert(!('field1' in fields));assert(!('field6' in fields));assert(!('field7' in fields));assert(!('field8' in fields));
        assert.equal(fields.field4,23);assert.equal(fields.field5,0.3);assert.equal(fields.status,'AquaGuard:v2');
        const critical=JSON.parse(runFunction('Prepare ThingSpeak Data',{payload:telemetry('critical-fault')}).payload);
        assert.equal(critical.field6,2);
        assert(records.upload.length>0);assert.equal(records.upload[0].fields.field3,300);
        assert.equal(byName('Cloud Upload Limit').nbRateUnits,'20');
        return `${records.upload.length} localhost uploads; 20-second drop rate configured; no external writes`;
    });
    await test('HISTORY-01','Existing history chart pipeline with local mock feeds','Five chart outputs populated',async()=>{
        await until(()=>records.history.some(x=>x.msg.payload.length>0),35000);
        const out=runFunction('Format Sensor History',{statusCode:200,payload:{feeds:[
            {created_at:new Date().toISOString(),field1:'7.2',field2:'0.5',field3:'300',field4:'23',field5:'0.3',field6:'0',status:'AquaGuard:v2'},
            {created_at:'bad',field1:'junk'}, {created_at:new Date().toISOString(),field1:null}]}});
        assert.equal(out.length,5);assert(out.every(m=>m.payload.length===1));
        assert.equal(out[1].payload[0].y,0.3);assert.equal(out[4].payload[0].y,23);
        return 'Five sensor series; invalid/null data filtered; localhost feeds derived from simulated MQTT captures';
    });
    await test('EMAIL-01','No local email sending','Email disabled in live runtime and isolated copy',async()=>{
        const live=await(await fetch('http://127.0.0.1:1880/flows')).json();const nodes=Array.isArray(live)?live:live.flows;
        assert(nodes.filter(n=>n.type==='e-mail').every(n=>n.d));
        assert(flows.filter(n=>n.type==='e-mail').every(n=>n.d));return 'Disabled in both runtimes; no email sent';
    });
    await test('RUNTIME-01','Runtime exceptions','No unexpected errors in isolated catch node',async()=>{
        const unexpected=records.errors.filter(x=>!( !schemaAvailable && /SQLITE_ERROR: no such table: sensor_readings/.test(x.msg.error?.message||'')));
        assert.equal(unexpected.length,0,unexpected[0]?.msg.error?.message);return `0 unexpected errors; ${records.errors.length} known SQLite errors separately blocked`;
    });
    const evidence={timestamp:new Date().toISOString(),revision,workingTree,sourceHash,schemaAvailable,source:'SIMULATED; loopback MQTT and HTTP; no Wokwi telemetry',
        results,counts:Object.fromEntries(Object.entries(records).map(([k,v])=>[k,v.length])),
        databaseErrors:records.errors.map(x=>x.msg.error?.message),statusTimeline:records.status.map(x=>({time:x.time,...x.msg.payload}))};
    const resultDir=path.join(root,'testing/results');
    fs.mkdirSync(resultDir,{recursive:true});
    fs.writeFileSync(path.join(resultDir,'integration-regression-results.json'),JSON.stringify(evidence,null,2)+'\n');
    console.log('SUMMARY',JSON.stringify({pass:results.filter(x=>x.status==='PASS').length,fail:results.filter(x=>x.status==='FAIL').length,blocked:results.filter(x=>x.status==='BLOCKED').length}));
    if(process.argv.includes('--serve')){
        held='normal';await publish('normal');
        setInterval(()=>{if(held!=='offline'&&held!=='none')publish(held==='recovery'?'normal':held).catch(console.error);},5000);
        console.log('READY for screenshots: http://127.0.0.1:1881/dashboard/Overview');
        console.log('Control: POST /test/scenario {"scenario":"normal|warning|critical|fault|offline|recovery"}');
        return;
    }
    client.end(true);await RED.stop();await new Promise(resolve=>db.close(resolve));
    server.close();mockServer.close();brokerServer.close();broker.close();
    // Node-RED can retain internal timers after server shutdown. This CLI has
    // synchronously saved its report and closed test services; finish explicitly.
    const exitCode=results.some(r=>r.status==='FAIL')?1:0;
    process.stdout.write('',()=>process.exit(exitCode));
}
main().catch(e=>{console.error(e);process.exit(1);});
