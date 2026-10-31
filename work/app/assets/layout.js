let homeLayoutDraft=null,homeLayoutSelected='',homeLayoutMessage='',homeLayoutDragging=false,homeLayoutExtraRows=3;

function homeWidgetDefinitions(){return [
 {id:'kids-chores',label:'Kids’ chores',x:0,y:0,w:6,h:9},
 {id:'school',label:'School',x:0,y:9,w:6,h:6},
 {id:'calendar',label:'Calendar',x:6,y:0,w:6,h:9},
 ...visibleNotes().map((n,i)=>({id:'note-'+n.id,label:n.text.length>38?n.text.slice(0,38)+'…':n.text,note:n,x:(i%3)*4,y:15+Math.floor(i/3)*4,w:4,h:4}))
];}
function homeLayoutMinimum(id){return id.startsWith('note-')?{w:2,h:2}:{w:3,h:3};}
function homeLayoutOverlaps(a,b){return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;}
function homeLayoutBoxValid(box){const min=homeLayoutMinimum(box.id);return ['x','y','w','h'].every(k=>Number.isInteger(box[k]))&&box.x>=0&&box.y>=0&&box.w>=min.w&&box.h>=min.h&&box.x+box.w<=12&&box.y+box.h<=120;}
function homeLayoutConflict(box,list){return list.some(other=>other.id!==box.id&&homeLayoutOverlaps(box,other));}
function normalizeHomeLayout(raw,definitions=homeWidgetDefinitions()){
 let saved=Array.isArray(raw)?raw:[];const result=[];
 if(!saved.some(b=>b?.id==='kids-chores')){const old=saved.find(b=>b?.id==='kid-winslow');saved=saved.filter(b=>!['kid-winslow','kid-darby'].includes(b?.id)).map(b=>b?.id==='calendar'&&b.x===6&&b.y===9&&b.w===6&&b.h===6?{...b,y:0,h:9}:b);if(old)saved.push({...old,id:'kids-chores',w:Math.min(6,old.w),h:9});}
 for(const def of definitions){const existing=saved.find(v=>v&&v.id===def.id);let box={id:def.id,x:def.x,y:def.y,w:def.w,h:def.h};
  if(existing){const candidate={id:def.id,x:existing.x,y:existing.y,w:existing.w,h:existing.h};if(homeLayoutBoxValid(candidate))box=candidate;}
  if(homeLayoutConflict(box,result)){let found=false;const start=Math.max(0,...result.map(r=>r.y+r.h));for(let y=start;y<=120-box.h&&!found;y++){for(let x=0;x<=12-box.w;x++){const candidate={...box,x,y};if(!homeLayoutConflict(candidate,result)){box=candidate;found=true;break;}}}if(!found)throw Error('The home layout is full. Remove a note or reduce widget sizes.');}
  result.push(box);
 }
 return result;
}
function homeWidgetContents(def){
 if(def.id==='kids-chores')return compactChoresWidget();
 if(def.id==='kid-winslow')return kidCard('Winslow');
 if(def.id==='kid-darby')return kidCard('Darby');
 if(def.id==='school')return `<section class="card"><h2>Winslow’s school day</h2>${lessonRows(new Date().getDay()).map(l=>`<div class="row"><span class="pill">${timeFmt(l.time)}</span><div class="grow">${esc(l.subject)}<div class="muted">${l.minutes} minutes</div></div></div>`).join('')||'<div class="empty">No subjects scheduled today.</div>'}<button class="quiet small" onclick="go('school')">Open school week</button></section>`;
 if(def.id==='calendar')return `<section class="card"><h2>Family calendar</h2>${calendarError?`<p class="muted" role="status">${esc(calendarError)}</p>`:''}${upcomingEvents().map(eventRow).join('')||(!calendarError?'<div class="empty">No events today.</div>':'')}<button class="quiet small" onclick="go('calendar')">Open calendar</button></section>`;
 const n=def.note,color=['cream','rose','mint','lavender'].includes(n.color)?n.color:'cream',size=['small','medium','large'].includes(n.size)?n.size:'medium';
 return `<section class="grid-note note-${color} note-${size}"><div>${esc(n.text)}</div></section>`;
}
function gridHomeView(){const defs=homeWidgetDefinitions(),layout=normalizeHomeLayout(state.homeLayout,defs);return `<div class="home-widget-grid">${layout.filter(box=>box.id!=='school'||schoolWidgetVisible()).map(box=>{const def=defs.find(d=>d.id===box.id);return `<div class="home-widget ${def.note?'home-widget-note':''}" data-home-widget="${esc(box.id)}" style="grid-column:${box.x+1}/span ${box.w};grid-row:${box.y+1}/span ${box.h}">${homeWidgetContents(def)}</div>`;}).join('')}</div>`;}
function openLayoutEditor(){try{homeLayoutDraft=normalizeHomeLayout(state.homeLayout);homeLayoutSelected=homeLayoutDraft[0]?.id||'';homeLayoutMessage='';homeLayoutExtraRows=3;tab='layout';render();}catch(e){toast(e.message);}}
function layoutEditorView(){
 const defs=homeWidgetDefinitions();if(!homeLayoutDraft)homeLayoutDraft=normalizeHomeLayout(state.homeLayout,defs);else homeLayoutDraft=normalizeHomeLayout(homeLayoutDraft,defs);
 if(!homeLayoutDraft.some(b=>b.id===homeLayoutSelected))homeLayoutSelected=homeLayoutDraft[0]?.id||'';
 const selected=homeLayoutDraft.find(b=>b.id===homeLayoutSelected),rows=Math.min(120,Math.max(16,...homeLayoutDraft.map(b=>b.y+b.h))+homeLayoutExtraRows);
 return `<div class="layout-editor"><div class="toolbar"><p class="muted grow">Drag widgets to move them. Use a corner handle to resize, or enter a position below.</p><button class="quiet" onclick="editHomeNote()">+ Note</button><button class="quiet" onclick="cancelHomeLayout()">Cancel</button><button onclick="saveHomeLayout()">Save layout</button></div><div id="layout-error" class="layout-error" role="status">${esc(homeLayoutMessage)}</div><div class="layout-board" id="layout-board" data-rows="${rows}" style="aspect-ratio:28/${rows};--layout-rows:${rows}">${homeLayoutDraft.map(box=>{const def=defs.find(d=>d.id===box.id);return `<div class="layout-tile ${box.id===homeLayoutSelected?'selected':''} ${def.note?'layout-tile-note':''}" data-layout-id="${esc(box.id)}" role="button" tabindex="0" aria-label="Select ${esc(def.label)} widget" aria-pressed="${box.id===homeLayoutSelected}" style="left:${box.x/12*100}%;top:${box.y/rows*100}%;width:${box.w/12*100}%;height:${box.h/rows*100}%"><div class="layout-tile-surface"><span class="layout-grip" aria-hidden="true">⠿</span><strong>${esc(def.label)}</strong><small>${box.w} × ${box.h}</small><span class="layout-resize" data-resize="true" aria-hidden="true">↘</span></div></div>`;}).join('')}</div><div class="layout-board-actions"><button class="quiet small" onclick="addHomeLayoutRows()">More space below</button><span class="muted">12 columns · positions start at 1</span></div><form id="layout-dimensions" class="card layout-dimensions"><label for="layout-select">Widget</label><select id="layout-select" onchange="selectHomeLayoutWidget(this.value)">${defs.map(d=>`<option value="${esc(d.id)}" ${d.id===homeLayoutSelected?'selected':''}>${esc(d.label)}</option>`).join('')}</select>${selected?`<div class="layout-inputs"><label>Column<input name="x" type="number" min="1" max="12" value="${selected.x+1}" required></label><label>Row<input name="y" type="number" min="1" max="120" value="${selected.y+1}" required></label><label>Width<input name="w" type="number" min="${homeLayoutMinimum(selected.id).w}" max="12" value="${selected.w}" required></label><label>Height<input name="h" type="number" min="${homeLayoutMinimum(selected.id).h}" max="120" value="${selected.h}" required></label></div><div class="actions"><button class="quiet" type="submit">Apply position</button></div>`:''}</form>${homeLayoutSelected.startsWith('note-')?`<div class="toolbar"><button class="quiet small" onclick="editSelectedHomeLayoutNote()">Edit note text</button><button class="danger small" onclick="removeSelectedHomeLayoutNote()">Delete note</button></div>`:''}<div class="muted">Position changes stay in this preview until you save. Note text changes save immediately.</div></div>`;
}
function selectHomeLayoutWidget(id){if(homeLayoutDraft?.some(b=>b.id===id)){homeLayoutSelected=id;homeLayoutMessage='';render();}}
function addHomeLayoutRows(){homeLayoutExtraRows=Math.min(105,homeLayoutExtraRows+3);render();}
function homeLayoutCheckCandidate(box){if(!homeLayoutBoxValid(box))return 'Keep the widget inside 12 columns and 120 rows, with at least '+homeLayoutMinimum(box.id).w+' columns and '+homeLayoutMinimum(box.id).h+' rows.';if(homeLayoutConflict(box,homeLayoutDraft||[]))return 'That space overlaps another widget. Move it to an open space or reduce its size.';return '';}
function applyHomeLayoutBox(box){const error=homeLayoutCheckCandidate(box);if(error){homeLayoutMessage=error;return false;}homeLayoutDraft=homeLayoutDraft.map(old=>old.id===box.id?box:old);homeLayoutMessage='';return true;}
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
 if(ok){homeLayoutDraft=null;homeLayoutSelected='';homeLayoutMessage='';go('parents');toast('Home layout saved.');}
}
function cancelHomeLayout(){homeLayoutDraft=null;homeLayoutSelected='';homeLayoutMessage='';homeLayoutDragging=false;go('parents');}
function editSelectedHomeLayoutNote(){if(homeLayoutSelected.startsWith('note-'))editHomeNote(homeLayoutSelected.slice(5));}
function removeSelectedHomeLayoutNote(){if(homeLayoutSelected.startsWith('note-'))removeHomeNote(homeLayoutSelected.slice(5));}
