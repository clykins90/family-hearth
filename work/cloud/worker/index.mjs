const encoder = new TextEncoder();
const COOKIE = '__Host-hearth';
const SESSION_SECONDS = 60 * 60 * 24 * 14;
const ITERATIONS = 100000;
const MAX_BODY = 1024 * 1024;
const MAX_CALENDAR_FEED = 10 * 1024 * 1024;
const MAX_CALENDAR_TOTAL = 14 * 1024 * 1024;
const CALENDAR_CHUNK_BYTES = 500000;
const securityHeaders = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",'Permissions-Policy':'geolocation=(), camera=(), microphone=()'};
class HTTPError extends Error { constructor(status,message){super(message);this.status=status;} }
const fail=(status,message)=>{throw new HTTPError(status,message);};
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{...securityHeaders,'Content-Type':'application/json',...headers}});
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest=async text=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(text)));
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string')return false;let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0;};
const now=()=>Math.floor(Date.now()/1000);
const validCompletionTime=value=>Number.isSafeInteger(value)&&value>0&&value<=1e15;
function canonicalizeCompletions(state,previous){const old=new Map((previous.parentTodos||[]).map(todo=>[todo.id,todo]));const timestamp=Date.now();for(const todo of state.parentTodos||[]){const prior=old.get(todo.id);if(!todo.done)delete todo.completedAt;else if(!prior?.done)todo.completedAt=timestamp;else if(validCompletionTime(prior.completedAt))todo.completedAt=prior.completedAt;else delete todo.completedAt;}}
const query=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
async function body(request){if(!request.headers.get('Content-Type')?.startsWith('application/json'))fail(415,'JSON required');if(Number(request.headers.get('Content-Length'))>MAX_BODY)fail(413,'Request too large');const reader=request.body?.getReader();if(!reader)fail(400,'JSON required');const chunks=[];let length=0;for(;;){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BODY){await reader.cancel();fail(413,'Request too large');}chunks.push(value);}const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}try{return JSON.parse(new TextDecoder().decode(bytes));}catch{fail(400,'Invalid JSON');}}
function credentials(data){const username=String(data.username||'').trim().toLowerCase();if(!/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(username))fail(400,'Use a username of 3–40 letters, numbers, dots or hyphens');if(typeof data.password!=='string'||data.password.length<14||data.password.length>256)fail(400,'Use a password or passphrase of 14–256 characters');return username;}
async function passwordHash(password,salt,env){if(!env.AUTH_PEPPER||env.AUTH_PEPPER.length<32)fail(503,'Authentication secret is not configured');const pepper=await crypto.subtle.importKey('raw',encoder.encode(env.AUTH_PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign']);const prehash=await crypto.subtle.sign('HMAC',pepper,encoder.encode(password));const key=await crypto.subtle.importKey('raw',prehash,'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:encoder.encode(salt),iterations:ITERATIONS,hash:'SHA-256'},key,256));}
async function cleanupAuthentication(env){const time=now();await env.DB.batch([query(env,'DELETE FROM sessions WHERE hash IN (SELECT hash FROM sessions WHERE expires_at<=? ORDER BY expires_at LIMIT 25)',time),query(env,'DELETE FROM login_limits WHERE key IN (SELECT key FROM login_limits WHERE reset_at<=? ORDER BY reset_at LIMIT 25)',time)]);}
async function throttle(env,bucket,maximum){const key=await digest(bucket),time=now();const row=await query(env,'INSERT INTO login_limits(key,attempts,reset_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN reset_at<=? THEN 1 ELSE attempts+1 END, reset_at=CASE WHEN reset_at<=? THEN ? ELSE reset_at END RETURNING attempts',key,time+900,time,time,time+900).first();if(row.attempts>maximum)fail(429,'Too many attempts. Try again in 15 minutes.');}
async function rateLimit(request,env,label){await cleanupAuthentication(env);await throttle(env,label+':ip:'+(request.headers.get('CF-Connecting-IP')||'local'),12);}
async function authenticate(request,env){const auth=request.headers.get('Authorization');if(auth?.startsWith('Bearer ')){const device=await query(env,'SELECT id,name FROM devices WHERE token_hash=? AND revoked=0',await digest(auth.slice(7))).first();if(device)return {...device,role:'device'};}
 const match=request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-hearth=([a-f0-9]{64})(?:;|$)/);if(!match)return null;
 return await query(env,'SELECT users.id,users.username,users.role FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.hash=? AND sessions.expires_at>? AND users.disabled=0',await digest(match[1]),now()).first();}
