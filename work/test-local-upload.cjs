const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('work/app/assets/upload.js','utf8');
const calls=[],storage=new Map([['hearth-key','retired-admin-key']]),elements={};
for(const id of ['photos','connection','progress','preview'])elements[id]={addEventListener(){},disabled:true};
const context=vm.createContext({location:{hash:'#new-photo-key',pathname:'/upload'},history:{replaceState(...args){calls.push(args);}},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},document:{querySelector:s=>elements[s.slice(1)]},fetch:async(path,options)=>{calls.push({path,options});return {ok:true,json:async()=>({uploadOnly:true})};}});
vm.runInContext(source,context);
setImmediate(()=>{assert(!storage.has('hearth-key'));assert.equal(storage.get('hearth-photo-upload-key'),'new-photo-key');assert.deepEqual(calls[0],[null,'','/upload']);assert.equal(calls[1].path,'/api/photo-info');assert.equal(calls[1].options.headers.Authorization,'Bearer new-photo-key');assert.equal(elements.photos.disabled,false);assert(!source.includes('/api/state'));console.log('PASS: uploader retires old browser key, strips fragment, uses separate upload identity, and does not fetch dashboard data');});
