import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker,{compactCalendar} from '../worker/index.mjs';
import ICAL from '../../app/assets/ical.js';

function setup(){
 const sqlite=new DatabaseSync(':memory:');for(const file of ['0001.sql','0002.sql','0003.sql','0004.sql','0005.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const prepare=sql=>({bind(...args){return {async first(){return sqlite.prepare(sql).get(...args)||null;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return {meta:{changes:sqlite.prepare(sql).run(...args).changes}};}};}});
 const env={DB:{prepare,async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}},AUTH_PEPPER:'a'.repeat(64),BOOTSTRAP_TOKEN:'b'.repeat(64),ASSETS:{fetch:async()=>new Response('private dashboard')}};
 const call=async(path,{body,cookie,token,origin='https://hearth.example',ip='1.2.3.4'}={})=>{const headers={'CF-Connecting-IP':ip};if(body!==undefined){headers['Content-Type']='application/json';if(origin)headers.Origin=origin;}if(cookie)headers.Cookie=cookie;if(token)headers.Authorization='Bearer '+token;return worker.fetch(new Request('https://hearth.example'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)}),env);};
 const owner=async()=>{const r=await call('/api/auth/bootstrap',{body:{token:env.BOOTSTRAP_TOKEN,username:'owner',password:'a very long passphrase'}});assert.equal(r.status,200);return r.headers.get('Set-Cookie').split(';')[0];};
 return {env,call,owner,sqlite};
}
const initial={version:5,children:['Winslow','Darby'],tasks:[],lessons:[],checks:{},unknownMetadata:{preserve:true}};
test('one-time owner setup, secure cookie, CSRF, password login and logout',async()=>{
 const {call,owner}=setup();assert.equal((await call('/api/auth/status')).status,200);assert.equal((await call('/api/state')).status,401);
 assert.equal((await call('/api/auth/bootstrap',{body:{},origin:'https://evil.example'})).status,403);
 const cookie=await owner();assert.equal((await call('/api/auth/bootstrap',{body:{}})).status,409);
 assert.equal((await call('/api/auth/me',{cookie})).status,200);
 const login=await call('/api/auth/login',{body:{username:'owner',password:'a very long passphrase'}});assert.equal(login.status,200);assert.match(login.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);
 assert.equal((await call('/api/auth/login',{body:{username:'owner',password:'incorrect'}})).status,401);
 assert.equal((await call('/api/screen-lock',{cookie,body:{locked:true},origin:null})).status,403);
 assert.equal((await call('/api/auth/logout',{cookie,body:{}})).status,200);assert.equal((await call('/api/auth/me',{cookie})).status,401);
});
test('unseeded is explicit, seed once, state CAS and unknown metadata survives',async()=>{
 const {call,owner}=setup(),cookie=await owner();assert.equal((await call('/api/state',{cookie})).status,503);
 assert.equal((await call('/api/admin/devices',{cookie,body:{}})).status,503);
 assert.equal((await call('/api/admin/seed',{cookie,body:{state:initial}})).status,200);
 assert.equal((await call('/api/admin/seed',{cookie,body:{state:initial}})).status,409);
 const updated=await call('/api/state',{cookie,body:{...initial,tasks:[{id:'a',title:'Brush teeth'}]}});assert.equal(updated.status,200);const data=await updated.json();assert.equal(data.version,6);assert.deepEqual(data.unknownMetadata,initial.unknownMetadata);
 assert.equal((await call('/api/state',{cookie,body:initial})).status,409);
 assert.equal((await (await call('/api/state',{cookie})).json()).tasks.length,1);
});
test('agent cannot manage users, keys, calendar or screen lock and revocation invalidates existing sessions',async()=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();const created=await call('/api/admin/users',{cookie,body:{username:'instinct',password:'different long passphrase',role:'agent'}});assert.equal(created.status,201);const agent=await created.json();
 const login=await call('/api/auth/login',{body:{username:'instinct',password:'different long passphrase'}});const agentCookie=login.headers.get('Set-Cookie').split(';')[0];
 for(const [path,body] of [['/api/admin/users',undefined],['/api/admin/devices',{}],['/api/calendar-setting',{url:''}],['/api/screen-lock',{locked:true}]])assert.equal((await call(path,{cookie:agentCookie,body})).status,403,path);
 await call('/api/admin/seed',{cookie,body:{state:initial}});assert.equal((await call('/api/state',{cookie:agentCookie,body:initial})).status,200);
 assert.equal((await call('/api/admin/users/'+agent.id+'/revoke',{cookie,body:{}})).status,200);assert.equal((await call('/api/auth/me',{cookie:agentCookie})).status,401);
 assert.equal((await call('/api/auth/login',{body:{username:'instinct',password:'different long passphrase'}})).status,401);
 const rows=sqlite.prepare('SELECT * FROM users').all();assert.notEqual(rows[0].password_hash,rows[1].password_hash);assert.notEqual(rows[0].salt,rows[1].salt);
});
test('paired device scope, lock visibility and revocation',async()=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();await call('/api/admin/seed',{cookie,body:{state:initial}});const pair=await (await call('/api/admin/devices',{cookie,body:{name:'Frame'}})).json();
 assert.notEqual(sqlite.prepare('SELECT token_hash FROM devices').get().token_hash,pair.token);
 assert.equal((await call('/api/state',{token:pair.token})).status,200);assert.equal((await call('/api/state',{token:pair.token,body:initial,origin:null})).status,200);
 assert.equal((await call('/api/admin/users',{token:pair.token})).status,403);
 assert.equal((await call('/api/screen-lock',{token:pair.token,body:{locked:false}})).status,403);
 await call('/api/screen-lock',{cookie,body:{locked:true}});assert.equal((await (await call('/api/device',{token:pair.token})).json()).screenLocked,true);
 await call('/api/admin/devices/'+pair.id+'/revoke',{cookie,body:{}});assert.equal((await call('/api/state',{token:pair.token})).status,401);
});
test('expired session and login throttle; private assets cannot leak',async()=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();sqlite.prepare('UPDATE sessions SET expires_at=0').run();assert.equal((await call('/api/auth/me',{cookie})).status,401);
 assert.equal((await call('/')).status,302);assert.equal((await call('/app.js')).status,302);assert.equal((await call('/login.html')).status,200);
 for(let i=0;i<12;i++)assert.equal((await call('/api/auth/login',{body:{username:'owner',password:'wrong'}})).status,401);
 assert.equal((await call('/api/auth/login',{body:{username:'owner',password:'wrong'}})).status,429);
});
test('calendar URL rejects credentials, redirects origins, query tricks and non-HTTPS',async()=>{
 const {call,owner}=setup(),cookie=await owner();for(const url of ['http://calendar.google.com/calendar/ical/a.ics','https://calendar.google.com.evil.test/calendar/ical/a.ics','https://user@calendar.google.com/calendar/ical/a.ics','https://calendar.google.com/calendar/ical/a.ics?x=y','https://127.0.0.1/calendar/ical/a.ics'])assert.equal((await call('/api/calendar-setting',{cookie,body:{url}})).status,400,url);
 assert.equal((await call('/api/calendar-setting',{cookie,body:{url:'https://calendar.google.com/calendar/ical/example/private-token/basic.ics'}})).status,200);
 assert.equal((await (await call('/api/device',{cookie})).json()).calendarConnected,true);
});
test('calendar fetch uses Workers-compatible redirect blocking, caches events and rejects redirects',async(t)=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();
 const url='https://calendar.google.com/calendar/ical/example/private-token/basic.ics';
 await call('/api/calendar-setting',{cookie,body:{url}});
 const ics='BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Family dinner\r\nEND:VEVENT\r\nEND:VCALENDAR';
 let requests=0,redirect=false;
 t.mock.method(globalThis,'fetch',async(address,options)=>{
  requests++;assert.equal(address,url);assert.equal(options.redirect,'manual');
  return redirect?new Response(null,{status:302,headers:{Location:'https://untrusted.example/'}}):new Response(ics);
 });
 const first=await call('/api/calendar',{cookie});assert.equal(first.status,200);assert.equal(await first.text(),compactCalendar(ics));
 assert.equal(await (await call('/api/calendar',{cookie})).text(),compactCalendar(ics));assert.equal(requests,1);
 sqlite.prepare("UPDATE settings SET value='0' WHERE key='calendarFetched'").run();redirect=true;
 const rejected=await call('/api/calendar',{cookie});assert.equal(rejected.status,502);assert.equal(requests,2);
 assert.equal(sqlite.prepare("SELECT value FROM settings WHERE key='calendarCache'").get().value,compactCalendar(ics));
 assert.equal((await rejected.json()).error,'Google Calendar is unavailable');
});
test('adding calendars preserves legacy Family, exposes no feed secrets, and removes only the selected calendar',async()=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();
 const family='https://calendar.google.com/calendar/ical/family/private-family/basic.ics',personal='https://calendar.google.com/calendar/ical/personal/private-personal/basic.ics';
 sqlite.prepare('INSERT INTO settings(key,value) VALUES (?,?)').run('calendarURL',family);
 let device=await (await call('/api/device',{cookie})).json();assert.deepEqual(device.calendars,[{id:'legacy',name:'Family'}]);
 const added=await call('/api/calendar-setting',{cookie,body:{action:'add',url:personal,name:'Court'}});assert.equal(added.status,200);
 const result=await added.json();assert.equal(result.calendars.length,2);assert.equal(result.calendars[0].name,'Family');assert.equal(result.calendars[1].name,'Court');assert.match(result.calendars[1].id,/^[a-f0-9]{64}$/);
 device=await (await call('/api/device',{cookie})).json();assert.equal(device.calendarConnected,true);assert.deepEqual(device.calendars,result.calendars);assert.ok(!JSON.stringify(device).includes('private-'));
 assert.equal(sqlite.prepare("SELECT value FROM settings WHERE key='calendarURL'").get().value,family);
 assert.equal((await call('/api/calendar-setting',{cookie,body:{action:'add',url:personal,name:'Personal'}})).status,200);
 assert.equal((await (await call('/api/device',{cookie})).json()).calendars.length,2);
 assert.equal((await call('/api/calendar-setting',{cookie,body:{action:'remove',id:'unknown'}})).status,404);
 await call('/api/calendar-setting',{cookie,body:{action:'remove',id:'legacy'}});
 device=await (await call('/api/device',{cookie})).json();assert.deepEqual(device.calendars,[{id:result.calendars[1].id,name:'Personal'}]);
 assert.equal(sqlite.prepare("SELECT value FROM settings WHERE key='calendarURL'").get().value,personal);
 await call('/api/calendar-setting',{cookie,body:{action:'remove',id:result.calendars[1].id}});
 assert.equal((await (await call('/api/device',{cookie})).json()).calendarConnected,false);assert.equal((await call('/api/calendar',{cookie})).status,404);
});
const currentCalendarDate=()=>new Date().toISOString().slice(0,10).replaceAll('-','');
test('multiple calendars merge timezones, recurring masters, exceptions and duplicate invitations',async(t)=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();
 const urls=['family','personal'].map(id=>'https://calendar.google.com/calendar/ical/'+id+'/private-example/basic.ics');
 for(let i=0;i<urls.length;i++)await call('/api/calendar-setting',{cookie,body:{action:'add',url:urls[i],name:['Family','Court'][i]}});
 const timezone='BEGIN:VTIMEZONE\r\nTZID:America/Denver\r\nBEGIN:STANDARD\r\nDTSTART:19701101T020000\r\nTZOFFSETFROM:-0600\r\nTZOFFSETTO:-0700\r\nEND:STANDARD\r\nEND:VTIMEZONE';
 const master='BEGIN:VEVENT\r\nUID:shared\r\nDTSTART;TZID=America/Denver:20261101T120000\r\nDTEND;TZID=America/Denver:20261101T130000\r\nRRULE:FREQ=WEEKLY;COUNT=3\r\nSUMMARY:Family \r\n dinner\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\nEND:VEVENT';
 const exception='BEGIN:VEVENT\r\nUID:shared\r\nRECURRENCE-ID;TZID=America/Denver:20261108T120000\r\nDTSTART;TZID=America/Denver:20261108T140000\r\nSUMMARY:Later dinner\r\nEND:VEVENT';
 const personal='BEGIN:VEVENT\r\nUID:personal\r\nDTSTART:'+currentCalendarDate()+'T120000Z\r\nSUMMARY:Appointment\r\nEND:VEVENT';
 const wrap=parts=>'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'+parts.join('\r\n')+'\r\nEND:VCALENDAR\r\n';
 let requests=0;t.mock.method(globalThis,'fetch',async url=>{requests++;return new Response(url===urls[0]?wrap([timezone,master,exception]):wrap([timezone,master,exception,personal]));});
 const response=await call('/api/calendar',{cookie});assert.equal(response.status,200);const merged=await response.text();
 assert.equal((merged.match(/BEGIN:VCALENDAR/g)||[]).length,1);assert.equal((merged.match(/BEGIN:VTIMEZONE/g)||[]).length,1);assert.equal((merged.match(/BEGIN:VEVENT/g)||[]).length,3);assert.equal((merged.match(/BEGIN:VALARM/g)||[]).length,0);
 assert.ok(merged.includes('SUMMARY:Family dinner'));assert.ok(merged.includes('RECURRENCE-ID;TZID=America/Denver:20261108T120000'));assert.ok(merged.includes('SUMMARY:Appointment'));assert.equal(requests,2);
 const parsed=new ICAL.Component(ICAL.parse(merged));assert.equal(parsed.getAllSubcomponents('vevent').length,3);assert.equal(parsed.getAllSubcomponents('vtimezone').length,1);
 const recurring=new ICAL.Event(parsed.getAllSubcomponents('vevent')[0]);recurring.relateException(new ICAL.Event(parsed.getAllSubcomponents('vevent')[1]));
 const iterator=recurring.iterator();iterator.next();const second=iterator.next();assert.equal(recurring.getOccurrenceDetails(second).item.summary,'Later dinner');
 assert.equal(await (await call('/api/calendar',{cookie})).text(),merged);assert.equal(requests,2);
 const id=(await (await call('/api/device',{cookie})).json()).calendars[1].id;await call('/api/calendar-setting',{cookie,body:{action:'remove',id}});
 assert.equal(sqlite.prepare("SELECT value FROM settings WHERE key='calendarCache'").get(),undefined);
 const after=await (await call('/api/calendar',{cookie})).text();assert.ok(!after.includes('Appointment'));assert.equal(requests,3);
});
test('calendar additions are bounded, URL-validated and name-validated without altering existing sources',async()=>{
 const {call,owner}=setup(),cookie=await owner();
 const url=i=>'https://calendar.google.com/calendar/ical/'+i+'/private-example/basic.ics';
 for(let i=0;i<5;i++)assert.equal((await call('/api/calendar-setting',{cookie,body:{action:'add',url:url(i),name:'Calendar '+i}})).status,200);
 for(const body of [{action:'add',url:url(5)},{action:'add',url:'https://evil.example/feed.ics'},{action:'add',url:url(0),name:''},{action:'add',url:url(0),name:123},{action:'add',url:url(0),name:'x'.repeat(81)},{action:'unknown'}])assert.equal((await call('/api/calendar-setting',{cookie,body})).status,400);
 assert.equal((await (await call('/api/device',{cookie})).json()).calendars.length,5);
 await call('/api/calendar-setting',{cookie,body:{url:url(9),name:'Replacement'}});assert.equal((await (await call('/api/device',{cookie})).json()).calendars.length,1);
 await call('/api/calendar-setting',{cookie,body:{url:''}});assert.equal((await (await call('/api/device',{cookie})).json()).calendarConnected,false);
});
test('invalid and oversized calendar feeds never replace a cached calendar',async(t)=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();await call('/api/calendar-setting',{cookie,body:{url:'https://calendar.google.com/calendar/ical/example/private-token/basic.ics'}});
 let text='BEGIN:VCALENDAR\r\nEND:VCALENDAR';t.mock.method(globalThis,'fetch',async()=>new Response(text));
 assert.equal((await call('/api/calendar',{cookie})).status,200);
 for(const invalid of ['<html>Login</html>','BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nEND:VCALENDAR','x'.repeat(10*1024*1024+1)]){
  sqlite.prepare("UPDATE settings SET value='0' WHERE key='calendarFetched'").run();text=invalid;assert.equal((await call('/api/calendar',{cookie})).status,502);
  assert.equal(sqlite.prepare("SELECT value FROM settings WHERE key='calendarCache'").get().value,compactCalendar('BEGIN:VCALENDAR\r\nEND:VCALENDAR'));
 }
});
test('multi-megabyte calendar caches use bounded UTF-8 chunks and remove obsolete chunks atomically',async(t)=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();await call('/api/calendar-setting',{cookie,body:{url:'https://calendar.google.com/calendar/ical/example/private-token/basic.ics'}});
 const large='BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:large\r\nDTSTART:'+currentCalendarDate()+'T120000Z\r\nSUMMARY:'+('\u{1F916}\u00e9'.repeat(400000))+'\r\nEND:VEVENT\r\nEND:VCALENDAR';
 assert.ok(Buffer.byteLength(large)>2000000);let text=large,requests=0;t.mock.method(globalThis,'fetch',async()=>{requests++;return new Response(text);});
 assert.equal(await (await call('/api/calendar',{cookie})).text(),compactCalendar(large));
 const chunks=sqlite.prepare("SELECT key,value FROM settings WHERE key GLOB 'calendarCacheChunk:*'").all();assert.ok(chunks.length>4);for(const chunk of chunks){assert.ok(Buffer.byteLength(chunk.value)<=500000);assert.ok(!chunk.value.includes('\ufffd'));}
 assert.equal(sqlite.prepare("SELECT value FROM settings WHERE key='calendarCache'").get(),undefined);
 assert.equal(await (await call('/api/calendar',{cookie})).text(),compactCalendar(large));assert.equal(requests,1);
 sqlite.prepare("UPDATE settings SET value='0' WHERE key='calendarFetched'").run();text='BEGIN:VCALENDAR\r\nEND:VCALENDAR';
 assert.equal(await (await call('/api/calendar',{cookie})).text(),compactCalendar(text));assert.equal(sqlite.prepare("SELECT count(*) AS n FROM settings WHERE key GLOB 'calendarCacheChunk:*'").get().n,0);
 assert.equal(sqlite.prepare("SELECT value FROM settings WHERE key='calendarCacheChunks'").get(),undefined);
 sqlite.prepare("UPDATE settings SET value='0' WHERE key='calendarFetched'").run();text=large;await call('/api/calendar',{cookie});
 await call('/api/calendar-setting',{cookie,body:{url:''}});assert.equal(sqlite.prepare("SELECT count(*) AS n FROM settings WHERE key LIKE 'calendarCache%' OR key='calendarFetched'").get().n,0);
});
test('migrated legacy Family plus personal calendar can publish and reuse a large merged cache',async(t)=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();
 const family='https://calendar.google.com/calendar/ical/family/private-family/basic.ics',personal='https://calendar.google.com/calendar/ical/personal/private-personal/basic.ics';
 sqlite.prepare('INSERT INTO settings(key,value) VALUES (?,?)').run('calendarURL',family);
 const added=await call('/api/calendar-setting',{cookie,body:{action:'add',url:personal,name:'Court'}});assert.equal(added.status,200);assert.equal((await added.json()).calendars[0].id,'legacy');
 let requests=0;t.mock.method(globalThis,'fetch',async url=>{requests++;return new Response(url===family?'BEGIN:VCALENDAR\r\nEND:VCALENDAR':'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:personal\r\nDTSTART:'+currentCalendarDate()+'T120000Z\r\nSUMMARY:Personal event'+'x'.repeat(2200000)+'\r\nEND:VEVENT\r\nEND:VCALENDAR');});
 const response=await call('/api/calendar',{cookie});assert.equal(response.status,200);const text=await response.text();assert.ok(text.includes('SUMMARY:Personal event'));assert.ok(Buffer.byteLength(text)>2000000);
 assert.equal(await (await call('/api/calendar',{cookie})).text(),text);assert.equal(requests,2);assert.ok(sqlite.prepare("SELECT count(*) AS n FROM settings WHERE key GLOB 'calendarCacheChunk:*'").get().n>4);
});
test('an in-flight calendar fetch cannot restore a removed source or its cache',async(t)=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();await call('/api/calendar-setting',{cookie,body:{url:'https://calendar.google.com/calendar/ical/example/private-token/basic.ics'}});
 t.mock.method(globalThis,'fetch',async()=>{assert.equal((await call('/api/calendar-setting',{cookie,body:{url:''}})).status,200);return new Response('BEGIN:VCALENDAR\r\nEND:VCALENDAR');});
 const response=await call('/api/calendar',{cookie});assert.equal(response.status,409);
 assert.equal(sqlite.prepare("SELECT count(*) AS n FROM settings WHERE key LIKE 'calendarCache%' OR key='calendarFetched'").get().n,0);assert.equal((await call('/api/calendar',{cookie})).status,404);
});
test('combined calendar downloads are capped at fourteen MiB before caching',async(t)=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();for(const id of ['one','two'])await call('/api/calendar-setting',{cookie,body:{action:'add',url:'https://calendar.google.com/calendar/ical/'+id+'/private-token/basic.ics',name:id}});
 const text='BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:large\r\nDESCRIPTION:'+'x'.repeat(9*1024*1024)+'\r\nEND:VEVENT\r\nEND:VCALENDAR';
 t.mock.method(globalThis,'fetch',async()=>new Response(text));const response=await call('/api/calendar',{cookie});assert.equal(response.status,502);assert.match((await response.json()).error,/14 MB/);
 assert.equal(sqlite.prepare("SELECT count(*) AS n FROM settings WHERE key LIKE 'calendarCache%' OR key='calendarFetched'").get().n,0);
});
test('display calendar removes thousands of old events and bulky metadata without losing current dates or recurrence',()=>{
 const wrap=parts=>'BEGIN:VCALENDAR\r\n'+parts.join('\r\n')+'\r\nEND:VCALENDAR';
 const event=(id,properties)=>'BEGIN:VEVENT\r\nUID:'+id+'\r\n'+properties+'\r\nEND:VEVENT';
 const old=Array.from({length:3000},(_,i)=>event('old-'+i,'DTSTART:20200101T120000Z\r\nSUMMARY:History\r\nDESCRIPTION:'+'x'.repeat(300)));
 const zone='BEGIN:VTIMEZONE\r\nTZID:America/Denver\r\nBEGIN:STANDARD\r\nDTSTART:19701101T020000\r\nTZOFFSETFROM:-0600\r\nTZOFFSETTO:-0700\r\nEND:STANDARD\r\nEND:VTIMEZONE';
 const input=wrap([...old,zone,
  event('today','DTSTART;TZID=America/Denver:20261031T120000\r\nDTEND;TZID=America/Denver:20261031T140000\r\nSUMMARY:Today\r\nDESCRIPTION:big\r\n folded description\r\nATTENDEE:mailto:person@example.test\r\nATTACH:https://example.test/private\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT15M\r\nEND:VALARM'),
  event('all-day','DTSTART;VALUE=DATE:20261101\r\nDTEND;VALUE=DATE:20261103\r\nSUMMARY:All day'),
  event('long','DTSTART:20200101T120000Z\r\nDTEND:20261110T120000Z\r\nSUMMARY:Long event'),
  event('duration','DTSTART:20200101T120000Z\r\nDURATION:P3000D\r\nSUMMARY:Duration event'),
  event('future','DTSTART:20300101T120000Z\r\nSUMMARY:Far future'),
  event('recurring','DTSTART:20200101T120000Z\r\nRRULE:FREQ=YEARLY\r\nRDATE:20261101T120000Z\r\nEXDATE:20260101T120000Z\r\nSUMMARY:Recurs'),
  event('recurring','RECURRENCE-ID:20200101T120000Z\r\nDTSTART:20261102T120000Z\r\nSTATUS:CANCELLED\r\nSUMMARY:Moved exception')]);
 const output=compactCalendar(input,Date.parse('2026-10-31T12:00:00Z'));assert.ok(output.length<input.length/100);
 assert.doesNotMatch(output,/UID:old-|UID:future|DESCRIPTION|ATTENDEE|ATTACH|VALARM|folded description/);
 for(const value of ['SUMMARY:Today','TZID=America/Denver','DTSTART;VALUE=DATE:20261101','DTEND;VALUE=DATE:20261103','SUMMARY:Long event','DURATION:P3000D','RRULE:FREQ=YEARLY','RDATE:20261101T120000Z','EXDATE:20260101T120000Z','RECURRENCE-ID:20200101T120000Z','STATUS:CANCELLED',zone])assert.ok(output.includes(value),value);
 const parsed=new ICAL.Component(ICAL.parse(output));assert.equal(parsed.getAllSubcomponents('vevent').length,6);assert.equal(parsed.getAllSubcomponents('vtimezone').length,1);
});
test('old full-history cache is invalidated when display format changes',async(t)=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();await call('/api/calendar-setting',{cookie,body:{url:'https://calendar.google.com/calendar/ical/example/private-token/basic.ics'}});
 const raw=sqlite.prepare("SELECT value FROM settings WHERE key='calendarSources'").get().value;
 const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))).toString('hex');
 for(const [key,value] of [['calendarCache','old full history'],['calendarCacheConfig',hash],['calendarFetched',String(Math.floor(Date.now()/1000))]])sqlite.prepare('INSERT INTO settings(key,value) VALUES (?,?)').run(key,value);
 let requests=0;t.mock.method(globalThis,'fetch',async()=>{requests++;return new Response('BEGIN:VCALENDAR\r\nEND:VCALENDAR');});
 const response=await call('/api/calendar',{cookie});assert.equal(response.status,200);assert.match(await response.text(),/Display calendar/);assert.equal(requests,1);
});
test('hostile authenticated state cannot inject rendered IDs, child names or lesson attributes',async()=>{
 const {call,owner}=setup(),cookie=await owner();await call('/api/admin/seed',{cookie,body:{state:initial}});
 const hostile=[
  {...initial,tasks:[{id:"x');alert(1);//",title:'Chore'}]},
  {...initial,children:['<img src=x onerror=alert(1)>']},
  {...initial,lessons:[{id:'lesson',time:'09:00',minutes:'<img src=x>',days:[1]}]},
  {...initial,lessons:[{id:'lesson',time:'09:00" autofocus onfocus="alert(1)',minutes:30,days:[1]}]},
  {...initial,notes:[{id:'note',text:{broken:true}}]},
  {...initial,shopping:'not a list'},
  {...initial,choreOverrides:{'2026-10-29/a':{id:"x');alert(1);//"}}},
  {...initial,tasks:[{id:'same'},{id:'same'}]},
  JSON.parse(JSON.stringify(initial).replace('"checks":{}','"checks":{},"__proto__":{"admin":true}')),
  {...initial,version:Number.MAX_SAFE_INTEGER},
  {...initial,notes:Array.from({length:101},(_,i)=>({id:'n'+i,text:'x'}))}
 ];
 for(const state of hostile)assert.equal((await call('/api/state',{cookie,body:state})).status,400,JSON.stringify(state).slice(0,150));
 assert.equal((await (await call('/api/state',{cookie})).json()).version,initial.version);
 const valid={...initial,notes:[{id:'note-1',text:'<ordinary free text remains safely escaped by UI>',color:'cream'}],homeLayout:[{id:'note-note-1',x:0,y:0,w:4,h:4}]};assert.equal((await call('/api/state',{cookie,body:valid})).status,200);
});
test('oversized payload is rejected without replacing existing data',async()=>{
 const {call,owner}=setup(),cookie=await owner();await call('/api/admin/seed',{cookie,body:{state:initial}});
 assert.equal((await call('/api/state',{cookie,body:{...initial,metadata:'x'.repeat(1024*1024)}})).status,413);
 assert.equal((await (await call('/api/state',{cookie})).json()).version,initial.version);
});
test('OTA manifest and package scope, missing releases and revocation',async()=>{
 const {call,owner,env}=setup(),cookie=await owner();await call('/api/admin/seed',{cookie,body:{state:initial}});const frame=await (await call('/api/admin/devices',{cookie,body:{}})).json();
 const manifest={payload:'signed-base64-payload',signature:'signed-base64-signature'};const paths=[];
 env.ASSETS.fetch=async request=>{const path=new URL(request.url).pathname;paths.push(path);return path==='/releases/latest.json'?new Response(JSON.stringify(manifest)):new Response(new Uint8Array([80,75,3,4]),{headers:{'Content-Type':'application/vnd.android.package-archive'}});};
 assert.equal((await call('/api/updates/latest')).status,401);
 assert.deepEqual(await (await call('/api/updates/latest',{token:frame.token})).json(),manifest);assert.equal(paths[0],'/releases/latest.json');
 assert.equal((await call('/api/updates/latest',{cookie})).status,200);
 assert.equal((await call('/releases/hearth-8.apk',{token:frame.token})).status,200);
 for(const path of ['/releases/hearth-0.apk','/releases/hearth-01.apk','/releases/other.apk','/releases/latest.json','/releases/hearth-8.apk?key=test'])assert.equal((await call(path,{token:frame.token})).status,403,path);
 assert.equal((await call('/releases/hearth-8.apk')).status,401);assert.equal((await call('/releases/hearth-8.apk',{cookie})).status,403);
 assert.equal((await call('/%72eleases/hearth-8.apk',{cookie})).status,400);
 env.ASSETS.fetch=async()=>new Response('not found',{status:404});assert.equal((await call('/api/updates/latest',{token:frame.token})).status,404);
 env.ASSETS.fetch=async()=>new Response('<html>SPA fallback</html>',{headers:{'Content-Type':'text/html'}});assert.equal((await call('/api/updates/latest',{token:frame.token})).status,404);assert.equal((await call('/releases/hearth-8.apk',{token:frame.token})).status,404);
 await call('/api/admin/devices/'+frame.id+'/revoke',{cookie,body:{}});assert.equal((await call('/api/updates/latest',{token:frame.token})).status,401);
});
test('OTA reports are bounded, device-only and cannot impersonate another device; check is owner-only monotonic',async()=>{
 const {call,owner,env}=setup(),cookie=await owner();await call('/api/admin/seed',{cookie,body:{state:initial}});const one=await (await call('/api/admin/devices',{cookie,body:{name:'One'}})).json(),two=await (await call('/api/admin/devices',{cookie,body:{name:'Two'}})).json();
 const report={versionCode:8,status:'up_to_date',error:''};assert.equal((await call('/api/updates/report',{cookie,body:report})).status,403);
 assert.equal((await call('/api/updates/report',{token:one.token,origin:null,body:{...report,id:two.id}})).status,200);
 const rows=await (await call('/api/admin/devices',{cookie})).json();assert.equal(rows.find(r=>r.id===one.id).currentVersion,8);assert.equal(rows.find(r=>r.id===one.id).updateStatus,'up_to_date');assert.equal(rows.find(r=>r.id===two.id).currentVersion,null);
 for(const change of [{versionCode:0},{versionCode:1.5},{status:'<script>'},{error:'x'.repeat(501)}])assert.equal((await call('/api/updates/report',{token:one.token,body:{...report,...change}})).status,400);
 assert.equal((await call('/api/admin/updates/check',{token:one.token,body:{}})).status,403);
 for(const role of ['family','agent']){await call('/api/admin/users',{cookie,body:{username:role,password:'a role passphrase long',role}});const login=await call('/api/auth/login',{body:{username:role,password:'a role passphrase long'}});const roleCookie=login.headers.get('Set-Cookie').split(';')[0];assert.equal((await call('/api/admin/updates/check',{cookie:roleCookie,body:{}})).status,403);assert.equal((await call('/api/updates/report',{cookie:roleCookie,body:report})).status,403);if(role==='agent')assert.equal((await call('/api/updates/latest',{cookie:roleCookie})).status,403);}
 const first=await (await call('/api/admin/updates/check',{cookie,body:{}})).json(),second=await (await call('/api/admin/updates/check',{cookie,body:{}})).json();assert.ok(second.updateRequestedAt>first.updateRequestedAt);assert.equal((await (await call('/api/device',{token:one.token})).json()).updateRequestedAt,second.updateRequestedAt);
 assert.equal((await call('/api/device',{token:one.token,body:{}})).status,403);assert.equal((await call('/api/updates/report',{token:one.token})).status,403);
});
test('normalized account throttle stops rotating IPs and does not allocate buckets for malformed usernames',async()=>{
 const {call,owner,sqlite}=setup();await owner();for(let i=0;i<20;i++)assert.equal((await call('/api/auth/login',{ip:'10.0.0.'+i,body:{username:i%2?' OWNER ':'owner',password:'wrong'}})).status,401);
 assert.equal((await call('/api/auth/login',{ip:'10.1.0.1',body:{username:'owner',password:'a very long passphrase'}})).status,429);
 const before=sqlite.prepare('SELECT COUNT(*) AS n FROM login_limits').get().n;
 assert.equal((await call('/api/auth/login',{ip:'10.1.0.1',body:{username:'x'.repeat(10000),password:'wrong'}})).status,401);
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM login_limits').get().n,before);
});
test('authentication cleanup removes only bounded expired rows and preserves active sessions/limits',async()=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();const userId=sqlite.prepare('SELECT id FROM users').get().id;
 for(let i=0;i<30;i++){sqlite.prepare('INSERT INTO sessions(hash,user_id,expires_at) VALUES (?,?,0)').run('expired'+i,userId);sqlite.prepare('INSERT INTO login_limits(key,attempts,reset_at) VALUES (?,1,0)').run('expired'+i);}
 const response=await call('/api/auth/login',{body:{username:'owner',password:'wrong'}});assert.equal(response.status,401);
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM sessions WHERE expires_at=0').get().n,5);assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM login_limits WHERE reset_at=0').get().n,5);
 assert.equal((await call('/api/auth/me',{cookie})).status,200);
 await call('/api/auth/login',{body:{username:'owner',password:'wrong'}});assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM sessions WHERE expires_at=0').get().n,0);assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM login_limits WHERE reset_at=0').get().n,0);
 assert.equal(sqlite.prepare('SELECT MAX(attempts) AS n FROM login_limits').get().n,2);
});
test('modest CSP and browser permission restrictions cover pages and API errors',async()=>{
 const {call}=setup();for(const path of ['/login.html','/api/state']){const response=await call(path);assert.equal(response.headers.get('Content-Security-Policy'),"base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'");assert.equal(response.headers.get('Permissions-Policy'),'geolocation=(), camera=(), microphone=()');}
});
test('trip key is write-only, hashed, rotating and revocable; private location never enters state',async()=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();await call('/api/admin/seed',{cookie,body:{state:initial}});const frame=await (await call('/api/admin/devices',{cookie,body:{}})).json();
 assert.deepEqual(await (await call('/api/admin/tracking-token',{cookie})).json(),{configured:false});
 const {token}=await (await call('/api/admin/tracking-token',{cookie,body:{}})).json();assert.match(token,/^[a-f0-9]{64}$/);assert.notEqual(sqlite.prepare('SELECT token_hash FROM tracking_credentials').get().token_hash,token);
 assert.deepEqual(await (await call('/api/admin/tracking-token',{cookie})).json(),{configured:true});
 const payload={latitude:39.7,longitude:-104.9,etaMinutes:25};const update=await call('/api/trip/update',{token,origin:null,body:payload});assert.equal(update.status,200);const receipt=await update.json();assert.deepEqual(Object.keys(receipt).sort(),['ok','updatedAt']);
 const trip=(await (await call('/api/trip',{token:frame.token})).json()).trip;assert.equal(trip.latitude,payload.latitude);assert.equal(trip.etaMinutes,25);assert.equal(trip.expiresAt-trip.updatedAt,85*60000);
 assert.deepEqual(await (await call('/api/state',{cookie})).json(),initial);
 for(const path of ['/api/trip','/api/state','/api/device','/api/admin/tracking-token'])assert.equal((await call(path,{token})).status,401,path);
 assert.equal((await call('/api/trip/update',{cookie,body:payload})).status,401);assert.equal((await call('/api/trip/update',{token:frame.token,body:payload})).status,401);
 const rotated=await (await call('/api/admin/tracking-token',{cookie,body:{}})).json();assert.notEqual(rotated.token,token);assert.deepEqual(await (await call('/api/trip',{cookie})).json(),{trip:null});assert.equal((await call('/api/trip/update',{token,body:payload})).status,401);
 await call('/api/trip/update',{token:rotated.token,body:payload});await call('/api/admin/tracking-token/revoke',{cookie,body:{}});assert.equal((await call('/api/trip/update',{token:rotated.token,body:payload})).status,401);assert.deepEqual(await (await call('/api/trip',{cookie})).json(),{trip:null});
});
test('trip role restrictions, owner CSRF, expiry, dismissal and bounded valid payloads',async()=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();await call('/api/admin/seed',{cookie,body:{state:initial}});const frame=await (await call('/api/admin/devices',{cookie,body:{}})).json();const {token}=await (await call('/api/admin/tracking-token',{cookie,body:{}})).json();const payload={latitude:0,longitude:0};
 for(const change of [{latitude:91},{latitude:-91},{longitude:181},{latitude:'1'},{latitude:null},{etaMinutes:0},{etaMinutes:721},{etaMinutes:'30'},{etaMinutes:null}])assert.equal((await call('/api/trip/update',{token,body:{...payload,...change}})).status,400);
 await call('/api/trip/update',{token,body:payload});const standard=(await (await call('/api/trip',{cookie})).json()).trip;assert.equal(standard.expiresAt-standard.updatedAt,120*60000);
 await call('/api/trip/update',{token,body:{...payload,etaMinutes:720}});const capped=(await (await call('/api/trip',{cookie})).json()).trip;assert.equal(capped.expiresAt-capped.updatedAt,720*60000);
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM trip_latest').get().n,1);sqlite.prepare('UPDATE trip_latest SET expires_at=0').run();assert.deepEqual(await (await call('/api/trip',{cookie})).json(),{trip:null});assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM trip_latest').get().n,0);
 assert.equal((await call('/api/admin/tracking-token',{cookie,body:{},origin:'https://evil.example'})).status,403);
 assert.equal((await call('/api/trip/dismiss',{token:frame.token,body:{}})).status,403);
 for(const role of ['family','agent']){await call('/api/admin/users',{cookie,body:{username:role,password:'a role passphrase long',role}});const login=await call('/api/auth/login',{body:{username:role,password:'a role passphrase long'}});const roleCookie=login.headers.get('Set-Cookie').split(';')[0];for(const path of ['/api/admin/tracking-token','/api/admin/tracking-token/revoke'])assert.equal((await call(path,{cookie:roleCookie,body:{}})).status,403);assert.equal((await call('/api/trip/update',{cookie:roleCookie,body:payload})).status,401);assert.equal((await call('/api/trip',{cookie:roleCookie})).status,role==='family'?200:403);assert.equal((await call('/api/trip/dismiss',{cookie:roleCookie,body:{}})).status,role==='family'?200:403);}
});
test('trip updates have their own sixty-per-window quota and rotating IPs cannot evade it',async()=>{
 const {call,owner}=setup(),cookie=await owner();const {token}=await (await call('/api/admin/tracking-token',{cookie,body:{}})).json();for(let i=0;i<60;i++)assert.equal((await call('/api/trip/update',{token,ip:'10.0.0.'+i,origin:null,body:{latitude:1,longitude:2}})).status,200);assert.equal((await call('/api/trip/update',{token,ip:'10.2.0.1',body:{latitude:1,longitude:2}})).status,429);
 assert.equal((await call('/api/auth/login',{body:{username:'owner',password:'a very long passphrase'}})).status,200);
});
test('explicit arrival needs configured private home, preserves tracking key and expires after fifteen minutes',async()=>{
 const {call,owner,sqlite}=setup(),cookie=await owner();await call('/api/admin/seed',{cookie,body:{state:initial}});const {token}=await (await call('/api/admin/tracking-token',{cookie,body:{}})).json();
 assert.deepEqual(await (await call('/api/admin/home-location',{cookie})).json(),{home:null});assert.equal((await call('/api/trip/arrive',{token,origin:null,body:{}})).status,409);
 const home={latitude:39.7,longitude:-104.9};assert.deepEqual(await (await call('/api/admin/home-location',{cookie,body:home})).json(),{home});
 const arrival=await call('/api/trip/arrive',{token,origin:null,body:{}});assert.equal(arrival.status,200);const receipt=await arrival.json();assert.deepEqual(Object.keys(receipt).sort(),['ok','updatedAt']);assert.equal(receipt.ok,true);
 const trip=(await (await call('/api/trip',{cookie})).json()).trip;assert.equal(trip.status,'arrived');assert.deepEqual(trip.home,home);assert.equal(trip.latitude,home.latitude);assert.equal(trip.longitude,home.longitude);assert.equal(trip.etaMinutes,null);assert.equal(trip.expiresAt-trip.updatedAt,15*60000);
 assert.deepEqual(await (await call('/api/state',{cookie})).json(),initial);assert.equal((await call('/api/admin/home-location',{token})).status,401);
 sqlite.prepare('UPDATE trip_latest SET expires_at=0').run();assert.deepEqual(await (await call('/api/trip',{cookie})).json(),{trip:null});
 assert.equal((await call('/api/trip/update',{token,body:{latitude:40,longitude:-104,etaMinutes:30}})).status,200);
 await call('/api/admin/tracking-token',{cookie,body:{}});assert.equal((await call('/api/trip/arrive',{token,body:{}})).status,401);assert.deepEqual(await (await call('/api/trip',{cookie})).json(),{trip:null});assert.deepEqual(await (await call('/api/admin/home-location',{cookie})).json(),{home});
});
test('GPS proximity automatically marks arrival within 150m but keeps distant points en route',async()=>{
 const {call,owner}=setup(),cookie=await owner();const {token}=await (await call('/api/admin/tracking-token',{cookie,body:{}})).json();const home={latitude:0,longitude:0};await call('/api/admin/home-location',{cookie,body:home});
 let response=await (await call('/api/trip/update',{token,body:{latitude:0.001,longitude:0,etaMinutes:1}})).json();assert.deepEqual(Object.keys(response).sort(),['ok','updatedAt']);assert.equal(response.ok,true);let trip=(await (await call('/api/trip',{cookie})).json()).trip;assert.equal(trip.status,'arrived');assert.equal(trip.latitude,0);assert.equal(trip.etaMinutes,null);
 response=await (await call('/api/trip/update',{token,body:{latitude:0.002,longitude:0,etaMinutes:5}})).json();assert.deepEqual(Object.keys(response).sort(),['ok','updatedAt']);assert.equal(response.ok,true);trip=(await (await call('/api/trip',{cookie})).json()).trip;assert.equal(trip.status,'en_route');assert.equal(trip.latitude,0.002);assert.equal(trip.etaMinutes,5);assert.deepEqual(trip.home,home);
 await call('/api/admin/tracking-token/revoke',{cookie,body:{}});assert.equal((await call('/api/trip/arrive',{token,body:{}})).status,401);
});
test('home configuration and arrival reject wrong roles, CSRF and invalid coordinates',async()=>{
 const {call,owner}=setup(),cookie=await owner();await call('/api/admin/seed',{cookie,body:{state:initial}});const frame=await (await call('/api/admin/devices',{cookie,body:{}})).json();
 for(const data of [{latitude:91,longitude:0},{latitude:0,longitude:181},{latitude:'39',longitude:0},{latitude:null,longitude:0}])assert.equal((await call('/api/admin/home-location',{cookie,body:data})).status,400);
 assert.equal((await call('/api/admin/home-location',{cookie,origin:'https://evil.example',body:{latitude:0,longitude:0}})).status,403);
 assert.equal((await call('/api/trip/arrive',{cookie,body:{}})).status,401);assert.equal((await call('/api/trip/arrive',{token:frame.token,body:{}})).status,401);assert.equal((await call('/api/admin/home-location',{token:frame.token})).status,403);
 for(const role of ['family','agent']){await call('/api/admin/users',{cookie,body:{username:role,password:'a role passphrase long',role}});const login=await call('/api/auth/login',{body:{username:role,password:'a role passphrase long'}}),roleCookie=login.headers.get('Set-Cookie').split(';')[0];assert.equal((await call('/api/admin/home-location',{cookie:roleCookie})).status,403);assert.equal((await call('/api/admin/home-location',{cookie:roleCookie,body:{latitude:0,longitude:0}})).status,403);assert.equal((await call('/api/trip/arrive',{cookie:roleCookie,body:{}})).status,401);}
});
test('parent to-do timestamps are server canonical across completion, edits, reopening and recompletion',async()=>{
 const {call,owner}=setup(),cookie=await owner();let state={...initial,parentTodos:[{id:'todo',title:'Call school',done:false,extra:'retained'}]};await call('/api/admin/seed',{cookie,body:{state}});
 const before=Date.now();state.parentTodos[0].done=true;state.parentTodos[0].completedAt=123;state=await (await call('/api/state',{cookie,body:state})).json();const first=state.parentTodos[0].completedAt;assert.ok(first>=before&&first<=Date.now());assert.equal(state.parentTodos[0].extra,'retained');
 state.parentTodos[0].title='Call school office';state.parentTodos[0].completedAt=456;state=await (await call('/api/state',{cookie,body:state})).json();assert.equal(state.parentTodos[0].completedAt,first);
 state.shopping=[{id:'milk',name:'Milk'}];delete state.parentTodos[0].completedAt;state=await (await call('/api/state',{cookie,body:state})).json();assert.equal(state.parentTodos[0].completedAt,first);
 state.parentTodos[0].done=false;state=await (await call('/api/state',{cookie,body:state})).json();assert.equal(Object.hasOwn(state.parentTodos[0],'completedAt'),false);
 const reopened=structuredClone(state);state.parentTodos[0].done=true;state=await (await call('/api/state',{cookie,body:state})).json();assert.ok(state.parentTodos[0].completedAt>=first);assert.equal((await call('/api/state',{cookie,body:reopened})).status,409);
});
test('legacy completed to-dos stay undated and agent completion gets canonical timestamp',async()=>{
 const {call,owner}=setup(),cookie=await owner();let state={...initial,parentTodos:[{id:'legacy',title:'Done before timestamps',done:true},{id:'dated',title:'Known completion',done:true,completedAt:1700000000000}]};await call('/api/admin/seed',{cookie,body:{state}});
 await call('/api/admin/users',{cookie,body:{username:'instinct',password:'a role passphrase long',role:'agent'}});const login=await call('/api/auth/login',{body:{username:'instinct',password:'a role passphrase long'}}),agentCookie=login.headers.get('Set-Cookie').split(';')[0];
 state.parentTodos[0].completedAt=123;state.parentTodos[1].completedAt=456;state.parentTodos.push({id:'new',title:'New already completed',done:true,completedAt:789,extra:{keep:true}});const before=Date.now();state=await (await call('/api/state',{cookie:agentCookie,body:state})).json();assert.equal(Object.hasOwn(state.parentTodos[0],'completedAt'),false);assert.equal(state.parentTodos[1].completedAt,1700000000000);assert.ok(state.parentTodos[2].completedAt>=before);assert.deepEqual(state.parentTodos[2].extra,{keep:true});
 for(const timestamp of [0,-1,1.5,'123',null,1e15+1]){const invalid=structuredClone(state);invalid.parentTodos[0].completedAt=timestamp;assert.equal((await call('/api/state',{cookie:agentCookie,body:invalid})).status,400);}
});
test('school days off validate real inclusive date ranges and survive shared saves',async()=>{const {call,owner}=setup(),cookie=await owner();await call('/api/admin/seed',{cookie,body:{state:initial}});let state=await (await call('/api/state',{cookie})).json();state.schoolBreaks=[{id:'winter',title:'Winter break',start:'2026-12-21',end:'2027-01-01'}];const saved=await call('/api/state',{cookie,body:state});assert.equal(saved.status,200);state=await saved.json();assert.equal(state.schoolBreaks[0].end,'2027-01-01');for(const patch of [{start:'2026-02-30'},{end:'2026-01-01'},{start:'bad'},{id:'bad\"'}]){const bad=structuredClone(state);Object.assign(bad.schoolBreaks[0],patch);assert.equal((await call('/api/state',{cookie,body:bad})).status,400);}});

