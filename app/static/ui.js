const $=s=>document.querySelector(s), main=$('main')
const paths=[
'M8 5h9a4 4 0 0 1 0 8H7a3 3 0 0 0 0 6h9 M8 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
'M4 17V6Q4 3 8 3H16Q20 3 20 6V17Q20 20 17 20H7Q4 20 4 17M4 13H20M4 7H20M7 16h1m8 0h1M7 20v2m10-2v2',
'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M9 15l2 2 4-4',
'M15 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21q0-7 8-7t8 7M18 4q5 3 0 6m1 4q3 1 3 6',
'M4 20V10h3v10zM11 20V3h3v17zM18 20V7h3v13z',
'M3 7h17l-4-4m5 14H4l4 4','M20 10a8 8 0 1 0 0 5M20 4v6h-6','M6 9l6 6 6-6','M12 20V4m-7 7 7-7 7 7','M12 4v16m-7-7 7 7 7-7','M5 12h14M12 5v14','M5 12h14','M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6']
const icon=i=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[i]+'"/></svg>'
const pages=['Routes & stops','Fleet','Trip planning','Passenger counts','Demand & analytics','Bus allocation']
const short=['Routes','Fleet','Trips','Counts','Insights','Assign']
const mobile=matchMedia('(max-width:760px)')
function nav(){
 $('nav').innerHTML=pages.map((x,i)=>`<button data-go="${i}" class="${page===i?'chosen':''}">${icon(i)}${mobile.matches?short[i]:x}</button>`).join('')
}
$('#logo').innerHTML=icon(1)
$('#refresh').innerHTML=icon(6)
const clock=()=>$('time').textContent=new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Istanbul'})
clock();setInterval(clock,10000)
const esc=v=>String(v??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt=v=>v?v.slice(0,16).replace('T',' '):'—'
const pct=v=>v==null?'No count':Number(v).toLocaleString('en-GB')+'%'
const status=['Active','Maintenance','Inactive','Unknown']
const periods={AM_PEAK:'Morning · 06–10',MIDDAY:'Midday · 10–16',PM_PEAK:'Evening · 16–20',NIGHT:'Night · 20–24'}
let historyRows=[]
let page=0,seq=0,rid,bid,tid,map,routes,buses,trips,timer
const route=id=>routes.find(r=>r.route_id==id)
const plate=id=>buses.find(b=>b.bus_id==id)?.registration_number
const code=id=>esc(route(id)?.route_number)
const options=(rows,key,title,val)=>rows.map(r=>`<option value="${esc(key(r))}" ${key(r)==val?'selected':''}>${esc(title(r))}</option>`).join('')||'<option value="">No records</option>'
const choose=(name,label,opts)=>`<label>${label}<select required name="${name}">${opts}</select></label>`
const enums=(name,label,list)=>choose(name,label,options(list,x=>x,x=>x))
const routeOpts=id=>options(routes,r=>r.route_id,r=>r.route_number+' · '+r.route_name,id)
const line=()=>choose('route_id','Route',routeOpts(rid))
const busTypes=new Map([['Solo','Standard'],['Körüklü','Articulated'],['Midibüs','Midibus'],['Minibüs','Minibus'],['Çift katlı','Double-decker']])
const busType=value=>busTypes.get(value)??value
const bus=()=>choose('bus_id','Bus',options(buses,b=>b.bus_id,b=>b.registration_number+' · '+busType(b.bus_type),bid))
const input=(name,label,type='datetime-local',min=0,val='')=>`<label>${label}<input required name="${name}" type="${type}" value="${esc(val)}" ${type==='number'?'min='+min:''}></label>`
const form=(url,label,fields)=>`<section><form novalidate data-url="/${url}">${fields}<button class="primary">${label}</button><output role="alert"></output></form></section>`
const stats=rows=>'<div class="stats">'+rows.map(([k,v])=>`<div class="metric"><span>${k}</span><b>${esc(v)}</b></div>`).join('')+'</div>'
const tag=v=>'<span class="tag">'+esc(v)+'</span>'
const table=(title,headers,rows)=>`<section><h2>${title}</h2>${rows.length?'<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((c,i)=>'<td data-title="'+headers[i]+'">'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p>No records</p>'}</section>`
async function api(url,data,method='POST'){
 const headers={'Content-Type':'application/json'}
 if(new URLSearchParams(location.search).get('operator')!=='1')headers['X-Panel-View']='guest'
 const res=await fetch(url,data?{method,headers,body:JSON.stringify(data)}:{})
 const json=await res.json().catch(()=>null)
 if(res.status===401)throw Error('Operator sign-in required')
 if(!res.ok||json===null){
 const d=json?.detail
 throw Error(Array.isArray(d)?d.map(x=>x.msg).join(', '):d||'Server unavailable. Check the MySQL connection.')
 }
 return json
}
function notify(msg){clearTimeout(timer);$('#toast').textContent=msg;timer=setTimeout(()=>$('#toast').textContent='',4000)}
const flow=id=>api('/routes/'+id+'/stop-flow')
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)')
let overlays,switching=false
function skeleton(screen){
 const blocks=(n,kind='')=>`<div class="bones ${kind}">${'<i></i>'.repeat(n)}</div>`
 const title=blocks(1,'title')
 const rows=blocks(8,'rows')
 const charts=blocks(4,'cards')
 const forms=blocks([0,5,6,5,4,6][screen],'fields')
 const body=[title+blocks(1,'line')+blocks(2,'cards')+rows,
  title+forms+rows,title+forms+rows,title+forms+blocks(3,'cards'),
  title+charts+forms+blocks(5,'bars'),title+forms+rows][screen]
 return `<div class="skeleton ${screen===0?'map-loading':''}" role="status" aria-label="Loading data" aria-busy="true"><section>${body}</section></div>`
}
function easeTo(view,center,zoom,duration){
 view.stop()
 if(reduceMotion.matches)view.setView(center,zoom,{animate:false})
 else view.flyTo(center,zoom,{duration})
}
function zoomStep(view,step,point){
 const zoom=Math.min(19,Math.max(4,view.getZoom()+step))
 if(Math.abs(view.getZoom()-zoom)<.005)return
 const loc=point?view.containerPointToLatLng(point):view.getCenter()
 const anchor=point||view.getSize().divideBy(2)
 const center=view.unproject(view.project(loc,zoom).subtract(anchor.subtract(view.getSize().divideBy(2))),zoom)
 easeTo(view,center,zoom,point ? .26 : .36)
}
function attachWheel(view){
 let queued=0,frame=0,cursor
 const element=view.getContainer()
 function wheel(e){
  if(e.ctrlKey||!e.deltaY)return
  e.preventDefault()
  cursor=view.mouseEventToContainerPoint(e)
  const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?300:1)
  queued=Math.max(-.7,Math.min(.7,queued-dy*.004))
  if(frame)return
  frame=setTimeout(()=>{
   if(view===map)zoomStep(view,queued,cursor)
   queued=frame=0
  },70)
 }
 element.addEventListener('wheel',wheel,{passive:false})
 view.once('unload',()=>{clearTimeout(frame);element.removeEventListener('wheel',wheel)})
}
async function switchLine(id){
 if(id===rid&&!switching)return
 const token=++seq
 switching=true
 $('.panel').setAttribute('aria-busy','true')
 const list=trips.filter(t=>t.route_id===id)
 const chosen=tracked(id)||list.find(t=>t.trip_status==='In Progress')||list.find(t=>t.trip_status==='Completed')||list[0]
 try{
  const data=await api('/routes/'+id+'/stop-flow'+(chosen?'?trip_id='+chosen.trip_id:''))
  if(token!==seq)return
  rid=id;tid=chosen?.trip_id;bid=chosen?.bus_id;follow=true
  explorer(data.stops_flow,data.selected_bus,data.geometry,data.completed)
 }catch(e){
  if(token===seq){$('#route').value=rid;notify(e.message)}
 }finally{
  if(token===seq){switching=false;$('.panel')?.removeAttribute('aria-busy')}
 }
}
function explorer(stops,selected,geometry,completed){
 const r=route(rid)
 const label=s=>s.stop_name.toLocaleLowerCase('tr').replace(/(^|[ -])\p{L}/gu,c=>c.toLocaleUpperCase('tr'))
 const last=selected?.location_label
 const departures=trips.filter(t=>t.route_id==rid)
 const states={'In Progress':'In progress',Completed:'Completed',Scheduled:'Scheduled',Cancelled:'Cancelled',Unknown:'Unknown','Archived':'Past count'}
 const trip=departures.find(t=>t.trip_id==tid)
 const existing=!!map
 const content=`<div id="map"></div><section class="panel"><div class="pad">
 <h1>Routes & stops</h1>
 <div class="route"><b class="badge">${code(rid)}</b><span>${esc(r.route_name.replace(r.route_number, "").trim()||r.route_name)}</span>${icon(7)}<select aria-label="Select route" id="route">${routeOpts(rid)}</select></div>
 <div class="flex"><b>Route totals</b><small>Completed trips</small></div>
 ${stats([[icon(8)+' Boardings',completed.boardings??'—'],[icon(9)+' Alightings',completed.alightings??'—']])}
 <div class="flex"><b>Trip</b><small id="tripState">${esc(states[trip?.trip_status]||'No trip')}</small></div>
 <select id="departure" aria-label="Select trip">${sim.trips.length?'<option value="follow">Follow simulation</option>':''}${options(departures,t=>t.trip_id,t=>fmt(t.departure_time)+' · '+plate(t.bus_id),tid)}</select>
 <div id="currentCounts"></div><div class="columns"><i></i><span>Stop</span>On <span style="text-align:center">Off</span>Load</div></div>
 <div class="list">${stops.map((s,i)=>`<button class="stop"><i>${s.stop_order}</i><span>${esc(label(s))}</span><b class="green">${s.trip_boardings??'—'}</b><b class="orange">${s.trip_alightings??'—'}</b><b>${s.cumulative_passenger_load??'—'}</b></button>`).join('')||'No stops'}</div>
 <div class="pad foot"><button class="primary" data-go="2">${icon(2)} Plan trip</button></div></section>
 <div class="tools"><button aria-label="Zoom in">${icon(10)}</button><button aria-label="Zoom out">${icon(11)}</button><button aria-label="Fit route">${icon(12)}</button></div>
 <div class="legend">${icon(1)}<b>${esc(selected?.registration_number)}</b> · ${last?'Last count · '+selected.current_passengers+' passengers':trip?'No count':'No trip'}</div>`
 if(existing){
  const next=document.createElement('template')
  next.innerHTML=content
  const panel=$('.panel')
  panel.replaceChildren(...next.content.querySelector('.panel').childNodes)
  panel.scrollTop=0
  panel.removeAttribute('aria-busy')
  overlays.clearLayers()
 }else{
  main.innerHTML=content
  map=L.map('map',{zoomAnimation:false,zoomControl:false,zoomSnap:0,minZoom:4,maxZoom:19,scrollWheelZoom:false})
  map.attributionControl.setPrefix(false)
  overlays=L.layerGroup().addTo(map)
  attachWheel(map)
 }
 $('#route').onchange=e=>switchLine(Number(e.target.value))
 $('#departure').onchange=e=>{
  if(switching){e.target.value=tid;return}
  follow=e.target.value==='follow'
  const target=follow?tracked(rid):trips.find(t=>t.trip_id==e.target.value)
  if(target){tid=target.trip_id;bid=target.bus_id;refreshLive(++seq).catch(e=>notify(e.message))}
 }
 const points=stops.map(s=>s.latitude!=null&&s.longitude!=null?[+s.latitude,+s.longitude]:null)
 const valid=points.filter(Boolean)
 if(!valid.length){
  map.setView([41.04,29],11)
  if(!existing)baseMap(map)
  notify('No map coordinates');return
 }
 const fit=(animated=true)=>{
  const padding={paddingTopLeft:mobile.matches?[35,145]:[Math.min(475,innerWidth*.52),195],
   paddingBottomRight:mobile.matches?[62,86]:[100,110],maxZoom:16}
  if(animated&&!reduceMotion.matches)map.flyToBounds(valid,{...padding,duration:.78})
  else map.fitBounds(valid,{...padding,animate:false})
 }
 fit(existing)
 if(!existing)baseMap(map)
 const controls=document.querySelectorAll('.tools button')
 controls[0].onclick=()=>zoomStep(map,.75)
 controls[1].onclick=()=>zoomStep(map,-.75)
 controls[2].onclick=()=>fit()
 let journey
 if(geometry){
  journey=new Journey(geometry.coordinates).addTo(overlays)
 }else{
  $('.route').insertAdjacentHTML('afterend','<small>Road geometry unavailable</small>')
 }
 const rows=document.querySelectorAll('.stop')
 points.forEach((pt,i)=>{
 const s=stops[i]
 if(!pt){rows[i].disabled=true;return}
 const end=i===0||i===points.length-1
 const size=end?19:12
 const marker=L.marker(pt,{title:label(s),icon:L.divIcon({className:'stop-dot',iconSize:[size,size]})}).addTo(overlays)
 const focus=()=>{rows.forEach(x=>x.classList.remove('current'));rows[i].classList.add('current');rows[i].scrollIntoView({block:'nearest',behavior:'smooth'})}
 marker.on('click',focus)
 rows[i].onclick=()=>{
  focus()
  const zoom=Math.max(map.getZoom(),15)
  const offset=mobile.matches?L.point(0,-35):L.point(-190,0)
  const center=map.unproject(map.project(pt,zoom).add(offset),zoom)
  easeTo(map,center,zoom,.68)
  marker.openTooltip()
 }
 marker.bindTooltip(esc(label(s)),{permanent:end,direction:end?(i||mobile.matches?'right':'left'):'auto',offset:[i||mobile.matches?10:-10,0]})
 })
 let pin
 refreshMap=(data)=>{
  const bus=data.selected_bus
  const current=trips.find(t=>t.trip_id===tid)
  const name=bus?.location_label
  const values=data.stops_flow.filter(s=>s.trip_boardings!=null)
  const sum=key=>values.reduce((total,s)=>total+s[key],0)
  const metrics=document.querySelectorAll('.panel .metric b')
  metrics[0].textContent=data.completed.boardings??'—'
  metrics[1].textContent=data.completed.alightings??'—'
  $('#tripState').textContent=follow&&sim.phase==='running'?'Auto-follow':states[current?.trip_status]||'No trip'
  $('#departure').value=tid
  $('#currentCounts').textContent=values.length?
   'Boardings '+sum('trip_boardings')+'   ·   Alightings '+sum('trip_alightings')+'   ·   Occupancy '+pct(bus.occupancy_percentage):
   current?.trip_status==='Scheduled'?'Trip has not started':'No count'
  rows.forEach((row,i)=>{
   const s=data.stops_flow[i]
   const cells=row.querySelectorAll('b')
   cells[0].textContent=s.trip_boardings??'—'
   cells[1].textContent=s.trip_alightings??'—'
   cells[2].textContent=s.cumulative_passenger_load??'—'
   row.classList.toggle('latest',!!name&&s===values[values.length-1])
  })
  $('.legend').innerHTML=icon(1)+'<b>'+esc(bus?.registration_number)+'</b> · '+(name?'Last count · '+bus.current_passengers+' passengers':current?'No count':'No trip')
  const simulated=sim.trips.find(t=>t.trip_id===tid)
  if(!name){
   if(pin)overlays.removeLayer(pin)
   pin=null
   journey?.sync(simulated,sim,null)
   return
  }
  const pt=[+bus.latitude,+bus.longitude]
  const moving=journey&&simulated?.stop_times
  const tip=moving?'Simulation · '+esc(bus.registration_number):'<small>Last counted stop</small><br>'+esc(label({stop_name:name}))
  const popup='Last count · '+esc(name)
  if(!pin){
   pin=L.marker(pt,{zIndexOffset:2000,icon:L.divIcon({className:'pin',html:icon(1),iconSize:[38,38]})}).addTo(overlays)
   pin.bindTooltip(tip,{permanent:true,direction:'top',offset:[0,-19],className:'dark'}).bindPopup(popup)
  }else{
   if(!moving)pin.setLatLng(pt)
   pin.setTooltipContent(tip).setPopupContent(popup)
  }
  journey?.sync(simulated,sim,pin)
 }
 refreshMap({selected_bus:selected,stops_flow:stops,completed})
}
function analysis(d,k,m,f){
 let html=''
 const matching=trips.filter(t=>t.route_id==rid)
 const a=k.kpis
 const stopName=s=>esc(s.stop_name)+(f.stops_flow.some(other=>other.stop_name===s.stop_name&&other.stop_order!==s.stop_order)?' · Stop '+s.stop_order:'')
 const ranked=f?.stops_flow.filter(s=>s.last_recorded_at).sort((a,b)=>b.total_boardings-a.total_boardings).slice(0,5)||[]
 html+='<section>'+stats([['Routes',a.total_routes],['Buses',a.total_buses],['Trips',a.total_trips],['Snapshots',a.demand_snapshots]])+'</section>'
 if(sim.trips.length){
  const rows=sim.trips.filter(t=>t.trip_status==='In Progress')
  html+=table('Simulation · '+(rows.length?'Active routes':'Trips completed'),
   ['Route','Bus','Last counted stop','Passengers','Occupancy',''],
   (rows.length?rows:sim.trips.filter(s=>tracked(s.route_id)?.trip_id===s.trip_id)).map(s=>{
    const trip=trips.find(t=>t.trip_id===s.trip_id)
    return [code(s.route_id),esc(plate(trip?.bus_id)),esc(s.last_stop),s.passengers??'—',pct(s.percentage),`<button data-watch="${s.route_id}">View on map</button>`]
   }))
 }
 html+=form('demand/snapshot','Save snapshot',line()+input('analysis_date','Date','date',0,matching[0]?.departure_time.slice(0,10)||'')+choose('time_period','Period',options(Object.keys(periods),x=>x,x=>periods[x])))
 html+=`<section><div class="flex chartHead"><h2>${code(rid)} · Top stops by boardings</h2><span class="tag">Peak occupancy · ${pct(m.routes.find(x=>x.route_id==rid)?.peak)}</span></div>${ranked.map(s=>`<div class="rank"><div class="flex">${stopName(s)}<b>${s.total_boardings}</b></div><progress max="${ranked[0].total_boardings||1}" value="${s.total_boardings}"></progress></div>`).join('')||'<p>No count</p>'}</section>`
 html+=table('Demand snapshots',['Route','Date','Period','Total boardings','Average occupancy'],d.filter(x=>x.route_id==rid).map(x=>[code(x.route_id),x.analysis_date,esc(periods[x.time_period]||x.time_period),x.average_occupancy==null?'No count':x.passenger_demand,pct(x.average_occupancy)]))
  return html
}
async function load(next=page){
 switching=false;page=next;nav();refreshMap=null
 const token=++seq
 if(page!==0||!map){
  if(map){map.stop();map.remove();map=null;overlays=null}
  main.innerHTML=skeleton(page)
 }
 try{
 const [r,b,t]=await Promise.all(['/routes','/buses','/trips'].map(url=>api(url)))
 if(token!==seq)return
 routes=r;buses=b;trips=t
 rid=route(rid)?.route_id??routes[0]?.route_id
 if(sim.trips.length){
  for(const item of t){
   if(item.trip_status==='In Progress'&&!sim.trips.some(s=>s.trip_id===item.trip_id)&&item.departure_time.slice(0,10)<sim.sim_time.slice(0,10))item.trip_status='Archived'
  }
 }
 const matching=t.filter(x=>x.route_id==rid)
 if(!page){
 if(!rid){main.innerHTML='<section>No routes</section>';return}
 const chosen=(follow&&tracked(rid))||matching.find(t=>t.trip_id==tid)||matching.find(t=>t.trip_status==='In Progress')||matching.find(t=>t.trip_status==='Completed')||matching[0]
 tid=chosen?.trip_id;bid=chosen?.bus_id
 const data=await api('/routes/'+rid+'/stop-flow'+(tid?'?trip_id='+tid:''))
 if(token===seq)explorer(data.stops_flow,data.selected_bus,data.geometry,data.completed)
 return
 }
 let html='<h1>'+pages[page]+'</h1>'
 if(page===1){
 const {fleet,history}=await api('/measurements')
 if(token!==seq)return
 historyRows=history
 html+=form('buses','Add bus',input('registration_number','License plate','text')+choose('bus_type','Bus type',options([...new Set([...busTypes.keys(),...b.map(x=>x.bus_type)])],v=>v,busType))+input('capacity','Capacity','number',1)+enums('status','Status',status))
 html+=table('Buses',['License plate','Type','Capacity','Last reading','Last occupancy','Trip average','Status','Actions'],b.map(x=>{
 const m=fleet.find(y=>y.bus_id===x.bus_id)
 const latest=history.find(h=>h.trip_id===m?.trip_id)
 return [esc(x.registration_number),esc(busType(x.bus_type)),x.capacity,fmt(m?.measured_at),pct(m?.percentage),pct(latest?.avg_pct),`<select aria-label="Status ${esc(x.registration_number)}">${options(status,s=>s,s=>s,x.status)}</select>`,`<div class="fleet-actions"><button data-history="${x.bus_id}">History</button><button data-bus="${x.bus_id}">Update</button><output></output></div>`]
 }))
 }
 if(page===2){
 html+=form('trips','Create trip',line()+bus()+input('departure_time','Departure')+input('arrival_time','Arrival')+enums('trip_status','Status',['Scheduled','In Progress','Completed','Cancelled','Unknown']))
 html+=table('Trip schedule',['Route','Bus','Departure','Arrival','Status',''],t.map(x=>[code(x.route_id),esc(plate(x.bus_id)),fmt(x.departure_time),fmt(x.arrival_time),tag(x.trip_status),`<button data-trip="${x.trip_id}">Passenger counts</button>`]))
 }
 if(page===3){
 const trip=(follow&&tracked(rid))||t.find(x=>x.trip_id==tid)||matching.find(x=>x.bus_id==bid)||matching[0]||t[0]
 if(!trip){main.innerHTML=html+'<section>No trips yet. Create a trip first.</section>';return}
 const [f,o]=await Promise.all([flow(trip.route_id),api('/trips/'+trip.trip_id+'/live-occupancy')])
 if(token!==seq)return
 tid=trip.trip_id;rid=trip.route_id;bid=trip.bus_id
 const measured=o.window_reference_time
 const nextTime=measured?new Date(Date.parse(measured.replace(' ','T')+'Z')+120000).toISOString().slice(0,16):trip.departure_time.slice(0,16)
 const pending=f.stops_flow.filter(s=>s.stop_order>(o.last_stop_order||0))
 const sel=choose('trip_id','Trip',options(t,x=>x.trip_id,x=>route(x.route_id).route_number+' · '+plate(x.bus_id)+' · '+fmt(x.departure_time),tid))
 if(sim.trips.some(x=>x.trip_id==tid))html+='<section>'+sel+'</section>'
 else html+=form('passenger-counts','Save count',sel+choose('route_stop_id','Stop',pending.length?options(pending,x=>x.route_stop_id,x=>x.stop_order+' · '+x.stop_name):'<option value="">No remaining stops</option>')+input('boarding_count','Boardings','number')+input('alighting_count','Alightings','number')+input('recorded_at','Recorded at','datetime-local',0,nextTime))
 html+=`<section><div class="flex"><b>${esc(o.bus_registration)}</b>${tag(trip.trip_status)}</div>${stats([['On board',measured?o.current_passengers:'—'],['Capacity',o.bus_capacity],['Occupancy',pct(measured?o.occupancy_percentage:null)]])}${measured?'<progress max="100" value="'+o.occupancy_percentage+'"></progress><p>Last count · '+fmt(measured)+'</p>':''}<br><button data-go="5">Propose allocation ${icon(5)}</button></section>`
 }
 if(page===4){
 const [d,k,m,f]=await Promise.all([api('/demand'),api('/dashboard'),api('/measurements'),rid?flow(rid):null])
 if(token!==seq)return
 html+=analysis(d,k,m,f)
 }
 if(page===5){
 const rows=await api('/allocations')
 html+=form('allocations','Propose allocation',bus()+choose('source_route_id','Source route',routeOpts(rid))+choose('destination_route_id','Destination route',routeOpts(r.find(x=>x.route_id!=rid)?.route_id))+input('effective_from','Start')+input('effective_until','End'))

 html+=table('Allocations',['Bus','Source → Destination','Start','End','Status','Actions'],rows.map(x=>[esc(plate(x.bus_id)),code(x.source_route_id)+' → '+code(x.destination_route_id),fmt(x.effective_from),fmt(x.effective_until),tag(x.allocation_status),x.allocation_status==='Proposed'?`<button data-approve="${x.allocation_id}" title="Reserve the bus without changing the schedule">Approve</button><output></output>`:x.allocation_status==='Approved'?'Reservation':'—']))
 }
 if(token===seq)main.innerHTML=html
 }catch(e){if(token===seq){if(map){map.stop();map.remove();map=null};main.innerHTML='<section role="alert">'+esc(e.message)+'<br><br><button data-go="'+page+'">Try again</button></section>'}}
}
main.onchange=e=>{
 if(e.target.name==='trip_id'){follow=false;tid=+e.target.value;load()}
 if(page===4&&e.target.name==='route_id'){rid=+e.target.value;load()}
}
async function save(button,url,data,method='POST'){
 const output=button.parentElement.querySelector('output')
 output.textContent='';button.disabled=true
 const token=seq
 try{
 const result=await api(url,data,method)
 notify(data.allocation_status==='Approved'?'Reservation approved':'Saved')
 if(token!==seq)return
 if(data.route_id)rid=+data.route_id
 if(data.bus_id)bid=+data.bus_id
 if(url==='/trips'){tid=result.trip_id;follow=false}
 await load()
 }catch(e){output.textContent=e.message;button.disabled=false}
}
main.onsubmit=e=>{
 e.preventDefault()
 const f=e.target
 const invalid=f.querySelector(':invalid')
 if(invalid){
  const label=invalid.labels?.[0]?.firstChild.textContent||'This field'
  f.querySelector('output').textContent=invalid.validity.valueMissing?label+' is required.':
   invalid.type==='number'?'Enter a whole number of at least '+invalid.min+' for '+label+'.':'Check the value for '+label+'.'
  invalid.focus()
  return
 }
 const data=Object.fromEntries(new FormData(f))
 for(const el of f.elements)if(el.type==='datetime-local')data[el.name]=el.value.replace('T',' ')+':00'
 save(f.querySelector('button'),f.dataset.url,data)
}
function showHistory(id){
 const dialog=document.createElement('dialog')
 dialog.className='history'
 dialog.setAttribute('aria-label','Trip history')
 const rows=historyRows.filter(h=>h.bus_id==id)
 dialog.innerHTML=`<div class="flex"><strong>${esc(plate(id))}</strong><button type="button" aria-label="Close">Close</button></div>`+
 table('Trip history',['Departure','Route','Boardings','Avg. occupancy','Peak occupancy',''],rows.map(h=>[
 fmt(h.departure_time),code(h.route_id),h.boardings,pct(h.avg_pct),pct(h.peak_pct),
 `<button data-view="${h.trip_id}">Stops</button>`]))
 dialog.onclick=e=>{
  const button=e.target.closest('button')
  if(!button)return
  dialog.close()
  if(button.dataset.view){
   follow=false;tid=+button.dataset.view
   rid=trips.find(t=>t.trip_id===tid).route_id
   window.scrollTo(0,0)
   load(0)
  }
 }
 dialog.onclose=()=>dialog.remove()
 document.body.append(dialog)
 dialog.showModal()
}
document.onclick=e=>{
 const btn=e.target.closest('button')
 if(!btn)return
 const {go,trip,bus,approve}=btn.dataset
 if(btn.dataset.watch){rid=+btn.dataset.watch;follow=true;tid=null;window.scrollTo(0,0);load(0);return}
 if(btn.dataset.history)showHistory(+btn.dataset.history)
 if(go!=null){if(+go===0)follow=true;window.scrollTo(0,0);load(+go)}
 if(trip){follow=false;tid=+trip;window.scrollTo(0,0);load(3)}
 if(bus)save(btn,'/buses/'+bus,{status:btn.closest('tr').querySelector('select').value},'PATCH')
 if(approve)save(btn,'/allocations/'+approve,{allocation_status:'Approved'},'PATCH')
}
$('#refresh').onclick=()=>load()
mobile.onchange=()=>{nav();if(!page)load()}
let sim={trips:[],phase:'ready'},follow=true,refreshMap=null,requestId=0,busy=false
const tracked=id=>{
 const list=sim.trips.filter(s=>s.route_id==id)
 const target=list.find(s=>s.trip_status==='In Progress')||list.find(s=>s.trip_status==='Completed')
 return target&&trips.find(t=>t.trip_id===target.trip_id)
}
function showClock(){
 const running=sim.phase==='running'
 $('#simbar').hidden=false
 $('#simbar').classList.toggle('active',running)
 $('#simTime').textContent=sim.sim_time.slice(11,19)
 $('#simDate').textContent=sim.sim_time.slice(0,10).split('-').reverse().join('.')
 const active=sim.trips.filter(t=>t.trip_status==='In Progress')
 $('#simInfo').textContent=sim.phase==='ready'?'All routes':sim.phase==='finished'?'Completed':
  active.length+' routes · '+active.reduce((n,t)=>n+Number(t.passengers),0)+' passengers'
 $('#play').textContent=({running:'Pause',paused:'Resume',ready:'Start',finished:'Finished'})[sim.phase]
 $('#speed').value=sim.speed+'×'
 $('#play').disabled=busy||sim.phase==='finished'
 $('#reset').disabled=busy||sim.phase==='ready'
 $('#speed').disabled=busy||sim.phase==='finished'
}
async function refreshLive(token){
 if(!trips||token!==seq||switching)return
 const lookup=new Map(sim.trips.map(t=>[t.trip_id,t]))
 for(const trip of trips){
  const item=lookup.get(trip.trip_id)
  if(item)trip.trip_status=item.trip_status
 }
 if(page===0&&refreshMap){
  const target=follow&&tracked(rid)
  const id=target?.trip_id||tid
  if(!id)return
  const data=await api('/routes/'+rid+'/stop-flow?trip_id='+id)
  if(token!==seq||!refreshMap)return
  tid=id;bid=data.selected_bus?.bus_id
  refreshMap(data)
 }else if(page===2){
  document.querySelectorAll('[data-trip]').forEach(button=>{
   const row=lookup.get(+button.dataset.trip)
   if(row)button.closest('tr').querySelector('.tag').textContent=row.trip_status
  })
 }else if(page===1&&$('tbody')){
  const {fleet,history}=await api('/measurements')
  if(token!==seq)return
  historyRows=history
  document.querySelectorAll('[data-bus]').forEach(button=>{
   const m=fleet.find(x=>x.bus_id==button.dataset.bus)
   if(!m)return
   const c=button.closest('tr').cells
   c[3].textContent=fmt(m.measured_at)
   c[4].textContent=pct(m.percentage)
   c[5].textContent=pct(history.find(h=>h.trip_id===m.trip_id)?.avg_pct)
  })
 }else if(page===3&&lookup.has(tid)&&!$('form')&&$('.stats')){
  const trip=follow&&tracked(rid)
  const id=trip?.trip_id||tid
  const o=await api('/trips/'+id+'/live-occupancy')
  if(token!==seq)return
  tid=id;bid=trips.find(t=>t.trip_id===id).bus_id
  const sel=$('[name=trip_id]')
  if(sel)sel.value=tid
  const card=$('.stats').closest('section')
  card.querySelector('b').textContent=o.bus_registration
  card.querySelector('.tag').textContent=lookup.get(id).trip_status
  const measured=o.window_reference_time
  const cells=card.querySelectorAll('.metric b')
  cells[0].textContent=measured?o.current_passengers:'—'
  cells[1].textContent=o.bus_capacity
  cells[2].textContent=pct(measured?o.occupancy_percentage:null)
  if(measured&&!card.querySelector('progress'))card.querySelector('.stats').insertAdjacentHTML('afterend','<progress max="100"></progress><p></p>')
  if(measured){
   card.querySelector('progress').value=o.occupancy_percentage
   card.querySelector('p').textContent='Last count · '+fmt(measured)
  }
 }else if(page===4&&$('form')){
  // Keep the operator's unsaved snapshot settings during refresh.
  const [d,k,m,f]=await Promise.all([api('/demand'),api('/dashboard'),api('/measurements'),flow(rid)])
  if(token!==seq)return
  const sections=main.querySelectorAll('section')
  const live=document.createElement('div')
  live.innerHTML=analysis(d,k,m,f)
  const updated=live.querySelectorAll('section')
  for(let i=0;i<updated.length;i++){
   if(!sections[i].querySelector('form')){
    const scroll=sections[i].querySelector('.scroll')?.scrollLeft
    updated[i].style.animation='none'
    sections[i].replaceWith(updated[i])
    if(scroll)updated[i].querySelector('.scroll').scrollLeft=scroll
   }
  }
 }
}
async function synchronize(action){
 const id=++requestId
 const old=sim
 const speed=parseInt($('#speed').value,10)
 if(action){busy=true;showClock()}
 try{
  const result=await api('/simulation',action?{action,speed}:undefined)
  if(id!==requestId)return
  result.received=performance.now()
  sim=result
  showClock()
  if(!trips||old.generation!==sim.generation){
   if(old.trips.length||sim.trips.length){tid=bid=null;follow=true}
   await load()
  }else if(sim.phase==='running'||old.phase!==sim.phase){
   await refreshLive(seq)
  }
 }catch(e){
  if(action)notify(e.message)
  else if(!trips)await load()
  $('#simInfo').textContent='Reconnecting…'
 }finally{
  if(action){busy=false;showClock()}
 }
}
$('#play').onclick=()=>synchronize(sim.phase==='running'?'pause':'start')
$('#speed').onchange=()=>synchronize('speed')
$('#reset').onclick=()=>{
 if(confirm('Reset to 17:00 and delete simulated trips, counts and automatic demand snapshots?'))synchronize('reset')
}
async function poll(){
 if(!busy&&!document.hidden)await synchronize()
 setTimeout(poll,sim.phase==='running'?(page===1||page===4?3000:1100):3000)
}
nav()
main.innerHTML=skeleton(0)
poll()
