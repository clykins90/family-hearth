import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../../app/assets/app.js',import.meta.url),'utf8');
const loader=source.slice(source.indexOf('let calendarPending='),source.indexOf('function parseCalendar('));
function fixture(){
 let time=1000,calls=0,parses=0,feed='feed-a',failure=null,blocked=null;
 const context=vm.createContext({Date:{now:()=>time},today:'2026-10-31',events:[],calendarError:'',tab:'today',render(){},toast(){},
  api:async()=>{calls++;if(blocked)await blocked;if(failure)throw failure;return feed;},parseCalendar:text=>{parses++;return [{title:text}];}});
 vm.runInContext(loader,context);
 return {context,load:force=>vm.runInContext(`loadCalendar(${!!force})`,context),invalidate:()=>vm.runInContext('invalidateCalendar()',context),get calls(){return calls;},get parses(){return parses;},advance(ms){time+=ms;},setFeed(value){feed=value;},fail(value){failure=value;},block(p){blocked=p;}};
}
test('calendar requests coalesce, fresh navigation is instant and unchanged refresh does not reparse',async()=>{
 const f=fixture();let release;f.block(new Promise(resolve=>release=resolve));const a=f.load(),b=f.load();assert.equal(f.calls,1);release();await Promise.all([a,b]);assert.equal(f.parses,1);
 await f.load();assert.equal(f.calls,1);
 await f.load(true);assert.equal(f.calls,2);assert.equal(f.parses,1);
 f.advance(300001);await f.load();assert.equal(f.calls,3);assert.equal(f.parses,1);
 f.setFeed('feed-b');await f.load(true);assert.equal(f.parses,2);assert.equal(f.context.events[0].title,'feed-b');
 f.context.today='2026-11-01';await f.load();assert.equal(f.parses,3);
});
test('transient refresh failure preserves events and surfaces saved-data notice; access loss clears them',async()=>{
 const f=fixture();await f.load();f.fail(new Error('offline'));await f.load(true);assert.equal(f.context.events[0].title,'feed-a');assert.match(f.context.calendarError,/Showing saved calendar/);
 f.fail(Object.assign(new Error('Disconnected'),{status:404}));await f.load(true);assert.equal(f.context.events.length,0);assert.equal(f.context.calendarError,'Disconnected');
});
test('calendar changes invalidate cached data and an earlier request cannot restore it',async()=>{
 const f=fixture();await f.load();let release;f.block(new Promise(resolve=>release=resolve));const pending=f.load(true);f.invalidate();assert.equal(f.context.events.length,0);release();await pending;assert.equal(f.context.events.length,0);
 f.setFeed('replacement');await f.load();assert.equal(f.context.events[0].title,'replacement');
});
