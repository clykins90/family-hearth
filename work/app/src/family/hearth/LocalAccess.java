package family.hearth;

/** Scope decisions are shared by the server and the plain-Java regression tests. */
final class LocalAccess {
 static boolean administrator(boolean loopback,String authorization,String queryKey,String token,String path,String method){
  return loopback&&(("Bearer "+token).equals(authorization)||("GET".equals(method)&&path.startsWith("/photo/")&&token.equals(queryKey)));
 }
 static boolean photoUpload(String authorization,String photoToken,String path,String method){
  return ("Bearer "+photoToken).equals(authorization)&&(("/api/photo".equals(path)&&"POST".equals(method))||("/api/photo-info".equals(path)&&"GET".equals(method)));
 }
 static boolean uploadOrigin(String origin,String host){return origin==null||("http://"+host).equals(origin);}
 static boolean navigationAllowed(String address,boolean mainFrame){
  try{java.net.URI uri=new java.net.URI(address);
   if(uri.getUserInfo()!=null)return false;
   if("http".equals(uri.getScheme())&&"127.0.0.1".equals(uri.getHost())&&uri.getPort()==8765)return true;
   return !mainFrame&&"https".equals(uri.getScheme())&&"www.openstreetmap.org".equals(uri.getHost())&&uri.getPort()==-1&&"/export/embed.html".equals(uri.getPath())&&uri.getFragment()==null;
  }catch(Exception e){return false;}
 }
 static boolean validTrip(double latitude,double longitude,Double eta,long updated,long expires,long now){
  return Double.isFinite(latitude)&&latitude>=-90&&latitude<=90&&Double.isFinite(longitude)&&longitude>=-180&&longitude<=180
   &&(eta==null||(Double.isFinite(eta)&&eta>=1&&eta<=720))
   &&updated>=now-43200000L&&updated<=now+60000L&&expires>now&&expires<=now+43200000L&&expires>updated&&expires-updated<=43200000L;
 }
}
