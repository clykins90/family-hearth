package family.hearth;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.util.concurrent.*;

/** Only signed, newer releases from the paired production service may reach pm install. */
public final class OtaUpdater {
 static final String ORIGIN="https://family-hearth.court-lykins.workers.dev";
 private static final String PACKAGE="family.hearth", PRIVATE="/data/user/0/family.hearth/files/ota", STAGE="/data/local/tmp/hearth-ota";
 private static final long MAX_APK=25L*1024*1024, HOUR=3600000;
 interface Connection {String origin();String token();}
 private final Context context;
 private final Connection connection;
 private final SharedPreferences prefs;
 private final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
 private final File directory,resultFile;
 private volatile String status="idle",error="",stage="idle";
 private static final class UpdateFailure extends IOException {UpdateFailure(String message){super(message);}}
 private String safeFailure(Exception e){return e instanceof UpdateFailure?e.getMessage():e.getClass().getSimpleName();}
 private void logFailure(Exception e){Exception safe=new Exception("OTA "+stage+": "+safeFailure(e));safe.setStackTrace(e.getStackTrace());android.util.Log.e("HearthOTA","Update failed at "+stage,safe);}
 private volatile boolean rootAvailable=false,checking=false;
 private boolean aospSu=false;
 private volatile long checkedAt=0;
 private long lastRequest=0;

