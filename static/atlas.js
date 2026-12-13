// OpenMapTiles vector data. Labels, roads and green space are styled separately.
function atlasStyle(){
 const layers=[{id:'land',type:'background',paint:{'background-color':'#f3f2ef'}}]
 function add(id,source,type,paint,filter,layout={},minzoom=0){
  layers.push({id,source:'city','source-layer':source,type,paint,layout,minzoom,...(filter?{filter}:{})})
 }
 const match=(...types)=>['in','class',...types]
 add('forests','landcover','fill',{'fill-color':'#bce5ae'},match('wood','grass','scrub'))
 add('green','landuse','fill',{'fill-color':'#c7edb9'},match('park','recreation_ground','cemetery','grass','garden','village_green'))
 add('parks','park','fill',{'fill-color':'#bdecaf','fill-opacity':.76})
 add('hospital','landuse','fill',{'fill-color':'#ffe2df'},match('hospital'))
 add('schools','landuse','fill',{'fill-color':'#f8e9d4'},match('school','university'))
 add('sea','water','fill',{'fill-color':'#93d5fa'})
 add('river','waterway','line',{'line-color':'#93d5fa','line-width':2})
 add('building','building','fill',{'fill-color':'#e4e2de','fill-outline-color':'#dedbd8'},null,{},15)
 const width=w=>['interpolate',['exponential',1.5],['zoom'],10,w*.25,13,w,16,w*4,19,w*14]
 const round={'line-cap':'round','line-join':'round'}
 for(const [id,types,w,z] of [['street',['minor','service'],1.6,12],['local',['tertiary','secondary'],3.1,10],['avenue',['primary','trunk','motorway'],5,7]]){
  const filter=['all',match(...types),['!=','brunnel','tunnel']]
  add(id+'-edge','transportation','line',{'line-color':'#d8d6d1','line-width':width(w+.95)},filter,round,z)
  add(id,'transportation','line',{'line-color':'#fff','line-width':width(w)},filter,round,z)
 }
 function names(id,source,filter,size,color,z,extra={}){
  add(id,source,'symbol',{'text-color':color,'text-halo-color':'rgba(255,255,255,.92)','text-halo-width':1.6},filter,{
   'text-field':['coalesce',['get','name:tr'],['get','name'],''],'text-font':['Noto Sans Regular'],'text-size':size,'text-padding':12,...extra},z)
 }
 names('districts','place',match('suburb','town','city','village'),16,'#484e5a',9)
 names('neighborhoods','place',match('neighbourhood','quarter'),12,'#757c87',12,{'text-transform':'uppercase','text-letter-spacing':.06})
 names('water','water_name',null,15,'#327dab',10)
 names('roads','transportation_name',match('primary','trunk','secondary','motorway'),11,'#7a8089',12,{'symbol-placement':'line','symbol-spacing':410})
 names('places','poi',match('park','garden','stadium'),12,'#398553',13)
 names('streetnames','transportation_name',match('minor','tertiary'),11,'#767d87',15,{'symbol-placement':'line'})
 return {version:8,sources:{city:{type:'vector',url:'https://tiles.openfreemap.org/planet'}},glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',layers}
}
function baseMap(view){
 let vector,loaded=false
 function raster(){
  if(!view.getContainer().isConnected||loaded)return
  loaded=true
  if(vector&&view.hasLayer(vector))view.removeLayer(vector)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>'}).addTo(view)
 }
 try{
  vector=L.maplibreGL({style:atlasStyle(),padding:.05,attributionControl:false})
  vector.addTo(view)
  view.attributionControl.addAttribution('<a href="https://openfreemap.org">OpenFreeMap</a> · <a href="https://openmaptiles.org">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>')
  const gl=vector.getMaplibreMap()
  gl.on('sourcedata',e=>{if(e.tile&&e.tile.state==='loaded')loaded=true})
  const timeout=setTimeout(raster,12000)
  view.once('unload',()=>clearTimeout(timeout))
 }catch(e){console.warn(e);raster()}
}
