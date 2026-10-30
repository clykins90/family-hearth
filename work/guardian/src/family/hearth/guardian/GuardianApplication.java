package family.hearth.guardian;

public final class GuardianApplication extends android.app.Application {
 public void onCreate(){
  super.onCreate();
  android.util.Log.i("HearthGuardian","Guardian diagnostic-v2 application started pid="+android.os.Process.myPid()+" uid="+android.os.Process.myUid());
 }
}
