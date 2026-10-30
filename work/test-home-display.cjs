const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const cloud=path.resolve(__dirname,'cloud'),adb=path.resolve(__dirname,'platform-tools/adb.exe');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function sql(command){return JSON.parse(execFileSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','execute','family-hearth','--remote','--json','--command',command],{cwd:cloud,env:{...process.env,XDG_CONFIG_HOME:path.join(cloud,'.config'),WRANGLER_SEND_METRICS:'false'},encoding:'utf8'}))[0];}
(async()=>{
 const saved=sql('SELECT * FROM trip_latest WHERE id=1').results[0]||null;
 const home=JSON.parse(sql("SELECT value FROM settings WHERE key='home_location'").results[0].value);
 fs.writeFileSync(path.join(cloud,'private/before-home-display-test.json'),JSON.stringify(saved));
 const pref=execFileSync(adb,['shell','cat','/data/user/0/family.hearth/shared_prefs/MainActivity.xml'],{encoding:'utf8'}),key=pref.match(/name="token">([^<]+)/)[1];
 async function readTrip(){const r=await fetch('http://127.0.0.1:18765/api/trip',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(10000)});assert(r.ok);return (await r.json()).trip;}
 async function see(status){for(let i=0;i<12;i++){const trip=await readTrip();if(trip?.updatedAt===stamp&&trip.status===status){assert.equal(trip.home.latitude,home.latitude);return;}await wait(3000);}throw Error('Frame did not sync '+status);}
 let stamp=Date.now();
 try{
  sql(`INSERT INTO trip_latest(id,latitude,longitude,eta_minutes,updated_at,expires_at,status) VALUES(1,${home.latitude+.01},${home.longitude+.01},5,${stamp},${stamp+3900000},'en_route') ON CONFLICT(id) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude,eta_minutes=excluded.eta_minutes,updated_at=excluded.updated_at,expires_at=excluded.expires_at,status=excluded.status`);
  await see('en_route');console.log('PASS home and nearby car data reached frame; test map visible for 30 seconds.');await wait(30000);
  const next=Date.now();const result=sql(`UPDATE trip_latest SET latitude=${home.latitude},longitude=${home.longitude},eta_minutes=NULL,updated_at=${next},expires_at=${next+900000},status='arrived' WHERE id=1 AND updated_at=${stamp}`);
  if(result.meta.changes!==1)throw Error('A real trip superseded the test; leaving it unchanged.');stamp=next;
  await see('arrived');console.log('PASS arrival/home state reached frame; test arrival visible for 30 seconds.');await wait(30000);
 }finally{
  if(saved){const status=saved.status==='arrived'?'arrived':'en_route';sql(`UPDATE trip_latest SET latitude=${saved.latitude},longitude=${saved.longitude},eta_minutes=${saved.eta_minutes===null?'NULL':saved.eta_minutes},updated_at=${saved.updated_at},expires_at=${saved.expires_at},status='${status}' WHERE id=1 AND updated_at=${stamp}`);}
  else sql(`DELETE FROM trip_latest WHERE id=1 AND updated_at=${stamp}`);
  console.log('Temporary display test restored; existing Shortcut credential was not touched.');
 }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
