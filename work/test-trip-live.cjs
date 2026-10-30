const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const cloud=path.resolve(__dirname,'cloud'),adb=path.resolve(__dirname,'platform-tools/adb.exe');
function sql(command){const output=execFileSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','execute','family-hearth','--remote','--json','--command',command],{cwd:cloud,env:{...process.env,XDG_CONFIG_HOME:path.join(cloud,'.config'),WRANGLER_SEND_METRICS:'false'},encoding:'utf8'});return JSON.parse(output)[0];}
const origin='https://family-hearth.court-lykins.workers.dev',local='http://127.0.0.1:18765';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function req(base,route,key,data){return fetch(base+route,{method:data===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(10000)});}
(async()=>{
 const credential=crypto.randomBytes(32).toString('hex'),hash=crypto.createHash('sha256').update(credential).digest('hex');
 const inserted=sql(`INSERT OR IGNORE INTO tracking_credentials(id,token_hash,created_at) VALUES(1,'${hash}',${Date.now()})`);
 if(inserted.meta.changes!==1)throw Error('Existing owner tracking key found; live test refuses to replace it.');
 try{
  const pref=execFileSync(adb,['shell','cat','/data/user/0/family.hearth/shared_prefs/MainActivity.xml'],{encoding:'utf8'});
  const admin=pref.match(/name="token">([^<]+)/)[1],device=pref.match(/name="cloudToken">([^<]+)/)[1],photo=pref.match(/name="photoToken">([^<]+)/)[1];
  const index=await(await req(local,'/',admin)).text();
  for(const match of index.matchAll(/(?:src|href)="(\/[A-Za-z0-9_.-]+\.(?:js|css))"/g))assert.equal((await req(local,match[1],admin)).status,200,'Missing frame asset '+match[1]);
  assert.equal((await req(origin,'/api/trip',credential)).status,401);
  assert.equal((await req(origin,'/api/state',credential)).status,401);
  assert.equal((await req(origin,'/api/trip/update',device,{latitude:39.7527,longitude:-104.9992,etaMinutes:25})).status,401);
  assert.equal((await req(origin,'/api/trip/update',credential,{latitude:91,longitude:0})).status,400);
  const sent=await req(origin,'/api/trip/update',credential,{latitude:39.7527,longitude:-104.9992,etaMinutes:25});assert.equal(sent.status,200);assert.equal((await sent.json()).ok,true);
  assert.equal((await(await req(origin,'/api/trip',device)).json()).trip.latitude,39.7527);
  let seen=false;for(let n=0;n<12;n++){const response=await req(local,'/api/trip',admin);if(response.ok&&(await response.json()).trip?.latitude===39.7527){seen=true;break;}await wait(5000);}assert(seen,'Frame did not receive trip');
  const info=await(await req(local,'/api/device',admin)).json(),lan=new URL(info.urls[0]).origin;
  assert.equal((await req(lan,'/api/trip',photo)).status,401);assert.equal((await req(lan,'/api/trip',admin)).status,401);
  console.log('PASS live Shortcut upload, restricted key, coordinate validation, frame sync and LAN privacy. Temporary Denver station map visible for 45 seconds.');
  await wait(45000);
 }finally{
  sql(`DELETE FROM trip_latest WHERE id=1 AND EXISTS(SELECT 1 FROM tracking_credentials WHERE token_hash='${hash}'); DELETE FROM tracking_credentials WHERE token_hash='${hash}'; DELETE FROM login_limits WHERE key='${crypto.createHash('sha256').update('tracking:'+hash).digest('hex')}';`);
  assert.equal((await req(origin,'/api/trip/update',credential,{latitude:0,longitude:0})).status,401);
  console.log('PASS temporary trip/key removed and revoked key rejected.');
 }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
