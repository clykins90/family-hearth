import {readFile, readdir, mkdir} from 'node:fs/promises';
import {createHash, X509Certificate, verify} from 'node:crypto';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const inventory=JSON.parse((await readFile('work/ci/frame-assets.json','utf8')).replace(/^\uFEFF/,''));
assert(/^frame-assets-\d+$/.test(inventory.tag));
await mkdir('work/cloud/public/releases',{recursive:true});
execFileSync('gh',['release','download',inventory.tag,'--repo','clykins90/family-hearth','--dir','work/cloud/public/releases','--clobber'],{stdio:'inherit'});
assert.deepEqual((await readdir('work/cloud/public/releases')).sort(),inventory.files.map(f=>f.name).sort(),'Unexpected release files');
for(const file of inventory.files){
  assert(/^(latest\.json|hearth-\d+\.apk)$/.test(file.name));
  const bytes=await readFile('work/cloud/public/releases/'+file.name);
  assert.equal(bytes.length,file.size,file.name+' size mismatch');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256,file.name+' hash mismatch');
}
const envelope=JSON.parse(await readFile('work/cloud/public/releases/latest.json','utf8'));
const payload=Buffer.from(envelope.payload,'base64');
const cert=new X509Certificate(await readFile('work/ci/release-certificate.der'));
assert(verify('RSA-SHA256',payload,cert.publicKey,Buffer.from(envelope.signature,'base64')),'Invalid update signature');
const release=JSON.parse(payload);
for(const item of [release,release.recovery]){
  assert(item && item.packageName==='family.hearth');
  const name=`hearth-${item.versionCode}.apk`;
  assert.equal(item.url,`https://family-hearth.court-lykins.workers.dev/releases/${name}`);
  const record=inventory.files.find(f=>f.name===name);
  assert(record && record.sha256===item.sha256 && record.size===item.size,'Signed release must match inventory');
}
console.log('Verified signed update, recovery, and retained frame assets.');
