const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const stamp=1793330000000;let form;
const ctx={Date:class extends Date{static now(){return stamp;}},state:{parentTodos:[{id:'one',title:'Call school',done:false},{id:'legacy',title:'Old finished task',done:true}]},setInterval(){},render(){},toast(){},esc:v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),mutate:async fn=>{fn(ctx.state);return true;},openForm:(html,submit)=>{form=submit;},uid:()=> 'new'};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('work/app/assets/family.js','utf8'),ctx);const run=s=>vm.runInContext(s,ctx);
(async()=>{
 assert(run('parentTodoView()').includes('Call school'));assert(!run('parentTodoView()').includes('Old finished task'));
 await run("toggleParentTodo('one')");assert.equal(ctx.state.parentTodos[0].completedAt,stamp);assert(!run('parentTodoView()').includes('Call school'));
 run("showParentTodoTab('completed')");let html=run('parentTodoView()');assert(html.indexOf('Call school')<html.indexOf('Old finished task'));assert(html.includes('Completion time not recorded'));assert(html.includes('Completed '+run('parentTodoCompletionTime(state.parentTodos[0])')));
 await run("toggleParentTodo('one')");assert.equal(ctx.state.parentTodos[0].done,false);assert(!('completedAt' in ctx.state.parentTodos[0]));assert(!run('parentTodoView()').includes('Call school'));
 run("editParentTodo('one')");ctx.state.parentTodos[0]={...ctx.state.parentTodos[0],done:true,completedAt:stamp};await form(new Map([['title','Call school office'],['assignee','Dad'],['due','']]));assert.equal(ctx.state.parentTodos[0].done,true);assert.equal(ctx.state.parentTodos[0].completedAt,stamp);
 console.log('PASS: Active/Completed separation, completion time, newest-first order, legacy dates, reopening and concurrent edit preservation.');
})().catch(e=>{console.error(e);process.exitCode=1;});
