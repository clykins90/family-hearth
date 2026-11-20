package family.hearth;

public class FrameRotationTest {
 private static void expected(int expected,int actual){
  if(expected!=actual)throw new AssertionError("Expected "+expected+" but got "+actual);
 }
 public static void main(String[] args){
  for(int current=0;current<4;current++){
   boolean odd=current%2!=0;
   expected(current*90,FrameRotation.surfaceAngle(current,odd));
   expected((current+3)%4*90,FrameRotation.surfaceAngle(current,!odd));
   for(int chosen=0;chosen<4;chosen++){
    int correction=FrameRotation.dashboardAngle(current*90,chosen*90);
    expected(chosen*90,(current*90+correction)%360);
    if(FrameRotation.swapsAxes(correction)!=((current+chosen)%2!=0))
     throw new AssertionError("Only a 90° or 270° correction swaps the frame dimensions");
   }
  }
  expected(0,FrameRotation.dashboardAngle(180,-1));
  for(int invalid:new int[]{Integer.MIN_VALUE,-90,45,181,360,450,Integer.MAX_VALUE}){
   if(FrameRotation.valid(invalid))throw new AssertionError("Accepted invalid angle "+invalid);
  }
  System.out.println("PASS: four frame directions, landscape and portrait panels, and swapped dimensions.");
 }
}
