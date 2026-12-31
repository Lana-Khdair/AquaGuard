#!/usr/bin/env node
// Targeted checks of the actual working-tree Node-RED functions/templates.
// No servers, .env, credentials, shared MQTT or outbound HTTP/email are used.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const bytes=fs.readFileSync(path.join(root,'node-red/flows.json'));
const nodes=JSON.parse(bytes),results=[];
const node=name=>nodes.find(n=>n.name===name);
const clone=x=>JSON.parse(JSON.stringify(x));
function run(name,payload,store={},extra={}) {
 return vm.runInNewContext(`(function(){${node(name).func}\n})()`,{
  msg:clone(payload),context:{get:k=>store[k],set:(k,v)=>store[k]=v},
  flow:{get:k=>store[k],set:(k,v)=>store[k]=v},node:{warn(){},error(){},status(){}},
  env:{get:k=>k==='THINGSPEAK_CHANNEL_ID'?'isolated':'isolated-placeholder'},...extra
 });
}
const healthy=()=>({device_id:'tank01',sequence:1,ph:7.2,turbidity:0.5,tds:300,chlorine:0.3,
 temperature:23,water_status:'NORMAL',device_status:'HEALTHY',assessment_complete:true,fault_code:null});
const fault=(critical=false)=>({...healthy(),ph:null,device_status:'SENSOR_FAULT',assessment_complete:false,
 fault_code:'PH_SENSOR_ERROR',water_status:critical?'CRITICAL':'UNKNOWN',turbidity:critical?6:0.5});
function test(id,objective,expected,work) {
 try{const actual=work();results.push({id,objective,expected,status:'PASS',actual:actual||'Assertions passed'});}
 catch(e){results.push({id,objective,expected,status:'FAIL',actual:e.message});}
 console.log(id,results.at(-1).status,results.at(-1).actual);
}
const valid=p=>run('Validate Data',{payload:p});
function component(name){const source=node(name).format.match(/<script>([\s\S]*?)<\/script>/)[1];
 const box={module:{exports:{}}};vm.runInNewContext(source.replace('export default','module.exports ='),box);return box.module.exports;}
