// Keep native form values and constraint validation. The floating list is portalled
// to the body so table, map and sticky panel overflow never clips its options.
(()=>{
 const selector='select,input[type=date],input[type=datetime-local]'
 let menu,anchor,calendar,dateField,active,typed='',typing
 const pad=n=>String(n).padStart(2,'0')
 const make=(tag,cls,content)=>{
  const node=document.createElement(tag)
  node.className=cls
  if(content!=null)node.textContent=content
  return node
 }
 function place(panel,field,width){
  const r=field.getBoundingClientRect()
  panel.style.width=Math.min(innerWidth-20,Math.max(width,r.width))+'px'
  const h=panel.offsetHeight
  const above=innerHeight-r.bottom<h+14 && r.top>innerHeight-r.bottom
  const x=Math.min(innerWidth-panel.offsetWidth-10,Math.max(10,r.left))
  panel.style.left=x+'px'
  panel.style.top=Math.max(8,Math.min(innerHeight-h-8,above?r.top-h-6:r.bottom+6))+'px'
  panel.style.transformOrigin=above?'bottom':'top'
 }
 function closeMenu(){
  if(!menu)return
  anchor.setAttribute('aria-expanded','false')
  anchor.removeAttribute('aria-controls')
  anchor.removeAttribute('aria-activedescendant')
  menu.remove()
  menu=anchor=null
  typed=''
 }
 function closeDate(){
  closeMenu()
  calendar?.remove()
  calendar=dateField=null
 }
 function highlight(index){
  if(!menu)return
  const rows=menu.children
  active=Math.min(rows.length-1,Math.max(0,index))
  if(active<0)return
  menu.querySelector('.highlight')?.classList.remove('highlight')
  const row=rows[active]
  row.classList.add('highlight')
  anchor.setAttribute('aria-activedescendant',row.id)
  const top=active*row.offsetHeight
  menu.scrollTop=Math.max(top+row.offsetHeight-menu.clientHeight,Math.min(top,menu.scrollTop))
 }
 function commit(i){
  const field=anchor
  if(!field||!field.options[i]||field.options[i].disabled)return
  const changed=field.selectedIndex!==i
  field.selectedIndex=i
  closeMenu()
  field.focus({preventScroll:true})
  if(changed){
   field.dispatchEvent(new Event('input',{bubbles:true}))
   field.dispatchEvent(new Event('change',{bubbles:true}))
  }
 }
 function choose(field){
  if(field.disabled)return
  if(anchor===field){closeMenu();return}
  closeMenu()
  if(!calendar?.contains(field))closeDate()
  anchor=field
  menu=make('div','apple-menu')
  menu.id='choice-list'
  menu.role='listbox'
  menu.setAttribute('aria-label',field.getAttribute('aria-label')||field.name||'Options')
  field.setAttribute('aria-controls',menu.id)
  field.setAttribute('aria-expanded','true')
  field.focus({preventScroll:true})
  for(const option of field.options){
   const row=make('div','choice')
   row.id='choice-'+option.index
   row.role='option'
   row.setAttribute('aria-selected',String(option.selected))
   row.title=option.text
   row.append(make('span','',option.text),make('b','',option.selected?'✓':''))
   row.onclick=()=>commit(option.index)
   menu.append(row)
  }
  menu.onmousedown=e=>e.preventDefault()
  document.body.append(menu)
  const compact=field.id==='speed'||calendar?.contains(field)
  place(menu,field,compact?112:Math.min(420,Math.max(220,...Array.from(field.options,o=>o.text.length*7.6+52))))
  highlight(field.selectedIndex)
 }
 function button(text,action,label){
  const el=make('button','',text)
  el.type='button'
  el.onclick=action
  if(label)el.setAttribute('aria-label',label)
  return el
 }
 function calendarFor(field){
  if(dateField===field){closeDate();return}
  closeDate()
  dateField=field
  const time=field.type==='datetime-local'
  const now=new Date().toLocaleString('sv-SE',{timeZone:'Europe/Istanbul'})
  const source=field.value||now
  let [year,month,day]=source.slice(0,10).split('-').map(Number)
  let date=source.slice(0,10)
  calendar=make('div','apple-calendar')
  calendar.role='dialog'
  calendar.setAttribute('aria-label','Select date')
  const head=make('div','flex'), grid=make('div','calendar-grid')
  const title=make('b','')
  const draw=()=>{
   const first=new Date(year,month-1,1)
   title.textContent=first.toLocaleDateString('en-GB',{month:'long',year:'numeric'})
   grid.replaceChildren(...['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=>make('small','',d)))
   for(let i=0;i<(first.getDay()+6)%7;i++)grid.append(make('span',''))
   for(let i=1;i<=new Date(year,month,0).getDate();i++){
    const key=year+'-'+pad(month)+'-'+pad(i)
    const el=button(i,()=>{date=key;if(time)draw();else save()})
    el.classList.toggle('picked',key===date)
    grid.append(el)
   }
  }
  function step(n){
   const next=new Date(year,month-1+n,1)
   year=next.getFullYear();month=next.getMonth()+1
   draw();place(calendar,field,305)
  }
  const hour=make('select',''),minute=make('select','')
  function save(){
   field.value=date+(time?'T'+hour.value+':'+minute.value:'')
   closeDate()
   field.dispatchEvent(new Event('input',{bubbles:true}))
   field.dispatchEvent(new Event('change',{bubbles:true}))
   field.focus({preventScroll:true})
  }
  head.append(button('‹',()=>step(-1),'Previous month'),title,button('›',()=>step(1),'Next month'))
  calendar.append(head,grid)
  if(time){
   for(const [el,n,label,from] of [[hour,24,'Hour',11],[minute,60,'Minute',14]]){
    el.setAttribute('aria-label',label)
    for(let i=0;i<n;i++)el.add(new Option(pad(i),pad(i)))
    el.value=source.slice(from,from+2)
   }
   const footer=make('div','calendar-time')
   footer.append(hour,':',minute,button('Done',save))
   calendar.append(footer)
  }
  draw()
  document.body.append(calendar)
  place(calendar,field,305)
  calendar.querySelector('.picked')?.focus({preventScroll:true})
 }
 function dismiss(e){
  if(menu&&!menu.contains(e.target)&&e.target!==anchor)closeMenu()
  if(calendar&&!calendar.contains(e.target)&&e.target!==dateField&&!menu?.contains(e.target))closeDate()
 }
 document.addEventListener('pointerdown',dismiss,true)
 // Mobile WebKit can trigger the system wheel before the synthetic click.
 let tap
 document.addEventListener('touchstart',e=>{
  const t=e.touches[0]
  tap=e.touches.length===1&&e.target.matches(selector)?[t.clientX,t.clientY]:null
 },{capture:true,passive:true})
 document.addEventListener('touchend',e=>{
  const t=e.changedTouches[0],field=e.target
  if(!tap||!e.cancelable||!field.matches(selector)||Math.hypot(t.clientX-tap[0],t.clientY-tap[1])>8)return
  tap=null
  e.preventDefault()
  if(field.tagName==='SELECT')choose(field)
  else calendarFor(field)
 },{capture:true,passive:false})
 document.addEventListener('mousedown',e=>{if(e.target.matches(selector))e.preventDefault()},true)
 document.addEventListener('click',e=>{
  const field=e.target
  if(!field.matches(selector))return
  e.preventDefault()
  if(field.tagName==='SELECT')choose(field)
  else calendarFor(field)
 },true)
 document.addEventListener('keydown',e=>{
  const f=e.target
  if(e.key==='Escape'&&(menu||calendar)){
   e.preventDefault()
   if(menu)closeMenu()
   else{const prev=dateField;closeDate();prev?.focus({preventScroll:true})}
   return
  }
  if(e.key==='Tab'){closeMenu();return}
  if(!f.matches(selector)||e.ctrlKey||e.metaKey)return
  const key=e.key
  if(f.tagName!=='SELECT'){
   if(['Enter',' ','ArrowDown'].includes(key)){e.preventDefault();calendarFor(f)}
   return
  }
  if(!['ArrowDown','ArrowUp','Home','End','Enter',' ','PageDown','PageUp'].includes(key)&&key.length!==1)return
  e.preventDefault()
  if(!menu){choose(f);if(key.length>1||key===' ')return}
  if(key==='Enter'||key===' '){commit(active);return}
  const targets={ArrowDown:active+1,ArrowUp:active-1,Home:0,End:f.length-1,PageDown:active+5,PageUp:active-5}
  if(key in targets)highlight(targets[key])
  else{
   typed+=key.toLocaleLowerCase('tr')
   clearTimeout(typing);typing=setTimeout(()=>typed='',650)
   const index=Array.from(f.options).findIndex(o=>o.text.toLocaleLowerCase('tr').startsWith(typed))
   if(index>=0)highlight(index)
  }
 },true)
 document.addEventListener('scroll',e=>{
  if(menu?.contains(e.target))return
  if(calendar?.contains(e.target)){closeMenu();return}
  closeDate()
 },true)
 window.addEventListener('resize',closeDate)
 new MutationObserver(()=>{
  if(anchor&&!anchor.isConnected)closeMenu()
  if(dateField&&!dateField.isConnected)closeDate()
 }).observe(document.body,{childList:true,subtree:true})
})()
