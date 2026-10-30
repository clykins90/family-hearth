'use strict';
let sharedTrip=null,tripPolling=false,tripFetchFailed=false;
let tripMapVectorFailed=false;
let tripMapInstance=null,tripMapElement=null,tripMapPositionKey='',tripMapMarkers=[];
function tripAllowed(){if(typeof cloudUser!=='undefined')return !!cloudUser&&['admin','family'].includes(cloudUser.role);return location.hostname==='127.0.0.1';}
function tripCoordinates(value){return value&&typeof value.latitude==='number'&&Number.isFinite(value.latitude)&&Math.abs(value.latitude)<=90&&typeof value.longitude==='number'&&Number.isFinite(value.longitude)&&Math.abs(value.longitude)<=180;}
function tripArrived(value){return value?.status==='arrived';}
function validTrip(value,now=Date.now()){return value&&typeof value==='object'&&tripCoordinates(value)&&[undefined,'en_route','arrived'].includes(value.status)&&(value.home===undefined||value.home===null||tripCoordinates(value.home))&&Number.isFinite(value.updatedAt)&&Number.isFinite(value.expiresAt)&&value.updatedAt>0&&value.updatedAt<=now+60000&&value.expiresAt>now&&value.expiresAt>value.updatedAt&&value.expiresAt-value.updatedAt<=(tripArrived(value)?900000:43200000)&&(tripArrived(value)?value.etaMinutes===null:(value.etaMinutes===null||(typeof value.etaMinutes==='number'&&Number.isFinite(value.etaMinutes)&&value.etaMinutes>=1&&value.etaMinutes<=720)));}
function activeTrip(){return tripAllowed()&&validTrip(sharedTrip)?sharedTrip:null;}
function hearthTripIsActive(){return !!activeTrip();}
function tripEtaText(trip,now=Date.now()){if(tripArrived(trip))return 'Trip complete';if(trip.etaMinutes===null)return 'On the way · arrival time not shared';const arrival=trip.updatedAt+trip.etaMinutes*60000,time=new Date(arrival).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});return arrival>now?"Home in about "+Math.ceil((arrival-now)/60000)+" minutes · "+time:'Earlier estimate: '+time+' · waiting for an update';}
function tripUpdatedText(trip,now=Date.now()){const minutes=Math.max(0,Math.floor((now-trip.updatedAt)/60000)),age=minutes<1?'just now':minutes+' min ago';return (tripFetchFailed?'Updates unavailable · ':'')+(tripArrived(trip)?'Arrival shared '+age+'.':'Updated '+age+'.');}
const tripOriginalDefinitions=homeWidgetDefinitions,tripOriginalContents=homeWidgetContents;
homeWidgetDefinitions=function(){const definitions=tripOriginalDefinitions();if(activeTrip())definitions.push({id:'trip',label:tripArrived(sharedTrip)?'Dad is home':'Dad is on the way',x:0,y:15,w:12,h:18});return definitions;};
homeWidgetContents=function(def){if(def.id!=='trip')return tripOriginalContents(def);const trip=activeTrip();if(!trip)return '';const arrived=tripArrived(trip);return `<section class="card trip-card ${arrived?'trip-arrived':''}"><div class="trip-heading"><div><span class="trip-icon" data-trip-icon aria-hidden="true">${arrived?'🏡':'🚙'}</span><h2 data-trip-title>${arrived?'Dad is home':'Dad is on the way'}</h2></div>${typeof cloudUser!=='undefined'&&cloudUser&&['admin','family'].includes(cloudUser.role)?'<button class="quiet small" onclick="dismissSharedTrip()">Dismiss</button>':''}</div><div class="trip-eta" data-trip-eta>${esc(tripEtaText(trip))}</div><p class="muted trip-updated" data-trip-updated>${esc(tripUpdatedText(trip))}</p><div class="trip-map" role="region" aria-label="Home and Dad’s last shared location"></div><p class="trip-map-message" data-trip-map-message role="status" hidden></p><div class="trip-attribution">Map © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a> · <span data-trip-caption>${arrived?'Arrival shared':'Last shared position'}</span></div></section>`;};
function destroyTripMap(){if(tripMapInstance){try{tripMapInstance.remove();}catch(e){}}tripMapInstance=null;tripMapElement=null;tripMapPositionKey='';tripMapMarkers=[];}
function tripMapNotice(widget,message){const notice=widget.querySelector('[data-trip-map-message]');if(notice){notice.textContent=message;notice.hidden=!message;}}
function tripMarkerIcon(kind,arrived=false){return L.divIcon({className:'hearth-map-pin '+(kind==='home'?'hearth-map-home':'hearth-map-car')+(arrived?' hearth-map-arrived':''),html:kind==='home'?'<span class="hearth-pin-symbol" aria-hidden="true">🏡</span><span class="hearth-pin-label">'+(arrived?'Dad is home ✓':'Home')+'</span>':'<span class="hearth-pin-symbol" aria-hidden="true">🚙</span><span class="hearth-pin-label">Dad</span>',iconSize:[98,72],iconAnchor:[49,62]});}
function illustratedTripMarker(home,arrived){
 const element=document.createElement('div');element.className='hearth-illustrated-pin'+(home?' is-home':' is-dad');
 const art=home?'<path d="M12 35L40 12l28 23" fill="#df9b78" stroke="#865f4a" stroke-width="3" stroke-linejoin="round"/><path d="M20 33v34h40V33L40 17Z" fill="#fff7df"/><path d="M34 67V45h13v22" fill="#83a78a"/><path d="M23 37h9v10h-9m26-10h9v10h-9" fill="#b9dce1"/><path d="M11 68h58" stroke="#7c9b71" stroke-width="5" stroke-linecap="round"/>':'<path d="M13 46l7-19h36l12 19v18H12Z" fill="#8eafb5" stroke="#466772" stroke-width="3" stroke-linejoin="round"/><path d="M26 31h25l7 15H21Z" fill="#f3f5e7"/><path d="M39 31v15" stroke="#466772" stroke-width="3"/><circle cx="24" cy="64" r="8" fill="#465560"/><circle cx="57" cy="64" r="8" fill="#465560"/><path d="M15 53h9m33 0h8" stroke="#ffe2a2" stroke-width="5" stroke-linecap="round"/>';
 element.innerHTML='<div class="hearth-illustration"><svg viewBox="0 0 80 80" aria-hidden="true">'+art+'</svg></div><span class="hearth-illustration-label">'+(home?(arrived?'Dad is home ✓':'Home'):'Dad')+'</span>';
 return element;
}
function updateTripMap(widget,trip){
 if(tripMapVectorFailed||typeof maplibregl==='undefined'||!maplibregl.supported()){updateFallbackTripMap(widget,trip);return;}
 const element=widget.querySelector('.trip-map');if(!element){destroyTripMap();return;}if(tripMapElement!==element)destroyTripMap();
 try{
  if(!tripMapInstance){
   element.textContent='';tripMapElement=element;
   const map=tripMapInstance=new maplibregl.Map({container:element,style:'https://tiles.openfreemap.org/styles/positron',center:[trip.longitude,trip.latitude],zoom:12,attributionControl:false,dragRotate:false,pitchWithRotate:false,scrollZoom:false,renderWorldCopies:false,fadeDuration:0});
   map.addControl(new maplibregl.AttributionControl({compact:true,customAttribution:'<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>'}),'bottom-right');
   map.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right');
   map.touchZoomRotate.disableRotation();
   map.on('error',()=>{if(tripMapInstance===map)tripMapNotice(widget,'Map unavailable right now. Trip details still update above.');});
   map.on('idle',()=>{if(tripMapInstance===map)tripMapNotice(widget,'');});
  }
  tripMapInstance.resize();
  const home=trip.home||null,arrived=tripArrived(trip),key=[trip.latitude,trip.longitude,home?.latitude,home?.longitude,arrived].join('|');if(key===tripMapPositionKey)return;
  for(const marker of tripMapMarkers)marker.remove();tripMapMarkers=[];const points=[];
  function add(position,isHome){const point=[position.longitude,position.latitude];points.push(point);tripMapMarkers.push(new maplibregl.Marker({element:illustratedTripMarker(isHome,arrived),anchor:'bottom'}).setLngLat(point).addTo(tripMapInstance));}
  if(home||arrived)add(home||trip,true);if(!arrived)add(trip,false);
  const bounds=new maplibregl.LngLatBounds(points[0],points[0]);for(const point of points)bounds.extend(point);
  tripMapInstance.fitBounds(bounds,{padding:{top:110,bottom:45,left:70,right:70},maxZoom:15,duration:0});tripMapPositionKey=key;
 }catch(e){tripMapVectorFailed=true;destroyTripMap();updateFallbackTripMap(widget,trip);}
}
function updateFallbackTripMap(widget,trip){const element=widget.querySelector('.trip-map');if(!element){destroyTripMap();return;}if(tripMapElement!==element)destroyTripMap();if(typeof L==='undefined'||!L.map||!L.tileLayer){element.textContent='Map unavailable';tripMapNotice(widget,'Trip details still update above.');return;}
 try{if(!tripMapInstance){element.textContent='';tripMapElement=element;tripMapInstance=L.map(element,{zoomControl:true,attributionControl:true,scrollWheelZoom:false});const layer=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'}).addTo(tripMapInstance);if(layer.on){layer.on('tileerror',()=>{if(tripMapElement===element)tripMapNotice(widget,'Map image unavailable. Trip details still update above.');});layer.on('tileload',()=>{if(tripMapElement===element)tripMapNotice(widget,'');});}tripMapNotice(widget,'');}
  tripMapInstance.invalidateSize({pan:false});const home=trip.home||null,arrived=tripArrived(trip),key=[trip.latitude,trip.longitude,home?.latitude,home?.longitude,arrived].join('|');if(key===tripMapPositionKey)return;for(const marker of tripMapMarkers)marker.remove();tripMapMarkers=[];const points=[];
  if(home||arrived){const position=home||trip,point=[position.latitude,position.longitude];points.push(point);tripMapMarkers.push(L.marker(point,{icon:tripMarkerIcon('home',arrived),title:arrived?'Dad is home':'Home',alt:'Home'}).addTo(tripMapInstance));}
  if(!arrived){const point=[trip.latitude,trip.longitude];points.push(point);tripMapMarkers.push(L.marker(point,{icon:tripMarkerIcon('car'),title:'Dad’s last shared position',alt:'Dad'}).addTo(tripMapInstance));}
  tripMapInstance.fitBounds(points,{padding:[40,40],maxZoom:16,animate:false});tripMapPositionKey=key;
 }catch(e){destroyTripMap();element.textContent='Map unavailable';tripMapNotice(widget,'Trip details still update above.');}
}
function syncTripWidget(){const trip=activeTrip(),widget=document.querySelector('[data-home-widget="trip"]');if(!trip){destroyTripMap();if(widget)widget.remove();return;}if(widget){const values={'[data-trip-eta]':tripEtaText(trip),'[data-trip-updated]':tripUpdatedText(trip),'[data-trip-title]':tripArrived(trip)?'Dad is home':'Dad is on the way','[data-trip-icon]':tripArrived(trip)?'🏡':'🚙','[data-trip-caption]':tripArrived(trip)?'Arrival shared':'Last shared position'};for(const [selector,value]of Object.entries(values)){const element=widget.querySelector(selector);if(element)element.textContent=value;}widget.querySelector('.trip-card')?.classList.toggle('trip-arrived',tripArrived(trip));updateTripMap(widget,trip);return;}destroyTripMap();if(typeof tab!=='undefined'&&tab==='today'&&!document.querySelector('#modal')?.open&&!homeLayoutDragging&&!busy)render();}
function canRevealNewTrip(){return location.hostname==='127.0.0.1'&&!document.hidden&&typeof tab!=='undefined'&&tab==='today'&&!document.querySelector('#modal')?.open&&!homeLayoutDragging&&!busy&&!document.querySelector('.slideshow')&&!!activeTrip();}
function revealNewTrip(){if(!canRevealNewTrip())return;requestAnimationFrame(()=>{if(canRevealNewTrip())document.querySelector('[data-home-widget="trip"]')?.scrollIntoView({block:'center',inline:'nearest'});});}
async function pollSharedTrip(){if(!tripAllowed()){sharedTrip=null;syncTripWidget();return;}if(tripPolling||document.hidden)return;tripPolling=true;try{const previous=activeTrip(),result=await api('/api/trip');sharedTrip=validTrip(result.trip)?result.trip:null;tripFetchFailed=false;if(sharedTrip&&(!previous||previous.updatedAt!==sharedTrip.updatedAt)&&location.hostname==='127.0.0.1'&&typeof wakeDisplay==='function'&&document.querySelector('.slideshow')?.getAttribute('aria-label')==='Photo screensaver')wakeDisplay();syncTripWidget();if(sharedTrip&&!previous)revealNewTrip();}catch(e){tripFetchFailed=true;if(e.status===401||e.status===403||/sign in|access required|forbidden|unauthorized/i.test(e.message||''))sharedTrip=null;syncTripWidget();}finally{tripPolling=false;}}
async function dismissSharedTrip(){if(typeof cloudUser==='undefined'||!cloudUser||!['admin','family'].includes(cloudUser.role))return;try{await api('/api/trip/dismiss',{});sharedTrip=null;syncTripWidget();toast('Trip dismissed.');}catch(e){toast(e.message);}}
setInterval(pollSharedTrip,10000);
setInterval(()=>{if(sharedTrip&&!validTrip(sharedTrip)){sharedTrip=null;syncTripWidget();}else if(activeTrip())syncTripWidget();},1000);
document.addEventListener('DOMContentLoaded',pollSharedTrip);
document.addEventListener('visibilitychange',()=>{syncTripWidget();if(!document.hidden)pollSharedTrip();});