const uiStatus=p=>component('Water Quality Status').computed.status.call({msg:{payload:p}});
const alert=(p,store)=>Array.from(run('Detect Status Changes',{topic:'system_status',payload:p},store)?.[0]||[],x=>x.topic);
const online=p=>({...p,connection_status:'ONLINE'});
test('REG-VALID-01','Healthy nulls and contradictory states','All inconsistent variants rejected; valid faults accepted',()=>{
 let count=0;
 for(const sensor of ['ph','turbidity','tds','chlorine','temperature']){assert.equal(valid({...healthy(),[sensor]:null}),null);count++;}
 for(const p of [{...healthy(),assessment_complete:false},{...healthy(),device_status:'SENSOR_FAULT'},
 {...healthy(),fault_code:'PH_SENSOR_ERROR'},{...fault(),assessment_complete:true},
 {...fault(),fault_code:null},{...fault(),fault_code:'TEMP_SENSOR_ERROR'},
 {...fault(),water_status:'NORMAL'},{...fault(),water_status:'WARNING'},
 {...fault(),water_status:'CRITICAL'},{...healthy(),water_status:'CRITICAL'},
 {...healthy(),ph:2},{...healthy(),sequence:-1},{...healthy(),sequence:0},
 {...healthy(),tds:1501},{...healthy(),chlorine:5.1},{...healthy(),temperature:126},
 {...healthy(),ph:undefined},{...healthy(),ph:'7.2'},{...healthy(),fault_code:undefined},
 {...healthy(),device_status:'OTHER'},{...healthy(),water_status:'UNKNOWN'}]){
  assert.equal(valid(p),null);count++;
 }
 assert(valid(fault()));assert(valid(fault(true)));
 assert(valid({...fault(),ph:7.2,temperature:null,fault_code:'TEMP_SENSOR_ERROR'}));
 assert(valid({...fault(),temperature:null}));
 return `${count} contradictions rejected; pH, temperature, combined and critical faults accepted`;
});
test('REG-VALID-02','Firmware rounding boundaries','Adjacent feasible classes retained; unrelated classes rejected',()=>{
 let count=0;
 for(const [sensor,value,levels] of [['ph',6.5,['NORMAL','WARNING']],['ph',9,['WARNING','CRITICAL']],
 ['turbidity',4,['NORMAL','WARNING']],['turbidity',5,['WARNING','CRITICAL']],
 ['tds',500,['NORMAL','WARNING']],['tds',900,['WARNING','CRITICAL']],
 ['chlorine',0.2,['NORMAL','WARNING']],['chlorine',0.1,['WARNING','CRITICAL']],
 ['temperature',25,['NORMAL','WARNING']],['temperature',30,['WARNING','CRITICAL']]]){
  for(const level of levels){assert(valid({...healthy(),[sensor]:value,water_status:level}),`${sensor}/${level}`);count++;}
 }
 assert.equal(valid({...healthy(),turbidity:5,water_status:'NORMAL'}),null);
 return `${count} rounded boundary payloads accepted without changing firmware thresholds`;
});
test('REG-VALID-03','Previously captured real Wokwi telemetry','All 68 original messages remain valid',()=>{
 const lines=JSON.parse(fs.readFileSync(path.join(root,'testing/fixtures/wokwi-telemetry.json'),'utf8'));
 for(const p of lines){assert(p,'Captured telemetry fixture is available');assert(valid(p),`sequence ${p.sequence}`);}
 return `${lines.length} historical actual Wokwi payloads accepted; no real telemetry published`;
});
test('REG-CRITICAL-01','Critical UI with incomplete assessment','Critical online; unknown offline/waiting; normal fault unknown',()=>{
 assert.equal(uiStatus(online(fault(true))),'CRITICAL');assert.equal(uiStatus(online(fault())),'UNKNOWN');
 for(const status of ['OFFLINE','WAITING'])assert.equal(uiStatus({...fault(true),connection_status:status}),'UNKNOWN');
 assert.equal(uiStatus(online(healthy())),'NORMAL');return 'CRITICAL retained alongside separate SENSOR_FAULT/INCOMPLETE cards; offline unchanged';
});
test('REG-ALERT-01','Fault and critical deduplication/recovery','Both events once; unknown never clears critical or emits recovery',()=>{
 const s={};let events=alert(online(fault(true)),s);assert(events.includes('SENSOR_FAULT'));assert(events.includes('WATER_CRITICAL'));
 assert.deepEqual(alert(online(fault(true)),s),[]);assert.deepEqual(alert(online(fault()),s),[]);
 assert.deepEqual(alert(online(fault(true)),s),[]);
 events=alert(online(healthy()),s);assert.deepEqual(events.sort(),['SENSOR_RECOVERY','WATER_RECOVERY']);
 assert.deepEqual(alert(online(healthy()),s),[]);
 return 'Sensor and water events coexist, duplicates suppressed, complete recovery emitted once';
});
test('REG-ALERT-02','Network transition with partial critical','Network alerts once; previous water state retained while offline',()=>{
 const s={};alert(online(fault(true)),s);
 const off={device_id:'tank01',connection_status:'OFFLINE',water_status:'UNKNOWN',device_status:'UNKNOWN',assessment_complete:false};
 assert.deepEqual(alert(off,s),['NETWORK_FAILURE']);assert.deepEqual(alert(off,s),[]);
 assert.deepEqual(alert(online(fault(true)),s),['NETWORK_RECOVERY']);
 assert.deepEqual(alert(online(fault(true)),s),[]);
 return 'Network recovery does not duplicate existing critical/fault alerts';
});
test('REG-GAUGE-01','Unavailable values versus valid zero','Missing has unavailable class; all valid numeric zeros remain available',()=>{
 const values=run('Extract Sensor Values',{payload:{ph:null,turbidity:0,tds:0,chlorine:0,temperature:undefined}});
 assert.equal(values[0].payload,null);assert.equal(values[0].class,'aq-sensor-unavailable');
 assert.equal(values[4].payload,null);assert.equal(values[4].class,'aq-sensor-unavailable');
 for(const i of [1,2,3]){assert.equal(values[i].payload,0);assert.equal(values[i].class,'aq-sensor-available');}
 const temperature=run('Extract Sensor Values',{payload:{...healthy(),temperature:0}})[4];assert.equal(temperature.payload,0);assert.equal(temperature.class,'aq-sensor-available');
 assert.equal(Number(node('TDS Gauge').max),1500);assert.equal(node('TDS Gauge').units,'ppm');assert.equal(node('TDS History').yAxisLabel,'ppm');
 return 'N/A state selected only for unavailable values; zero retained; TDS 1500 ppm';
});
test('REG-CLOUD-01','Established channel mapping and encoding','Five correct sensor fields and 0/1/2 codes; no fields7/8',()=>{
 for(const [status,code] of [['NORMAL',0],['WARNING',1],['CRITICAL',2]]){
  const m=run('Prepare ThingSpeak Data',{payload:{...healthy(),water_status:status}});const p=JSON.parse(m.payload);
  assert.equal(p.field4,23);assert.equal(p.field5,0.3);assert.equal(p.field6,code);assert.equal(p.status,'AquaGuard:v2');
  assert(!('field7'in p));assert(!('field8'in p));
 }
 const p=JSON.parse(run('Prepare ThingSpeak Data',{payload:fault()}).payload);
 assert(!('field1'in p));assert(!('field6'in p));assert.equal(p.field3,300);
 const zero=JSON.parse(run('Prepare ThingSpeak Data',{payload:{...healthy(),turbidity:0,chlorine:0,water_status:'CRITICAL'}}).payload);
 assert.equal(zero.field2,0);assert.equal(zero.field5,0);
 return '0 NORMAL / 1 WARNING / 2 CRITICAL; UNKNOWN omitted; zero preserved; no external writes';
});
test('REG-HISTORY-01','Versioned history and legacy protection','Legacy field4/5 excluded; marked new meanings and numeric status decoded',()=>{
 const feeds=[{created_at:'2026-12-31T02:00:00Z',field1:'7.2',field2:'0.5',field3:'300',field4:'0.3',field5:'23',field6:'NORMAL'},
 {created_at:'2026-12-31T03:00:00Z',field1:'7.2',field2:'0',field3:'0',field4:'23',field5:'0',field6:'2',status:'AquaGuard:v2'}];
 const out=run('Format Sensor History',{statusCode:200,payload:{feeds}});
 assert.equal(out[0].payload.length,2);assert.equal(out[1].payload.length,1);assert.equal(out[4].payload.length,1);
 assert.equal(out[1].payload[0].y,0);assert.equal(out[4].payload[0].y,23);assert.equal(out[0].payload[1].water_status,'CRITICAL');
 assert.equal(out[0].payload[0].water_status,'UNKNOWN');
 const request=run('Prepare History Request',{historyMinutes:10080});
 assert(request.url.includes('status=true'));assert(request.url.includes('results=8000'));assert(!request.url.includes('average='));
 assert.equal(run('Format Sensor History',{statusCode:500,payload:{feeds}}),null);
 return 'Ambiguous legacy chlorine/temperature excluded, original rows unchanged; no mixed-schema averaging';
});
test('REG-OFFLINE-01','Unchanged 20-second boundary','Online at19999ms; offline at20000ms; automatic recovery',()=>{
 const store={};let time=100000;class Clock extends Date{static now(){return time;}}
 run('Monitor Device Status',{topic:'telemetry',payload:healthy()},store,{Date:Clock});
 time+=19999;assert.equal(run('Monitor Device Status',{topic:'connection_check'},store,{Date:Clock}).payload.connection_status,'ONLINE');
 time++;const off=run('Monitor Device Status',{topic:'connection_check'},store,{Date:Clock}).payload;
 assert.equal(off.connection_status,'OFFLINE');assert.equal(off.water_status,'UNKNOWN');
 assert.equal(run('Monitor Device Status',{topic:'telemetry',payload:healthy()},store,{Date:Clock}).payload.connection_status,'ONLINE');
 return '19999/20000ms and resumed-telemetry recovery passed';
});
const report={timestamp:new Date().toISOString(),source:'Isolated working-tree function/template regression checks; no Wokwi rerun',
 sourceHash:crypto.createHash('sha256').update(bytes).digest('hex'),results,
 summary:{pass:results.filter(x=>x.status==='PASS').length,fail:results.filter(x=>x.status==='FAIL').length}};
const resultDir=path.join(root,'testing/results');
fs.mkdirSync(resultDir,{recursive:true});
fs.writeFileSync(path.join(resultDir,'targeted-regression-results.json'),JSON.stringify(report,null,2)+'\n');
process.exitCode=report.summary.fail?1:0;
