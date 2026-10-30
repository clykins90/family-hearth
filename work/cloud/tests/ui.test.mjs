import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
const login=await readFile(new URL('../public/login.js',import.meta.url),'utf8');
test('cloud API sends cookies, never the frame bearer key, and surfaces CAS errors',async()=>{
 const calls=[];const context=vm.createContext({location:{hostname:'family.workers.dev',replace:()=>{}},document:{querySelector:()=>({})},setInterval:()=>{},fetch:async(...args)=>{calls.push(args);return {ok:false,status:409,json:async()=>({error:'Someone else changed the dashboard.'})};}});
 vm.runInContext(app,context);
 await assert.rejects(vm.runInContext("api('/api/state',{version:2})",context),/Someone else changed/);
 assert.equal(calls[0][1].credentials,'same-origin');assert.equal(calls[0][1].headers.Authorization,undefined);assert.equal(calls[0][1].body,'{"version":2}');
});
test('expired cloud sessions redirect to sign-in',async()=>{
 let redirect;const context=vm.createContext({location:{hostname:'family.workers.dev',replace:url=>redirect=url},document:{querySelector:()=>({})},setInterval:()=>{},fetch:async()=>({ok:false,status:401})});
 vm.runInContext(app,context);await assert.rejects(vm.runInContext("api('/api/state')",context),/sign in again/);assert.equal(redirect,'/login.html');
});
function loginContext(hash,initialized){const elements={};for(const id of ['login','submit','status','heading','intro','password','password-help'])elements[id]={addEventListener(){}};const calls=[];const context=vm.createContext({location:{hash,pathname:'/login.html'},history:{replaceState:(...a)=>calls.push(a)},document:{querySelector:q=>elements[q.slice(1)]},fetch:async()=>({ok:true,json:async()=>({initialized})})});vm.runInContext(login,context);return {elements,calls};}
test('bootstrap requires a private setup link and immediately removes its fragment',async()=>{
 const {elements,calls}=loginContext('',false);await new Promise(setImmediate);assert.equal(elements.submit.disabled,true);assert.match(elements.status.textContent,/private setup link/);assert.deepEqual(calls[0],[null,'','/login.html']);
});
test('valid setup opens passphrase creation while existing accounts get normal login',async()=>{
 const setup=loginContext('#setup=secret',false);const existing=loginContext('',true);await new Promise(setImmediate);assert.equal(setup.elements.submit.disabled,false);assert.equal(setup.elements.password.minLength,14);assert.equal(setup.elements.password.autocomplete,'new-password');assert.equal(existing.elements.submit.disabled,false);assert.equal(existing.elements.password.minLength,undefined);
});
