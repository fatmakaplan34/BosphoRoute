// Keep distance along the road independent of the map's fractional zoom.
class Journey extends L.Layer {
 constructor(segments) {
  super()
  this.vertices=[]
  this.stations=[0]
  this.length=0
  for(const segment of segments){
   for(const [lon,lat] of segment){
    const p=L.CRS.EPSG3857.latLngToPoint(L.latLng(lat,lon),0)
    const prev=this.vertices.at(-1)
    if(prev){
     const step=p.distanceTo(prev)
     if(!step)continue
     this.length+=step
    }
    p.distance=this.length
    this.vertices.push(p)
   }
   this.stations.push(this.length)
  }
  this.progress=this.length
 }
 onAdd(view){
  const pane=view.getPane('journey')||view.createPane('journey')
  pane.style.zIndex=370
  pane.style.pointerEvents='none'
  this.canvas=L.DomUtil.create('canvas','journey',pane)
  this.ctx=this.canvas.getContext('2d')
  this.start=performance.now()
  this.frame()
 }
 getEvents(){return {move:this.draw,resize:this.draw,viewreset:this.draw}}
 onRemove(){
  cancelAnimationFrame(this.raf)
  this.canvas.remove()
 }
 sync(trip,clock,pin){
  const active=trip?.trip_status==='In Progress' && trip.stop_times?.length===this.stations.length
  this.pin=active?pin:null
  if(active){
   this.times=trip.stop_times.map(t=>Date.parse(t+'Z'))
   const stamp=Date.parse(clock.sim_time+'Z')+Math.min(1500,clock.tick_age_us/1000)*clock.speed
   const continuous=this.running&&this.id===trip.trip_id&&clock.phase==='running'&&this.speed===clock.speed
   this.correction=continuous?Math.min(600*clock.speed,this.timeAt(clock.received)-stamp):0
   this.stamp=stamp
   this.received=clock.received
   this.speed=clock.speed
   this.id=trip.trip_id
  }else{
   this.progress=trip?.trip_status==='Scheduled'?0:this.length
  }
  this.active=active
  this.running=active&&clock.phase==='running'&&!reduceMotion.matches
  this.frame()
 }
 timeAt(now){
  const elapsed=Math.max(0,Math.min(2400,now-this.received))
  return this.stamp+elapsed*this.speed+this.correction*Math.max(0,1-elapsed/650)
 }
 frame(){
  cancelAnimationFrame(this.raf)
  const now=performance.now()
  if(this.active){
   const time=this.running?this.timeAt(now):this.stamp
   let i=1
   while(i<this.times.length-1&&this.times[i]<time)i++
   const fraction=Math.min(1,Math.max(0,(time-this.times[i-1])/Math.max(1,this.times[i]-this.times[i-1])))
   this.progress=this.stations[i-1]+fraction*(this.stations[i]-this.stations[i-1])
   if(this.pin)this.pin.setLatLng(L.CRS.EPSG3857.pointToLatLng(this.point(this.progress),0))
  }
  const t=reduceMotion.matches?1:Math.min(1,(now-this.start)/1350)
  this.reveal=this.length*t*t*(3-2*t)
  this.draw()
  if(t<1||(this.running&&now-this.received<2400)){
   this.raf=requestAnimationFrame(()=>this.frame())
  }
 }
 point(distance){
  const v=this.vertices
  let lo=0,hi=v.length-1
  while(hi-lo>1){
   const mid=(lo+hi)>>1
   if(v[mid].distance<distance)lo=mid
   else hi=mid
  }
  const a=v[lo],b=v[hi]
  return b.subtract(a).multiplyBy((distance-a.distance)/(b.distance-a.distance||1)).add(a)
 }
 draw(){
  const map=this._map
  const size=map.getSize(),ratio=Math.min(2,window.devicePixelRatio||1)
  const canvas=this.canvas,ctx=this.ctx
  const origin=map.containerPointToLayerPoint([0,0])
  L.DomUtil.setPosition(canvas,origin)
  if(canvas.width!==Math.round(size.x*ratio)||canvas.height!==Math.round(size.y*ratio)){
   canvas.width=Math.round(size.x*ratio)
   canvas.height=Math.round(size.y*ratio)
   canvas.style.width=size.x+'px'
   canvas.style.height=size.y+'px'
  }
  ctx.setTransform(ratio,0,0,ratio,0,0)
  ctx.clearRect(0,0,size.x,size.y)
  const offset=map.getPixelOrigin().add(origin),scale=map.getZoomScale(map.getZoom(),0)
  ctx.lineCap=ctx.lineJoin='round'
  const path=(from,to)=>{
   const a=this.point(from),b=this.point(to)
   ctx.beginPath()
   ctx.moveTo(a.x*scale-offset.x,a.y*scale-offset.y)
   for(const v of this.vertices){
    if(v.distance>=to)break
    if(v.distance>from)ctx.lineTo(v.x*scale-offset.x,v.y*scale-offset.y)
   }
   ctx.lineTo(b.x*scale-offset.x,b.y*scale-offset.y)
  }
  const stroke=(width,color)=>{
   ctx.lineWidth=width
   ctx.strokeStyle=color
   ctx.stroke()
  }
  if(this.reveal>this.progress){
   // Anchor every dash to the route origin, independent of the bus and reveal.
   // Each whole zoom doubles the spacing. Fade in the midpoints before
   // switching levels so existing marks never slide along the road.
   const zoom=map.getZoom()
   const spacing=15*map.getZoomScale(zoom,Math.floor(zoom))
   const length=6
   const midpoints=Math.max(0,Math.min(1,(spacing-23)/7))
   path(0,this.reveal)
   ctx.save()
   ctx.setLineDash([length,spacing-length])
   const dashes=(shift,opacity)=>{
    ctx.lineDashOffset=length/2+shift
    ctx.globalAlpha=opacity
    stroke(8,'#ffffffda')
    stroke(5,'#388cff')
   }
   dashes(0,1)
   if(midpoints>0)dashes(spacing/2,midpoints)
   ctx.restore()
  }
  // The wider continuous stroke covers all marks behind the vehicle.
  const end=Math.min(this.progress,this.reveal)
  if(end>0){
   path(0,end)
   stroke(11,'white')
   stroke(8,'#0056d8')
   stroke(5,'#1485ff')
  }
 }
}