async function session(env,user){const token=random();await query(env,'INSERT INTO sessions(hash,user_id,expires_at) VALUES (?,?,?)',await digest(token),user.id,now()+SESSION_SECONDS).run();return json({id:user.id,username:user.username,role:user.role},200,{'Set-Cookie':`${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`});}
function origin(request){if(request.headers.get('Origin')!==new URL(request.url).origin)fail(403,'Use the Hearth website to make this change');}
function admin(user){if(user.role!=='admin')fail(403,'Owner access required');}
function parent(user){if(!['admin','family'].includes(user.role))fail(403,'Parent access required');}
function validateState(state){
 const invalid=message=>fail(400,'Invalid family data: '+message);
 const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
 if(!object(state)||!Number.isSafeInteger(state.version)||state.version<0||state.version>=Number.MAX_SAFE_INTEGER)invalid('valid version required');
 // Unknown metadata is retained, but cannot smuggle prototype keys or pathological nesting.
 let nodes=0;function inspect(value,depth=0){if(++nodes>50000||depth>16)invalid('data is too complex');if(value&&typeof value==='object')for(const [key,child]of Object.entries(value)){if(['__proto__','prototype','constructor'].includes(key))invalid('reserved property');inspect(child,depth+1);}}inspect(state);
 const id=value=>{if(typeof value!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(value))invalid('invalid item identifier');};
 const text=(value,label,max=2000)=>{if(typeof value!=='string'||value.length>max)invalid(label+' must be text');};
 const child=value=>{if(typeof value!=='string'||! /^[\p{L}\p{M}\p{N} _-]{1,50}$/u.test(value))invalid('invalid child name');};
 const calendarDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
 const date=value=>{if(typeof value!=='string'||(value!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(value)))invalid('invalid date');};
 for(const key of ['tasks','children','lessons'])if(!Array.isArray(state[key]))invalid(key+' must be an array');
 if(state.children.length>20)invalid('too many children');state.children.forEach(child);
 for(const key of ['tasks','lessons','shopping','parentTodos','kudos','notes','homeLayout','schoolBreaks','maintenance']){
  if(state[key]===undefined)continue;if(!Array.isArray(state[key])||state[key].length>(['notes','homeLayout','schoolBreaks','maintenance'].includes(key)?100:2000))invalid(key+' must be a bounded list');
  const ids=new Set();for(const item of state[key]){if(!object(item))invalid('list items must be objects');id(item.id);if(ids.has(item.id))invalid('duplicate item identifier');ids.add(item.id);
   for(const field of ['title','subject','note','name','quantity','message','from','assignee','text','type','color','size'])if(item[field]!==undefined)text(item[field],field);
   if(item.child!==undefined)child(item.child);for(const field of ['date','due','expires'])if(item[field]!==undefined)date(item[field]);
   for(const field of ['done','hidden'])if(item[field]!==undefined&&typeof item[field]!=='boolean')invalid(field+' must be true or false');
   if(key==='schoolBreaks'&&(!calendarDate(item.start)||!calendarDate(item.end)||item.end<item.start))invalid('invalid school days off');
   if(key==='maintenance'){
    if(typeof item.title!=='string'||!item.title.trim()||item.title.length>120||!['days','weeks','months'].includes(item.unit)||!Number.isInteger(item.interval)||item.interval<1||item.interval>3650)invalid('invalid maintenance task');
    if(!calendarDate(item.firstDue)||(item.lastCompleted!==undefined&&item.lastCompleted!==''&&!calendarDate(item.lastCompleted)))invalid('invalid maintenance date');
   }
   if(key==='homeLayout'&&item.textScale!==undefined&&(!Number.isInteger(item.textScale)||item.textScale<80||item.textScale>120||item.textScale%5!==0))invalid('invalid widget text size');
   if(key==='notes'&&typeof item.text!=='string')invalid('note text is required');
   if(key==='parentTodos'&&item.completedAt!==undefined&&!validCompletionTime(item.completedAt))invalid('completedAt must be a positive integer timestamp');
   if(key==='lessons'){if(typeof item.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time)||!Number.isInteger(item.minutes)||item.minutes<1||item.minutes>1440||!Array.isArray(item.days)||item.days.length>7||!item.days.every(d=>Number.isInteger(d)&&d>=0&&d<=6))invalid('invalid lesson schedule');}
   for(const field of ['x','y','w','h','createdAt'])if(item[field]!==undefined&&(!Number.isFinite(item[field])||Math.abs(item[field])>1e15))invalid(field+' must be a number');
  }
 }
 for(const key of ['checks','choreOverrides']){if(state[key]===undefined)continue;if(!object(state[key])||Object.keys(state[key]).length>20000)invalid(key+' must be a bounded map');for(const [entry,value]of Object.entries(state[key])){if(!/^\d{4}-\d{2}-\d{2}\/[A-Za-z0-9_-]{1,120}$/.test(entry))invalid('invalid daily item identifier');if(key==='checks'){if(typeof value!=='boolean')invalid('checks must be true or false');}else{if(!object(value))invalid('invalid chore override');if(value.id!==undefined)id(value.id);if(value.child!==undefined)child(value.child);if(value.title!==undefined)text(value.title,'title');if(value.hidden!==undefined&&typeof value.hidden!=='boolean')invalid('hidden must be true or false');}}}
}
async function getState(env){const row=await query(env,'SELECT data FROM state WHERE id=1').first();if(!row)fail(503,'Cloud has not been seeded from your frame yet');return JSON.parse(row.data);}
async function setting(env,key){return (await query(env,'SELECT value FROM settings WHERE key=?',key).first())?.value;}
async function setSetting(env,key,value){await query(env,'INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,value).run();}
function calendarURL(value){let url;try{url=new URL(value);}catch{fail(400,'Enter a Google Calendar iCal HTTPS address');}if(url.protocol!=='https:'||url.hostname!=='calendar.google.com'||url.port||url.username||url.password||!url.pathname.startsWith('/calendar/ical/')||!url.pathname.endsWith('.ics')||url.search||url.hash)fail(400,'Only Google Calendar iCal HTTPS addresses are supported');return url.href;}
async function calendarSources(env){
 const stored=await setting(env,'calendarSources');
 if(stored!==undefined&&stored!==null)return JSON.parse(stored);
 const url=await setting(env,'calendarURL');return url?[{id:'legacy',name:'Family',url}]:[];
}
const calendarSummary=sources=>sources.map(({id,name})=>({id,name}));
function calendarName(value){if(value===undefined)return 'Calendar';if(typeof value!=='string'||!value.trim()||value.trim().length>80)fail(400,'Use a calendar name of 1-80 characters');return value.trim();}
async function saveCalendarSources(env,sources){
 await env.DB.batch([
  query(env,'INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','calendarSources',JSON.stringify(sources)),
  query(env,'INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','calendarURL',sources[0]?.url||''),
  query(env,"DELETE FROM settings WHERE key IN ('calendarCache','calendarFetched','calendarCacheConfig','calendarCacheChunks') OR key GLOB 'calendarCacheChunk:*'")
 ]);
}
// Keep complete components (including recurrence exceptions and nested alarms),
// while producing one VCALENDAR that older frame versions can already read.
function calendarComponents(text){
 const lines=text.replace(/\r?\n[ \t]/g,'').split(/\r?\n/);while(lines.at(-1)==='')lines.pop();
 if(lines[0]!=='BEGIN:VCALENDAR'||lines.at(-1)!=='END:VCALENDAR')fail(502,'Google Calendar returned an invalid calendar');
 const stack=[],components=[];let block=[];
 for(const [index,line] of lines.entries()){
  if(line.startsWith('BEGIN:')){
   const type=line.slice(6);if(stack.length===1)block=[];
   if(stack.length>30||(!stack.length&&index!==0)||(type==='VCALENDAR'&&stack.length))fail(502,'Google Calendar returned an invalid calendar');
   stack.push(type);
  }
  if(stack.length>1)block.push(line);
  if(line.startsWith('END:')){
   if(stack.pop()!==line.slice(4)||(!stack.length&&index!==lines.length-1))fail(502,'Google Calendar returned an invalid calendar');
   if(stack.length===1&&['VEVENT','VTIMEZONE'].includes(line.slice(4)))components.push({type:line.slice(4),lines:block});
  }
 }
 if(stack.length)fail(502,'Google Calendar returned an invalid calendar');return components;
}
function mergeCalendars(feeds){
 if(feeds.length===1){calendarComponents(feeds[0]);return feeds[0];}
 const seen=new Set(),output=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Hearth//Family calendar//EN','CALSCALE:GREGORIAN'];
 for(const feed of feeds)for(const component of calendarComponents(feed)){
  const property=name=>{let depth=0;for(const line of component.lines){if(line.startsWith('BEGIN:'))depth++;else if(line.startsWith('END:'))depth--;else if(depth===1&&(line.startsWith(name+':')||line.startsWith(name+';')))return line.slice(line.indexOf(':')+1);}return '';};
  const uid=property(component.type==='VEVENT'?'UID':'TZID');
  const key=uid?component.type+'\0'+uid+'\0'+(component.type==='VEVENT'?property('RECURRENCE-ID'):''):null;
  if(key&&seen.has(key))continue;if(key)seen.add(key);output.push(...component.lines);
 }
 output.push('END:VCALENDAR');return output.join('\r\n')+'\r\n';
}
// The frame only displays titles and dates. Do not repeatedly send years of
// descriptions, attendee lists and attachments to its small WebView.
function compactCalendar(text,timestamp=Date.now()){
 const keep=new Set(['UID','SUMMARY','DTSTART','DTEND','DURATION','RRULE','RDATE','EXDATE','RECURRENCE-ID','STATUS','SEQUENCE','DTSTAMP']);
 const day=86400000,min=timestamp-16*day,max=timestamp+62*day;
 const date=value=>{const m=/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(value);return m?Date.UTC(+m[1],+m[2]-1,+m[3],+(m[4]||0),+(m[5]||0),+(m[6]||0)):NaN;};
 const output=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Hearth//Display calendar//EN','CALSCALE:GREGORIAN'];
 for(const component of calendarComponents(text)){
  if(component.type==='VTIMEZONE'){output.push(...component.lines);continue;}
  const lines=[],values=new Map();let depth=0;
  for(const line of component.lines){
   if(line.startsWith('BEGIN:')){depth++;continue;}if(line.startsWith('END:')){depth--;continue;}
   if(depth!==1)continue;const colon=line.indexOf(':');if(colon<0)continue;const name=line.slice(0,colon).split(';')[0];
   if(keep.has(name)){lines.push(line);values.set(name,line.slice(colon+1));}
  }
  // Keep every recurring master and exception, even when its original date is
  // old. Their rules, exclusions and moved occurrences need the complete set.
  if(!values.has('RRULE')&&!values.has('RDATE')&&!values.has('RECURRENCE-ID')){
   const start=date(values.get('DTSTART')||''),end=date(values.get('DTEND')||'');
   // Two-day padding accounts for floating/TZID dates without guessing offsets.
   // Unknown duration is deliberately retained rather than dropping a long event.
   if(Number.isFinite(start)&&(start>max||(!values.has('DURATION')&&(Number.isFinite(end)?end:start+day)<min)))continue;
  }
  output.push('BEGIN:VEVENT',...lines,'END:VEVENT');
 }
 output.push('END:VCALENDAR');return output.join('\r\n')+'\r\n';
}
async function fetchCalendar(url){
 let response;try{response=await fetch(calendarURL(url),{redirect:'manual',signal:AbortSignal.timeout(10000)});}catch{fail(502,'Google Calendar is unavailable');}
 if(!response.ok)fail(502,'Google Calendar is unavailable');
 const reader=response.body?.getReader();if(!reader)fail(502,'Google Calendar returned an invalid calendar');
 const chunks=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_CALENDAR_FEED){await reader.cancel();fail(502,'Google Calendar exceeds the 10 MB feed limit');}chunks.push(value);}}catch(error){if(error instanceof HTTPError)throw error;fail(502,'Google Calendar is unavailable');}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return new TextDecoder().decode(bytes);
}
function calendarChunks(text){
 const bytes=encoder.encode(text);if(bytes.byteLength>MAX_CALENDAR_TOTAL)fail(502,'Combined calendars exceed the 14 MB display limit');
 const chunks=[],decoder=new TextDecoder();for(let start=0;start<bytes.length;){let end=Math.min(start+CALENDAR_CHUNK_BYTES,bytes.length);while(end<bytes.length&&(bytes[end]&0xc0)===0x80)end--;chunks.push(decoder.decode(bytes.subarray(start,end)));start=end;}return chunks;
}
async function readCalendarCache(env,config){
 const {results}=await query(env,"SELECT key,value FROM settings WHERE key IN ('calendarCache','calendarFetched','calendarCacheConfig','calendarCacheChunks') OR key GLOB 'calendarCacheChunk:*'").all();
 const values=new Map(results.map(row=>[row.key,row.value]));if(values.get('calendarCacheConfig')!==config||Number(values.get('calendarFetched')||0)<now()-300)return null;
 if(!values.has('calendarCacheChunks'))return values.get('calendarCache')||null;
 const count=Number(values.get('calendarCacheChunks'));if(!Number.isInteger(count)||count<1||count>Math.ceil(MAX_CALENDAR_TOTAL/CALENDAR_CHUNK_BYTES)+1)return null;
 const chunks=[];for(let i=0;i<count;i++){const chunk=values.get('calendarCacheChunk:'+i);if(typeof chunk!=='string')return null;chunks.push(chunk);}return chunks.join('');
}
async function writeCalendarCache(env,sources,config,ics){
 const chunks=calendarChunks(ics),expected=JSON.stringify(sources),legacyURL=sources.length===1&&sources[0].id==='legacy'?sources[0].url:null;
 // D1 runs this batch atomically. Every statement checks the source snapshot so
 // a completed fetch cannot resurrect a calendar removed while it was loading.
 const condition="((SELECT value FROM settings WHERE key='calendarSources')=? OR (? IS NOT NULL AND NOT EXISTS(SELECT 1 FROM settings WHERE key='calendarSources') AND (SELECT value FROM settings WHERE key='calendarURL')=?))";
 const statements=[query(env,"DELETE FROM settings WHERE (key IN ('calendarCache','calendarFetched','calendarCacheConfig','calendarCacheChunks') OR key GLOB 'calendarCacheChunk:*') AND "+condition,expected,legacyURL,legacyURL)];
 const put=(key,value)=>statements.push(query(env,'INSERT INTO settings(key,value) SELECT ?,? WHERE '+condition+' ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,value,expected,legacyURL,legacyURL));
 if(chunks.length===1)put('calendarCache',chunks[0]);else{for(let i=0;i<chunks.length;i++)put('calendarCacheChunk:'+i,chunks[i]);put('calendarCacheChunks',String(chunks.length));}
 put('calendarCacheConfig',config);put('calendarFetched',String(now()));
 const results=await env.DB.batch(statements);if(!results.at(-1).meta.changes)fail(409,'Calendar settings changed. Refresh to load the updated calendars.');
}
async function releaseAsset(request,env,path,manifest=false){
 if(!env.ASSETS)fail(404,'No Hearth update is published');const asset=await env.ASSETS.fetch(new Request(new URL(path,request.url),{method:'GET'}));
 if(asset.status!==200)fail(404,'No Hearth update is published');
 const headers=new Headers({...securityHeaders,'Content-Type':manifest?'application/json':'application/vnd.android.package-archive'});
 if(manifest){const text=await asset.text();if(text.length>32768)fail(502,'Update manifest is invalid');let value;try{value=JSON.parse(text);}catch{fail(404,'No Hearth update is published');}if(!value||typeof value.payload!=='string'||typeof value.signature!=='string'||!value.payload||!value.signature)fail(502,'Update manifest is invalid');return new Response(text,{headers});}
 if(asset.headers.get('Content-Type')?.includes('text/html'))fail(404,'Hearth update file was not found');
 const length=asset.headers.get('Content-Length');if(length)headers.set('Content-Length',length);return new Response(asset.body,{headers});
}
function validCoordinates(value){return !!value&&typeof value==='object'&&!Array.isArray(value)&&Number.isFinite(value.latitude)&&Math.abs(value.latitude)<=90&&Number.isFinite(value.longitude)&&Math.abs(value.longitude)<=180;}
async function homeLocation(env){const value=await setting(env,'home_location');if(!value)return null;try{const home=JSON.parse(value);return validCoordinates(home)?{latitude:home.latitude,longitude:home.longitude}:null;}catch{return null;}}
function metersBetween(a,b){const rad=Math.PI/180,dlat=(a.latitude-b.latitude)*rad,dlon=(a.longitude-b.longitude)*rad,h=Math.sin(dlat/2)**2+Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin(dlon/2)**2;return 6371000*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));}
async function route(request,env){const url=new URL(request.url),path=url.pathname,method=request.method;
 if(path.includes('%'))fail(400,'Encoded route paths are not supported');
 if(!['GET','POST'].includes(method))fail(405,'Method not allowed');
 // This credential is accepted only on tracking update/arrival. Cookies and paired-frame
 // tokens never authorize phone location uploads.
 if(['/api/trip/update','/api/trip/arrive'].includes(path)&&method==='POST'){
  const authorization=request.headers.get('Authorization')||'';if(!/^Bearer [a-f0-9]{64}$/.test(authorization))fail(401,'Invalid tracking key');const hash=await digest(authorization.slice(7));const key=await query(env,'SELECT token_hash FROM tracking_credentials WHERE id=1').first();if(!key||!equal(hash,key.token_hash))fail(401,'Invalid tracking key');
  await throttle(env,'tracking:'+hash,60);const data=await body(request),explicitArrival=path==='/api/trip/arrive';if(!data||typeof data!=='object'||Array.isArray(data))fail(400,'JSON object required');if(!explicitArrival&&(!validCoordinates(data)||(data.etaMinutes!==undefined&&(!Number.isFinite(data.etaMinutes)||data.etaMinutes<1||data.etaMinutes>720))))fail(400,'Enter valid coordinates and optional ETA from 1 to 720 minutes');
  const home=await homeLocation(env);if(explicitArrival&&!home)fail(409,'Set your home location before using arrival');const arrived=explicitArrival||!!(home&&metersBetween(data,home)<=150),status=arrived?'arrived':'en_route',position=arrived?home:data;
  const updatedAt=Date.now(),etaMinutes=arrived?null:(data.etaMinutes??null),expiresAt=updatedAt+(arrived?15:Math.min(720,etaMinutes===null?120:etaMinutes+60))*60000;
  // Recheck the key in the write itself, so a concurrent rotation/revocation cannot
  // restore a location after the parent has cleared it.
  const result=await query(env,'INSERT INTO trip_latest(id,latitude,longitude,eta_minutes,updated_at,expires_at,status) SELECT 1,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tracking_credentials WHERE id=1 AND token_hash=?) ON CONFLICT(id) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude,eta_minutes=excluded.eta_minutes,updated_at=excluded.updated_at,expires_at=excluded.expires_at,status=excluded.status',position.latitude,position.longitude,etaMinutes,updatedAt,expiresAt,status,hash).run();if(!result.meta.changes)fail(401,'Invalid tracking key');return json({ok:true,updatedAt});
 }
 if(path==='/api/auth/status'&&method==='GET')return json({initialized:!!await query(env,'SELECT id FROM users WHERE role=\'admin\'').first()});
 const user=await authenticate(request,env);
 if(method==='POST'&&user?.role!=='device')origin(request);
 if(path==='/api/auth/bootstrap'&&method==='POST'){
  await rateLimit(request,env,'bootstrap');if(await query(env,"SELECT id FROM users WHERE role='admin'").first())fail(409,'Owner is already configured');const data=await body(request);if(!env.BOOTSTRAP_TOKEN||env.BOOTSTRAP_TOKEN.length<32||!equal(await digest(String(data.token||'')),await digest(env.BOOTSTRAP_TOKEN)))fail(403,'Invalid setup code');const username=credentials(data),salt=random(),id=crypto.randomUUID(),hash=await passwordHash(data.password,salt,env);
  try{await query(env,'INSERT INTO users(id,username,role,password_hash,salt,created_at) VALUES (?,?,?,?,?,?)',id,username,'admin',hash,salt,now()).run();}catch{fail(409,'Owner is already configured');}return session(env,{id,username,role:'admin'});
 }
 if(path==='/api/auth/login'&&method==='POST'){
  await rateLimit(request,env,'login');const data=await body(request);if(typeof data.password!=='string'||data.password.length>256||typeof data.username!=='string')fail(401,'Incorrect username or password');const username=data.username.trim().toLowerCase();if(!/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(username))fail(401,'Incorrect username or password');await throttle(env,'login:user:'+username,20);const account=await query(env,'SELECT * FROM users WHERE username=? AND disabled=0',username).first();const hash=await passwordHash(data.password,account?.salt||'00000000000000000000000000000000',env);if(!account||!equal(hash,account.password_hash))fail(401,'Incorrect username or password');return session(env,account);
 }
 if(path.startsWith('/api/')&&!user)fail(401,'Sign in required');
 if(path==='/api/auth/me'&&method==='GET')return json(user);
 const releasePath=/^\/releases\/hearth-[1-9][0-9]{0,9}\.apk$/.test(path);
 if(user?.role==='device'&&!((path==='/api/state'&&['GET','POST'].includes(method))||(['/api/device','/api/calendar','/api/updates/latest','/api/trip'].includes(path)&&method==='GET')||(path==='/api/updates/report'&&method==='POST')||(releasePath&&method==='GET'&&!url.search)))fail(403,'This frame key cannot access that feature');
 if(path==='/api/trip'&&method==='GET'){if(!['admin','family','device'].includes(user.role))fail(403,'Parent or frame access required');const row=await query(env,'SELECT latitude,longitude,eta_minutes AS etaMinutes,updated_at AS updatedAt,expires_at AS expiresAt,status FROM trip_latest WHERE id=1').first();if(row&&row.expiresAt<=Date.now()){await query(env,'DELETE FROM trip_latest WHERE id=1 AND expires_at<=?',Date.now()).run();return json({trip:null});}return json({trip:row?{...row,home:await homeLocation(env)}:null});}
 if(path==='/api/admin/home-location'){admin(user);if(method==='GET')return json({home:await homeLocation(env)});const data=await body(request);if(!validCoordinates(data))fail(400,'Enter valid home coordinates');const home={latitude:data.latitude,longitude:data.longitude};await setSetting(env,'home_location',JSON.stringify(home));return json({home});}
 if(path==='/api/trip/dismiss'&&method==='POST'){parent(user);await query(env,'DELETE FROM trip_latest WHERE id=1').run();return json({trip:null});}
 if(path==='/api/admin/tracking-token'){admin(user);if(method==='GET')return json({configured:!!await query(env,'SELECT id FROM tracking_credentials WHERE id=1').first()});const token=random();await env.DB.batch([query(env,'INSERT INTO tracking_credentials(id,token_hash,created_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash,created_at=excluded.created_at',await digest(token),Date.now()),query(env,'DELETE FROM trip_latest WHERE id=1')]);return json({token});}
 if(path==='/api/admin/tracking-token/revoke'&&method==='POST'){admin(user);await env.DB.batch([query(env,'DELETE FROM tracking_credentials WHERE id=1'),query(env,'DELETE FROM trip_latest WHERE id=1')]);return json({configured:false,trip:null});}
 if(path.startsWith('/releases/')){if(!user)fail(401,'Sign in required');if(user.role!=='device'||!releasePath||method!=='GET'||url.search)fail(403,'Only a paired frame can download this release');return releaseAsset(request,env,path);}
 if(path==='/api/updates/latest'&&method==='GET'){if(!['device','admin','family'].includes(user.role))fail(403,'Parent or frame access required');return releaseAsset(request,env,'/releases/latest.json',true);}
 if(path==='/api/updates/report'&&method==='POST'){if(user.role!=='device')fail(403,'Only a paired frame can report updates');const data=await body(request);if(!Number.isInteger(data.versionCode)||data.versionCode<1||data.versionCode>2147483647||!['idle','checking','available','downloading','installing','installed','failed','up_to_date'].includes(data.status)|| (data.error!==undefined&&(typeof data.error!=='string'||data.error.length>500)))fail(400,'Invalid update report');const reportedAt=Date.now();await query(env,'UPDATE devices SET current_version=?,update_status=?,update_error=?,update_reported_at=? WHERE id=? AND revoked=0',data.versionCode,data.status,data.error||'',reportedAt,user.id).run();return json({ok:true,updateReportedAt:reportedAt});}
 if(path==='/api/admin/updates/check'&&method==='POST'){admin(user);const row=await query(env,"INSERT INTO settings(key,value) VALUES ('updateRequestedAt',?) ON CONFLICT(key) DO UPDATE SET value=CAST(MAX(CAST(settings.value AS INTEGER)+1,CAST(excluded.value AS INTEGER)) AS TEXT) RETURNING value",String(Date.now())).first();return json({updateRequestedAt:Number(row.value)});}
 if(path==='/api/auth/logout'&&method==='POST'){const token=request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-hearth=([a-f0-9]{64})(?:;|$)/)?.[1];if(token)await query(env,'DELETE FROM sessions WHERE hash=?',await digest(token)).run();return json({ok:true},200,{'Set-Cookie':`${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`});}
 if(path==='/api/state'){
  if(method==='GET')return json(await getState(env));const state=await body(request);validateState(state);const previous=await getState(env);canonicalizeCompletions(state,previous);const version=state.version;state.version++;const result=await query(env,'UPDATE state SET version=?,data=? WHERE id=1 AND version=?',state.version,JSON.stringify(state),version).run();if(!result.meta.changes)fail(409,'Someone else changed the dashboard. Refresh and try again.');return json(state);
 }
 if(path==='/api/admin/seed'&&method==='POST'){admin(user);const data=await body(request),state=data.state;validateState(state);const result=await query(env,'INSERT OR IGNORE INTO state(id,version,data) VALUES (1,?,?)',state.version,JSON.stringify(state)).run();if(!result.meta.changes)fail(409,'Cloud already contains family data');return json(state);}
 if(path==='/api/admin/users'){
  admin(user);if(method==='GET')return json((await query(env,'SELECT id,username,role,disabled,created_at FROM users').all()).results);const data=await body(request),username=credentials(data);if(!['family','agent'].includes(data.role))fail(400,'Choose family or agent access');const salt=random(),id=crypto.randomUUID(),hash=await passwordHash(data.password,salt,env);try{await query(env,'INSERT INTO users(id,username,role,password_hash,salt,created_at) VALUES (?,?,?,?,?,?)',id,username,data.role,hash,salt,now()).run();}catch{fail(409,'Username already exists');}return json({id,username,role:data.role},201);
 }
 let match=path.match(/^\/api\/admin\/users\/([^/]+)\/revoke$/);if(match&&method==='POST'){admin(user);if(match[1]===user.id)fail(400,'Cannot revoke your owner account');await env.DB.batch([query(env,"UPDATE users SET disabled=1 WHERE id=? AND role!='admin'",match[1]),query(env,'DELETE FROM sessions WHERE user_id=?',match[1])]);return json({ok:true});}
 if(path==='/api/admin/devices'){admin(user);if(method==='GET')return json((await query(env,'SELECT id,name,revoked,created_at,current_version AS currentVersion,update_status AS updateStatus,update_error AS updateError,update_reported_at AS updateReportedAt FROM devices').all()).results);await getState(env);const data=await body(request),name=String(data.name||'Family frame').slice(0,100),id=crypto.randomUUID(),token=random();await query(env,'INSERT INTO devices(id,name,token_hash,created_at) VALUES (?,?,?,?)',id,name,await digest(token),now()).run();return json({id,name,token},201);}
 match=path.match(/^\/api\/admin\/devices\/([^/]+)\/revoke$/);if(match&&method==='POST'){admin(user);await query(env,'UPDATE devices SET revoked=1 WHERE id=?',match[1]).run();return json({ok:true});}
 if(path==='/api/device'&&method==='GET'){const sources=await calendarSources(env);return json({cloud:true,urls:[],screenLocked:(await setting(env,'screenLocked'))==='true',calendarConnected:!!sources.length,calendars:calendarSummary(sources),photosAvailable:false,updateRequestedAt:Number(await setting(env,'updateRequestedAt'))||0});}
 if(path==='/api/screen-lock'&&method==='POST'){parent(user);const data=await body(request);if(typeof data.locked!=='boolean')fail(400,'locked must be true or false');await setSetting(env,'screenLocked',JSON.stringify(data.locked));return json({screenLocked:data.locked});}
 if(path==='/api/calendar-setting'&&method==='POST'){
  admin(user);const data=await body(request);let sources=await calendarSources(env);
  if(data.action==='add'){
   const url=calendarURL(data.url),name=calendarName(data.name),existing=sources.find(source=>source.url===url);
   if(existing)existing.name=name;else{if(sources.length>=5)fail(400,'Connect up to five calendars');sources.push({id:random(),name,url});}
  }else if(data.action==='remove'){
   if(typeof data.id!=='string'||!sources.some(source=>source.id===data.id))fail(404,'Calendar not found');sources=sources.filter(source=>source.id!==data.id);
  }else if(data.action===undefined){sources=data.url?[{id:random(),name:calendarName(data.name),url:calendarURL(data.url)}]:[];}
  else fail(400,'Unknown calendar action');
  await saveCalendarSources(env,sources);return json({ok:true,calendarConnected:!!sources.length,calendars:calendarSummary(sources)});
 }
 if(path==='/api/calendar'&&method==='GET'){
  const sources=await calendarSources(env);if(!sources.length)fail(404,'Connect a Google Calendar first');
  const config=await digest('display-v1:'+JSON.stringify(sources));let ics=await readCalendarCache(env,config);
  if(!ics){
   const feeds=[];let total=0;for(const source of sources){const feed=await fetchCalendar(source.url);total+=encoder.encode(feed).byteLength;if(total>MAX_CALENDAR_TOTAL)fail(502,'Combined calendars exceed the 14 MB display limit');feeds.push(feed);}
   ics=compactCalendar(mergeCalendars(feeds));await writeCalendarCache(env,sources,config,ics);
  }
  return new Response(ics,{headers:{...securityHeaders,'Content-Type':'text/calendar; charset=utf-8'}});
 }
 if(path==='/api/photos'&&method==='GET')return json([]);
 if(path.startsWith('/api/photo')||path.startsWith('/photo/'))fail(501,'Photos are managed on your home network for now');
 if(path.startsWith('/api/'))fail(404,'Unknown API endpoint');
 const publicAsset=['/login','/login.html','/login.js','/login.css','/favicon.ico'].includes(path);
 if(!user&&!publicAsset)return Response.redirect(url.origin+'/login.html',302);
 if(!env.ASSETS)fail(404,'Web interface has not been deployed');const response=await env.ASSETS.fetch(request);const headers=new Headers(response.headers);for(const [key,value] of Object.entries(securityHeaders))headers.set(key,value);return new Response(response.body,{status:response.status,headers});
}
export default {async fetch(request,env){try{return await route(request,env);}catch(error){return json({error:error instanceof HTTPError?error.message:'Service temporarily unavailable'},error instanceof HTTPError?error.status:500);}}};
export {passwordHash,calendarURL,validateState,compactCalendar};