 OtaUpdater(Context context,Connection connection){
  this.context=context.getApplicationContext();this.connection=connection;
  prefs=context.getSharedPreferences("hearth-ota",0);
  directory=new File(context.getFilesDir(),"ota");resultFile=new File(directory,"result");
  status=prefs.getString("status","idle");error=prefs.getString("error","");lastRequest=prefs.getLong("requestedAt",0);
  worker.scheduleWithFixedDelay(()->{if(paired()){reconcile();if(System.currentTimeMillis()-checkedAt>=HOUR)checkNow();}},15,30,TimeUnit.SECONDS);
 }
 void close(){worker.shutdownNow();}
 boolean paired(){return ORIGIN.equals(connection.origin())&&!connection.token().isEmpty();}
 void requested(long timestamp){synchronized(this){if(timestamp<=lastRequest)return;lastRequest=timestamp;prefs.edit().putLong("requestedAt",timestamp).apply();}check();}
 void check(){worker.execute(()->{reconcile();checkNow();});}
 void probeRoot(){worker.execute(()->{try{verifyDirectory();requireRoot();}catch(Exception e){rootAvailable=false;error="Root installation is unavailable from the Hearth app.";}});}
 JSONObject snapshot()throws Exception{return new JSONObject().put("versionCode",installedVersion()).put("status",status).put("error",error).put("stage",stage).put("checking",checking).put("rootAvailable",rootAvailable).put("checkedAt",checkedAt).put("attemptedVersion",prefs.getInt("attemptedVersion",0));}
 private int installedVersion()throws Exception{return version(context.getPackageManager().getPackageInfo(PACKAGE,0));}
 private int version(PackageInfo info)throws Exception{long v=Build.VERSION.SDK_INT>=28?info.getLongVersionCode():info.versionCode;if(v<1||v>Integer.MAX_VALUE)throw new UpdateFailure("Invalid package version");return (int)v;}
 private int positiveInteger(JSONObject object,String key)throws Exception{Object value=object.get(key);if(!(value instanceof Number))throw new UpdateFailure("Invalid numeric field");long n=((Number)value).longValue();if(n<1||n>Integer.MAX_VALUE||((Number)value).doubleValue()!=n)throw new UpdateFailure("Invalid numeric field");return (int)n;}
 private void setStatus(String next,String detail){status=next;error=detail;prefs.edit().putString("status",next).putString("error",detail).commit();report();}
 private void report(){if(!paired())return;try{byte[] body=new JSONObject().put("versionCode",installedVersion()).put("status",status).put("error",error).toString().getBytes(StandardCharsets.UTF_8);HttpURLConnection c=open("/api/updates/report");try{c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json");c.setFixedLengthStreamingMode(body.length);try(OutputStream out=c.getOutputStream()){out.write(body);}c.getResponseCode();}finally{c.disconnect();}}catch(Exception ignored){/* Local status remains available if reporting is offline. */}}
 private HttpURLConnection open(String path)throws Exception{HttpURLConnection c=(HttpURLConnection)new URL(ORIGIN+path).openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(20000);c.setUseCaches(false);c.setRequestProperty("Authorization","Bearer "+connection.token());return c;}
 private byte[] bounded(InputStream input,int maximum)throws Exception{try(InputStream in=input;ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>maximum)throw new UpdateFailure("Response too large");out.write(b,0,n);}return out.toByteArray();}}
 private android.content.pm.Signature[] signers(PackageInfo info)throws Exception{
  android.content.pm.Signature[] result=Build.VERSION.SDK_INT>=28&&info.signingInfo!=null?info.signingInfo.getApkContentsSigners():info.signatures;
  if(result==null||result.length!=1)throw new UpdateFailure("Exactly one APK signer is required");return result;
 }
 private int signingFlags(){return Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;}
 private android.content.pm.Signature[] archiveSigners(File apk,PackageInfo archive)throws Exception{
  // Some OEM PackageManagers omit signingInfo when parsing archives with the modern flag.
  // Retry certificate collection with the legacy flag; absence or ambiguity still fails closed.
  if(Build.VERSION.SDK_INT>=28&&archive.signingInfo==null){
   PackageInfo legacy=context.getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(),PackageManager.GET_SIGNATURES);
   if(legacy==null||!PACKAGE.equals(legacy.packageName)||version(legacy)!=version(archive)||!java.util.Objects.equals(legacy.versionName,archive.versionName))throw new UpdateFailure("Archive certificate retry did not match APK identity");
   return signers(legacy);
  }
  return signers(archive);
 }
 private JSONObject verifyEnvelope(byte[] bytes)throws Exception{
  JSONObject envelope=new JSONObject(new String(bytes,StandardCharsets.UTF_8));
  byte[] payload=Base64.decode(envelope.getString("payload"),Base64.DEFAULT),signature=Base64.decode(envelope.getString("signature"),Base64.DEFAULT);
  if(payload.length>16384||signature.length>2048)throw new UpdateFailure("Invalid manifest size");
  PackageInfo installed=context.getPackageManager().getPackageInfo(PACKAGE,signingFlags());
  java.security.cert.Certificate certificate=CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(signers(installed)[0].toByteArray()));
  java.security.Signature verifier=java.security.Signature.getInstance("SHA256withRSA");verifier.initVerify(certificate.getPublicKey());verifier.update(payload);
  if(!verifier.verify(signature))throw new UpdateFailure("Release signature does not match this app");
  return new JSONObject(new String(payload,StandardCharsets.UTF_8));
 }
 private void verifyDirectory()throws Exception{if(!directory.getCanonicalPath().equals(new File(PRIVATE).getCanonicalPath()))throw new UpdateFailure("Unsupported Android user");if(!directory.isDirectory()&&!directory.mkdirs())throw new UpdateFailure("Cannot create update storage");}
 private void requireRoot()throws Exception{
  rootAvailable=false;
  for(boolean aosp:new boolean[]{false,true}){
   try{Process p=rootProcess(aosp,"id -u && test -x /system/bin/nohup && test -x /system/bin/flock");
    if(!p.waitFor(10,TimeUnit.SECONDS)){p.destroyForcibly();continue;}
    String output=new String(bounded(p.getInputStream(),4096),StandardCharsets.UTF_8).trim();
    if(p.exitValue()==0&&"0".equals(output)){rootAvailable=true;aospSu=aosp;return;}
   }catch(IOException ignored){/* Try the device's alternate su command syntax. */}
  }
  throw new UpdateFailure("App root access denied or detached installer unavailable");
 }
 private Process rootProcess(boolean aosp,String command)throws IOException{return new ProcessBuilder(aosp?new String[]{"su","0","sh","-c",command}:new String[]{"su","-c",command}).redirectErrorStream(true).start();}
 private void checkNow(){
  if(!paired()||checking)return;checking=true;checkedAt=System.currentTimeMillis();
  try{
   if("installing".equals(status))return;
   stage="manifest download";setStatus("checking","");HttpURLConnection c=open("/api/updates/latest");byte[] bytes;
   try{int code=c.getResponseCode();if(code==404||code==204){setStatus("up_to_date","");return;}if(code!=200)throw new UpdateFailure("Update service returned HTTP "+code);bytes=bounded(c.getInputStream(),65536);}finally{c.disconnect();}
   stage="manifest signature";JSONObject release=verifyEnvelope(bytes);stage="manifest fields";int nextVersion=positiveInteger(release,"versionCode"),size=positiveInteger(release,"size");
   String url=release.getString("url"),hash=release.getString("sha256"),versionName=release.getString("versionName");
   if(!PACKAGE.equals(release.getString("packageName"))||size>MAX_APK||!hash.matches("[a-f0-9]{64}")||!url.equals(ORIGIN+"/releases/hearth-"+nextVersion+".apk")||versionName.isEmpty()||versionName.length()>100)throw new UpdateFailure("Invalid release manifest");
   if(nextVersion<=installedVersion()){setStatus("up_to_date","");return;}
   if(nextVersion<=prefs.getInt("attemptedVersion",0)){setStatus("failed","This release was already attempted. Waiting for a newer release.");return;}
   JSONObject recovery=release.optJSONObject("recovery");
   if(recovery==null)throw new UpdateFailure("This release has no signed recovery package; update postponed");
   int recoveryVersion=positiveInteger(recovery,"versionCode"),recoverySize=positiveInteger(recovery,"size");
   String recoveryUrl=recovery.getString("url"),recoveryHash=recovery.getString("sha256"),recoveryName=recovery.getString("versionName");
   if(positiveInteger(recovery,"sourceVersionCode")!=installedVersion()||recoveryVersion<=nextVersion||!PACKAGE.equals(recovery.getString("packageName"))||recoverySize>MAX_APK||!recoveryHash.matches("[a-f0-9]{64}")||!recoveryUrl.equals(ORIGIN+"/releases/hearth-"+recoveryVersion+".apk")||recoveryName.isEmpty()||recoveryName.length()>100)throw new UpdateFailure("Recovery package does not match the installed known-good version");
   stage="storage check";setStatus("available","");verifyDirectory();stage="recovery guardian";verifyGuardian();stage="root check";requireRoot();
   stage="APK download";File apk=new File(directory,"update.apk");setStatus("downloading","");download(url.substring(ORIGIN.length()),apk,size,hash);
   stage="APK identity";verifyArchive(apk,nextVersion,versionName);
   stage="recovery download";File recoveryApk=new File(directory,"recovery.apk");download(recoveryUrl.substring(ORIGIN.length()),recoveryApk,recoverySize,recoveryHash);
   stage="recovery identity";verifyArchive(recoveryApk,recoveryVersion,recoveryName);
   if(!paired())throw new UpdateFailure("Pairing changed during update");
   stage="save attempt";
   // Persist before launching the independent installer, so a failed release never loops.
   if(!prefs.edit().putInt("attemptedVersion",nextVersion).putLong("attemptedAt",System.currentTimeMillis()).putString("status","installing").putString("error","").commit())throw new UpdateFailure("Cannot save update attempt");
   if(resultFile.exists()&&!resultFile.delete())throw new UpdateFailure("Cannot clear prior installation result");
   stage="installer launch";setStatus("installing","");launchInstaller(nextVersion,hash,recoveryHash);stage="waiting for app health";
  }catch(Exception e){logFailure(e);setStatus("failed","Update failed at "+stage+": "+safeFailure(e)+". Your installed app remains available.");}
  finally{checking=false;}
 }
 private void verifyArchive(File apk,int expectedVersion,String expectedName)throws Exception{
  PackageInfo archive=context.getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(),signingFlags());
  PackageInfo installed=context.getPackageManager().getPackageInfo(PACKAGE,signingFlags());
  if(archive==null)throw new UpdateFailure("Android could not read the downloaded APK");
  if(!PACKAGE.equals(archive.packageName))throw new UpdateFailure("APK package name differs from Hearth");
  if(version(archive)!=expectedVersion)throw new UpdateFailure("APK version code differs from release manifest");
  if(!expectedName.equals(archive.versionName))throw new UpdateFailure("APK version name differs from release manifest");
  if(!MessageDigest.isEqual(archiveSigners(apk,archive)[0].toByteArray(),signers(installed)[0].toByteArray()))throw new UpdateFailure("APK signing certificate differs from installed Hearth");
 }
 private void verifyGuardian()throws Exception{
  PackageInfo guardian;
  try{guardian=context.getPackageManager().getPackageInfo("family.hearth.guardian",signingFlags());}catch(PackageManager.NameNotFoundException e){throw new UpdateFailure("The independent recovery guardian must be installed before automatic updates");}
  if(version(guardian)<2)throw new UpdateFailure("Recovery guardian version 2 or later is required before automatic updates");
  PackageInfo installed=context.getPackageManager().getPackageInfo(PACKAGE,signingFlags());
  if(!MessageDigest.isEqual(signers(guardian)[0].toByteArray(),signers(installed)[0].toByteArray()))throw new UpdateFailure("Recovery guardian signer does not match Hearth");
  if(guardian.applicationInfo==null||!guardian.applicationInfo.enabled||(guardian.applicationInfo.flags&android.content.pm.ApplicationInfo.FLAG_STOPPED)!=0)throw new UpdateFailure("The recovery guardian must be enabled and activated before automatic updates");
 }
 private void download(String path,File apk,int size,String expectedHash)throws Exception{
  HttpURLConnection c=open(path);MessageDigest digest=MessageDigest.getInstance("SHA-256");long total=0;
  try{int code=c.getResponseCode();if(code!=200)throw new UpdateFailure("APK download returned HTTP "+code);long advertised=c.getContentLengthLong();if(advertised!=-1&&advertised!=size)throw new UpdateFailure("APK advertised size "+advertised+" differs from manifest "+size);
   try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(apk)){byte[] b=new byte[16384];int n;while((n=in.read(b))!=-1){total+=n;if(total>size||total>MAX_APK)throw new UpdateFailure("APK exceeds declared size");digest.update(b,0,n);out.write(b,0,n);}out.getFD().sync();}
   StringBuilder hex=new StringBuilder();for(byte b:digest.digest())hex.append(String.format(java.util.Locale.ROOT,"%02x",b&255));if(total!=size)throw new UpdateFailure("APK received size "+total+" differs from manifest "+size);if(!expectedHash.equals(hex.toString()))throw new UpdateFailure("APK SHA-256 differs from release manifest");
  }finally{c.disconnect();}
 }
 private void launchInstaller(int nextVersion,String candidateHash,String recoveryHash)throws Exception{
  int uid=context.getApplicationInfo().uid;if(uid<0)throw new UpdateFailure("Invalid app identity");
  byte[] random=new byte[32];new java.security.SecureRandom().nextBytes(random);StringBuilder nonce=new StringBuilder();for(byte b:random)nonce.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
  String script=RecoveryInstaller.script(uid,nextVersion,candidateHash,recoveryHash,nonce.toString());
  try(FileOutputStream out=new FileOutputStream(new File(directory,"install.sh"))){out.write(script.getBytes(StandardCharsets.UTF_8));out.getFD().sync();}
  String command="test ! -L "+STAGE+" && mkdir -p "+STAGE+" && chown 0:0 "+STAGE+" && chmod 700 "+STAGE+" && test ! -e "+STAGE+"/pending && test ! -L "+STAGE+"/watchdog.lock && rm -f "+STAGE+"/update.apk "+STAGE+"/recovery.apk "+STAGE+"/known-good.apk "+STAGE+"/known-good.sha256 "+STAGE+"/install.sh "+STAGE+"/install.log "+STAGE+"/recovery.log "+STAGE+"/pending.new && cp "+PRIVATE+"/update.apk "+STAGE+"/update.apk && cp "+PRIVATE+"/recovery.apk "+STAGE+"/recovery.apk && cp "+PRIVATE+"/install.sh "+STAGE+"/install.sh && chmod 600 "+STAGE+"/update.apk "+STAGE+"/recovery.apk && chmod 700 "+STAGE+"/install.sh && echo prepared > "+STAGE+"/pending.new && mv "+STAGE+"/pending.new "+STAGE+"/pending && sync";
  Process p=rootProcess(aospSu,command);if(!p.waitFor(15,TimeUnit.SECONDS)){p.destroyForcibly();throw new UpdateFailure("Installer staging timed out");}if(p.exitValue()!=0)throw new UpdateFailure("Installer staging failed");
  verifyGuardian();
  android.content.Intent guardian=new android.content.Intent().setComponent(new android.content.ComponentName("family.hearth.guardian","family.hearth.guardian.SetupActivity")).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
  context.startActivity(guardian);
 }
 private void reconcile(){
  if(!"installing".equals(status))return;
  try{int attempted=prefs.getInt("attemptedVersion",0);
   if(resultFile.isFile()){String result=new String(bounded(new FileInputStream(resultFile),256),StandardCharsets.UTF_8).trim();
    if("installed".equals(result)&&attempted>0&&installedVersion()>=attempted){checkedAt=System.currentTimeMillis();setStatus("installed","");return;}
    if("recovered".equals(result)){checkedAt=System.currentTimeMillis();setStatus("failed","The update did not stay healthy. Known-good Hearth code was restored and family data was retained.");return;}
    if("recovery_failed".equals(result)){setStatus("failed","The update did not stay healthy and Android could not install its recovery package. Service is needed.");return;}
    if("failed".equals(result)){setStatus("failed","Android did not install the release. The previous version is still installed.");return;}
   }
   long started=prefs.getLong("attemptedAt",0);File watchdogStarted=new File(directory,"watchdog-started");
   if(watchdogStarted.isFile()){String recorded=new String(bounded(new FileInputStream(watchdogStarted),64),StandardCharsets.UTF_8).trim();if(recorded.matches("[0-9]{1,16}"))started=Math.max(started,Long.parseLong(recorded));}
   if("installing".equals(status)&&System.currentTimeMillis()-started>420000)setStatus("failed","The independent update watchdog did not confirm completion. Check the frame before another update.");
  }catch(Exception e){setStatus("failed","Could not confirm the installation result.");}
 }
}
