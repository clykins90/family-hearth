import assert from 'node:assert/strict';
const base='https://family-hearth.court-lykins.workers.dev';
for(let attempt=0;attempt<5;attempt++){
  try{
    const login=await fetch(base+'/login.html',{signal:AbortSignal.timeout(15000)});
    assert.equal(login.status,200);
    assert((await login.text()).includes('Hearth'));
    const state=await fetch(base+'/api/state',{signal:AbortSignal.timeout(15000)});
    assert.equal(state.status,401,'Family state must require authentication');
    console.log('Production login works and family data remains private.');
    break;
  }catch(error){if(attempt===4)throw error;await new Promise(r=>setTimeout(r,5000));}
}
