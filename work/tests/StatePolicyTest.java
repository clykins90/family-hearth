package family.hearth;
import java.util.*;
public class StatePolicyTest {
 static Map<String,Object> base(){Map<String,Object>s=new HashMap<>();s.put("version",0);s.put("children",Arrays.asList("Winslow","Darby"));s.put("tasks",new ArrayList<>());s.put("lessons",new ArrayList<>());return s;}
 static void reject(Map<String,Object> s){try{StatePolicy.validate(s);throw new AssertionError("Unsafe data accepted");}catch(IllegalArgumentException expected){}}
 public static void main(String[] args){
  StatePolicy.validate(base());
  Map<String,Object> s=base();s.put("children",Arrays.asList("Winslow');alert(1)//"));reject(s);
  s=base();Map<String,Object> item=new HashMap<>();item.put("id","id');alert(1)//");s.put("tasks",Arrays.asList(item));reject(s);
  s=base();item=new HashMap<>();item.put("id","safe-id");item.put("text","<script>plain escaped text</script>");s.put("notes",Arrays.asList(item));StatePolicy.validate(s);
  item.put("x","1\" onmouseover=\"bad");reject(s);
  s=base();s.put("__proto__",new HashMap<>());reject(s);
  s=base();s.put("version",-1);reject(s);
  s=base();item=new HashMap<>();item.put("id","same");s.put("tasks",Arrays.asList(item,item));reject(s);
  s=base();Map<String,Object> checks=new HashMap<>();checks.put("2026-10-29/id');bad",true);s.put("checks",checks);reject(s);
  s=base();item=new HashMap<>();item.put("id","lesson");item.put("time","09:00");item.put("minutes",30);item.put("days",Arrays.asList(1,3));s.put("lessons",Arrays.asList(item));StatePolicy.validate(s);item.put("days",Arrays.asList(8));reject(s);
  System.out.println("PASS: safe state accepted; injection IDs/children/numbers, prototype keys, duplicates, invalid checks and schedules rejected");
 }
}
