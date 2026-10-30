package family.hearth.guardian;

import android.app.Activity;
import android.os.Bundle;

/** Explicit one-time activation clears Android's stopped-package state. No launcher icon. */
public final class SetupActivity extends Activity {
 public void onCreate(Bundle state){
  android.util.Log.i("HearthGuardian","SetupActivity.onCreate pid="+android.os.Process.myPid());
  super.onCreate(state);
  getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE|android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
  try{android.content.ComponentName started=startForegroundService(new android.content.Intent(this,RecoveryService.class));android.util.Log.i("HearthGuardian","Setup requested foreground service: "+(started==null?"null":started.flattenToShortString()));}
  catch(RuntimeException e){android.util.Log.e("HearthGuardian","Setup could not start recovery service",e);}
  resumeDirectly();
 }
 private void resumeDirectly(){android.util.Log.i("HearthGuardian","Starting verified root-cgroup watchdog");new Thread(()->{try{Watchdog.resume();}finally{runOnUiThread(()->{android.util.Log.i("HearthGuardian","SetupActivity finishing after watchdog handoff");finish();});}},"hearth-root-recovery").start();}
}
