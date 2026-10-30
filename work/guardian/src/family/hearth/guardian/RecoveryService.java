package family.hearth.guardian;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.os.IBinder;
import java.util.concurrent.*;

/** Keeps the guardian cgroup alive while its root child installs or recovers Hearth. */
public final class RecoveryService extends Service {
 private final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
 private boolean running=false;
 private int finishedChecks=0;
 private int previousPending=-1;
 public void onCreate(){
  android.util.Log.i("HearthGuardian","RecoveryService.onCreate pid="+android.os.Process.myPid());
  super.onCreate();
  NotificationManager manager=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);
  NotificationChannel channel=new NotificationChannel("hearth-recovery","Hearth updates",NotificationManager.IMPORTANCE_LOW);channel.setSound(null,null);manager.createNotificationChannel(channel);
  Notification notice=new Notification.Builder(this,"hearth-recovery").setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle("Checking Hearth update").setContentText("Keeping your family dashboard ready.").setOngoing(true).build();
  android.util.Log.i("HearthGuardian","RecoveryService notification ready");
  startForeground(1,notice);
  android.util.Log.i("HearthGuardian","RecoveryService is foreground");
 }
 public int onStartCommand(Intent intent,int flags,int startId){
  android.util.Log.i("HearthGuardian","RecoveryService.onStartCommand id="+startId+" running="+running);
  if(!running){running=true;worker.execute(()->Watchdog.resume());worker.scheduleWithFixedDelay(()->{
   int state=Watchdog.pendingState();
   if(state!=previousPending){previousPending=state;android.util.Log.i("HearthGuardian","Recovery pending state="+state);}
   if(state==1){if(++finishedChecks>=2){android.util.Log.i("HearthGuardian","Recovery finished; stopping service");stopForeground(true);stopSelf();}}
   else finishedChecks=0;
  },5,5,TimeUnit.SECONDS);}
  return START_STICKY;
 }
 public IBinder onBind(Intent intent){return null;}
 public void onDestroy(){android.util.Log.i("HearthGuardian","RecoveryService.onDestroy");worker.shutdownNow();super.onDestroy();}
}
