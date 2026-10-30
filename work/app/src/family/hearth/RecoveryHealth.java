package family.hearth;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** A heartbeat is accepted only for this installed candidate and this live app process. */
public final class RecoveryHealth {
 private static final String SESSION=UUID.randomUUID().toString();
 public static synchronized void markHealthy(Context context)throws IOException{
  File directory=new File(context.getFilesDir(),"ota"),pending=new File(directory,"pending-health");
  if(!pending.isFile())return;
  if(pending.length()>256)throw new IOException("Invalid recovery challenge");
  byte[] bytes=new byte[(int)pending.length()];
  try(DataInputStream in=new DataInputStream(new FileInputStream(pending))){in.readFully(bytes);}
  String challenge=new String(bytes,StandardCharsets.UTF_8).trim();
  if(!challenge.matches("[1-9][0-9]{0,9} [a-f0-9]{64}"))throw new IOException("Invalid recovery challenge");
  String[] parts=challenge.split(" ");
  try{PackageInfo installed=context.getPackageManager().getPackageInfo("family.hearth",0);long version=Build.VERSION.SDK_INT>=28?installed.getLongVersionCode():installed.versionCode;if(version!=Long.parseLong(parts[0]))return;}catch(Exception e){throw new IOException("Cannot confirm recovery candidate");}
  File temporary=new File(directory,"health.tmp"),health=new File(directory,"health");
  try(FileOutputStream out=new FileOutputStream(temporary)){out.write((parts[1]+" "+SESSION+"\n").getBytes(StandardCharsets.UTF_8));out.getFD().sync();}
  if(!temporary.renameTo(health))throw new IOException("Cannot record app health");
 }
 private RecoveryHealth(){}
}
