package family.hearth;
public class TripPolicyTest {
 static void check(boolean value){if(!value)throw new AssertionError();}
 public static void main(String[] args){
  long now=1793329000000L;
  check(LocalAccess.validTrip(39.7,-104.9,25.0,now,now+5100000,now));
  check(LocalAccess.validTrip(0,0,null,now,now+7200000,now));
  check(!LocalAccess.validTrip(Double.NaN,0,null,now,now+1,now));
  check(!LocalAccess.validTrip(91,0,null,now,now+1,now));
  check(!LocalAccess.validTrip(0,181,null,now,now+1,now));
  check(!LocalAccess.validTrip(0,0,0.0,now,now+1,now));
  check(!LocalAccess.validTrip(0,0,721.0,now,now+1,now));
  check(!LocalAccess.validTrip(0,0,null,now,now,now));
  check(!LocalAccess.validTrip(0,0,null,now,now+43200001,now));
  check(!LocalAccess.validTrip(0,0,null,now+60001,now+7200000,now));
  String map="https://www.openstreetmap.org/export/embed.html?bbox=-105,39,-104,40&marker=39.7,-104.9";
  check(LocalAccess.navigationAllowed(map,false));
  check(!LocalAccess.navigationAllowed(map,true));
  check(!LocalAccess.navigationAllowed("https://www.openstreetmap.org.evil.test/export/embed.html",false));
  check(!LocalAccess.navigationAllowed("https://evil.test@www.openstreetmap.org/export/embed.html",false));
  check(!LocalAccess.navigationAllowed("https://www.openstreetmap.org/export/embed.html#secret",false));
  check(!LocalAccess.navigationAllowed("javascript:alert(1)",false));
  check(LocalAccess.navigationAllowed("http://127.0.0.1:8765/",true));
  check(!LocalAccess.navigationAllowed("http://127.0.0.1:8765.evil.test/",true));
  System.out.println("PASS: trip bounds/expiry and exact subframe map navigation");
 }
}
