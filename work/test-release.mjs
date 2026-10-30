import {readFileSync} from 'node:fs';
import {X509Certificate,verify,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const envelope=JSON.parse(readFileSync('work/cloud/public/releases/latest.json'));
const payload=Buffer.from(envelope.payload,'base64'),sig=Buffer.from(envelope.signature,'base64');
const cert=new X509Certificate(readFileSync('work/release-certificate.der'));
assert(verify('RSA-SHA256',payload,cert.publicKey,sig));
const tampered=Buffer.from(payload);tampered[0]^=1;
assert(!verify('RSA-SHA256',tampered,cert.publicKey,sig));
const m=JSON.parse(payload),apk=readFileSync(`work/cloud/public/releases/hearth-${m.versionCode}.apk`);
assert.equal(apk.length,m.size);assert.equal(createHash('sha256').update(apk).digest('hex'),m.sha256);
assert.equal(m.packageName,'family.hearth');
assert.equal(m.url,`https://family-hearth.court-lykins.workers.dev/releases/hearth-${m.versionCode}.apk`);
if(m.recovery){const r=m.recovery,b=readFileSync(`work/cloud/public/releases/hearth-${r.versionCode}.apk`);assert(r.versionCode>m.versionCode);assert(r.sourceVersionCode<m.versionCode);assert.equal(r.packageName,m.packageName);assert.equal(r.url,`https://family-hearth.court-lykins.workers.dev/releases/hearth-${r.versionCode}.apk`);assert.equal(b.length,r.size);assert.equal(createHash('sha256').update(b).digest('hex'),r.sha256);}
console.log('PASS release signature, tamper rejection, APK hash and exact metadata');