test('maintenance is shared with paired frames and rejects invalid intervals and calendar dates',async()=>{
 const {call,owner}=setup(),cookie=await owner();
 await call('/api/admin/seed',{cookie,body:{state:initial}});
 const {token}=await (await call('/api/admin/devices',{cookie,body:{name:'Fixture frame'}})).json();
 const task={id:'carpet',title:'Wash carpets',interval:6,unit:'months',firstDue:'2026-11-19',lastCompleted:'2026-11-19'};
 for(const change of [{interval:0},{interval:1.5},{unit:'years'},{title:''},{firstDue:'2026-02-30'},{lastCompleted:'2027-02-29'}]){
  const r=await call('/api/state',{cookie,body:{...initial,maintenance:[{...task,...change}]}});
  assert.equal(r.status,400);
 }
 assert.equal((await call('/api/state',{cookie,body:{...initial,maintenance:[task]}})).status,200);
 const shared=await (await call('/api/state',{token})).json();
 assert.deepEqual(shared.maintenance,[task]);
});

test('widget text size saves in the shared layout and only accepts supported values',async()=>{
 const {call,owner}=setup(),cookie=await owner();
 await call('/api/admin/seed',{cookie,body:{state:initial}});
 const widget={id:'school',x:0,y:0,w:6,h:6};
 for(const textScale of [79,121,111,'115',null]){
  const response=await call('/api/state',{cookie,body:{...initial,homeLayout:[{...widget,textScale}]}});
  assert.equal(response.status,400);
 }
 const response=await call('/api/state',{cookie,body:{...initial,homeLayout:[{...widget,textScale:115}]}});
 assert.equal(response.status,200);
 assert.equal((await response.json()).homeLayout[0].textScale,115);
});
