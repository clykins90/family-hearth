package family.hearth;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.hardware.display.DisplayManager;
import android.widget.FrameLayout;
import android.util.AtomicFile;
import org.json.*;
import fi.iki.elonen.NanoHTTPD;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

public class MainActivity extends Activity {
 private Server server;
 private WebView web;
 private FrameLayout frameViewport;
 private DisplayManager displayManager;
 private volatile int selectedFrameRotation=-1;
 private String token,photoToken;
 private volatile boolean screenLocked;
 private android.webkit.ValueCallback<android.net.Uri[]> fileCallback;
 public void onCreate(Bundle b) {
  super.onCreate(b);
  selectedFrameRotation=readFrameRotation();
  screenLocked=getPreferences(0).getBoolean("screenLocked",false);
  getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  restoreFullscreen();
  // Retire the old universal LAN link once. The dashboard key never leaves localhost.
  token=getPreferences(0).getString("token",null);
  photoToken=getPreferences(0).getString("photoToken",null);
  if(token==null||photoToken==null||!getPreferences(0).getBoolean("photoScopeV1",false)){token=UUID.randomUUID().toString();photoToken=UUID.randomUUID().toString();getPreferences(0).edit().putString("token",token).putString("photoToken",photoToken).putBoolean("photoScopeV1",true).commit();}
  try {server=new Server();server.start(15000,false);}catch(Exception e){android.widget.TextView t=new android.widget.TextView(this);t.setText("Could not start Family Hearth. Restart the frame. "+e);setContentView(t);return;}
  web=new WebView(this);web.getSettings().setJavaScriptEnabled(true);web.getSettings().setDomStorageEnabled(true);web.getSettings().setAllowFileAccess(false);
  web.setWebViewClient(new WebViewClient(){
   public boolean shouldOverrideUrlLoading(WebView v,String url){return !LocalAccess.navigationAllowed(url,true);}
   public boolean shouldOverrideUrlLoading(WebView v,android.webkit.WebResourceRequest request){return !LocalAccess.navigationAllowed(request.getUrl().toString(),request.isForMainFrame());}
   public void onPageFinished(WebView v,String url){applyLockIndicator();applyCloudIndicator();}
  });
  web.setWebChromeClient(new android.webkit.WebChromeClient(){
   public boolean onShowFileChooser(WebView v,android.webkit.ValueCallback<android.net.Uri[]> callback,FileChooserParams params){
    if(fileCallback!=null)fileCallback.onReceiveValue(null);fileCallback=callback;
    try{startActivityForResult(params.createIntent(),42);}catch(Exception e){fileCallback.onReceiveValue(null);fileCallback=null;}return true;
   }
  });
  attachFrameViewport();web.loadUrl("http://127.0.0.1:8765/#"+token);
 }
 // Android may clear immersive mode while Settings, the lock screen, or a picker owns focus.
 private void restoreFullscreen(){
  getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
  getWindow().getDecorView().setSystemUiVisibility(
   View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION|
   View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|
   View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
 }
 @Override protected void onResume(){super.onResume();restoreFullscreen();}
 @Override public void onWindowFocusChanged(boolean focused){super.onWindowFocusChanged(focused);if(focused)restoreFullscreen();}
 @Override public void onConfigurationChanged(android.content.res.Configuration config){super.onConfigurationChanged(config);restoreFullscreen();if(frameViewport!=null)frameViewport.requestLayout();}
 protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==42&&fileCallback!=null){fileCallback.onReceiveValue(android.webkit.WebChromeClient.FileChooserParams.parseResult(result,data));fileCallback=null;}}
 public void onBackPressed(){if(!screenLocked&&web!=null)web.evaluateJavascript("go('today')",null);}
 public boolean dispatchTouchEvent(android.view.MotionEvent event){if(screenLocked){if(event.getAction()==android.view.MotionEvent.ACTION_DOWN&&web!=null)web.evaluateJavascript("if(typeof wakeDisplay==='function')wakeDisplay()",null);return true;}return super.dispatchTouchEvent(event);}
 private boolean nativeDisplayPortrait(){
  return getResources().getConfiguration().orientation==android.content.res.Configuration.ORIENTATION_PORTRAIT;
 }
 private int nativeDisplayQuarterTurns(){return getWindowManager().getDefaultDisplay().getRotation();}
 private int nativeDisplayAngle(){return FrameRotation.surfaceAngle(nativeDisplayQuarterTurns(),nativeDisplayPortrait());}
 private int currentFrameRotation(){
  int saved=selectedFrameRotation;
  return FrameRotation.valid(saved)?saved:nativeDisplayAngle();
 }
 private int readFrameRotation(){
  android.content.SharedPreferences prefs=getPreferences(0);
  int saved=prefs.getInt("frameRotationDegrees",-1);
  if(FrameRotation.valid(saved))return saved;
  boolean portraitPanel=FrameRotation.naturalPortrait(nativeDisplayQuarterTurns(),nativeDisplayPortrait());
  switch(prefs.getInt("screenOrientation",ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED)){
   case ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE:return 0;
   case ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE:return 180;
   case ActivityInfo.SCREEN_ORIENTATION_PORTRAIT:return portraitPanel?270:90;
   case ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT:return portraitPanel?90:270;
   default:return -1;
  }
 }
 private final DisplayManager.DisplayListener frameDisplayListener=new DisplayManager.DisplayListener(){
  @Override public void onDisplayAdded(int id){}
  @Override public void onDisplayRemoved(int id){}
  @Override public void onDisplayChanged(int id){
   if(id==getWindowManager().getDefaultDisplay().getDisplayId()&&frameViewport!=null)frameViewport.requestLayout();
  }
 };
 private void attachFrameViewport(){
  frameViewport=new FrameLayout(this){
   private int angle;
   @Override protected void onMeasure(int widthSpec,int heightSpec){
    int width=MeasureSpec.getSize(widthSpec),height=MeasureSpec.getSize(heightSpec);
    angle=FrameRotation.dashboardAngle(nativeDisplayAngle(),selectedFrameRotation);
    setMeasuredDimension(width,height);
    View dashboard=getChildAt(0);
    if(dashboard==null)return;
    boolean sideways=FrameRotation.swapsAxes(angle);
    dashboard.measure(MeasureSpec.makeMeasureSpec(sideways?height:width,MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(sideways?width:height,MeasureSpec.EXACTLY));
   }
   @Override protected void onLayout(boolean changed,int left,int top,int right,int bottom){
    View dashboard=getChildAt(0);
    if(dashboard==null)return;
    int width=dashboard.getMeasuredWidth(),height=dashboard.getMeasuredHeight();
    dashboard.layout(0,0,width,height);
    dashboard.setPivotX(width/2f);
    dashboard.setPivotY(height/2f);
    dashboard.setTranslationX((right-left-width)/2f);
    dashboard.setTranslationY((bottom-top-height)/2f);
    dashboard.setRotation(angle);
   }
  };
  frameViewport.addView(web,new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT,FrameLayout.LayoutParams.MATCH_PARENT));
  setContentView(frameViewport);
  displayManager=(DisplayManager)getSystemService(DISPLAY_SERVICE);
  if(displayManager!=null)displayManager.registerDisplayListener(frameDisplayListener,new android.os.Handler(getMainLooper()));
 }
 private void applyLockIndicator(){if(web!=null)web.evaluateJavascript("document.body.classList.toggle('screen-locked',"+screenLocked+")",null);}
 private void applyCloudIndicator(){
  if(web==null||server==null)return;
  boolean offline=server.cloudConfigured()&&!server.cloudOnline;
  String script="(function(){var e=document.getElementById('native-cloud-status');if(!e){e=document.createElement('div');e.id='native-cloud-status';e.setAttribute('role','status');e.style.cssText='position:fixed;bottom:16px;left:110px;z-index:210;padding:10px 16px;border-radius:12px;background:#87552fee;color:#fff;font:13px sans-serif;pointer-events:none';document.body.appendChild(e);}e.textContent='Offline — showing saved data. Changes are unavailable.';e.style.display="+(offline?"'block'":"'none'")+";})()";
  web.evaluateJavascript(script,null);
 }
 protected void onDestroy(){if(displayManager!=null)displayManager.unregisterDisplayListener(frameDisplayListener);if(server!=null)server.stop();if(web!=null){frameViewport.removeView(web);web.destroy();web=null;}super.onDestroy();}
 private byte[] read(InputStream in) throws IOException {try(InputStream src=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] b=new byte[8192];int n;while((n=src.read(b))!=-1){out.write(b,0,n);if(out.size()>15000000)throw new IOException("File too large");}return out.toByteArray();}}
 class Server extends NanoHTTPD {
  volatile JSONObject state;
  String cal="",cache="";long cacheAt=0;
  volatile String cloudUrl="",cloudToken="",cloudError="";
  volatile boolean cloudOnline=false,cloudCalendarConnected=false,closed=false;
  volatile long cloudLastSync=0;
  final Object tripLock=new Object();
  TripSnapshot latestTrip;
  final class TripSnapshot {final JSONObject value;final long expires,deadline;TripSnapshot(JSONObject value,long expires,long deadline){this.value=value;this.expires=expires;this.deadline=deadline;}}
  final Object cloudLock=new Object();
  final Object calendarLock=new Object();
  volatile CloudCalendarSnapshot cloudCalendarCache;
  long calendarGeneration=0;
  final class CloudCalendarSnapshot {final String text;final long fetchedAt;CloudCalendarSnapshot(String text,long fetchedAt){this.text=text;this.fetchedAt=fetchedAt;}}
  void clearCloudCalendar(){cloudCalendarCache=null;calendarGeneration++;}
  final ScheduledExecutorService poller=Executors.newSingleThreadScheduledExecutor();
  final OtaUpdater ota;
  final AtomicFile file=new AtomicFile(new File(getFilesDir(),"family.json"));
  Server() throws Exception {
   super(8765);
   try{state=new JSONObject(new String(read(file.openRead()),StandardCharsets.UTF_8));}catch(FileNotFoundException e){state=new JSONObject("{\"version\":0,\"tasks\":[],\"children\":[\"Winslow\",\"Darby\"]}");}
   if(!state.has("lessons"))state.put("lessons",new JSONArray());validateState(state);
   cal=getPreferences(0).getString("calendar","");
   String savedUrl=getPreferences(0).getString("cloudUrl","");
   if(!savedUrl.isEmpty()){cloudUrl=validatedCloudOrigin(savedUrl);cloudToken=getPreferences(0).getString("cloudToken","");}
   ota=new OtaUpdater(MainActivity.this,new OtaUpdater.Connection(){public String origin(){return cloudUrl;}public String token(){return cloudToken;}});
   poller.scheduleWithFixedDelay(()->pollCloud(),1,10,TimeUnit.SECONDS);
  }
  public void stop(){closed=true;poller.shutdownNow();clearTrip();ota.close();super.stop();}
  boolean cloudConfigured(){return !cloudUrl.isEmpty()&&!cloudToken.isEmpty();}
  boolean loopback(IHTTPSession req){return "127.0.0.1".equals(req.getRemoteIpAddress())||"::1".equals(req.getRemoteIpAddress());}
  String validatedCloudOrigin(String raw)throws Exception{
   URL u=new URL(raw.trim());String host=u.getHost().toLowerCase(Locale.ROOT);
   if(!"https".equals(u.getProtocol())||!host.matches("[a-z0-9][a-z0-9-]*\\.[a-z0-9][a-z0-9-]*\\.workers\\.dev")||u.getPort()!=-1||u.getUserInfo()!=null||u.getQuery()!=null||u.getRef()!=null||!(u.getPath().isEmpty()||"/".equals(u.getPath())))throw new IllegalArgumentException("Use the exact HTTPS workers.dev site origin.");
   return "https://"+host;
  }
  class CloudResult {final int code;final String text;CloudResult(int code,String text){this.code=code;this.text=text;}}
  CloudResult cloudCall(String origin,String access,String path,String payload)throws Exception{
   HttpURLConnection c=(HttpURLConnection)new URL(origin+path).openConnection();
   c.setInstanceFollowRedirects(false);c.setConnectTimeout(7000);c.setReadTimeout(path.equals("/api/calendar")?30000:7000);c.setUseCaches(false);
   c.setRequestProperty("Authorization","Bearer "+access);c.setRequestProperty("Accept","application/json");
   try{
    if(payload!=null){c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json");byte[] bytes=payload.getBytes(StandardCharsets.UTF_8);c.setFixedLengthStreamingMode(bytes.length);try(OutputStream out=c.getOutputStream()){out.write(bytes);}}
    int code=c.getResponseCode();InputStream in=code>=200&&code<300?c.getInputStream():c.getErrorStream();return new CloudResult(code,in==null?"":new String(read(in),StandardCharsets.UTF_8));
   }finally{c.disconnect();}
  }
  Response cloudCalendar(){
   // Serialize calendar refreshes without holding up trip, lock, or list sync.
   synchronized(calendarLock){
    final String origin,access;final long generation;
    synchronized(cloudLock){
     if(!cloudConfigured()||!cloudOnline)return error(Response.Status.SERVICE_UNAVAILABLE,"Offline: calendar updates are unavailable.");
     if(!cloudCalendarConnected)return error(Response.Status.NOT_FOUND,"Connect Google Calendar on the online parent page.");
     CloudCalendarSnapshot saved=cloudCalendarCache;
     if(saved!=null&&System.currentTimeMillis()-saved.fetchedAt<300000)return newFixedLengthResponse(Response.Status.OK,"text/calendar",saved.text);
     origin=cloudUrl;access=cloudToken;generation=calendarGeneration;
    }
    try{
     CloudResult result=cloudCall(origin,access,"/api/calendar",null);
     synchronized(cloudLock){
      // Pairing changes and revocations invalidate any refresh already in flight.
      if(generation!=calendarGeneration||!origin.equals(cloudUrl)||!access.equals(cloudToken)||!cloudCalendarConnected)return error(Response.Status.CONFLICT,"Calendar connection changed. Refresh to try again.");
      if(result.code==401||result.code==403){markCloudFailure(result.code);return error(Response.Status.FORBIDDEN,"Calendar access needs to be reconnected.");}
      if(result.code!=200)return error(Response.Status.SERVICE_UNAVAILABLE,"Calendar refresh failed ("+result.code+"). Try Refresh again shortly.");
      if(!result.text.startsWith("BEGIN:VCALENDAR"))return error(Response.Status.SERVICE_UNAVAILABLE,"The online service returned an invalid calendar.");
      cloudCalendarCache=new CloudCalendarSnapshot(result.text,System.currentTimeMillis());
      return newFixedLengthResponse(Response.Status.OK,"text/calendar",result.text);
     }
    }catch(Exception e){return error(Response.Status.SERVICE_UNAVAILABLE,"Calendar connection interrupted. Try Refresh again shortly.");}
   }
  }
  JSONObject validCloudState(CloudResult r)throws Exception{
   if(r.code!=200||r.text.length()>1000000)throw new IOException("Online state unavailable");
   JSONObject next=new JSONObject(r.text);
   if(!next.has("version")||next.getLong("version")<0||!(next.opt("tasks") instanceof JSONArray)||!(next.opt("children") instanceof JSONArray))throw new IOException("Online state is not initialized");
   return next;
  }
  void markCloudFailure(int code){if(code==401||code==403){clearTrip();clearCloudCalendar();}cloudOnline=false;cloudError=(code==401||code==403)?"Online access needs to be reconnected.":code==503?"The online service is unavailable or has not been initialized.":"The online service is unavailable. Showing saved data.";if(!closed)runOnUiThread(()->applyCloudIndicator());}
  void clearTrip(){synchronized(tripLock){latestTrip=null;}}
  JSONObject tripResponse()throws Exception{synchronized(tripLock){
   if(!cloudConfigured()||(latestTrip!=null&&(System.currentTimeMillis()>=latestTrip.expires||android.os.SystemClock.elapsedRealtime()>=latestTrip.deadline)))latestTrip=null;
   return new JSONObject().put("trip",latestTrip==null?JSONObject.NULL:latestTrip.value);
  }}
  double tripNumber(Object value)throws Exception{if(!(value instanceof Number))throw new IOException("Invalid trip number");double number=((Number)value).doubleValue();if(!Double.isFinite(number))throw new IOException("Invalid trip number");return number;}
  long tripTimestamp(Object value)throws Exception{double number=tripNumber(value);if(number<0||number>9007199254740991L||Math.floor(number)!=number)throw new IOException("Invalid trip timestamp");return (long)number;}
  void acceptTrip(String body)throws Exception{
   if(body.length()>4096)throw new IOException("Trip response too large");
   JSONObject response=new JSONObject(body);Object value=response.get("trip");
   if(value==JSONObject.NULL){clearTrip();return;}
   if(!(value instanceof JSONObject))throw new IOException("Invalid trip");
   JSONObject data=(JSONObject)value;
   double latitude=tripNumber(data.get("latitude")),longitude=tripNumber(data.get("longitude"));
   Object etaValue=data.get("etaMinutes");Double eta=etaValue==JSONObject.NULL?null:tripNumber(etaValue);
   Object statusValue=data.has("status")?data.get("status"):"en_route";
   if(!(statusValue instanceof String)||!LocalAccess.validTripStatus((String)statusValue))throw new IOException("Invalid trip status");
   String status=(String)statusValue;
   JSONObject home=null;Object homeValue=data.opt("home");
   if(homeValue!=null&&homeValue!=JSONObject.NULL){
    if(!(homeValue instanceof JSONObject))throw new IOException("Invalid home coordinates");
    JSONObject coordinates=(JSONObject)homeValue;double homeLatitude=tripNumber(coordinates.get("latitude")),homeLongitude=tripNumber(coordinates.get("longitude"));
    if(!LocalAccess.validCoordinates(homeLatitude,homeLongitude))throw new IOException("Invalid home coordinates");
    home=new JSONObject().put("latitude",homeLatitude).put("longitude",homeLongitude);
   }
   long updated=tripTimestamp(data.get("updatedAt")),expires=tripTimestamp(data.get("expiresAt")),now=System.currentTimeMillis();
   if(!LocalAccess.validTrip(latitude,longitude,eta,updated,expires,now)||!LocalAccess.validArrival(status,eta,updated,expires))throw new IOException("Invalid or expired trip");
   JSONObject sanitized=new JSONObject().put("latitude",latitude).put("longitude",longitude).put("etaMinutes",eta==null?JSONObject.NULL:eta).put("updatedAt",updated).put("expiresAt",expires).put("status",status).put("home",home==null?JSONObject.NULL:home);
   synchronized(tripLock){latestTrip=new TripSnapshot(sanitized,expires,android.os.SystemClock.elapsedRealtime()+(expires-now));}
  }
  boolean pollTrip(){
   try{CloudResult result=cloudCall(cloudUrl,cloudToken,"/api/trip",null);
    if(result.code==401||result.code==403){markCloudFailure(result.code);return false;}
    if(result.code==404){clearTrip();return true;}
    if(result.code==200){try{acceptTrip(result.text);}catch(Exception invalid){clearTrip();}}
   }catch(Exception offline){/* The last snapshot remains only until its original expiry. */}
   return true;
  }
  void cacheCloudState(JSONObject next)throws Exception{synchronized(this){if(next.getLong("version")!=state.optLong("version",-1)||!next.toString().equals(state.toString()))save(next);}}
  void applyCloudDevice(JSONObject info){
   ota.requested(info.optLong("updateRequestedAt",0));
   cloudCalendarConnected=info.optBoolean("calendarConnected",false);if(!cloudCalendarConnected)clearCloudCalendar();
   if(info.has("screenLocked")){boolean locked=info.optBoolean("screenLocked",false);if(locked!=screenLocked){screenLocked=locked;getPreferences(0).edit().putBoolean("screenLocked",locked).apply();if(!closed)runOnUiThread(()->applyLockIndicator());}}
  }
  void pollCloud(){
   if(closed||!cloudConfigured())return;
   synchronized(cloudLock){
    if(closed||!cloudConfigured())return;
    if(!pollTrip())return;
    try{
     CloudResult result=cloudCall(cloudUrl,cloudToken,"/api/state",null);if(result.code!=200){markCloudFailure(result.code);return;}
     cacheCloudState(validCloudState(result));
     CloudResult device=cloudCall(cloudUrl,cloudToken,"/api/device",null);if(device.code!=200){markCloudFailure(device.code);return;}
     applyCloudDevice(new JSONObject(device.text));cloudOnline=true;cloudError="";cloudLastSync=System.currentTimeMillis();if(!closed)runOnUiThread(()->applyCloudIndicator());
    }catch(Exception e){markCloudFailure(0);}
   }
  }
  Response cloudWrite(String payload){
   synchronized(cloudLock){
    if(payload==null||payload.length()>1000000)return error(Response.Status.BAD_REQUEST,"Too much data or an empty change.");
    if(!cloudConfigured())return error(Response.Status.CONFLICT,"The online connection changed. Please reload and try again.");
    if(!cloudOnline)return error(Response.Status.SERVICE_UNAVAILABLE,"Offline: changes were not saved. Reconnect and try again.");
    try{
     CloudResult result=cloudCall(cloudUrl,cloudToken,"/api/state",payload);
     if(result.code==409){CloudResult latest=cloudCall(cloudUrl,cloudToken,"/api/state",null);if(latest.code==200)cacheCloudState(validCloudState(latest));else markCloudFailure(latest.code);return error(Response.Status.CONFLICT,"Someone else changed this. Please retry your change.");}
     if(result.code!=200){if(result.code!=400)markCloudFailure(result.code);return error(result.code==400?Response.Status.BAD_REQUEST:Response.Status.SERVICE_UNAVAILABLE,result.code==400?"The online service rejected this change. Please reload and try again.":"Online access is unavailable. Reload before retrying your change.");}
     JSONObject next=validCloudState(result);cacheCloudState(next);cloudOnline=true;cloudError="";cloudLastSync=System.currentTimeMillis();return json(next);
    }catch(Exception e){markCloudFailure(0);return error(Response.Status.SERVICE_UNAVAILABLE,"Connection interrupted. Reload before retrying: the online service may already have received your change.");}
   }
  }
  Response configureCloud(IHTTPSession req,String payload)throws Exception{
   if(!loopback(req))return error(Response.Status.FORBIDDEN,"Pairing must be performed directly on the frame.");
   JSONObject config=new JSONObject(payload);
   synchronized(cloudLock){
    if(config.optBoolean("disconnect",false)){if(!getPreferences(0).edit().remove("cloudUrl").remove("cloudToken").commit())return error(Response.Status.INTERNAL_ERROR,"Could not save the connection change.");clearTrip();clearCloudCalendar();cloudUrl="";cloudToken="";cloudOnline=false;cloudError="";cloudCalendarConnected=false;cloudLastSync=0;cache="";cacheAt=0;runOnUiThread(()->applyCloudIndicator());return json(new JSONObject().put("connected",false));}
    final String origin;try{origin=validatedCloudOrigin(config.getString("url"));}catch(Exception e){return error(Response.Status.BAD_REQUEST,"Use the exact HTTPS workers.dev site origin, with no path or query.");}
    String access=config.getString("token");if(access.length()<24||access.length()>2048||access.matches(".*\\s.*"))return error(Response.Status.BAD_REQUEST,"A valid device pairing token is required.");
    CloudResult result=cloudCall(origin,access,"/api/state",null);if(result.code!=200)return error(Response.Status.CONFLICT,"Pairing failed. Seed the online service from the frame and create a device token first.");
    JSONObject next;try{next=validCloudState(result);}catch(Exception e){return error(Response.Status.CONFLICT,"The online service has not been initialized. Local data was preserved.");}
    CloudResult deviceResult=cloudCall(origin,access,"/api/device",null);if(deviceResult.code!=200)return error(Response.Status.CONFLICT,"The device token cannot read this site's frame settings.");
    JSONObject deviceInfo=new JSONObject(deviceResult.text),previous=state;cacheCloudState(next);
    if(!getPreferences(0).edit().putString("cloudUrl",origin).putString("cloudToken",access).commit()){synchronized(this){save(previous);}return error(Response.Status.INTERNAL_ERROR,"Pairing settings could not be saved. Try again.");}
    clearTrip();clearCloudCalendar();cloudUrl=origin;cloudToken=access;cloudOnline=true;cloudError="";cloudLastSync=System.currentTimeMillis();cache="";cacheAt=0;applyCloudDevice(deviceInfo);runOnUiThread(()->applyCloudIndicator());return json(new JSONObject().put("connected",true).put("url",origin));
   }
  }
  Response json(Object o){Response r=newFixedLengthResponse(Response.Status.OK,"application/json",o.toString());r.addHeader("Cache-Control","no-store");return r;}
  Response error(Response.Status s,String message){return newFixedLengthResponse(s,"text/plain",message);}
  Object plainData(Object value,int depth,int[] nodes)throws Exception{if(++nodes[0]>50000||depth>16)throw new IllegalArgumentException("Family data is too complex.");if(value instanceof JSONObject){Map<String,Object> map=new HashMap<>();JSONObject object=(JSONObject)value;Iterator<String> keys=object.keys();while(keys.hasNext()){String key=keys.next();map.put(key,plainData(object.get(key),depth+1,nodes));}return map;}if(value instanceof JSONArray){List<Object> list=new ArrayList<>();JSONArray array=(JSONArray)value;for(int i=0;i<array.length();i++)list.add(plainData(array.get(i),depth+1,nodes));return list;}return value==JSONObject.NULL?null:value;}
  void validateState(JSONObject next)throws Exception{StatePolicy.validate((Map<?,?>)plainData(next,0,new int[]{0}));}
  Response asset(String name)throws Exception{String mime=name.endsWith("css")?"text/css":name.endsWith("js")?"application/javascript":"text/html";byte[] bytes=read(getAssets().open(name));Response r=newFixedLengthResponse(Response.Status.OK,mime,new ByteArrayInputStream(bytes),bytes.length);r.addHeader("Cache-Control","no-store");r.addHeader("Referrer-Policy","no-referrer");r.addHeader("X-Content-Type-Options","nosniff");r.addHeader("X-Frame-Options","DENY");return r;}
  synchronized Response uploadPhoto(String payload)throws Exception{
   if(payload==null||payload.length()>8100000)return error(Response.Status.BAD_REQUEST,"Photo is too large. Choose a smaller image.");
   JSONObject data=new JSONObject(payload);String encoded=data.getString("image");if(encoded.length()>8000000)return error(Response.Status.BAD_REQUEST,"Photo is too large.");
   byte[] bytes;try{bytes=android.util.Base64.decode(encoded,android.util.Base64.DEFAULT);}catch(IllegalArgumentException e){return error(Response.Status.BAD_REQUEST,"Invalid photo data.");}
   if(bytes.length<4||bytes.length>6000000||(bytes[0]&255)!=255||(bytes[1]&255)!=216||(bytes[2]&255)!=255)return error(Response.Status.BAD_REQUEST,"Upload a JPEG image.");
   android.graphics.BitmapFactory.Options bounds=new android.graphics.BitmapFactory.Options();bounds.inJustDecodeBounds=true;android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,bounds);
   if(!"image/jpeg".equals(bounds.outMimeType)||bounds.outWidth<1||bounds.outHeight<1||bounds.outWidth>4096||bounds.outHeight>4096||(long)bounds.outWidth*bounds.outHeight>8000000)return error(Response.Status.BAD_REQUEST,"Image dimensions are unsupported. Try a smaller photo.");
   File photos=new File(getFilesDir(),"photos");photos.mkdirs();File[] saved=photos.listFiles();long total=0;int count=0;if(saved!=null)for(File p:saved)if(p.getName().endsWith(".jpg")){total+=p.length();count++;}
   if(count>=500||total>250000000L||photos.getUsableSpace()<20000000L)return error(Response.Status.BAD_REQUEST,"The photo library is full. Remove photos on the frame before adding more.");
   android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length);if(bitmap==null)return error(Response.Status.BAD_REQUEST,"This JPEG could not be read.");
   String name=UUID.randomUUID()+".jpg";File target=new File(photos,name);boolean complete=false;try(FileOutputStream out=new FileOutputStream(target)){if(!bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,90,out))throw new IOException("Image encoding failed");out.flush();complete=true;}finally{bitmap.recycle();if(!complete)target.delete();}
   return json(new JSONObject().put("uploaded",true).put("name",name));
  }
  void save(JSONObject next)throws Exception{validateState(next);FileOutputStream out=null;try{out=file.startWrite();out.write(next.toString().getBytes(StandardCharsets.UTF_8));file.finishWrite(out);state=next;}catch(Exception e){if(out!=null)file.failWrite(out);throw e;}}
  public Response serve(IHTTPSession req){try{
   String path=req.getUri();
   boolean local=loopback(req);
   if(path.equals("/upload")||path.equals("/upload/")||path.equals("/upload.html"))return asset("upload.html");
   if(path.equals("/upload.js")||path.equals("/upload.css"))return asset(path.substring(1));
   if(!local&&path.equals("/"))return asset("upload.html");
   if(path.equals("/")||path.equals("/app.js")||path.equals("/style.css")||path.equals("/kids.css")||path.equals("/family.css")||path.equals("/family.js")||path.equals("/trip.js")||path.equals("/trip.css")||path.equals("/maplibre-gl.js")||path.equals("/maplibre-gl.css")||path.equals("/leaflet.js")||path.equals("/leaflet.css")||path.equals("/layout.js")||path.equals("/layout.css")||path.equals("/ical.js")||path.equals("/qr.js")){
    if(!local)return error(Response.Status.FORBIDDEN,"This home-network link only uploads photos. Use your online Hearth page for family controls.");
    String name=path.equals("/")?"index.html":path.substring(1);
    return asset(name);
   }
   String auth=req.getHeaders().get("authorization");
   boolean admin=LocalAccess.administrator(local,auth,req.getParms().get("key"),token,path,req.getMethod().name());
   boolean uploader=LocalAccess.photoUpload(auth,photoToken,path,req.getMethod().name());
   if(!admin&&!uploader)return error(Response.Status.UNAUTHORIZED,"Open the photo-upload link from the frame's Settings screen. Family controls are available on your online Hearth page.");
   if(uploader&&!LocalAccess.uploadOrigin(req.getHeaders().get("origin"),req.getHeaders().get("host")))return error(Response.Status.FORBIDDEN,"Open the upload page directly from the frame's private photo link.");
   if(path.equals("/api/trip")){if(!admin||!local)return error(Response.Status.FORBIDDEN,"Trip viewing is available only on this frame.");if(req.getMethod()!=Method.GET)return error(Response.Status.METHOD_NOT_ALLOWED,"Trip updates must be sent to your online Hearth service.");return json(tripResponse());}
   Map<String,String> body=new HashMap<>();
   if(req.getMethod()==Method.POST){String len=req.getHeaders().get("content-length");if(len==null||Long.parseLong(len)<0||Long.parseLong(len)>8100000)return error(Response.Status.BAD_REQUEST,"Upload too large");if(uploader&&!"application/json".equals(req.getHeaders().get("content-type")))return error(Response.Status.BAD_REQUEST,"JSON upload required.");req.parseBody(body);}
   if(path.equals("/api/photo-info")&&req.getMethod()==Method.GET)return json(new JSONObject().put("uploadOnly",true).put("maxImageBytes",6000000));
   if(path.equals("/api/photo")&&req.getMethod()==Method.POST)return uploadPhoto(body.get("postData"));
   if(path.equals("/api/ota/healthy")&&req.getMethod()==Method.POST){RecoveryHealth.markHealthy(MainActivity.this);return json(new JSONObject().put("ok",true));}
   if(path.equals("/api/cloud-config")&&req.getMethod()==Method.POST)return configureCloud(req,body.get("postData"));
   if(path.equals("/api/ota/status")&&req.getMethod()==Method.GET)return json(ota.snapshot());
   if((path.equals("/api/ota/check")||path.equals("/api/ota/root-check"))&&req.getMethod()==Method.POST){if(!loopback(req))return error(Response.Status.FORBIDDEN,"Use the online parent page to request updates.");if(path.endsWith("root-check"))ota.probeRoot();else ota.check();return json(new JSONObject().put("queued",true));}
   if(path.equals("/api/state")&&req.getMethod()==Method.GET)return json(state);
   if(path.equals("/api/state")){synchronized(cloudLock){
    if(req.getMethod()!=Method.POST)return error(Response.Status.METHOD_NOT_ALLOWED,"Use GET or POST.");
    if(cloudConfigured())return cloudWrite(body.get("postData"));
    synchronized(this){
    if(req.getMethod()==Method.POST){JSONObject next=new JSONObject(body.get("postData"));try{validateState(next);}catch(Exception e){return error(Response.Status.BAD_REQUEST,"Invalid family data. Reload and try again.");}if(next.getLong("version")!=state.getLong("version"))return error(Response.Status.CONFLICT,"Someone else changed this. Please try again.");if(next.toString().length()>1000000)return error(Response.Status.BAD_REQUEST,"Too much data");next.put("version",state.getLong("version")+1);save(next);}
    return json(state);
   }}}
   if(path.equals("/api/device")){JSONObject info=new JSONObject();JSONArray urls=new JSONArray();Enumeration<NetworkInterface> nets=NetworkInterface.getNetworkInterfaces();while(nets.hasMoreElements()){Enumeration<InetAddress> ips=nets.nextElement().getInetAddresses();while(ips.hasMoreElements()){InetAddress ip=ips.nextElement();if(ip instanceof Inet4Address&&!ip.isLoopbackAddress())urls.put("http://"+ip.getHostAddress()+":8765/upload#"+photoToken);}}info.put("urls",urls);info.put("calendarConnected",cloudConfigured()?cloudCalendarConnected:!cal.isEmpty());info.put("screenLocked",screenLocked);info.put("photosAvailable",true);info.put("frameRotation",currentFrameRotation());info.put("cloudConnected",cloudConfigured());info.put("cloudManaged",cloudConfigured());info.put("cloudOnline",cloudOnline);info.put("cloudLastSync",cloudLastSync);info.put("cloudError",cloudError);info.put("cloudUrl",cloudUrl);return json(info);}
   if(cloudConfigured()&&req.getMethod()==Method.POST&&(path.equals("/api/screen-lock")||path.equals("/api/calendar-setting")))return error(Response.Status.FORBIDDEN,"Use the online parent page to manage the frame lock and calendar.");
   if(path.equals("/api/screen-lock")&&req.getMethod()==Method.POST){if(req.getRemoteIpAddress().equals("127.0.0.1"))return error(Response.Status.FORBIDDEN,"Use your phone to lock or unlock the frame.");boolean locked=new JSONObject(body.get("postData")).getBoolean("locked");screenLocked=locked;getPreferences(0).edit().putBoolean("screenLocked",locked).commit();runOnUiThread(()->applyLockIndicator());return json(new JSONObject().put("screenLocked",screenLocked));}
   if(path.equals("/api/calendar-setting")&&req.getMethod()==Method.POST){String url=new JSONObject(body.get("postData")).getString("url").trim();if(!url.isEmpty()){URL u=new URL(url);if(!u.getProtocol().equals("https")||!u.getHost().equals("calendar.google.com")||!u.getPath().startsWith("/calendar/ical/")||u.getPort()!=-1) return error(Response.Status.BAD_REQUEST,"Use a Google Calendar Secret address in iCal format.");}cal=url;cache="";cacheAt=0;getPreferences(0).edit().putString("calendar",url).apply();return json("{}");}
   if(path.equals("/api/calendar")&&cloudConfigured())return cloudCalendar();
   if(path.equals("/api/calendar")){synchronized(this){if(cal.isEmpty())return error(Response.Status.NOT_FOUND,"Connect Google Calendar in Settings.");if(System.currentTimeMillis()-cacheAt>300000){HttpURLConnection c=(HttpURLConnection)new URL(cal).openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(10000);c.setReadTimeout(10000);try{if(c.getResponseCode()!=200)return error(Response.Status.INTERNAL_ERROR,"Google Calendar could not be loaded. Check the calendar link in Settings.");cache=new String(read(c.getInputStream()),StandardCharsets.UTF_8);cacheAt=System.currentTimeMillis();}finally{c.disconnect();}}return newFixedLengthResponse(Response.Status.OK,"text/calendar",cache);}}
   File photos=new File(getFilesDir(),"photos");photos.mkdirs();
   if(path.equals("/api/photos")){JSONArray a=new JSONArray();String[] names=photos.list();if(names!=null){Arrays.sort(names);for(String n:names)if(n.endsWith(".jpg"))a.put(n);}return json(a);}
   if(path.startsWith("/photo/")){String name=path.substring(7);if(!name.matches("[a-f0-9-]+\\.jpg"))return error(Response.Status.BAD_REQUEST,"Invalid photo");File photo=new File(photos,name);if(req.getMethod()==Method.POST){if(!photo.delete())return error(Response.Status.NOT_FOUND,"Photo not found");return json("{}");}return newFixedLengthResponse(Response.Status.OK,"image/jpeg",new FileInputStream(photo),photo.length());}
   if(path.equals("/api/rotate-screen")&&req.getMethod()==Method.POST){
    if(!admin||!local)return error(Response.Status.FORBIDDEN,"Open this on the frame.");
    if(screenLocked)return error(Response.Status.FORBIDDEN,"Unlock the frame before rotating it.");
    Object value=new JSONObject(body.get("postData")).opt("rotation");
    if(!StatePolicy.integer(value)||!FrameRotation.valid(((Number)value).intValue())||((Number)value).doubleValue()!=((Number)value).intValue())
     return error(Response.Status.BAD_REQUEST,"Choose 0°, 90°, 180°, or 270°.");
    int rotation=((Number)value).intValue();
    synchronized(this){
     if(!getPreferences(0).edit().putInt("frameRotationDegrees",rotation).commit())
      return error(Response.Status.INTERNAL_ERROR,"Could not save frame rotation.");
     selectedFrameRotation=rotation;
    }
    runOnUiThread(()->{if(frameViewport!=null)frameViewport.requestLayout();});
    return json(new JSONObject().put("frameRotation",rotation));
   }
   if(path.equals("/api/android-settings")&&req.getMethod()==Method.POST){if(!req.getRemoteIpAddress().equals("127.0.0.1"))return error(Response.Status.FORBIDDEN,"Open this on the frame.");runOnUiThread(()->startActivity(new Intent(android.provider.Settings.ACTION_SETTINGS)));return json("{}");}
   if(path.equals("/api/frameo")&&req.getMethod()==Method.POST){if(!req.getRemoteIpAddress().equals("127.0.0.1"))return error(Response.Status.FORBIDDEN,"Open this on the frame.");runOnUiThread(()->{Intent i=getPackageManager().getLaunchIntentForPackage("net.frameo.frame");if(i!=null)startActivity(i);});return json("{}");}
   return error(Response.Status.NOT_FOUND,"Not found");
  }catch(Exception e){return error(Response.Status.INTERNAL_ERROR,"Could not complete this action. "+e.getClass().getSimpleName());}}
 }
}


