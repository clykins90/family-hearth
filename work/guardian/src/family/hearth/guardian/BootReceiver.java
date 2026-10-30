package family.hearth.guardian;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class BootReceiver extends BroadcastReceiver {
 public void onReceive(Context context,Intent intent){
  if(!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()))return;
  try{context.startForegroundService(new Intent(context,RecoveryService.class));}
  catch(RuntimeException e){android.util.Log.e("HearthGuardian","Boot service unavailable; using root watchdog",e);}
  final PendingResult pending=goAsync();
  new Thread(()->{try{Watchdog.resume();}finally{pending.finish();}},"hearth-boot-recovery").start();
 }
}
