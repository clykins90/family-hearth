const assert=require('node:assert/strict'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const pref=execFileSync('work/platform-tools/adb.exe',['shell','cat','/data/user/0/family.hearth/shared_prefs/MainActivity.xml'],{encoding:'utf8'});
const admin=pref.match(/name="token">([^<]+)/)[1],photo=pref.match(/name="photoToken">([^<]+)/)[1],local='http://127.0.0.1:18765';
async function req(base,path,key,body,origin){return fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',...(origin?{Origin:origin}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});}
(async()=>{
const info=await(await req(local,'/api/device',admin)).json(),lan=new URL(info.urls[0]).origin;
for(const key of [admin,photo])for(const path of ['/api/state','/api/device','/api/photos','/api/calendar','/api/ota/status'])assert.equal((await req(lan,path,key)).status,401,path);
assert.equal((await req(lan,'/api/photo-info',photo)).status,200);
assert.equal((await req(lan,'/api/photo',photo,{image:'invalid'},'https://hostile.example')).status,403);
assert.equal((await req(lan,'/api/photo',photo,{image:Buffer.from('not a JPEG').toString('base64')})).status,400);
const upload=await req(lan,'/api/photo',photo,{image:fs.readFileSync('work/screensaver-test.jpg').toString('base64')});assert.equal(upload.status,200);const added=await upload.json();
try{assert.equal((await req(lan,'/photo/'+added.name,photo)).status,401);assert((await(await req(local,'/api/photos',admin)).json()).includes(added.name));}finally{assert.equal((await req(local,'/photo/'+added.name,admin,{})).status,200);}
console.log('PASS live LAN upload-only scope, denied private data/control/photo reads, CSRF rejection, JPEG validation, upload and test cleanup');
})().catch(e=>{console.error(e);process.exitCode=1;});
