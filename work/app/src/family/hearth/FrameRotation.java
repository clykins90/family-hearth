package family.hearth;

/** Rotation angles relative to the frame's normal landscape position. */
final class FrameRotation {
 static boolean valid(int degrees){return degrees>=0&&degrees<360&&degrees%90==0;}
 static boolean swapsAxes(int degrees){return degrees==90||degrees==270;}
 static boolean naturalPortrait(int surfaceQuarterTurns,boolean portrait){
  return (surfaceQuarterTurns%2==0)==portrait;
 }
 static int surfaceAngle(int surfaceQuarterTurns,boolean portrait){
  int landscapeQuarterTurns=naturalPortrait(surfaceQuarterTurns,portrait)?1:0;
  return (surfaceQuarterTurns-landscapeQuarterTurns+4)%4*90;
 }
 static int dashboardAngle(int surfaceDegrees,int selectedDegrees){
  return valid(selectedDegrees)?(selectedDegrees-surfaceDegrees+360)%360:0;
 }
}
