let homeLayoutDraft=null,homeLayoutSelected='',homeLayoutMessage='',homeLayoutDragging=false,homeLayoutExtraRows=3;
let homeLayoutReturn='today';
const homeWidgetTextSizes=[80,85,90,95,100,105,110,115,120];
function homeWidgetTextSize(value){return homeWidgetTextSizes.includes(value)?value:100;}

function homeWidgetDefinitions(){return [
 {id:'kids-chores',label:'Kids’ chores',page:'chores',x:0,y:0,w:6,h:9},
 {id:'school',label:'School',page:'school',x:0,y:9,w:6,h:6},
 {id:'calendar',label:'Calendar',page:'calendar',x:6,y:0,w:6,h:9},
 {id:'maintenance',label:'Maintenance',page:'maintenance',x:6,y:9,w:6,h:6,hidden:true},
 ...visibleNotes().map((n,i)=>({id:'note-'+n.id,label:n.text.length>38?n.text.slice(0,38)+'…':n.text,note:n,x:(i%3)*4,y:Math.min(116,15+Math.floor(i/3)*4),w:4,h:4}))
];}
function homeLayoutMinimum(id){return id.startsWith('note-')?{w:2,h:2}:{w:3,h:3};}
function homeLayoutOverlaps(a,b){return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;}
function homeLayoutBoxValid(box){const min=homeLayoutMinimum(box.id);return ['x','y','w','h'].every(k=>Number.isInteger(box[k]))&&box.x>=0&&box.y>=0&&box.w>=min.w&&box.h>=min.h&&box.x+box.w<=12&&box.y+box.h<=120;}
function homeLayoutConflict(box,list){return !box.hidden&&list.some(other=>!other.hidden&&other.id!==box.id&&homeLayoutOverlaps(box,other));}
function findHomeWidgetSpace(box,list){
 if(homeLayoutBoxValid(box)&&!homeLayoutConflict(box,list))return box;
 const bottom=Math.max(0,...list.filter(other=>!other.hidden).map(other=>other.y+other.h));
 for(let i=0;i<=120-box.h;i++){
  const y=(bottom+i)%(121-box.h);
  for(let x=0;x<=12-box.w;x++){
   const candidate={...box,x,y};
   if(!homeLayoutConflict(candidate,list))return candidate;
  }
 }
 return null;
}
function normalizeHomeLayout(raw,definitions=homeWidgetDefinitions(),includeHidden=false){
 let saved=Array.isArray(raw)?raw:[];
 if(!saved.some(b=>b?.id==='kids-chores')){
  const old=saved.find(b=>b?.id==='kid-winslow');
  saved=saved.filter(b=>!['kid-winslow','kid-darby'].includes(b?.id)).map(b=>b?.id==='calendar'&&b.x===6&&b.y===9&&b.w===6&&b.h===6?{...b,y:0,h:9}:b);
  if(old)saved.push({...old,id:'kids-chores',w:Math.min(6,old.w),h:9});
 }
 const boxes=definitions.map(def=>{
  const previous=saved.find(b=>b?.id===def.id);
  const candidate={id:def.id,x:previous?.x,y:previous?.y,w:previous?.w,h:previous?.h};
  const box=homeLayoutBoxValid(candidate)?candidate:{id:def.id,x:def.x,y:def.y,w:def.w,h:def.h};
  return {box:{...box,textScale:homeWidgetTextSize(previous?.textScale),hidden:def.id==='trip'?false:(previous?.hidden??!!def.hidden)},saved:!!previous&&def.id!=='trip'};
 });
 const placed=[];
 for(const {box} of boxes.slice().sort((a,b)=>Number(b.saved)-Number(a.saved))){
  const next=findHomeWidgetSpace(box,placed);
  // A full grid keeps new widgets available in the editor.
  placed.push(next||{...box,hidden:true});
 }
 return boxes.map(({box})=>placed.find(b=>b.id===box.id)).filter(box=>includeHidden||!box.hidden);
}
function homeWidgetContents(def){
 if(def.id==='kids-chores')return compactChoresWidget();
 if(def.id==='school'){
  const lessons=lessonRows(new Date().getDay());
  return `<section class="card"><h2>Winslow’s school day</h2>${lessons.length?`<ul class="school-subjects today-subjects">${lessons.map(l=>`<li>${esc(l.subject)}${l.note?`<div class="muted">${esc(l.note)}</div>`:''}</li>`).join('')}</ul>`:'<div class="empty">No subjects scheduled today.</div>'}<button class="quiet small" onclick="go('school')">Open school week</button></section>`;
 }
 if(def.id==='calendar')return `<section class="card"><h2>Family calendar</h2>${calendarError?`<p class="muted" role="status">${esc(calendarError)}</p>`:''}${upcomingEvents().map(eventRow).join('')||(!calendarError?'<div class="empty">No events today.</div>':'')}<button class="quiet small" onclick="go('calendar')">Open calendar</button></section>`;
 if(def.id==='maintenance')return `<section class="card"><h2>Maintenance</h2>${maintenanceItems().slice(0,3).map(({item,due})=>`<div class="row"><div class="grow"><strong>${esc(item.title)}</strong><div class="muted">${maintenanceDueLabel(due)}</div></div></div>`).join('')||'<div class="empty">No recurring tasks yet.</div>'}<button class="quiet small" onclick="go('maintenance')">Open maintenance</button></section>`;
 const n=def.note,color=['cream','rose','mint','lavender'].includes(n.color)?n.color:'cream',size=['small','medium','large'].includes(n.size)?n.size:'medium';
 return `<section class="grid-note note-${color} note-${size}"><div>${esc(n.text)}</div></section>`;
}
function todayLayoutActions(){
 if(typeof cloudUser!=='undefined'&&cloudUser?.role==='agent')return '';
 return '<div class="today-layout-actions"><button class="quiet small" onclick="openLayoutEditor()">Edit home layout</button></div>';
}
function gridHomeView(){
 const defs=homeWidgetDefinitions(),layout=normalizeHomeLayout(state.homeLayout,defs).filter(box=>box.id!=='school'||schoolWidgetVisible());
 return todayLayoutActions()+`<div class="home-widget-grid">${layout.map(box=>{
  const def=defs.find(d=>d.id===box.id);
  const placement=`grid-column:${box.x+1}/span ${box.w};grid-row:${box.y+1}/span ${box.h};--widget-text-scale:${box.textScale/100}`;
  if(def.id==='trip')return `<div class="home-widget" data-home-widget="trip" style="${placement}">${homeWidgetContents(def)}</div>`;
  const action=def.note?`readHomeNote('${def.note.id}')`:`go('${def.page}')`;
  return `<div class="home-widget ${def.note?'home-widget-note':''}" data-home-widget="${esc(box.id)}" style="${placement}"><div class="home-widget-body"><div class="home-widget-content">${homeWidgetContents(def)}</div></div><button class="quiet small home-widget-open" onclick="${action}" hidden>${def.note?'Read note':'Open '+esc(def.label)}</button></div>`;
 }).join('')}</div>`;
}
function readHomeNote(id){
 const note=visibleNotes().find(row=>row.id===id);
 if(!note)return;
 openForm(`<h2>Home note</h2>${homeWidgetContents({id:'note-'+id,note})}`,()=>false);
 const save=document.querySelector('#form button[type=submit]');
 save.hidden=true;
 document.querySelector('#modal').addEventListener('close',()=>{save.hidden=false;},{once:true});
}
function fitHomeWidgets(){
 const wide=window.matchMedia('(min-width: 651px)').matches;
 for(const widget of document.querySelectorAll('.home-widget-grid > .home-widget')){
  const body=widget.querySelector('.home-widget-body');
  if(!body)continue;
  const content=body.firstElementChild,open=widget.querySelector('.home-widget-open');
  open.hidden=true;
  widget.classList.remove('home-widget-overflow');
  content.style.zoom=1;
  if(!wide||!body.clientHeight)continue;
  const fits=scale=>{
   content.style.zoom=scale;
   const rect=content.getBoundingClientRect();
   return rect.height<=body.clientHeight+1&&content.scrollHeight<=content.clientHeight+1&&content.scrollWidth<=content.clientWidth+1;
  };
  if(fits(1))continue;
  const minimum=.64;
  if(!fits(minimum)){
   widget.classList.add('home-widget-overflow');
   open.hidden=false;
   continue;
  }
  let low=minimum,high=1;
  for(let step=0;step<6;step++){
   const mid=(low+high)/2;
   if(fits(mid))low=mid;
   else high=mid;
  }
  fits(low);
 }
}
if(typeof window!=='undefined'){
 let fitRequest;
 window.addEventListener('resize',()=>{
  cancelAnimationFrame(fitRequest);
  fitRequest=requestAnimationFrame(fitHomeWidgets);
 });
}
function openLayoutEditor(returnTo='today'){
 homeLayoutDraft=normalizeHomeLayout(state.homeLayout,homeWidgetDefinitions(),true);
 homeLayoutSelected=homeLayoutDraft.find(b=>!b.hidden)?.id||'';
 homeLayoutMessage='';homeLayoutExtraRows=3;homeLayoutReturn=returnTo;tab='layout';render();
}
function layoutEditorView(){
 const defs=homeWidgetDefinitions();
 homeLayoutDraft=normalizeHomeLayout(homeLayoutDraft||state.homeLayout,defs,true);
 const visible=homeLayoutDraft.filter(b=>!b.hidden);
 const available=homeLayoutDraft.filter(b=>b.hidden);
 if(!visible.some(b=>b.id===homeLayoutSelected))homeLayoutSelected=visible[0]?.id||'';
 const label=id=>esc(defs.find(d=>d.id===id).label);
 const selected=visible.find(b=>b.id===homeLayoutSelected),rows=Math.min(120,Math.max(16,...visible.map(b=>b.y+b.h))+homeLayoutExtraRows);
 return `<div class="layout-editor">
  <div class="toolbar"><p class="muted grow">Drag to move a widget or use its corner handle to resize it.</p><button class="quiet" onclick="editHomeNote()">+ New note</button><button class="quiet" onclick="cancelHomeLayout()">Cancel</button><button onclick="saveHomeLayout()">Save layout</button></div>
  ${available.length?`<div class="toolbar layout-add"><label for="layout-add">Available widgets</label><select id="layout-add">${available.map(b=>`<option value="${esc(b.id)}">${label(b.id)}</option>`).join('')}</select><button class="quiet" onclick="addHomeLayoutWidget(document.getElementById('layout-add').value)">+ Add widget</button></div>`:''}
  <div id="layout-error" class="layout-error" role="status">${esc(homeLayoutMessage)}</div>
  <div class="layout-board" id="layout-board" data-rows="${rows}" style="aspect-ratio:28/${rows};--layout-rows:${rows}">${visible.map(box=>`<div class="layout-tile ${box.id===homeLayoutSelected?'selected':''} ${box.id.startsWith('note-')?'layout-tile-note':''}" data-layout-id="${esc(box.id)}" role="button" tabindex="0" aria-label="Select ${label(box.id)} widget" aria-pressed="${box.id===homeLayoutSelected}" style="left:${box.x/12*100}%;top:${box.y/rows*100}%;width:${box.w/12*100}%;height:${box.h/rows*100}%;--widget-text-scale:${box.textScale/100}"><div class="layout-tile-surface"><span class="layout-grip" aria-hidden="true">⠿</span><strong>${label(box.id)}</strong><small>${box.w} × ${box.h}</small><span class="layout-resize" data-resize="true" aria-hidden="true">↘</span></div></div>`).join('')}</div>
  <div class="layout-board-actions"><button class="quiet small" onclick="addHomeLayoutRows()">More space below</button><span class="muted">12 columns · positions start at 1</span></div>
  ${selected?`<form id="layout-dimensions" class="card layout-dimensions"><label for="layout-select">Widget</label><select id="layout-select" onchange="selectHomeLayoutWidget(this.value)">${visible.map(b=>`<option value="${esc(b.id)}" ${b.id===homeLayoutSelected?'selected':''}>${label(b.id)}</option>`).join('')}</select>
  <div class="layout-inputs"><label>Column<input name="x" type="number" min="1" max="12" value="${selected.x+1}" required></label><label>Row<input name="y" type="number" min="1" max="120" value="${selected.y+1}" required></label><label>Width<input name="w" type="number" min="${homeLayoutMinimum(selected.id).w}" max="12" value="${selected.w}" required></label><label>Height<input name="h" type="number" min="${homeLayoutMinimum(selected.id).h}" max="120" value="${selected.h}" required></label></div>
  <label for="layout-text-size">Text size</label><select id="layout-text-size" onchange="setHomeWidgetTextSize(this.value)">${homeWidgetTextSizes.map(size=>`<option value="${size}" ${size===selected.textScale?'selected':''}>${size}%${size===100?' (default)':''}</option>`).join('')}</select>
  <div class="actions">${selected.id==='trip'?'':'<button type="button" class="quiet" onclick="hideHomeLayoutWidget()">Remove from Today</button>'}<button class="quiet" type="submit">Apply position</button></div></form>`:''}
  ${homeLayoutSelected.startsWith('note-')?`<div class="toolbar"><button class="quiet small" onclick="editSelectedHomeLayoutNote()">Edit note text</button><button class="danger small" onclick="removeSelectedHomeLayoutNote()">Delete note</button></div>`:''}
  <p class="muted">Select Save layout to apply widget changes. Notes save when you finish editing them.</p>
 </div>`;
}
function setHomeWidgetTextSize(value){
 const box=homeLayoutDraft?.find(b=>b.id===homeLayoutSelected&&!b.hidden);
 if(!box)return;
 box.textScale=homeWidgetTextSize(Number(value));
 document.querySelector('[data-layout-id][aria-pressed="true"]')?.style.setProperty('--widget-text-scale',box.textScale/100);
}
function addHomeLayoutWidget(id){
 const box=homeLayoutDraft.find(b=>b.id===id&&b.hidden);
 if(!box)return;
 const next=findHomeWidgetSpace({...box,hidden:false},homeLayoutDraft);
 if(!next)homeLayoutMessage='The layout is full. Resize or remove a widget first.';
 else{
  homeLayoutDraft=homeLayoutDraft.map(b=>b.id===id?next:b);
  homeLayoutSelected=id;homeLayoutMessage='';
 }
 render();
}
function hideHomeLayoutWidget(){
 const box=homeLayoutDraft.find(b=>b.id===homeLayoutSelected);
 if(box&&box.id!=='trip'){box.hidden=true;homeLayoutSelected='';homeLayoutMessage='';render();}
}
function selectHomeLayoutWidget(id){if(homeLayoutDraft?.some(b=>b.id===id&&!b.hidden)){homeLayoutSelected=id;homeLayoutMessage='';render();}}
function addHomeLayoutRows(){homeLayoutExtraRows=Math.min(105,homeLayoutExtraRows+3);render();}
function homeLayoutCheckCandidate(box){if(!homeLayoutBoxValid(box))return 'Keep the widget inside 12 columns and 120 rows, with at least '+homeLayoutMinimum(box.id).w+' columns and '+homeLayoutMinimum(box.id).h+' rows.';if(homeLayoutConflict(box,homeLayoutDraft||[]))return 'That space overlaps another widget. Move it to an open space or reduce its size.';return '';}
function applyHomeLayoutBox(box){const error=homeLayoutCheckCandidate(box);if(error){homeLayoutMessage=error;return false;}homeLayoutDraft=homeLayoutDraft.map(old=>old.id===box.id?{...old,...box}:old);homeLayoutMessage='';return true;}
function bindLayoutEditor(){
 const board=document.getElementById('layout-board'),form=document.getElementById('layout-dimensions');if(!board||!form)return;
 form.onsubmit=e=>{e.preventDefault();const data=new FormData(form);applyHomeLayoutBox({id:homeLayoutSelected,x:Number(data.get('x'))-1,y:Number(data.get('y'))-1,w:Number(data.get('w')),h:Number(data.get('h'))});render();};
 board.querySelectorAll('[data-layout-id]').forEach(tile=>{
  tile.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectHomeLayoutWidget(tile.dataset.layoutId);}};
  tile.onpointerdown=e=>{if(e.button!==0||homeLayoutDragging||busy)return;e.preventDefault();const original=homeLayoutDraft.find(b=>b.id===tile.dataset.layoutId);if(!original)return;homeLayoutSelected=original.id;homeLayoutMessage='';homeLayoutDragging=true;
   const rect=board.getBoundingClientRect(),rows=Number(board.dataset.rows),sx=e.clientX,sy=e.clientY,resizing=!!e.target.closest('[data-resize]');let candidate={...original};
   board.querySelectorAll('[data-layout-id]').forEach(t=>{t.classList.toggle('selected',t===tile);t.setAttribute('aria-pressed',t===tile?'true':'false');});document.getElementById('layout-select').value=original.id;tile.setPointerCapture(e.pointerId);
   const update=()=>{tile.style.left=candidate.x/12*100+'%';tile.style.top=candidate.y/rows*100+'%';tile.style.width=candidate.w/12*100+'%';tile.style.height=candidate.h/rows*100+'%';tile.classList.toggle('invalid',!!homeLayoutCheckCandidate(candidate));for(const key of ['x','y','w','h'])form.elements.namedItem(key).value=candidate[key]+(key==='x'||key==='y'?1:0);};update();
   const move=ev=>{const dx=Math.round((ev.clientX-sx)/rect.width*12),dy=Math.round((ev.clientY-sy)/rect.height*rows),min=homeLayoutMinimum(original.id);candidate=resizing?{...original,w:Math.max(min.w,Math.min(12-original.x,original.w+dx)),h:Math.max(min.h,Math.min(rows-original.y,original.h+dy))}:{...original,x:Math.max(0,Math.min(12-original.w,original.x+dx)),y:Math.max(0,Math.min(rows-original.h,original.y+dy))};update();};
   const cleanup=()=>{homeLayoutDragging=false;tile.removeEventListener('pointermove',move);tile.removeEventListener('pointerup',up);tile.removeEventListener('pointercancel',cancel);tile.removeEventListener('lostpointercapture',cancel);};
   const up=()=>{cleanup();applyHomeLayoutBox(candidate);render();};const cancel=()=>{cleanup();render();};tile.addEventListener('pointermove',move);tile.addEventListener('pointerup',up);tile.addEventListener('pointercancel',cancel);tile.addEventListener('lostpointercapture',cancel);
  };
 });
}
async function saveHomeLayout(){
 if(!homeLayoutDraft||homeLayoutDragging)return;const draft=homeLayoutDraft.map(b=>({...b}));for(const box of draft){if(!homeLayoutBoxValid(box)||homeLayoutConflict(box,draft)){homeLayoutMessage='Resolve overlapping or out-of-bounds widgets before saving.';render();return;}}
 const savedIds=new Set(draft.map(b=>b.id));const ok=await mutate(s=>{const previous=Array.isArray(s.homeLayout)?s.homeLayout:[],retained=previous.filter(b=>b&&typeof b.id==='string'&&!savedIds.has(b.id));s.homeLayout=[...retained,...draft.map(box=>({...previous.find(old=>old&&old.id===box.id),...box}))];});
 if(ok){homeLayoutDraft=null;homeLayoutSelected='';homeLayoutMessage='';go(homeLayoutReturn);toast('Home layout saved.');}
}
function cancelHomeLayout(){homeLayoutDraft=null;homeLayoutSelected='';homeLayoutMessage='';homeLayoutDragging=false;go(homeLayoutReturn);}
function editSelectedHomeLayoutNote(){if(homeLayoutSelected.startsWith('note-'))editHomeNote(homeLayoutSelected.slice(5));}
function removeSelectedHomeLayoutNote(){if(homeLayoutSelected.startsWith('note-'))removeHomeNote(homeLayoutSelected.slice(5));}
