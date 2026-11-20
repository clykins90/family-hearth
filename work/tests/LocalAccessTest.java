package family.hearth;
public class LocalAccessTest {
 static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
 public static void main(String[] args){
  String admin="private-frame-key",photo="upload-only-key";
  String[] sensitive={"/api/trip","/api/trip/update","/api/state","/api/device","/api/photos","/photo/abc.jpg","/api/cloud-config","/api/calendar","/api/calendar-setting","/api/screen-lock","/api/rotate-screen","/api/ota/check","/api/ota/root-check","/api/ota/healthy","/api/frameo","/api/android-settings"};
  for(String path:sensitive)for(String method:new String[]{"GET","POST","DELETE"}){
   check(!LocalAccess.administrator(false,"Bearer "+admin,admin,admin,path,method),"LAN must never use dashboard key: "+path);
   check(!LocalAccess.photoUpload("Bearer "+photo,photo,path,method),"Upload token must not authorize: "+path);
  }
  check(LocalAccess.photoUpload("Bearer "+photo,photo,"/api/photo","POST"),"Valid upload");
  check(LocalAccess.photoUpload("Bearer "+photo,photo,"/api/photo-info","GET"),"Minimal upload info");
  check(!LocalAccess.photoUpload("Bearer "+photo,photo,"/api/photo","GET"),"No photo retrieval");
  check(!LocalAccess.photoUpload("Bearer "+admin,photo,"/api/photo","POST"),"Old universal key cannot upload");
  check(LocalAccess.administrator(true,"Bearer "+admin,null,admin,"/api/state","GET"),"Loopback API remains available");
  check(!LocalAccess.administrator(true,null,admin,admin,"/api/state","GET"),"Query key must not open APIs");
  check(LocalAccess.administrator(true,null,admin,admin,"/photo/abc.jpg","GET"),"Frame slideshow images remain available");
  check(!LocalAccess.administrator(true,null,admin,admin,"/photo/abc.jpg","POST"),"Image query key cannot delete");
  check(LocalAccess.uploadOrigin("http://192.168.1.2:8765","192.168.1.2:8765"),"Same-origin upload");
  check(!LocalAccess.uploadOrigin("https://hostile.test","192.168.1.2:8765"),"Reject cross-origin upload");
  check(!LocalAccess.uploadOrigin("null","192.168.1.2:8765"),"Reject opaque origin");
  System.out.println("PASS: LAN denied dashboard/private data/controls, upload-only scope, local slideshow, and upload origin checks");
 }
}
