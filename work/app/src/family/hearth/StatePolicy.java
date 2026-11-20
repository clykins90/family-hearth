package family.hearth;
import java.util.*;
/** Reject unsafe identifiers and malformed data before the dashboard renders them. */
final class StatePolicy {
 static void require(boolean ok){if(!ok)throw new IllegalArgumentException("Invalid family data. Reload and try again.");}
 static boolean id(Object v){return v instanceof String&&((String)v).matches("[A-Za-z0-9_-]{1,120}");}
 static boolean child(Object v){return v instanceof String&&((String)v).matches("[\\p{L}\\p{M}\\p{N} _-]{1,50}");}
 static boolean date(Object v){return v instanceof String&&(((String)v).isEmpty()||((String)v).matches("[0-9]{4}-[0-9]{2}-[0-9]{2}"));}
 static boolean calendarDate(Object v){if(!date(v)||((String)v).isEmpty())return false;try{java.time.LocalDate.parse((String)v);return true;}catch(java.time.format.DateTimeParseException e){return false;}}
 static boolean number(Object v){return v instanceof Number&&Double.isFinite(((Number)v).doubleValue());}
 static boolean integer(Object v){return number(v)&&((Number)v).doubleValue()==Math.rint(((Number)v).doubleValue());}
 static void inspect(Object v,int depth,int[] nodes){require(++nodes[0]<=50000&&depth<=16);if(v instanceof Map){for(Object k:((Map<?,?>)v).keySet()){require(!Arrays.asList("__proto__","constructor","prototype").contains(k));inspect(((Map<?,?>)v).get(k),depth+1,nodes);}}else if(v instanceof List)for(Object item:(List<?>)v)inspect(item,depth+1,nodes);}
 static void fields(Map<?,?> item){
  for(String f:new String[]{"title","subject","note","name","quantity","message","from","assignee","text","type","color","size"})if(item.containsKey(f))require(item.get(f) instanceof String&&((String)item.get(f)).length()<=2000);
  if(item.containsKey("child"))require(child(item.get("child")));
  for(String f:new String[]{"date","due","expires"})if(item.containsKey(f))require(date(item.get(f)));
  for(String f:new String[]{"done","hidden"})if(item.containsKey(f))require(item.get(f) instanceof Boolean);
  for(String f:new String[]{"x","y","w","h","createdAt"})if(item.containsKey(f))require(number(item.get(f))&&Math.abs(((Number)item.get(f)).doubleValue())<=1e15);
  if(item.containsKey("completedAt"))require(integer(item.get("completedAt"))&&((Number)item.get("completedAt")).doubleValue()>0&&((Number)item.get("completedAt")).doubleValue()<=1e15);
 }
 static void validate(Map<?,?> state){
  inspect(state,0,new int[]{0});Object version=state.get("version");require(integer(version)&&((Number)version).doubleValue()>=0&&((Number)version).doubleValue()<9007199254740991d);
  for(String key:new String[]{"tasks","children","lessons"})require(state.get(key) instanceof List);
  List<?> children=(List<?>)state.get("children");require(children.size()<=20);for(Object c:children)require(child(c));
  for(String key:new String[]{"tasks","lessons","shopping","parentTodos","kudos","notes","homeLayout","schoolBreaks","maintenance"}){
   if(!state.containsKey(key))continue;Object value=state.get(key);require(value instanceof List);List<?> list=(List<?>)value;require(list.size()<=(key.equals("notes")||key.equals("homeLayout")||key.equals("maintenance")?100:2000));Set<Object> ids=new HashSet<>();
   for(Object obj:list){require(obj instanceof Map);Map<?,?> item=(Map<?,?>)obj;require(id(item.get("id"))&&ids.add(item.get("id")));fields(item);
    if(key.equals("schoolBreaks"))require(calendarDate(item.get("start"))&&calendarDate(item.get("end"))&&((String)item.get("start")).compareTo((String)item.get("end"))<=0);
    if(key.equals("maintenance")){
     Object title=item.get("title"),interval=item.get("interval"),last=item.get("lastCompleted");
     require(title instanceof String&&!((String)title).trim().isEmpty()&&((String)title).length()<=120);
     require(Arrays.asList("days","weeks","months").contains(item.get("unit"))&&integer(interval)&&((Number)interval).intValue()>=1&&((Number)interval).doubleValue()<=3650);
     require(calendarDate(item.get("firstDue"))&&(!item.containsKey("lastCompleted")||"".equals(last)||calendarDate(last)));
    }
    if(key.equals("homeLayout")&&item.containsKey("textScale")){
     Object scale=item.get("textScale");
     require(integer(scale)&&((Number)scale).doubleValue()>=80&&((Number)scale).doubleValue()<=120&&((Number)scale).intValue()%5==0);
    }
    if(key.equals("notes"))require(item.get("text") instanceof String);
    if(key.equals("lessons")){Object time=item.get("time"),minutes=item.get("minutes"),days=item.get("days");require(time instanceof String&&((String)time).matches("([01][0-9]|2[0-3]):[0-5][0-9]")&&integer(minutes)&&((Number)minutes).doubleValue()>=1&&((Number)minutes).doubleValue()<=1440&&days instanceof List&&((List<?>)days).size()<=7);for(Object d:(List<?>)days)require(integer(d)&&((Number)d).doubleValue()>=0&&((Number)d).doubleValue()<=6);}
   }
  }
  for(String key:new String[]{"checks","choreOverrides"}){if(!state.containsKey(key))continue;require(state.get(key) instanceof Map);Map<?,?> values=(Map<?,?>)state.get(key);require(values.size()<=20000);for(Object entry:values.keySet()){require(entry instanceof String&&((String)entry).matches("[0-9]{4}-[0-9]{2}-[0-9]{2}/[A-Za-z0-9_-]{1,120}"));Object value=values.get(entry);if(key.equals("checks"))require(value instanceof Boolean);else{require(value instanceof Map);Map<?,?> item=(Map<?,?>)value;if(item.containsKey("id"))require(id(item.get("id")));fields(item);}}}
 }
}
