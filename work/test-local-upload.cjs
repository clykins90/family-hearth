const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('work/app/assets/upload.js','utf8');
const calls=[],storage=new Map([['hearth-key','retired-admin-key']]),elements={};
for(const id of ['photos','photos-many','connection','progress','preview'])elements[id]={addEventListener(){},disabled:true};
const context=vm.createContext({location:{hash:'#new-photo-key',pathname:'/upload'},history:{replaceState(...args){calls.push(args);}},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},document:{querySelector:s=>elements[s.slice(1)]},fetch:async(path,options)=>{calls.push({path,options});return {ok:true,json:async()=>({uploadOnly:true})};}});
vm.runInContext(source,context);
setImmediate(()=>{assert(!storage.has('hearth-key'));assert.equal(storage.get('hearth-photo-upload-key'),'new-photo-key');assert.deepEqual(calls[0],[null,'','/upload']);assert.equal(calls[1].path,'/api/photo-info');assert.equal(calls[1].options.headers.Authorization,'Bearer new-photo-key');assert.equal(elements.photos.disabled,false);assert(!source.includes('/api/state'));console.log('PASS: uploader retires old browser key, strips fragment, uses separate upload identity, and does not fetch dashboard data');});
(async()=>{const events={},nodes={},requests=[];for(const id of ['photos','photos-many','connection','progress','preview'])nodes[id]={files:[],disabled:true,addEventListener(name,fn){events[id+':'+name]=fn;},children:[],append(item){this.children.push(item);}};const c=vm.createContext({location:{hash:'#photo-key',pathname:'/upload'},history:{replaceState(){}},localStorage:{getItem(){},setItem(){},removeItem(){}},setTimeout,URL:{createObjectURL:()=> 'blob:photo',revokeObjectURL(){}},Image:class{width=400;height=300;set src(value){queueMicrotask(()=>this.onload());}},document:{querySelector:s=>nodes[s.slice(1)],createElement:tag=>tag==='canvas'?{getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/jpeg;base64,AA=='}:{}},fetch:async(path)=>{requests.push(path);return {ok:true,json:async()=>({})};}});vm.runInContext(source,c);await new Promise(setImmediate);nodes.photos.files=[{size:100}];const first=events['photos:input']();const duplicate=events['photos:change']();assert.equal(nodes.photos.disabled,false,'Allow native picker dismissal before disabling inputs');await Promise.all([first,duplicate]);assert.equal(requests.filter(p=>p==='/api/photo').length,1);assert.match(nodes.progress.textContent,/1 photo added/);nodes['photos-many'].files=[{size:100},{size:100}];await events['photos-many:change']();assert.equal(requests.filter(p=>p==='/api/photo').length,3);assert.equal(nodes['photos-many'].disabled,false);assert.equal(nodes['photos-many'].value,'');console.log('PASS: single and batch picker upload automatically without duplicate input/change uploads.');})().catch(e=>{console.error(e);process.exitCode=1;});

(async()=>{
 const app=fs.readFileSync('work/app/assets/app.js','utf8').replace(/;init\(\);\s*$/,';');
 const qrSource=fs.readFileSync('work/app/assets/qr.js','utf8');
 const submit={},close={},fields={},panel={innerHTML:'',isConnected:true};
 let opened=false,closeHandler,refreshed=0;
 const form={querySelector:selector=>selector==='[type="submit"]'?submit:close};
 const modal={showModal(){opened=true;},addEventListener(name,handler){assert.equal(name,'close');closeHandler=handler;}};
 const nodes={'#form':form,'#fields':fields,'#modal':modal,'#photo-upload-link':panel};
 const c=vm.createContext({
  location:{hash:'',hostname:'127.0.0.1'},
  localStorage:{getItem:()=>null},
  document:{querySelector:selector=>nodes[selector]},
  setInterval(){}
 });
 vm.runInContext(qrSource,c);
 vm.runInContext(app,c);
 const run=code=>vm.runInContext(code,c);
 const paths=[];
 const uploadUrl='http://192.0.2.20:8765/upload#photo-only-key';
 c.api=async path=>{paths.push(path);return {urls:[uploadUrl]};};
 c.loadPhotos=async()=>{refreshed++;};
 run("tab='photos'");
 assert.match(run('photosView()'),/onclick="openPhotoUpload\(\)"/);
 assert.doesNotMatch(run('photosView()'),/type="file"/);
 const opening=run('openPhotoUpload()');
 assert.equal(opened,true);
 assert.equal(submit.hidden,true);
 assert.equal(close.textContent,'Close');
 assert.match(fields.innerHTML,/same Wi-Fi/);
 assert.match(fields.innerHTML,/Finding the upload link/);
 assert.match(fields.innerHTML,/Choose files on this frame/);
 await opening;
 assert.deepEqual(paths,['/api/device']);
 assert.match(panel.innerHTML,/<svg/);
 assert(panel.innerHTML.includes(uploadUrl));
 assert.doesNotMatch(panel.innerHTML,/retired-admin-key/);
 await closeHandler();
 assert.equal(refreshed,1);

 c.api=async()=>({urls:[]});
 await run('openPhotoUpload()');
 assert.match(panel.innerHTML,/Connect the frame to Wi-Fi/);
 assert.doesNotMatch(panel.innerHTML,/<svg/);
 c.api=async()=>{throw Error('unavailable');};
 await run('openPhotoUpload()');
 assert.match(panel.innerHTML,/upload link couldn’t load/);

 run("openForm('<h2>Rotate photo</h2>',()=>true)");
 assert.equal(submit.hidden,false);
 assert.equal(close.textContent,'Cancel');
 console.log('PASS: Add photos opens the local upload QR and address, refreshes the library after closing, and preserves device file selection.');
})().catch(e=>{console.error(e);process.exitCode=1;});
