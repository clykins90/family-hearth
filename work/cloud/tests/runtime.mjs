import assert from 'node:assert/strict';
const base='http://127.0.0.1:8788';
let cookie='';
async function req(path,data,auth=true){return fetch(base+path,{method:data===undefined?'GET':'POST',headers:{Origin:base,...(auth?{Cookie:cookie}:{}),...(data===undefined?{}:{'Content-Type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data),redirect:'manual',signal:AbortSignal.timeout(10000)});}
assert.equal((await req('/api/state',undefined,false)).status,401);
assert.equal((await req('/',undefined,false)).status,302);
let r=await req('/api/auth/login',{username:'qaowner',password:'local-testing-password-123456'},false);
assert.equal(r.status,200);cookie=r.headers.get('set-cookie').split(';')[0];
assert.equal((await req('/')).status,200);
let state=await (await req('/api/state')).json();
let changed=await req('/api/state',{...state,notes:[{id:'qa-note',text:'Runtime verified',color:'cream',size:'medium',expires:''}]});
assert.equal(changed.status,200);
assert.equal((await req('/api/state',state)).status,409);
assert.equal((await req('/api/screen-lock',{locked:true})).status,200);
assert.equal((await (await req('/api/device')).json()).screenLocked,true);
assert.equal((await req('/api/screen-lock',{locked:false})).status,200);
assert.equal((await req('/api/auth/logout',{})).status,200);
assert.equal((await req('/api/state')).status,401);
console.log('PASS actual local Worker: password login, protected assets, state persistence, stale-edit rejection, remote lock, session revocation');
