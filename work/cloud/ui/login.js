'use strict';
let setupToken=location.hash.slice(1),bootstrap=false;
if(setupToken.startsWith('setup='))setupToken=setupToken.slice(6);
history.replaceState(null,'',location.pathname);
const form=document.querySelector('#login'),button=document.querySelector('#submit'),status=document.querySelector('#status');
button.disabled=true;
async function start(){try{const r=await fetch('/api/auth/status',{credentials:'same-origin'});if(!r.ok)throw Error('Hearth is unavailable. Please try again shortly.');const s=await r.json();bootstrap=!s.initialized;if(bootstrap){document.querySelector('#heading').textContent='Make Hearth yours';document.querySelector('#intro').textContent='Create your family owner account. You can add family and Instinct accounts afterward.';document.querySelector('#password').minLength=14;document.querySelector('#password').autocomplete='new-password';document.querySelector('#password-help').hidden=false;button.textContent='Create owner account';if(!setupToken)throw Error('Open your private setup link to create the owner account.');}button.disabled=false;}catch(e){status.textContent=e.message;}}
form.addEventListener('submit',async e=>{e.preventDefault();button.disabled=true;status.textContent='';try{const r=await fetch('/api/auth/'+(bootstrap?'bootstrap':'login'),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:form.username.value.trim(),password:form.password.value,...(bootstrap?{token:setupToken}:{})})});const result=await r.json();if(!r.ok)throw Error(result.error||'Unable to sign in.');form.password.value='';setupToken='';location.replace('/');}catch(e){status.textContent=e.message;button.disabled=false;}});
start();
