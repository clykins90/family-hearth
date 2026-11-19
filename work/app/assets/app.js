'use strict';
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let token=location.hash.slice(1)||localStorage.getItem('hearth-key')||'';if(token){localStorage.setItem('hearth-key',token);history.replaceState(null,'',location.pathname);}
let state={version:0,tasks:[],children:['Winslow','Darby'],lessons:[],checks:{}},tab='today',events=[],calendarError='',photos=[],device={},busy=false,slideTimer;
const dayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const tabs=[['today','⌂','Today'],['calendar','▦','Calendar'],['chores','✓','Chores'],['maintenance','⟳','Maintenance'],['school','▤','School'],['shopping','▣','Shopping'],['todos','☷','To-do'],['photos','▧','Photos'],['settings','⚙','Settings'],...(location.hostname==='127.0.0.1'?[]:[['parents','♡','Parents']])];
const dateKey=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
let today=dateKey();const uid=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
const timeFmt=t=>{let [h,m]=t.split(':').map(Number);return `${h%12||12}:${String(m).padStart(2,'0')} ${h<12?'AM':'PM'}`;};
function toast(s){$('#toast').textContent=s;$('#toast').style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').style.display='none',4500);}
async function api(path,body,raw=false){const r=await fetch(path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});if(!r.ok){const error=Error(await r.text());error.status=r.status;throw error;}return raw?r.text():r.json();}
function normalize(stateToNormalize=state){const state=stateToNormalize;state.lessons=state.lessons||[];state.checks=state.checks||{};state.tasks=state.tasks||[];state.shopping=state.shopping||[];state.kudos=state.kudos||[];state.notes=state.notes||[];state.parentTodos=state.parentTodos||[];state.maintenance=state.maintenance||[];state.choreOverrides=state.choreOverrides||{};}
let stateSaveQueue=Promise.resolve(),pendingStateSaves=0;
function mutate(fn,{retryConflict=false}={}){
 pendingStateSaves++;
 busy=true;
 const save=stateSaveQueue.then(async()=>{
  try{
   for(let attempt=0;;attempt++){
    const fresh=await api('/api/state');
    normalize(fresh);fn(fresh);
    try{state=await api('/api/state',fresh);break;}
    catch(e){if(!retryConflict||e.status!==409||attempt>=2)throw e;}
   }
   normalize();render();return true;
  }catch(e){toast(e.message);return false;}finally{busy=--pendingStateSaves>0;}
 });
 stateSaveQueue=save;
 return save;
}
async function refresh(){if(busy)return;try{const next=await api('/api/state');if(busy||draggingNote||homeLayoutDragging||$('#modal').open)return;if(next.version>state.version){const winners=new Set((next.tasks||[]).filter(t=>t.type==='chore'&&next.checks?.[`${today}/${t.id}`]&&!state.checks?.[`${today}/${t.id}`]).map(t=>next.choreOverrides?.[today+'/'+t.id]?.child||t.child));const newKudos=(next.kudos||[]).filter(k=>k.date===today&&!(state.kudos||[]).some(old=>old.id===k.id));newKudos.forEach(k=>winners.add(k.child));state=next;normalize();if(!$('#modal').open){render();winners.forEach(celebrate);if(newKudos.length){const k=newKudos[newKudos.length-1];toast((k.from||'Mom')+': '+k.message);}}}}catch(e){toast('Frame connection lost. Check that you are on the same Wi-Fi.');}}
function go(t){tab=t;render();if(t==='settings'||t==='parents')loadDevice();if(t==='calendar')loadCalendar();if(t==='photos')loadPhotos();}
function render(){const name=tab==='layout'?'Edit home layout':(tabs.find(x=>x[0]===tab)?.[2]||'Today');$('#title').textContent=tab==='today'?'Today':tab==='school'?"Winslow’s school week":name;$('#eyebrow').textContent=new Date().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'});$('#nav').innerHTML=tabs.map(([id,icon,label])=>`<button class="${tab===id?'active':''}" aria-label="${label}" title="${label}" onclick="go('${id}')"><span class="nav-icon">${icon}</span><span class="nav-label">${label}</span></button>`).join('');$('#content').innerHTML=views[tab]();if(tab==='layout')bindLayoutEditor();if(tab==='settings')renderSettingsQr();applyNav();if(tab==='today')fitHomeWidgets();}
function checked(t){return t.type==='chore'?!!state.checks?.[`${today}/${t.id}`]:!!t.done;}
function taskRows(list,edit=false){return list.length?list.map(t=>`<div class="row ${checked(t)?'completed':''}"><button class="check ${checked(t)?'done':''}" aria-label="${checked(t)?'Uncheck':'Complete'} ${esc(t.title)}" aria-pressed="${checked(t)}" onclick="toggleTask('${t.id}',${!checked(t)},this)">${checked(t)?'✓':''}</button><div class="grow"><div class="row-title">${esc(t.title)}</div>${t.date||(state.choreOverrides||{})[today+'/'+t.id]?'<div class="muted">Today only</div>':''}${t.due?`<div class="muted">Due ${esc(t.due)}</div>`:''}</div>${edit?`<button class="quiet small" onclick="editTask('${t.id}')">Edit</button>`:''}</div>`).join(''):'<div class="empty">No chores yet.</div>';}
const pendingChoreChecks=new Set();
async function toggleTask(id,completed,button){
 const day=today,key=day+'/'+id;
 if(pendingChoreChecks.has(key))return;
 pendingChoreChecks.add(key);
 if(button)button.disabled=true;
 try{
  let child='',changed=false;
  const ok=await mutate(s=>{
   const t=s.tasks.find(x=>x.id===id);
   const override=s.choreOverrides[key];
   if(!t||t.type!=='chore'||(t.date&&t.date!==day)||override?.hidden)throw Error('This chore is no longer on the list for that day.');
   child=override?.child||t.child;
   changed=!!s.checks[key]!==completed;
   if(completed)s.checks[key]=true;
   else delete s.checks[key];
  },{retryConflict:true});
  if(ok&&changed&&completed&&today===day)celebrate(child);
  if(!ok)await refresh();
 }finally{
  pendingChoreChecks.delete(key);
  if(button)button.disabled=false;
 }
}
function robotArt(){return `<svg viewBox="0 0 190 164" aria-hidden="true"><g class="toy-bricks"><rect x="12" y="129" width="45" height="24" rx="5" fill="#f3bd4b"/><path d="M20 129v-6h10v6m9 0v-6h10v6" fill="#f3bd4b"/><rect x="139" y="119" width="39" height="34" rx="5" fill="#58b5a7"/><path d="M146 119v-6h9v6m9 0v-6h9v6" fill="#58b5a7"/></g><g class="character-body"><path d="M74 133v16H59m54-16v16h15" fill="none" stroke="#3d688c" stroke-width="12" stroke-linecap="round"/><rect x="61" y="85" width="63" height="48" rx="15" fill="#599dc2" stroke="#2d6483" stroke-width="3"/><path d="M66 101H57L44 87m77 14h11l13-15" fill="none" stroke="#3e7e9d" stroke-width="11" stroke-linecap="round"/><circle cx="43" cy="83" r="9" fill="#f5bf4e"/><circle cx="146" cy="81" r="9" fill="#f5bf4e"/><rect x="77" y="98" width="32" height="20" rx="5" fill="#dff2ed"/><path d="M84 109h5l4-6 4 12 4-6h4" fill="none" stroke="#4a9f83" stroke-width="3" stroke-linejoin="round"/><path d="M92 37V23" stroke="#3d688c" stroke-width="5"/><circle cx="92" cy="20" r="7" fill="#f4bd45"/><rect x="48" y="36" width="89" height="54" rx="20" fill="#a6d7e1" stroke="#3d688c" stroke-width="3"/><rect x="58" y="46" width="69" height="32" rx="13" fill="#254b66"/><g class="robot-eyes" fill="#f8e78b"><circle cx="77" cy="61" r="6"/><circle cx="108" cy="61" r="6"/></g><path d="M85 71q8 6 15 0" fill="none" stroke="#b1e0df" stroke-width="2" stroke-linecap="round"/><rect x="40" y="51" width="8" height="21" rx="4" fill="#f5be4b"/><rect x="137" y="51" width="8" height="21" rx="4" fill="#f5be4b"/></g><g fill="#e0ab40"><path d="M156 30l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"/><circle cx="28" cy="52" r="3"/></g></svg>`;}
function unicornArt(){return `<svg viewBox="0 0 190 164" aria-hidden="true"><path d="M17 137a74 74 0 01148 0" fill="none" stroke="#efb8d1" stroke-width="8" opacity=".65"/><path d="M26 137a65 65 0 01130 0" fill="none" stroke="#e7cef2" stroke-width="8" opacity=".65"/><path d="M35 137a56 56 0 01112 0" fill="none" stroke="#c9e6df" stroke-width="8" opacity=".65"/><g class="character-body"><path d="M77 61c-22 0-30 21-26 39-16 15-10 41 9 43 25 4 36-16 30-33l12-33" fill="#bda5db"/><path d="M75 67c-21 8-22 27-14 37-11 14-9 27 2 34" fill="none" stroke="#e0b5df" stroke-width="12" stroke-linecap="round"/><path d="M81 83l-6 53c15 14 48 14 59-1l-10-33 17-2c17-3 17-18 5-25l-23-19c-17-14-41-3-42 27z" fill="#fffdf9" stroke="#d1b9d8" stroke-width="2.5"/><path d="M89 57L81 31q18 4 24 21" fill="#fffdf9" stroke="#d1b9d8" stroke-width="2.5"/><path d="M89 49l-3-11 12 13" fill="#efbfd3"/><path d="M119 54l7-30 9 36" fill="#f5d981" stroke="#dcb55a" stroke-width="2"/><path d="M123 40l8 5m-10 5l12 4" stroke="#dcb55a" stroke-width="2"/><path d="M99 77q8 8 15-1" fill="none" stroke="#7b6686" stroke-width="3" stroke-linecap="round"/><path d="M105 82l2 4m5-6l3 3" stroke="#7b6686" stroke-width="2"/><ellipse cx="120" cy="88" rx="8" ry="5" fill="#f3c5d8"/><circle cx="144" cy="87" r="2" fill="#bca4c3"/><path d="M76 58l-8-16 13 6 7-13 7 13 13-6-5 18z" fill="#f6d479" stroke="#d6ad50" stroke-width="2"/><circle cx="88" cy="52" r="3" fill="#bd8bc4"/><path d="M96 117q9 10 21 0" fill="none" stroke="#efc1da" stroke-width="5" stroke-linecap="round"/></g><g fill="#d8b15e"><path d="M153 44l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/><path d="M33 77l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/><circle cx="155" cy="112" r="3"/></g><path d="M32 147q8-12 16 0 8-12 16 0m65 0q8-12 16 0 8-12 16 0" stroke="#fffdfb" stroke-width="12" stroke-linecap="round" fill="none"/></svg>`;}
function kidCard(k,edit=false){return themedKidCard(k,edit);}
function celebrate(child){const card=document.querySelector(`.kid-card[data-child="${child}"]`);if(!card)return;const chores=choresForDay().filter(t=>t.child===child),allDone=chores.length>0&&chores.every(checked),robot=child==='Winslow';card.classList.remove('celebrating');void card.offsetWidth;card.classList.add('celebrating');let layer=card.querySelector('.celebration-particles');if(layer)layer.remove();layer=document.createElement('div');layer.className='celebration-particles';layer.setAttribute('aria-hidden','true');const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;if(!reduced){for(let i=0;i<(allDone?32:14);i++){const p=document.createElement('span');p.className=robot?'brick-particle':'star-particle';p.textContent=robot?'':'✦';p.style.cssText=`--x:${Math.round((Math.random()-.5)*420)}px;--y:${Math.round(80+Math.random()*210)}px;--turn:${Math.round(Math.random()*500-250)}deg;--delay:${Math.round(Math.random()*180)}ms;color:${['#cf87b6','#a58bd0','#e1b65b','#79b8af'][i%4]};background:${robot?['#efb745','#579ebf','#54a899','#db8064'][i%4]:'transparent'}`;layer.append(p);}card.append(layer);}toast(allDone?'All chores complete.':'Chore complete.');setTimeout(()=>{card.classList.remove('celebrating');layer.remove();},2200);}
function lessonRows(day){return state.lessons.filter(l=>l.days.includes(day)).sort((a,b)=>Number(!!a.untimed)-Number(!!b.untimed)||(a.untimed?0:a.time.localeCompare(b.time)));}
function upcomingEvents(){return events.filter(e=>dateKey(e.start)<=today&&dateKey(new Date(e.end.getTime()-1))>=today);}
const views={
 today:()=>gridHomeView(),
 layout:()=>layoutEditorView(),
 parents:()=>parentsView(),
 todos:()=>parentTodoView(),
 maintenance:()=>maintenanceView(),
 chores:()=>`<div class="toolbar"><div class="muted grow">Check off each day’s routines. A fresh list starts tomorrow.</div><button onclick="editTask(null,'chore')">+ Add chore</button></div><div class="grid">${state.children.map(k=>kidCard(k,true)).join('')}</div>`,
 shopping:()=>shoppingView(),
 school:()=>`<div class="toolbar"><div class="muted grow">Subjects repeat on the days you choose.</div><button onclick="editLesson()">+ Add subject</button></div><div class="schedule">${[1,2,3,4,5].map(schoolDay).join('')}</div>${state.lessons.some(l=>l.days.includes(0)||l.days.includes(6))?`<div class="schedule weekend">${[6,0].map(schoolDay).join('')}</div>`:''}${schoolDaysOffView()}`,
 calendar:()=>calendarView(),
 photos:()=>photosView(),
 settings:()=>device.cloudManaged?cloudSettingsView():`<div class="settings-layout"><section class="card"><h2>Upload photos from your phone</h2><p class="muted">Connect to the same home Wi-Fi as this frame, then open the private photo-upload link below.</p>${(device.urls||[]).map(u=>`<a class="link" href="${esc(u)}">${esc(u)}</a>`).join('')||'<p class="muted">Finding the frame’s Wi-Fi address…</p>'}<div class="notice">This link only adds photos. It cannot view or change family lists, settings, or existing photos. Use your online Hearth page for family controls.</div></section><section class="card"><h2>Google Calendar</h2><p class="muted">${device.calendarConnected?'Connected · events refresh every five minutes.':'Not connected yet.'} Calendar changes stay in Google Calendar.</p><p class="muted">In Google Calendar on a computer: Settings → select your calendar → Integrate calendar → <strong>Secret address in iCal format</strong>. Paste that address below. Your calendar does not need to be public. Some work or school accounts don’t offer this option.</p><form onsubmit="saveCalendar(event)"><label>Private iCal address</label><input id="calurl" type="url" placeholder="https://calendar.google.com/calendar/ical/…" autocomplete="off" required><div class="actions"><button>Connect calendar</button>${device.calendarConnected?'<button type="button" class="quiet" onclick="disconnectCalendar()">Disconnect</button>':''}</div></form></section><section class="card"><h2>Your family’s data</h2><p class="muted">Chores, shopping, school subjects, and photos are stored on this frame. Export your lists periodically; photos are not included in the export.</p><button class="quiet" onclick="exportData()">Export lists & schedule</button>${frameControlsView()}</section></div>`
};
function cloudParentUrl(){try{const u=new URL(device.cloudUrl);return u.protocol==='https:'&&/^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*\.workers\.dev$/.test(u.hostname)&&!u.username&&!u.password&&!u.port?u.origin:'';}catch(e){return '';}}
function cloudParentLink(label='Open online parent page'){const url=cloudParentUrl();return url?`<a class="link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`:'<p class="muted">The online parent link is unavailable. Reconnect the frame.</p>';}
function cloudSyncMarkup(){return `<p class="${device.cloudOnline?'muted':'notice'}" role="status">${device.cloudOnline?'Connected · family changes sync about every 10 seconds.':esc(device.cloudError||'Offline — showing saved data. Changes are unavailable until the frame reconnects.')}</p>`;}
function cloudSettingsView(){return `<div class="settings-layout"><section class="card"><h2>Connect from anywhere</h2><p class="muted">Open your family’s online page on your phone and sign in. Bookmark it or add it to your home screen.</p>${cloudParentLink()}<p class="muted">${esc(cloudParentUrl())}</p>${cloudSyncMarkup()}<p class="muted">On the frame, scan this page’s QR code with your phone.</p></section><section class="card" id="photo-upload-settings"><h2>Photos on the frame</h2><p class="muted">Photos stay on this frame. To add photos, connect your phone to the same home Wi-Fi and use the upload link below. Review or remove existing photos on the frame.</p>${(device.urls||[]).map(u=>`<a class="link" href="${esc(u)}">${esc(u)}</a>`).join('')||'<p class="muted">Finding the frame’s Wi-Fi address…</p>'}<div class="notice">This private link only uploads photos. It does not provide dashboard access or let anyone view or delete existing photos.</div><button class="quiet" onclick="go('photos')">Manage local photos</button></section><section class="card"><h2>Google Calendar & frame lock</h2><p class="muted">${device.calendarConnected?'Google Calendar is connected.':'Google Calendar is not connected yet.'} Manage the calendar connection and lock or unlock frame touches from your online parent page. The frame receives lock changes when its online connection is available.</p>${cloudParentLink('Sign in for calendar & lock controls')}</section><section class="card"><h2>Your family’s data</h2><p class="muted">Lists, school subjects, kudos, notes, and home layout sync through your online service. This frame keeps a saved copy for viewing offline. Photos stay on the frame and are not included in exports.</p><button class="quiet" onclick="exportData()">Export lists & schedule</button>${frameControlsView()}</section></div>`;}
function schoolDay(day){const lessons=lessonRows(day);return `<section class="day"><h3>${dayNames[day]}</h3>${lessons.length?`<ul class="school-subjects">${lessons.map(l=>`<li class="lesson"><strong>${esc(l.subject)}</strong>${l.note?`<div class="muted">${esc(l.note)}</div>`:''}<button class="quiet small" onclick="editLesson('${l.id}')">Edit</button></li>`).join('')}</ul>`:'<div class="empty">An open day.</div>'}</section>`;}
function openForm(html,submit){
 const form=$('#form');
 $('#fields').innerHTML=html;
 form.querySelector('[type="submit"]').hidden=!submit;
 form.querySelector('.actions > [type="button"]').textContent=submit?'Cancel':'Close';
 form.onsubmit=async e=>{
  e.preventDefault();
  if(!submit)return;
  const button=e.submitter;
  button.disabled=true;
  try{if(await submit(new FormData(e.target)))$('#modal').close();}
  catch(err){toast(err.message);}
  finally{button.disabled=false;}
 };
 $('#modal').showModal();
}
function editTask(id){const base=state.tasks.find(t=>t.id===id)||{type:'chore',child:'Winslow',title:''};const override=(state.choreOverrides||{})[today+'/'+id],t=override?{...base,...override}:base;openForm(`<h2>${id?'Edit':'Add'} chore</h2><label>What needs doing?</label><input name="title" value="${esc(t.title)}" required maxlength="120"><label>For</label><select name="child">${state.children.map(k=>`<option ${t.child===k?'selected':''}>${k}</option>`).join('')}</select><label class="checkbox-label"><input type="checkbox" name="todayOnly" ${base.date||override?'checked':''}>Today only</label><p class="muted">Leave unchecked for the daily default. A today-only change to a daily chore returns to its normal version tomorrow.</p>${id?`<p><button type="button" class="danger small" onclick="removeTask('${id}')">Delete chore</button></p>`:''}`,f=>mutate(s=>{const title=f.get('title').trim();if(!title)throw Error('Please enter a chore.');const onlyToday=f.has('todayOnly'),child=f.get('child');if(id){const previous=s.tasks.find(t=>t.id===id);const previousChild=s.choreOverrides[today+'/'+id]?.child||previous?.child;if(previousChild!==child)delete s.checks[today+'/'+id];}if(id&&onlyToday&&!base.date){s.choreOverrides[today+'/'+id]={title,child};return;}const next={...base,id:id||uid(),type:'chore',title,child};if(onlyToday)next.date=today;else delete next.date;if(id){s.tasks=s.tasks.map(x=>x.id===id?next:x);delete s.choreOverrides[today+'/'+id];}else s.tasks.push(next);}));}
async function removeTask(id){const base=state.tasks.find(t=>t.id===id),onlyToday=!!document.querySelector('#form [name="todayOnly"]')?.checked;if(!base)return;if(!confirm(onlyToday?'Remove this chore for today only?':'Delete this chore from the daily default?'))return;const ok=await mutate(s=>{if(onlyToday&&!base.date)s.choreOverrides[today+'/'+id]={hidden:true};else{s.tasks=s.tasks.filter(t=>t.id!==id);delete s.choreOverrides[today+'/'+id];}});if(ok)$('#modal').close();}
function editLesson(id){
 const l=state.lessons.find(l=>l.id===id)||{subject:'',days:[1,2,3,4,5],note:''};
 openForm(`<h2>${id?'Edit':'Add'} subject</h2><label>Subject</label><input name="subject" value="${esc(l.subject)}" maxlength="80" placeholder="Math, reading, science…" required><label>Repeat on</label><div class="days">${[1,2,3,4,5,6,0].map(d=>`<label><input type="checkbox" name="days" value="${d}" ${l.days.includes(d)?'checked':''}>${dayNames[d].slice(0,3)}</label>`).join('')}</div><label>Notes (optional)</label><input name="note" maxlength="180" value="${esc(l.note||'')}" placeholder="Book, lesson, or supplies">${id?`<p><button type="button" class="danger small" onclick="removeLesson('${id}')">Delete subject</button></p>`:''}`,f=>mutate(s=>{
  const days=f.getAll('days').map(Number),subject=f.get('subject').trim(),note=f.get('note').trim();
  if(!subject)throw Error('Please enter a subject.');
  if(!days.length)throw Error('Choose at least one day.');
  if(id){const row=s.lessons.find(row=>row.id===id);if(!row)throw Error('This subject was already removed.');Object.assign(row,{subject,days,note});}
  // Older frame builds still require a time and duration in synced lesson records.
  else s.lessons.push({id:uid(),subject,days,note,untimed:true,time:'23:59',minutes:1});
 }));
}
async function removeLesson(id){if(confirm('Remove this subject from the weekly schedule?')){if(await mutate(s=>s.lessons=s.lessons.filter(l=>l.id!==id)))$('#modal').close();}}
function eventRow(e){return `<div class="row"><span class="pill">${e.allDay?'All day':e.start.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}</span><div class="grow">${esc(e.title)}</div></div>`;}
function calendarView(){const start=new Date();start.setHours(0,0,0,0);start.setDate(start.getDate()-start.getDay());return `<div class="toolbar"><div class="muted grow">The next four weeks · Google Calendar</div><button class="quiet" onclick="loadCalendar(true)">Refresh</button></div>${calendarError?`<div class="card"><p class="muted">${esc(calendarError)}</p><button class="quiet small" onclick="go('settings')">Calendar settings</button></div>`:''}<div class="calendar-grid">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=>`<div class="dayheading">${d}</div>`).join('')}${Array.from({length:28},(_,i)=>{const day=new Date(start);day.setDate(start.getDate()+i);const key=dateKey(day),items=events.filter(e=>dateKey(e.start)<=key&&dateKey(new Date(e.end.getTime()-1))>=key);return `<div class="calendar-day ${key===today?'today':''}"><b>${day.getDate()===1?day.toLocaleDateString([],{month:'short'})+' ':''}${day.getDate()}</b>${items.map(e=>`<div class="event">${e.allDay?'':e.start.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+' '}<strong>${esc(e.title)}</strong></div>`).join('')}</div>`;}).join('')}</div>`;}
let calendarPending=null,calendarLoadedAt=0,calendarFeed=null,calendarParsedDay='',calendarGeneration=0;
function invalidateCalendar(){calendarGeneration++;calendarPending=null;calendarLoadedAt=0;calendarFeed=null;calendarParsedDay='';events=[];calendarError='';}
async function loadCalendar(showToast=false){
 if(calendarPending)return calendarPending;
 if(!showToast&&calendarLoadedAt&&Date.now()-calendarLoadedAt<300000&&calendarParsedDay===today)return;
 const generation=calendarGeneration;
 const pending=(async()=>{try{
  const text=await api('/api/calendar',undefined,true);if(generation!==calendarGeneration)return;
  if(text!==calendarFeed||calendarParsedDay!==today){const next=parseCalendar(text);events=next;calendarFeed=text;calendarParsedDay=today;}
  calendarLoadedAt=Date.now();calendarError='';if(showToast)toast('Calendar refreshed.');
 }catch(e){if(generation!==calendarGeneration)return;
  if(e.status===401||e.status===403||e.status===404){events=[];calendarFeed=null;calendarLoadedAt=0;calendarParsedDay='';calendarError=e.message;}
  else calendarError=calendarLoadedAt?'Showing saved calendar events. The latest refresh failed; try Refresh again.':e.message;
 }finally{if(generation===calendarGeneration){calendarPending=null;if(tab==='calendar'||tab==='today')render();}}})();
 calendarPending=pending;return pending;
}
function parseCalendar(text){const root=new ICAL.Component(ICAL.parse(text));for(const tz of root.getAllSubcomponents('vtimezone')){const id=tz.getFirstPropertyValue('tzid');ICAL.TimezoneService.register(id,new ICAL.Timezone({component:tz,tzid:id}));}const comps=root.getAllSubcomponents('vevent'),exceptions={};for(const c of comps){if(c.hasProperty('recurrence-id'))(exceptions[c.getFirstPropertyValue('uid')]??=[]).push(c);}let result=[];const min=new Date();min.setHours(0,0,0,0);min.setDate(min.getDate()-7);const max=new Date(min);max.setDate(max.getDate()+49);for(const c of comps){if(c.hasProperty('recurrence-id')||c.getFirstPropertyValue('status')==='CANCELLED')continue;const e=new ICAL.Event(c);for(const ex of exceptions[e.uid]||[])e.relateException(new ICAL.Event(ex));const add=(st,en,item)=>{if(item.component.getFirstPropertyValue('status')==='CANCELLED')return;let a=st.toJSDate(),b=en.toJSDate();if(b<=a)b=new Date(a.getTime()+(st.isDate?86400000:60000));if(a<max&&b>min)result.push({start:a,end:b,title:item.summary||'Family event',allDay:st.isDate});};if(e.isRecurring()){const iter=e.iterator();let next,n=0;while((next=iter.next())&&n++<50000){if(next.toJSDate()>max)break;const d=e.getOccurrenceDetails(next);add(d.startDate,d.endDate,d.item);}}else add(e.startDate,e.endDate,e);}return result.sort((a,b)=>a.start-b.start);}
function qrMarkup(url){
 const qr=qrcode(0,'M');qr.addData(url);qr.make();
 return qr.createSvgTag({cellSize:4,margin:12,scalable:false});
}
function appendSettingsQr(url,label,target){
 if(!url||!target)return;
 const box=document.createElement('div');
 box.innerHTML=qrMarkup(url);
 box.setAttribute('aria-label',label);
 target.append(box);
}
function renderSettingsQr(){
 appendSettingsQr(cloudParentUrl()||device.urls?.[0],'Scan to connect your phone',$('#content .card'));
 if(device.cloudManaged)appendSettingsQr(device.urls?.[0],'Scan to upload photos on home Wi-Fi',$('#photo-upload-settings'));
}
async function loadDevice(){try{device=await api('/api/device');if(tab==='parents'&&!draggingNote&&!$('#modal').open)render();if(tab==='settings')render();}catch(e){toast(e.message);}}

async function saveCalendar(e){e.preventDefault();if(device.cloudManaged){toast('Manage Google Calendar on your online parent page.');return;}const b=e.submitter;b.disabled=true;try{await api('/api/calendar-setting',{url:$('#calurl').value});invalidateCalendar();await loadDevice();await loadCalendar();toast(calendarError||'Google Calendar connected.');}catch(e){toast(e.message);}finally{b.disabled=false;}}
async function disconnectCalendar(){if(device.cloudManaged){toast('Manage Google Calendar on your online parent page.');return;}if(!confirm('Disconnect this Google Calendar?'))return;try{await api('/api/calendar-setting',{url:''});invalidateCalendar();await loadDevice();}catch(e){toast(e.message);}}
const photoUrl=n=>'/photo/'+encodeURIComponent(n)+'?key='+encodeURIComponent(token);
let photoAngles={};
async function loadPhotoAngles(){
 try{photoAngles=await api('/api/photo-angles');}catch(e){/* Unrotated photos are still available. */}
}
async function loadPhotos(){
 try{
  photos=await api('/api/photos');
  await loadPhotoAngles();
  if(tab==='photos')render();
 }catch(e){toast(e.message);}
}
function photosView(){
 return `<div class="toolbar"><div class="muted grow">Photos on this frame</div><button class="quiet" onclick="startSlides()" ${photos.length?'':'disabled'}>Start slideshow</button><button onclick="openPhotoUpload()">+ Add photos</button></div>${photos.length?`<div class="photos">${photos.map(name=>`<div class="photo"><div class="photo-stage"><img loading="lazy" src="${photoUrl(name)}" alt="Family photo" data-photo-angle="${photoAngles[name]||0}" onload="fitPhoto(this)"></div><div class="photo-actions"><button class="quiet small" onclick="editPhotoRotation('${name}')">Rotate photo</button><button class="quiet small" onclick="deletePhoto('${name}')">Remove</button></div></div>`).join('')}</div>`:'<div class="card empty">No photos yet. Tap Add photos to get started.</div>'}`;
}
async function openPhotoUpload(){
 openForm(`<h2>Add photos from your phone</h2>
 <p>Connect your phone to the same Wi-Fi as the frame. Scan the QR code with your phone’s camera, then choose the photos to upload.</p>
 <div id="photo-upload-link" aria-live="polite"><p class="muted">Finding the upload link…</p></div>
 <button type="button" class="quiet small" onclick="$('#upload').click()">Choose files on this frame</button>
 <input type="file" id="upload" accept="image/*" multiple onchange="uploadPhotos(this.files)">`);
 const linkPanel=$('#photo-upload-link');
 $('#modal').addEventListener('close',()=>{if(tab==='photos')loadPhotos();},{once:true});
 let markup='<p class="muted">Connect the frame to Wi-Fi, then reopen Add photos.</p>';
 try{
  const {urls=[]}=await api('/api/device');
  if(urls.length)markup=`<div class="photo-upload-qr" role="img" aria-label="Scan to upload photos">${qrMarkup(urls[0])}</div><details class="photo-upload-address"><summary>Show upload address</summary>${urls.map(url=>`<p><code>${esc(url)}</code></p>`).join('')}</details>`;
 }catch(e){markup='<p class="muted">The upload link couldn’t load. Close this window and try Add photos again.</p>';}
 if(linkPanel.isConnected)linkPanel.innerHTML=markup;
}
function fitPhoto(image,angle=Number(image.dataset.photoAngle)||0){
 const width=image.naturalWidth,height=image.naturalHeight;
 if(!width||!height)return;
 const radians=angle*Math.PI/180,cos=Math.abs(Math.cos(radians)),sin=Math.abs(Math.sin(radians));
 const stage=image.parentElement;
 const scale=Math.min(stage.clientWidth/(width*cos+height*sin),stage.clientHeight/(width*sin+height*cos));
 image.style.width=width*scale+'px';
 image.style.height=height*scale+'px';
 image.style.transform=`translate(-50%,-50%) rotate(${angle}deg)`;
}
function editPhotoRotation(name){
 openForm(`<h2>Rotate photo</h2><div class="photo-stage rotation-preview"><img src="${photoUrl(name)}" alt="Rotation preview" data-photo-angle="${photoAngles[name]||0}" onload="fitPhoto(this)"></div><label for="photo-angle">Angle <output id="photo-angle-value">${photoAngles[name]||0}°</output></label><input id="photo-angle" name="angle" type="range" min="-180" max="180" step="1" value="${photoAngles[name]||0}" oninput="setPhotoPreviewAngle(Number(this.value))"><div class="toolbar"><button type="button" class="quiet small" aria-label="Rotate left 90 degrees" onclick="turnPhotoPreview(-90)">↶ 90°</button><button type="button" class="quiet small" aria-label="Rotate right 90 degrees" onclick="turnPhotoPreview(90)">↷ 90°</button><button type="button" class="quiet small" onclick="setPhotoPreviewAngle(0)">Reset</button></div>`,async form=>{
  const angle=Number(form.get('angle'));
  await api('/api/photo-angles',{name,angle});
  photoAngles[name]=angle;
  if(tab==='photos')render();
  toast('Photo rotation saved.');
  return true;
 });
}
function setPhotoPreviewAngle(angle){
 $('#photo-angle').value=angle;
 $('#photo-angle-value').textContent=angle+'°';
 const image=$('.rotation-preview img');
 image.dataset.photoAngle=angle;
 fitPhoto(image,angle);
}
function turnPhotoPreview(delta){
 let angle=Number($('#photo-angle').value)+delta;
 if(angle>180)angle-=360;
 if(angle< -180)angle+=360;
 setPhotoPreviewAngle(angle);
}
async function uploadPhotos(files){for(const file of files){try{toast('Adding '+file.name+'…');const url=URL.createObjectURL(file),img=new Image();try{await new Promise((res,rej)=>{img.onload=res;img.onerror=()=>rej(Error('This image format is not supported. Try a JPEG or PNG.'));img.src=url;});let scale=Math.min(1,1920/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);await api('/api/photo',{image:canvas.toDataURL('image/jpeg',.88).split(',')[1]});}finally{URL.revokeObjectURL(url);}}catch(e){toast(e.message);return;}}await loadPhotos();toast('Photos added.');}
async function deletePhoto(n){if(confirm('Remove this photo from Hearth?')){try{await api('/photo/'+n,{});await loadPhotos();}catch(e){toast(e.message);}}}
function startSlides(automatic=false){
 if(!photos.length||document.querySelector('.slideshow'))return;
 let i=0;
 const div=document.createElement('div');
 div.className='slideshow';
 div.setAttribute('aria-label',automatic?'Photo screensaver':'Family slideshow');
 div.innerHTML='<img alt="Family slideshow" data-photo-angle="0">';
 document.body.append(div);
 const image=div.querySelector('img');
 const show=()=>{
  const name=photos[i++%photos.length];
  image.style.visibility='hidden';
  image.dataset.photoAngle=photoAngles[name]||0;
  image.src=photoUrl(name);
  // Reused or cached images can already have dimensions.
  if(image.complete&&image.naturalWidth){fitPhoto(image);image.style.visibility='';}
 };
 image.onload=()=>{fitPhoto(image);image.style.visibility='';};
 image.onerror=()=>{image.style.visibility='hidden';};
 show();
 slideTimer=setInterval(show,12000);
 div.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();wakeDisplay();go('today');});
}
function exportData(){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));a.download=`family-hearth-${today}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);}
function shoppingView(){const items=[...state.shopping].sort((a,b)=>Number(!!a.done)-Number(!!b.done));return `<div class="toolbar"><div class="muted grow">One list for the whole family. Updates appear on your phone and frame.</div><span class="pill">${items.filter(x=>!x.done).length} to pick up</span></div><section class="card"><form class="shopping-add" onsubmit="addShopping(event)"><div class="grow"><label for="shopping-name">Item</label><input id="shopping-name" name="name" required maxlength="120" placeholder="Milk, apples, toothpaste…" autocomplete="off"></div><div class="quantity"><label for="shopping-quantity">Quantity / note</label><input id="shopping-quantity" name="quantity" maxlength="100" placeholder="2 cartons"></div><button type="submit">+ Add item</button></form></section><section class="card">${items.length?items.map(item=>`<div class="row ${item.done?'completed':''}"><button class="check ${item.done?'done':''}" aria-label="${item.done?'Mark needed':'Mark purchased'}: ${esc(item.name)}" onclick="toggleShopping('${item.id}')">${item.done?'✓':''}</button><div class="grow"><div class="row-title">${esc(item.name)}</div>${item.quantity?`<div class="muted">${esc(item.quantity)}</div>`:''}</div><button class="quiet small" onclick="editShopping('${item.id}')">Edit</button></div>`).join(''):'<div class="empty">Your shopping list is clear. Add something above.</div>'}${items.some(x=>x.done)?'<div class="actions"><button class="quiet small" onclick="clearPurchased()">Clear purchased items</button></div>':''}</section>`;}
async function addShopping(e){e.preventDefault();const f=new FormData(e.target),name=f.get('name').trim(),quantity=f.get('quantity').trim();if(!name)return;const button=e.submitter;button.disabled=true;try{await mutate(s=>{s.shopping.push({id:uid(),name,quantity,done:false});});}finally{button.disabled=false;}}
function toggleShopping(id){mutate(s=>{const item=s.shopping.find(x=>x.id===id);if(item)item.done=!item.done;});}
function editShopping(id){const item=state.shopping.find(x=>x.id===id);if(!item)return;openForm(`<h2>Edit shopping item</h2><label>Item</label><input name="name" value="${esc(item.name)}" maxlength="120" required><label>Quantity / note</label><input name="quantity" value="${esc(item.quantity)}" maxlength="100"><p><button type="button" class="danger small" onclick="removeShopping('${id}')">Delete item</button></p>`,f=>mutate(s=>{const row=s.shopping.find(x=>x.id===id);if(!row)throw Error('This item was already removed.');const name=f.get('name').trim();if(!name)throw Error('Please enter an item.');row.name=name;row.quantity=f.get('quantity').trim();}));}
async function removeShopping(id){if(confirm('Remove this shopping item?')&&await mutate(s=>s.shopping=s.shopping.filter(x=>x.id!==id)))$('#modal').close();}
async function clearPurchased(){if(confirm('Clear purchased items from the shopping list?'))await mutate(s=>s.shopping=s.shopping.filter(x=>!x.done));}
function frameControlsView(){
 if(location.hostname!=='127.0.0.1')return '';
 const orientations={landscape:'Landscape',reverseLandscape:'Landscape (flipped)',portrait:'Portrait',reversePortrait:'Portrait (flipped)'};
 return `<h3>Frame controls</h3><label for="frame-orientation">Screen orientation</label><div class="toolbar"><select id="frame-orientation">${Object.entries(orientations).map(([value,label])=>`<option value="${value}" ${value===device.screenOrientation?'selected':''}>${label}</option>`).join('')}</select><button class="quiet" onclick="setFrameOrientation(this)">Apply orientation</button></div><button class="quiet" onclick="frameAction('android-settings')">Android settings</button> <button class="quiet" onclick="frameAction('frameo')">Open Frameo</button>`;
}
async function setFrameOrientation(button){
 const orientation=$('#frame-orientation').value;
 button.disabled=true;
 try{
  await api('/api/rotate-screen',{orientation});
  await new Promise(resolve=>setTimeout(resolve,900));
  await loadDevice();
  toast(device.screenOrientation===orientation?'Screen orientation saved.':'The frame did not switch to that orientation.');
 }catch(e){toast(e.message);}
 finally{button.disabled=false;}
}
async function frameAction(name){try{await api('/api/'+name,{});}catch(e){toast(e.message);}}
if(typeof window!=='undefined')window.addEventListener('resize',()=>document.querySelectorAll('img[data-photo-angle]').forEach(image=>fitPhoto(image)));
let frameRendered=false,frameHeartbeatBusy=false;
async function frameHeartbeat(){if(location.hostname!=='127.0.0.1'||!frameRendered||frameHeartbeatBusy||!$('#content')?.childElementCount)return;frameHeartbeatBusy=true;try{await api('/api/state');await new Promise(resolve=>requestAnimationFrame(resolve));await api('/api/ota/healthy',{});}catch(e){}finally{frameHeartbeatBusy=false;}}
setInterval(frameHeartbeat,5000);
async function init(){try{state=await api('/api/state');normalize();render();frameRendered=true;frameHeartbeat();loadCalendar();if(location.hostname==='127.0.0.1')loadPhotoAngles();}catch(e){$('#content').innerHTML=`<div class="card"><h2>Welcome to Hearth</h2><p>Open the private phone link from Settings on your frame to connect.</p><p class="muted">${esc(e.message)}</p></div>`;}}
setInterval(()=>{$('#clock').textContent=new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});if(dateKey()!==today){today=dateKey();render();loadCalendar();}},1000);setInterval(()=>{if(!document.hidden&&!$('#modal').open&&!draggingNote&&!homeLayoutDragging)refresh();},5000);setInterval(loadCalendar,300000);init();
