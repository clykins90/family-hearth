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

const family=await readFile(new URL('../public/family.js',import.meta.url),'utf8');
test('chore taps queue and retry as explicit completion even when the server already recorded the first tap',async()=>{
 const context=vm.createContext({location:{hostname:'family.workers.dev'},document:{querySelector:()=>({})},setInterval:()=>{}});
 vm.runInContext(family,context);
 vm.runInContext(app,context);
 const wins=[],calls=[];
 let saved=vm.runInContext(`today='2026-11-19';({version:1,children:['Jamie','Taylor'],tasks:[{id:'a',type:'chore',child:'Jamie'},{id:'b',type:'chore',child:'Taylor'}],lessons:[],checks:{},choreOverrides:{[today+'/b']:{child:'Jamie',id:'legacy-override'}}})`,context);
 context.render=()=>{};
 context.celebrate=child=>wins.push(child);
 context.api=async(path,next)=>{
  if(next===undefined)return structuredClone(saved);
  calls.push(next);
  if(calls.length===1){
   saved.checks['2026-11-19/a']=true;
   saved.version++;
   throw Object.assign(Error('conflict'),{status:409});
  }
  saved=structuredClone(next);saved.version++;
  return structuredClone(saved);
 };
 await vm.runInContext("Promise.all([toggleTask('a',true),toggleTask('b',true)])",context);
 assert.equal(calls.length,3);
 assert.deepEqual(saved.checks,{'2026-11-19/a':true,'2026-11-19/b':true});
 assert.deepEqual(wins,['Jamie']);
 assert.equal(vm.runInContext("choresForDay().find(t=>t.child==='Jamie'&&t.id==='b').id",context),'b');
 await vm.runInContext("toggleTask('a',false)",context);
 assert.equal(saved.checks['2026-11-19/a'],undefined);
});
test('maintenance counts dates across DST and clamps the day in a shorter month',()=>{
 const context=vm.createContext({Date,today:'2026-11-19'});
 vm.runInContext(family,context);
 for(const [unit,interval,lastCompleted,expected] of [
  ['days',1,'2026-03-08','2026-03-09'],
  ['weeks',4,'2026-10-24','2026-11-21'],
  ['months',6,'2026-08-31','2027-02-28'],
  ['months',6,'2027-08-31','2028-02-29']
 ]){
  context.item={unit,interval,lastCompleted};
  assert.equal(vm.runInContext('maintenanceNextDue(item)',context),expected);
 }
 assert.equal(vm.runInContext("maintenanceDueLabel('2026-11-20')",context),'Due tomorrow');
 assert.equal(vm.runInContext("maintenanceDueLabel('2026-11-17')",context),'2 days overdue');
});
test('school dates show month and day and subjects keep weekly order without timing labels',()=>{
 const context=vm.createContext({location:{hostname:'family.workers.dev'},document:{querySelector:()=>({})},setInterval:()=>{}});
 vm.runInContext(family,context);
 vm.runInContext(app,context);
 vm.runInContext("state.lessons=[{id:'late',time:'13:00',minutes:30,subject:'Reading',days:[1]},{id:'early',time:'09:00',minutes:30,subject:'Math',days:[1]},{id:'added',time:'23:59',minutes:1,untimed:true,subject:'Art',days:[1]}];state.schoolBreaks=[{id:'break',start:'2026-11-25',end:'2026-11-27'}]",context);
 const week=vm.runInContext('schoolDay(1)',context);
 assert.match(week,/Math.*Reading.*Art/);
 assert.doesNotMatch(week,/09:00|13:00|23:59|30 min/);
 assert.match(vm.runInContext('schoolDaysOffView()',context),/Nov 25 through Nov 27/);
 assert.doesNotMatch(vm.runInContext('schoolDaysOffView()',context),/2026-11/);
});
