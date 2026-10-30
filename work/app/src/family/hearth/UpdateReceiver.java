package family.hearth;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class UpdateReceiver extends BroadcastReceiver {
 public void onReceive(Context context,Intent intent){
  if(Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())){
   Intent launch=new Intent(context,MainActivity.class);launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP);context.startActivity(launch);
  }
 }
}
