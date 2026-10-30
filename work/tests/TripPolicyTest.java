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
  check(LocalAccess.validTrip(39.7,-104.9,null,now,now+900000,now));
  check(LocalAccess.validCoordinates(-90,-180));
  check(LocalAccess.validCoordinates(90,180));
  check(!LocalAccess.validCoordinates(Double.POSITIVE_INFINITY,0));
  check(!LocalAccess.validCoordinates(0,Double.NaN));
  check(!LocalAccess.validCoordinates(-90.001,0));
  check(!LocalAccess.validCoordinates(0,-180.001));
  check(LocalAccess.validTripStatus("en_route"));
  check(LocalAccess.validTripStatus("arrived"));
  check(!LocalAccess.validTripStatus(null));
  check(!LocalAccess.validTripStatus("unknown"));
  check(LocalAccess.validArrival("arrived",null,now,now+900000));
  check(!LocalAccess.validArrival("arrived",null,now,now+900001));
  check(!LocalAccess.validArrival("arrived",1.0,now,now+900000));
  check(!LocalAccess.validArrival("arrived",null,now,now));
  check(LocalAccess.validArrival("en_route",25.0,now,now+7200000));
  String map="https://www.openstreetmap.org/export/embed.html?bbox=-105,39,-104,40&marker=39.7,-104.9";
  check(!LocalAccess.navigationAllowed(map,false));
  check(!LocalAccess.navigationAllowed(map,true));
  check(!LocalAccess.navigationAllowed("https://www.openstreetmap.org.evil.test/export/embed.html",false));
  check(!LocalAccess.navigationAllowed("https://evil.test@www.openstreetmap.org/export/embed.html",false));
  check(!LocalAccess.navigationAllowed("https://www.openstreetmap.org/export/embed.html#secret",false));
  check(!LocalAccess.navigationAllowed("javascript:alert(1)",false));
  check(LocalAccess.navigationAllowed("http://127.0.0.1:8765/",true));
  check(!LocalAccess.navigationAllowed("http://127.0.0.1:8765.evil.test/",true));
  System.out.println("PASS: trip/home bounds, arrival status, expiry, and localhost-only navigation");
 }
}
