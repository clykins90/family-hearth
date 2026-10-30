package family.hearth.guardian;

import java.util.concurrent.TimeUnit;

/** No network or caller-supplied parameters; only resumes the root-owned pending watchdog. */
final class Watchdog {
 static void resume(){
  android.util.Log.i("HearthGuardian","Watchdog.resume pid="+android.os.Process.myPid());
  String command="test \"$(id -u)\" = 0 || exit 1; if [ -f /data/local/tmp/hearth-ota/pending ]; then "
   +"test ! -L /data/local/tmp/hearth-ota && test ! -L /data/local/tmp/hearth-ota/pending && test ! -L /data/local/tmp/hearth-ota/install.sh && test -f /data/local/tmp/hearth-ota/install.sh || exit 5; "
   +"test \"$(stat -c %u:%a /data/local/tmp/hearth-ota)\" = 0:700 && test \"$(stat -c %u:%a /data/local/tmp/hearth-ota/install.sh)\" = 0:700 || exit 6; "
   +"echo $$ > /acct/cgroup.procs || exit 7; "
   +"/system/bin/grep -q '^[0-9][0-9]*:cpuacct:/$' /proc/$$/cgroup || exit 8; "
   +"test ! -L /data/local/tmp/hearth-ota/watchdog.log || exit 9; "
   +"if [ -e /data/local/tmp/hearth-ota/watchdog.log ]; then test -f /data/local/tmp/hearth-ota/watchdog.log && test \"$(stat -c %u:%a /data/local/tmp/hearth-ota/watchdog.log)\" = 0:600 || exit 9; else (umask 077; touch /data/local/tmp/hearth-ota/watchdog.log) || exit 9; fi; "
   +"/system/bin/nohup /system/bin/sh /data/local/tmp/hearth-ota/install.sh >> /data/local/tmp/hearth-ota/watchdog.log 2>&1 < /dev/null & fi";
  for(boolean aosp:new boolean[]{true,false}){
   try{Process process=new ProcessBuilder(aosp?new String[]{"su","0","sh","-c",command}:new String[]{"su","-c",command}).redirectErrorStream(true).start();
    if(!process.waitFor(4,TimeUnit.SECONDS)){android.util.Log.e("HearthGuardian","Watchdog root launch timed out, aosp="+aosp);process.destroyForcibly();continue;}
    android.util.Log.i("HearthGuardian","Watchdog root launch exit="+process.exitValue()+" aosp="+aosp);
    if(process.exitValue()==0){android.util.Log.i("HearthGuardian","Pending recovery watchdog checked.");return;}
   }catch(Exception e){android.util.Log.e("HearthGuardian","Watchdog root launch failed, aosp="+aosp,e);}
  }
  android.util.Log.e("HearthGuardian","Could not resume the root recovery watchdog.");
 }
 /** 0=pending, 1=finished, 2=cannot confirm. An error never stops the guardian early. */
 static int pendingState(){
  String command="test \"$(id -u)\" = 0 || exit 3; if [ -f /data/local/tmp/hearth-ota/pending ]; then exit 0; else exit 10; fi";
  for(boolean aosp:new boolean[]{true,false}){
   try{Process p=new ProcessBuilder(aosp?new String[]{"su","0","sh","-c",command}:new String[]{"su","-c",command}).redirectErrorStream(true).start();
    if(!p.waitFor(4,TimeUnit.SECONDS)){p.destroyForcibly();continue;}
    if(p.exitValue()==0)return 0;if(p.exitValue()==10)return 1;
   }catch(Exception ignored){}
  }
  return 2;
 }
 private Watchdog(){}
}
