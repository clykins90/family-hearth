import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const family=await readFile(new URL('../../app/assets/family.js',import.meta.url),'utf8');
const layout=await readFile(new URL('../../app/assets/layout.js',import.meta.url),'utf8');
function fixture(){const ctx=vm.createContext({Date,state:{children:['Winslow','Darby'],schoolBreaks:[],notes:[]},esc:s=>String(s).replaceAll('<','&lt;'),render(){},progressFor:()=>({done:1,total:3,percent:33,bonus:0}),robotArt:()=>'<svg></svg>',unicornArt:()=>'<svg></svg>',taskRows:list=>list.map(t=>'<div>'+t.title+'</div>').join(''),kudosToday:()=>[],visibleNotes:()=>[],lessonRows:()=>[],upcomingEvents:()=>[],calendarError:'',eventRow:()=>'',timeFmt:v=>v});vm.runInContext(family,ctx);ctx.progressFor=child=>({done:1,total:3,percent:33,bonus:0,chores:[{title:child+' first chore'},{title:child+' second chore'},{title:child+' third chore'}]});ctx.kudosToday=()=>[];ctx.visibleNotes=()=>[];vm.runInContext(layout,ctx);return ctx;}
test('home previews two chores per child and expands the rest without hiding either preview',()=>{
 const c=fixture();assert.equal(vm.runInContext('homeWidgetDefinitions().filter(d=>d.id.startsWith("kid")).length',c),1);
 let html=vm.runInContext('compactChoresWidget()',c);
 for(const child of c.state.children){assert.match(html,new RegExp(child+' first chore'));assert.match(html,new RegExp(child+' second chore'));assert.doesNotMatch(html,new RegExp(child+' third chore'));}
 assert.equal((html.match(/aria-expanded="false"/g)||[]).length,2);
 vm.runInContext('toggleCompactKid(0)',c);html=vm.runInContext('compactChoresWidget()',c);
 assert.match(html,/Winslow third chore/);assert.doesNotMatch(html,/Darby third chore/);assert.match(html,/Show less/);
 vm.runInContext('toggleCompactKid(1)',c);html=vm.runInContext('compactChoresWidget()',c);
 assert.doesNotMatch(html,/Winslow third chore/);assert.match(html,/Winslow first chore/);assert.match(html,/Darby third chore/);
 vm.runInContext('toggleCompactKid(1)',c);assert.equal(vm.runInContext('expandedHomeChild',c),'');assert.doesNotMatch(vm.runInContext('compactChoresWidget()',c),/third chore/);
});
test('short chore lists need no expansion; the separate full chore cards still show every task',()=>{
 const c=fixture();let html=vm.runInContext("themedKidCard('Winslow')",c);assert.match(html,/Winslow third chore/);
 c.progressFor=()=>({done:0,total:1,percent:0,bonus:0,chores:[{title:'One chore'}]});html=vm.runInContext('compactChoresWidget()',c);
 assert.match(html,/One chore/);assert.doesNotMatch(html,/Show more|aria-expanded/);
});
test('weekends and inclusive school breaks hide school without changing its saved layout',()=>{const c=fixture();for(const date of ['2026-10-31','2026-11-01'])assert.equal(vm.runInContext(`schoolWidgetVisible(new Date('${date}T12:00:00'))`,c),false);assert.equal(vm.runInContext("schoolWidgetVisible(new Date('2026-11-02T12:00:00'))",c),true);c.state.schoolBreaks=[{id:'break',start:'2026-11-02',end:'2026-11-06'}];for(const day of ['02','04','06'])assert.equal(vm.runInContext(`schoolWidgetVisible(new Date('2026-11-${day}T12:00:00'))`,c),false);assert.equal(vm.runInContext("schoolWidgetVisible(new Date('2026-11-09T12:00:00'))",c),true);vm.runInContext('schoolWidgetVisible=()=>false',c);assert.doesNotMatch(vm.runInContext('gridHomeView()',c),/data-home-widget="school"/);assert(vm.runInContext('homeWidgetDefinitions().some(d=>d.id==="school")',c));});
test('invalid dates are rejected and legacy two-child layouts become one card',()=>{const c=fixture();assert.equal(vm.runInContext("validSchoolDate('2026-02-30')",c),false);assert.equal(vm.runInContext("validSchoolDate('2028-02-29')",c),true);c.state.homeLayout=[{id:'kid-winslow',x:0,y:0,w:6,h:9},{id:'kid-darby',x:6,y:0,w:6,h:9},{id:'calendar',x:6,y:9,w:6,h:6}];const boxes=vm.runInContext('normalizeHomeLayout(state.homeLayout)',c);assert.equal(boxes.filter(b=>b.id.startsWith('kid')).length,1);assert.equal(boxes.find(b=>b.id==='kids-chores').w,6);assert.equal(boxes.find(b=>b.id==='calendar').y,0);});
test('Alpine defaults include staff days and breaks but not early-release school days',()=>{const c=fixture();delete c.state.schoolBreaks;for(const date of ['2026-11-02','2026-11-25','2027-01-04','2027-03-15','2027-04-05'])assert.equal(vm.runInContext(`schoolWidgetVisible(new Date('${date}T12:00:00'))`,c),false,date);assert.equal(vm.runInContext("schoolWidgetVisible(new Date('2026-12-18T12:00:00'))",c),true);assert.equal(vm.runInContext("schoolWidgetVisible(new Date('2027-05-28T12:00:00'))",c),true);});
