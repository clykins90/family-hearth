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
}
