'use strict';
const $ = id => document.getElementById(id);
const STEP=1800000, DAY=48*STEP;
const colors=['#77dace','#f3bf76','#bdabff','#8dc6ff','#d0e785','#f39297','#c6cace','#ef9cde','#8ad1a2'];
const ids={weather:'TableRV',soil:'SoilMoisture',gro:'GropointTable',probe:'GroPointP',sap:'Sap_Flow_Data',stem:'Stem_Water_Data'};
const panels=[], cache=new Map();
let meta, selection='7', from, through, latest, first, loadId=0, slots=[], rows={}, selectedAt=null, selectedDepth=null;
const asTime=s=>Date.parse(s.replace(' ','T')+'Z');
const iso=t=>new Date(t).toISOString().slice(0,10);
const time=t=>new Date(t).toISOString().slice(11,16);
const day=t=>new Date(t).toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
const label=t=>day(t)+' · '+time(t);
const fmt=v=>v==null?'—':Number(v.toPrecision(5)).toString();
function unit(u){
  return ({'m^3/m^3':'m³/m³','Deg C':'°C','meters/second':'m/s','degrees':'°','W/m^2':'W/m²','kJ/m^2':'kJ/m²','kJ/m^3':'kJ/m³','L/hr':'L/h','cm/hr':'cm/h','Volts':'V','secs':'s','sec':'s','nSec':'ns','unitless':'1'})[u]??u;
}
function el(tag,text,cls){
  const e=document.createElement(tag);
  if(text!==undefined)e.textContent=text;
  if(cls)e.className=cls;
  return e;
}
function group(title,table,keys,names,bar=false){
  const m=meta.tables[table], cols=keys.map(k=>m.keys.indexOf(k)+2);
  if(cols.some(j=>j<2))throw Error('Missing column for '+title);
  return {title,table,keys,cols,names,bar,unit:unit(m.units[cols[0]-2])};
}
// CS650 addresses and installation depths (August 2021). The south probes
// occupy different locations and must never be included in this profile.
const northNest=RanchoStorage.nest;
const profiles=[];
function setupProfiles(){
  for(const field of ['VWC','SoilT']){
    const temperature=field==='SoilT';
    const g=group(temperature?'Soil temperature':'Soil moisture',ids.soil,
      northNest.map(s=>field+'_'+s.id+'_Avg'),northNest.map(s=>s.cm+' cm'));
    addProfile($('profiles'),'North slope',g,northNest.map(s=>s.cm),temperature);
  }
}
function addProfile(container,name,g,depths,temperature){
  const gro=g.table!==ids.soil,layers=gro&&!temperature;
  const title=temperature?'Soil temperature':'Soil moisture';
  const step=temperature||gro?1:0.01;
  const palette=temperature?['#2b59a3','#82b6c9','#f2f0e6','#e5aa65','#b4482c']:
    ['#ffffd9','#c7e9b4','#41b6c4','#225ea8','#081d58'];
  const node=$('panel').content.firstElementChild.cloneNode(true);
  const key=el('div',undefined,'color-key'),ramp=el('i');
  ramp.style.background='linear-gradient(to right,'+palette.join(',')+')';
  const low=el('span'),high=el('span');
  key.append(low,ramp,high,el('span',g.unit));
  node.querySelector('.heading').replaceChildren(el('h3',title),key);
  const legend=node.querySelector('.legend');
  legend.className='readings';
  const readings=g.names.map((name,j)=>{
    const item=el('span',name),v=el('b');
    item.title=gro?g.keys[j]:'CS650 #'+northNest[j].id+' · '+g.keys[j];
    item.append(v);legend.append(item);return v;
  });
  const canvas=node.querySelector('canvas'),sample=el('output',undefined,'sample');
  const top=gro?0:depths[0],bottom=depths.at(-1)+(layers?RanchoStorage.layerCm/2:0);
  canvas.setAttribute('aria-label',name+' '+title.toLowerCase()+' by time and depth, '+top+' to '+bottom+' cm ('+g.unit+')');
  node.querySelector('.bottom').replaceChildren(el('span'),sample);
  const p={g,node,canvas,low,high,step,palette,readings,sample,depths,layers,gro,top,bottom,places:gro?1:temperature?2:3};
  canvas.onpointerdown=canvas.onpointermove=e=>{
    if(!p.chart)return;
    const {x,y}=p.chart.scales,rect=canvas.getBoundingClientRect();
    const px=e.clientX-rect.left,py=e.clientY-rect.top;
    if(px<x.left||px>x.right||py<y.top||py>y.bottom)return cursor(null);
    cursor(x.getValueForPixel(px),Math.round(y.getValueForPixel(py)*2)/2);
  };
  canvas.onpointerleave=e=>{if(e.pointerType!=='touch')cursor(null)};
  canvas.onpointercancel=()=>cursor(null);
  node.classList.add('heatmap');
  container.append(node);
  profiles.push(p);
}

function profileRaster(p,w,h){
  const raster=el('canvas');
  raster.width=w;raster.height=h;
  const ctx=raster.getContext('2d'),img=ctx.createImageData(w,h);
  const rgb=p.palette.map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)));
  const depths=p.depths;
  // Smooth the GroPoint display only. Hover and downloads use logger timestamps.
  for(let x=0;x<w;x++){
    const slot=x/(w-1)*(slots.length-1);
    const values=p.gro?RanchoStorage.profileColumn(p.data,slot):p.data[Math.round(slot)];
    if(!values)continue;
    for(let y=0;y<h;y++){
      const z=p.top+(p.bottom-p.top)*y/(h-1);
      const v=RanchoStorage.atDepth(depths,values,z,p.layers);
      if(v==null)continue;
      const pos=Math.max(0,Math.min(1,(v-p.min)/(p.max-p.min)))*(rgb.length-1);
      const i=Math.min(rgb.length-2,Math.floor(pos)),j=(y*w+x)*4;
      for(let k=0;k<3;k++)img.data[j+k]=rgb[i][k]+(rgb[i+1][k]-rgb[i][k])*(pos-i);
      img.data[j+3]=255;
    }
  }
  ctx.putImageData(img,0,0);
  return raster;
}
function updateProfile(p){
  const i=selectedAt??p.last;
  const places=p.places;
  p.readings.forEach((el,j)=>{el.textContent=p.data[i]?.[j]?.toFixed(places)??'—'});
  p.node.querySelector('.bottom span').textContent=i<0?'No records':label(slots[i]);
  const z=selectedDepth;
  if(z==null){
    p.sample.textContent=p.data[i]?.some(Number.isFinite)?'':'No reading';
    return;
  }
  if(z<p.top||z>p.bottom){
    p.sample.textContent='';
    return;
  }
  const v=RanchoStorage.atDepth(p.depths,p.data[i],z,p.layers);
  const kind=p.depths.includes(z)?(p.layers?'Layer mean':'Measured'):'Estimated';
  p.sample.textContent=z+' cm · '+(v==null?'—':kind+' '+v.toFixed(places)+' '+p.g.unit);
}
function plotProfile(p,map){
  p.chart?.destroy();p.chart=null;
  p.data=slots.map(t=>{
    const row=map.get(t);
    return row&&p.g.cols.map(col=>row[col]);
  });
  p.last=p.data.findLastIndex(v=>v?.some(Number.isFinite));
  let lo=Infinity,hi=-Infinity;
  for(const values of p.data){
    if(!values)continue;
    for(const v of values)if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v)}
  }
  const empty=p.node.querySelector('.empty');
  const adjacent=p.data.some(v=>v?.some((a,j)=>Number.isFinite(a)&&Number.isFinite(v[j+1])));
  empty.hidden=adjacent||(p.layers&&p.data.some(v=>Number.isFinite(v?.[0])||Number.isFinite(v?.at(-1))));
  empty.textContent=!expectedRows(p.g.table)?'Before the first GroPoint P reading.':
    p.last<0?'No readings in this period.':'No adjacent probes with data in this period.';
  p.low.parentElement.hidden=!empty.hidden;
  updateProfile(p);
  if(!empty.hidden)return;
  const step=p.step,places=step===1?0:2;
  p.min=Math.floor(lo/step+1e-9)*step;
  p.max=Math.max(p.min+step,Math.ceil(hi/step-1e-9)*step);
  p.low.textContent=p.min.toFixed(places);p.high.textContent=p.max.toFixed(places);
  let raster;
  const heat={id:'profile',beforeDatasetsDraw({ctx,chartArea:a,currentDevicePixelRatio:dpr}){
    const w=Math.max(2,Math.round(a.width*dpr)),h=Math.max(2,Math.round(a.height*dpr));
    if(raster?.width!==w||raster.height!==h)raster=profileRaster(p,w,h);
    ctx.save();ctx.imageSmoothingEnabled=false;
    ctx.drawImage(raster,a.left,a.top,a.width,a.height);
    ctx.restore();
  }};
  p.chart=new Chart(p.canvas,{
    type:'line',data:{labels:slots,datasets:[]},plugins:[heat,guide],
    options:{animation:false,responsive:true,maintainAspectRatio:false,events:[],
      plugins:{legend:{display:false},tooltip:{enabled:false}},
      scales:{x:timeAxis(),y:{type:'linear',reverse:true,min:p.top,max:p.bottom,
        afterFit:s=>{s.width=57},grid:{display:false},
        title:{display:true,text:'Depth (cm)',color:'#a6bbc0',padding:0},
        ticks:{stepSize:p.gro?15:10,color:'#a6bbc0'}}}
    }
  });
}

const storage={};
const formatMm=v=>Number.isFinite(v)?v.toFixed(1)+' mm':'—';
function storageToggle(section,redraw){
  const button=$(section).querySelector('.delta-toggle');
  button.onclick=()=>{
    if(!slots.length)return;
    cursor(null);
    button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
    redraw();
  };
  return ()=>button.getAttribute('aria-pressed')==='true';
}
function dryLabel(ref){
  return (ref.estimated?'Est. dry reference ':'Dry reference ')+formatMm(ref.mm)+' · '+ref.day;
}
function exportDelta(profile,g){
  const ref=RanchoStorage.dry[profile];
  const columns=profile==='north'?northNest.map(n=>'VWC_'+n.cm+'cm_m3_m3'):
    g.names.map(depth=>'VWC_'+depth.replace('–','_').replace(' ','')+'_pct');
  const header=['TIMESTAMP','RECORD',...columns,'total_0_'+ref.cm+'cm_mm','reference_day','reference_mm','reference_estimated','delta_storage_mm'];
  const data=rows[g.table].map(row=>{
    const values=g.cols.map(j=>row[j]);
    return [row[0],row[1],...values,RanchoStorage.total(profile,values),ref.day,ref.mm,Boolean(ref.estimated),RanchoStorage.delta(profile,values)];
  });
  saveCsv([header,...data],(profile==='north'?'North_nest':'GroPoint_'+profile)+'_delta_storage');
}
function setupStorage(){
  const node=$('panel').content.firstElementChild.cloneNode(true);
  node.id='storage';
  const value=el('strong'),reference=el('span'),change=el('span');
  node.querySelector('.heading').replaceChildren(el('h3','Storage · 0–60 cm'),value);
  const legend=node.querySelector('.legend');
  legend.className='readings';
  legend.replaceChildren(reference,change);
  const canvas=node.querySelector('canvas');
  canvas.setAttribute('aria-label','North slope water storage above the shared minimum VWC, 0–60 cm, in millimeters. The 20 cm reading represents the top 20 cm.');
  const isDelta=storageToggle('north-slope',()=>plotStorage(profiles[0]));
  Object.assign(storage,{node,value,reference,change,canvas,isDelta,originalLabel:canvas.getAttribute('aria-label')});
  canvas.onpointerdown=canvas.onpointermove=e=>{
    if(!storage.chart)return;
    const x=storage.chart.scales.x,px=e.clientX-canvas.getBoundingClientRect().left;
    cursor(px<x.left||px>x.right?null:x.getValueForPixel(px));
  };
  canvas.onpointerleave=e=>{if(e.pointerType!=='touch')cursor(null)};
  canvas.onpointercancel=()=>cursor(null);
  node.querySelector('.download').onclick=()=>{
    if(storage.isDelta())return exportDelta('north',storage.moisture.g);
    const header=['TIMESTAMP','RECORD','VWC_20cm','VWC_40cm','VWC_60cm','reference_VWC','storage_0_60cm_mm'];
    const data=rows[ids.soil].map(row=>{
      const i=(asTime(row[0])-from)/STEP;
      return [row[0],row[1],...storage.moisture.data[i],storage.ref?.value,storage.values[i]];
    });
    saveCsv([header,...data],'North_nest_storage');
  };
  $('profiles').append(node);
}
function updateStorage(){
  const i=selectedAt??storage.moisture.last;
  storage.value.textContent=formatMm(storage.values[i]);
  storage.node.querySelector('.bottom span').textContent=i<0?'No records':label(slots[i]);
}
function plotStorage(moisture){
  const s=storage;
  s.chart?.destroy();s.chart=null;
  s.moisture=moisture;
  s.ref=RanchoStorage.reference(meta.tables[ids.soil].minVWC);
  const dynamic=s.isDelta(),ref=RanchoStorage.dry.north;
  s.node.querySelector('h3').textContent=(dynamic?'Δ Storage':'Storage')+' · 0–60 cm';
  s.canvas.setAttribute('aria-label',dynamic?'North slope Δ Storage, 0–60 cm (mm)':s.originalLabel);
  s.values=moisture.data.map(v=>dynamic?RanchoStorage.delta('north',v):RanchoStorage.mm(v,s.ref?.value));
  const first=s.values[0],last=s.values.at(-1);
  const delta=first==null||last==null?null:Math.round((last-first)*1e6)/1e6;
  s.change.textContent='Window change '+(delta>0?'+':'')+formatMm(delta);
  s.reference.textContent='Min VWC '+(s.ref?s.ref.value.toFixed(3):'—');
  const note=s.ref?'The shared minimum is '+s.ref.value.toFixed(3)+' m³/m³, first recorded at '+s.ref.cm+' cm on '+s.ref.stamp+' (logger time).':'The reference VWC is unavailable.';
  if(dynamic)s.reference.textContent=dryLabel(ref);
  s.reference.title=dynamic?'Median 0–60 cm storage on the dry reference day':note;
  $('storage-ref').textContent=note;
  const empty=s.node.querySelector('.empty');
  empty.hidden=s.values.some(Number.isFinite);
  empty.textContent=dynamic||s.ref?'No complete north-slope profiles in this period.':'Waiting for the reference VWC.';
  s.node.querySelector('.download').disabled=dynamic ? !empty.hidden : !s.ref||!rows[ids.soil].length;
  updateStorage();
  if(!empty.hidden)return;
  s.chart=storageChart(s.canvas,s.values,dynamic);
}
function storageChart(canvas,values,dynamic){
  const color='#a7e5bd';
  return new Chart(canvas,{
    type:'line',data:{labels:slots,datasets:[{data:values,borderWidth:2,borderColor:color,
      backgroundColor:color,spanGaps:false,tension:0,pointRadius:ctx=>{
        const i=ctx.dataIndex;
        return values[i]!=null&&values[i-1]==null&&values[i+1]==null?2:0;
      }}]},plugins:[guide],
    options:{animation:false,responsive:true,maintainAspectRatio:false,events:[],
      plugins:{legend:{display:false},tooltip:{enabled:false}},
      scales:{x:timeAxis(),y:{afterFit:axis=>{axis.width=57},grid:{color:'#29434a'},
        title:{display:true,text:dynamic?'Δ Storage (mm)':'Storage (mm)',color:'#a6bbc0',padding:0},
        ticks:{color:'#a6bbc0',maxTicksLimit:5}}}
    }
  });
}

function groGroup(title,table,keys,segments,temperature){
  const names=RanchoStorage.depthLabels(segments,temperature);
  keys.sort((a,b)=>Number(a.split('_')[1])-Number(b.split('_')[1]));
  if(names.length!==keys.length)throw Error('Check depth mapping for '+keys[0]);
  return group(title,table,keys,names);
}
function addGroPlots(id,container,groups,segments){
  const name='GroPoint '+id;
  for(const [i,g] of groups.entries()){
    const temperature=i===1;
    addProfile(container,name,g,RanchoStorage.groDepths(segments,temperature),temperature);
  }
  addPanel(name,[groups[0]],container,id);
  addPanel(name,[groups[1]],container);
}
function setupProbe(){
  const groups=[];
  for(const [prefix,title,count] of [['groMP_','Water content',5],['groTP_','Temperature',7]]){
    const keys=Array.from({length:count},(_,i)=>prefix+(i+1));
    const g=groGroup(title,ids.probe,keys,5,prefix==='groTP_');
    groups.push(g);
  }
  addGroPlots('P',$('p-plots'),groups,5);
  $('gropoint-p').hidden=false;
}
function setup(){
  setupProfiles();
  setupStorage();
  document.addEventListener('pointerdown',e=>{
    if(e.pointerType==='touch'&&!e.target.closest('#profiles canvas,.gro-plots canvas'))cursor(null);
  });
  const soil=[],sap=[],stem=[],weather=[];
  const channels='abcdefgh'.split('');
  const sensors=[...northNest.map(s=>s.id),3,4];
  const probeLabels=[...northNest.map(s=>'N '+s.cm+' cm'),'S hollow 17 cm','S slope 20 cm'];
  for(const [f,title] of Object.entries({VWC:'Water content',SoilT:'Temperature',EC:'Conductivity',P:'P',PA:'PA',VR:'VR'}))
    soil.push(group(title,ids.soil,sensors.map(i=>f+'_'+i+'_Avg'),probeLabels));
  const gro7=[];
  for(const n of [6,7,8,9])for(const type of ['M','T']){
    const keys=meta.tables[ids.gro].keys.filter(k=>k.startsWith('gro'+type+n+'_'));
    const name='GroPoint '+n;
    const title=type==='M'?'Water content':'Temperature';
    const g=groGroup(title,ids.gro,keys,n===6?6:4,type==='T');
    soil.push({...g,title:name+' · '+title});
    if(n===7)gro7.push(g);
  }
  addGroPlots('7',$('gro7-plots'),gro7,4);
  for(const [groups,table,options] of [
    [sap,ids.sap,{TotalSapFlow:'Total flow',Vh_Outer:'Heat velocity · outer',Vh_Inner:'Heat velocity · inner',Alpha_Outer:'Alpha · outer',Alpha_Inner:'Alpha · inner',Beta_Outer:'Beta · outer',Beta_Inner:'Beta · inner',Tmax_Outer:'Tmax · outer',Tmax_Inner:'Tmax · inner'}],
    [stem,ids.stem,{SWC_Outer:'Water content · outer',SWC_Inner:'Water content · inner',Heat_Capacity_Outer:'Heat capacity · outer',Heat_Capacity_Inner:'Heat capacity · inner',Pulse_Energy:'Pulse energy',Pulse_Duration:'Pulse duration'}]
  ])for(const [f,title] of Object.entries(options))
    groups.push(group(title,table,channels.map(c=>f+'_'+c),channels.map(c=>c.toUpperCase())));
  for(const [title,f,parts] of [
    ['Air temperature','AirTemp_C','Avg Max Min'],['Rainfall per interval','Rain_mm'],['Battery voltage','BattV','Avg'],
    ['Relative humidity','RH','Max Min'],['Wind speed','WS_ms','Avg Max Min'],['Wind direction','WindDir'],
    ['Pressure','BP_mbar'],['Solar radiation','SlrW','Avg Max Min'],['Solar energy','SlrkJ','Tot'],['Panel temperature','PTemp_C','Avg']
  ]){
    const keys=parts?parts.split(' ').map(p=>f+'_'+p):[f];
    weather.push(group(title,ids.weather,keys,parts?parts.split(' '):[title],f==='Rain_mm'));
  }
  for(const [name,groups] of [['Soil',soil],['Sap flow',sap],['Weather & power',weather],['Stem water',stem]]){
    addPanel(name,groups,$('plots'));
  }
  if(meta.tables[ids.probe])setupProbe();
  for(const table of Object.keys(meta.tables)){
    const supported=new Set(panels.flatMap(p=>p.groups.filter(g=>g.table===table).flatMap(g=>g.keys)));
    if(meta.tables[table].keys.some(k=>!supported.has(k)))throw Error('Unexpected measurement in '+table);
    $('table').add(new Option(table,table));
  }
  $('program').textContent='CR1000X · '+meta.program+' · Program signature '+meta.signature;
}
function addPanel(name,groups,container,profile=null){
  const node=$('panel').content.firstElementChild.cloneNode(true);
  const p={name,node,groups,g:groups[0],canvas:node.querySelector('canvas'),hidden:new Set()};
  const select=node.querySelector('select');
  const title=g=>g.title+(g.unit?' ('+g.unit+')':'');
  if(groups.length===1){
    node.querySelector('h2').textContent=title(p.g);
    select.remove();
  }else{
    node.querySelector('h2').textContent=name;
    select.setAttribute('aria-label',name+' measurement');
    groups.forEach((g,i)=>select.add(new Option(title(g),i)));
    select.onchange=()=>{p.g=groups[select.selectedIndex];p.hidden.clear();plot(p)};
  }
  if(profile){
    p.profile=profile;
    p.isDelta=storageToggle('gropoint-'+profile.toLowerCase(),()=>plot(p));
  }
  node.querySelector('.download').onclick=()=>p.isDelta?.()?exportDelta(profile,p.g):download(p.g.table,p.g.cols);
  p.canvas.onpointerdown=p.canvas.onpointermove=e=>{
    if(!p.chart)return;
    const i=p.chart.scales.x.getValueForPixel(e.clientX-p.canvas.getBoundingClientRect().left);
    if(i>=0&&i<slots.length)cursor(i);
  };
  p.canvas.onpointerleave=()=>cursor(null);
  container.append(node);
  panels.push(p);
}
function cursor(i,depth=null){
  if(i===selectedAt&&depth===selectedDepth)return;
  selectedAt=i;selectedDepth=depth;
  storage.chart?.draw();
  updateStorage();
  for(const p of profiles){
    p.chart?.draw();
    updateProfile(p);
  }
  for(const p of panels){
    if(!p.chart)continue;
    p.chart.draw();
    updateLegend(p);
  }
}
function expectedRows(name){
  // Keep the shared time axis, but do not count pre-installation slots as outages.
  if(name!==ids.probe)return slots.length;
  return Math.max(0,1+(through-Math.max(from,asTime(meta.tables[name].first)))/STEP);
}
// Rain is a derived series. Logger rows and their record numbers stay intact.
let rainRows=[],ambientRain;
async function rainForWindow(a,b){
  if(b<asTime('2026-12-27 19:30:00')||a>asTime('2026-12-29 11:00:00'))return {};
  if(!ambientRain){
    const data=await get('ambient-rain-2026-12.json');
    const values=data.rain_mm;
    if(Object.keys(values).length!==80||Object.entries(values).some(([t,v],i)=>
      asTime(t)!==asTime('2026-12-27 19:30:00')+i*STEP||!Number.isFinite(v)||v<0))
      throw Error('Invalid Ambient rain data');
    ambientRain=values;
  }
  return ambientRain;
}
function combineRain(fill){
  const col=meta.tables.TableRV.keys.indexOf('Rain_mm')+2;
  const byTime=new Map(rows.TableRV.map(r=>[asTime(r[0]),r]));
  return slots.map(t=>{
    const row=byTime.get(t), stamp=iso(t)+' '+time(t)+':00';
    if(row?.[col]!=null)return [stamp,row[1],row[col],'Campbell CR1000X'];
    if(fill[stamp]!=null)return [stamp,null,fill[stamp],'Rancho Venada Ambient'];
    return [stamp,null,null,'Missing'];
  });
}
function downloadRain(){
  saveCsv([['TIMESTAMP_PST','RECORD','Rain_mm','SOURCE'],...rainRows],'Rain_mm');
}
function updateLegend(p){
  const i=selectedAt??p.last;
  if(p.isDelta?.()){
    p.readout.textContent=formatMm(p.values[i]);
    p.node.querySelector('.bottom span').textContent=(i<0?'No records':label(slots[i]))+
      (selectedAt===null?' · '+p.coverage:'');
    return;
  }
  p.buttons.forEach((b,k)=>{
    const val=p.datasets[k].data[i];
    if(p.g.table===ids.probe||p.g.table===ids.gro){
      b.textContent=p.g.names[k]+' · '+(val==null?'—':val.toFixed(1)+p.g.unit);
    }else b.textContent=p.g.names[k]+' '+fmt(val);
    b.title=p.g.keys[k]+(b.disabled?' · No valid measurements':' · Show or hide');
  });
  if(p.g.keys[0]==='Rain_mm'){
    p.node.querySelector('.bottom span').textContent=i<0?'No rain records':
      label(slots[i])+' · mm · '+rainRows[i][3];
    return;
  }
  p.node.querySelector('.bottom span').textContent=(i<0?'No records':label(slots[i]))+'  ·  '+p.g.unit+
    (selectedAt===null?'  ·  '+p.coverage:'');
}
const guide={id:'cursor',afterDatasetsDraw(chart){
  if(selectedAt==null)return;
  const {ctx,scales,chartArea}=chart;
  const x=scales.x.getPixelForValue(selectedAt);
  ctx.save();ctx.strokeStyle='#b4cbd4';ctx.setLineDash([3,3]);ctx.beginPath();
  ctx.moveTo(x,chartArea.top);ctx.lineTo(x,chartArea.bottom);ctx.stroke();
  if(selectedDepth!=null&&scales.y.options.reverse&&selectedDepth>=scales.y.min&&selectedDepth<=scales.y.max){
    const y=scales.y.getPixelForValue(selectedDepth);
    ctx.strokeStyle='#10282f';ctx.setLineDash([]);ctx.lineWidth=1.5;
    ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(x,y,4,0,2*Math.PI);ctx.fill();ctx.stroke();
  }
  ctx.restore();
}};
function timeAxis(){
  const short=slots.length<=144;
  return {grid:{display:false},ticks:{color:'#a6bbc0',autoSkipPadding:18,maxRotation:0,maxTicksLimit:7,
          callback:function(i){const t=slots[i];return short?(slots.length<=48?time(t):day(t)+' '+time(t)):day(t)}}};
}
function plotDelta(p,map){
  const ref=RanchoStorage.dry[p.profile],node=p.node;
  p.values=slots.map(t=>{
    const row=map.get(t);
    return row?RanchoStorage.delta(p.profile,p.g.cols.map(j=>row[j])):null;
  });
  const valid=p.values.filter(Number.isFinite).length;
  p.coverage=valid+' of '+expectedRows(p.g.table)+' complete profiles';
  const title='Δ Storage · 0–'+ref.cm+' cm';
  node.querySelector('h2').textContent=title;
  p.canvas.setAttribute('aria-label',p.name+' · '+title+' (mm)');
  const legend=node.querySelector('.legend');
  legend.classList.add('delta-key');
  p.readout=el('strong');
  legend.replaceChildren(p.readout,el('span',dryLabel(ref)));
  const empty=node.querySelector('.empty');
  empty.hidden=valid>0;
  empty.textContent=expectedRows(p.g.table)?'No complete profiles in this period.':'Before the first GroPoint P reading.';
  node.querySelector('.download').disabled=!valid;
  updateLegend(p);
  if(valid)p.chart=storageChart(p.canvas,p.values,true);
}
function plot(p){
  p.chart?.destroy(); p.chart=null;
  const g=p.g, section=p.node;
  const points=rows[g.table], map=new Map(points.map(r=>[asTime(r[0]),r]));
  p.last=points.length?slots.indexOf(asTime(points.at(-1)[0])):-1;
  if(p.isDelta?.())return plotDelta(p,map);
  if(p.profile){
    section.querySelector('h2').textContent=g.title+' ('+g.unit+')';
    section.querySelector('.legend').classList.remove('delta-key');
  }
  // The shared GroPoint table can contain a row even when this probe was silent.
  p.coverage=g.table===ids.gro
    ? points.filter(r=>g.cols.some(col=>r[col]!=null)).length+' of '+expectedRows(g.table)+' intervals with data'
    : points.length+' of '+expectedRows(g.table)+' rows';
  const isRain=g.keys[0]==='Rain_mm';
  if(isRain)p.last=rainRows.findLastIndex(r=>r[2]!=null);
  p.canvas.setAttribute('aria-label',p.name+' · '+g.title+' ('+g.unit+')');
  const legend=section.querySelector('.legend');legend.replaceChildren();
  const empty=section.querySelector('.empty');
  p.datasets=g.cols.map((col,k)=>{
    const data=isRain?rainRows.map(r=>r[2]):slots.map(t=>map.get(t)?.[col]??null);
    const color=colors[k%colors.length];
    const exists=data.some(v=>v!=null);
    return {label:g.names[k],data,exists,borderColor:color,
      backgroundColor:isRain?rainRows.map(r=>r[3]==='Rancho Venada Ambient'?colors[1]:color):color,
      borderWidth:g.bar?0:1.65,hidden:p.hidden.has(k),spanGaps:false,tension:0,pointRadius:c=>{
        const i=c.dataIndex;
        return data[i]!=null&&data[i-1]==null&&data[i+1]==null?2:0
      },pointHoverRadius:0};
  });
  p.buttons=p.datasets.map((d,k)=>{
    const b=el('button');
    b.style.setProperty('--color',d.borderColor);
    b.disabled=!d.exists;
    b.setAttribute('aria-pressed',String(!d.hidden&&d.exists));
    b.onclick=()=>{
      if(p.hidden.has(k))p.hidden.delete(k);else p.hidden.add(k);
      p.chart.setDatasetVisibility(k,!p.hidden.has(k));
      p.chart.update('none');b.setAttribute('aria-pressed',String(!p.hidden.has(k)));
      showEmpty();
    };
    legend.append(b);return b;
  });
  function showEmpty(){
    empty.hidden=p.datasets.some((d,i)=>d.exists&&!p.hidden.has(i));
    empty.textContent=!expectedRows(g.table)?'Before the first GroPoint P reading.':!points.length?'No rows in this period.':p.datasets.some(d=>d.exists)?'Select a series below to show it.':'The logger stored rows but no valid values for this measurement.';
  }
  updateLegend(p);showEmpty();
  section.querySelector('.download').disabled=isRain?p.last<0:!points.length;
  if(p.datasets.every(d=>!d.exists))return;
  p.chart=new Chart(p.canvas,{
    type:g.bar?'bar':'line',data:{labels:slots,datasets:p.datasets},plugins:[guide],
    options:{animation:false,responsive:true,maintainAspectRatio:false,events:[],
      plugins:{legend:{display:false},tooltip:{enabled:false}},
      scales:{
        x:timeAxis(),
        y:{beginAtZero:g.bar,afterFit:s=>{s.width=57},grid:{color:'#29434a'},ticks:{color:'#a6bbc0',maxTicksLimit:6}}
      }
    }
  });
}
function download(table,cols){
  if(table===ids.weather&&cols?.length===1&&meta.tables[table].keys[cols[0]-2]==='Rain_mm')return downloadRain();
  const m=meta.tables[table];
  const indices=[0,1,...(cols??m.keys.map((k,i)=>i+2))];
  const data=[['TIMESTAMP','RECORD',...m.keys],...rows[table]].map(row=>indices.map(i=>row[i]));
  saveCsv(data,table+(cols?'_'+m.keys[cols[0]-2]:''));
}
function saveCsv(data,name){
  const body=data.map(row=>row.join(',')).join('\r\n');
  const link=el('a');
  link.href=URL.createObjectURL(new Blob([body+'\r\n'],{type:'text/csv'}));
  link.download='Rancho_'+name+'_'+iso(from)+'_'+iso(through)+'.csv';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000);
}
function depthLabel(key){
  const gro=/^gro([MT])([6789P])_(\d+)(?:_Avg)?$/.exec(key);
  if(gro){
    const segments=gro[2]==='6'?6:gro[2]==='P'?5:4;
    return RanchoStorage.depthLabels(segments,gro[1]==='T')[Number(gro[3])-1];
  }
  const soil=/^(?:VWC|EC|SoilT|P|PA|VR)_(\d+)_Avg$/.exec(key);
  if(!soil)return '';
  const id=Number(soil[1]),probe=northNest.find(n=>n.id===id);
  return probe?'N '+probe.cm+' cm':({3:'S hollow 17 cm',4:'S slope 20 cm'}[id]??'');
}
function showFields(){
  const table=$('table').value;
  if(!rows[table])return;
  const m=meta.tables[table], data=rows[table], q=$('find').value.trim().toLowerCase();
  const body=$('values');body.replaceChildren();
  m.keys.forEach((k,j)=>{
    const depth=depthLabel(k),field=depth?depth+' · '+k:k;
    if(!field.toLowerCase().includes(q))return;
    const valid=data.filter(r=>r[j+2]!=null), tr=el('tr');
    for(const v of [field,unit(m.units[j]),fmt(data.at(-1)?.[j+2]),valid.at(-1)?.[0]??'—',valid.length+' / '+data.length])tr.append(el('td',v));
    body.append(tr);
  });
}
function coverage(){
  $('coverage').replaceChildren();
  for(const [name,table] of Object.entries(meta.tables)){
    const data=rows[name],n=table.keys.filter((k,j)=>data.some(r=>r[j+2]!=null)).length;
    const tr=el('tr');
    const expected=expectedRows(name);
    [name,data.at(-1)?.[0]??'—',data.length,expected?expected-data.length:'—',expected?n+' / '+table.keys.length:'—'].forEach((v,i)=>
      tr.append(el('td',v,(i===3&&v>0)||(i===4&&expected&&n<table.keys.length)?'warning':'')));
    const td=el('td'),b=el('button','CSV ↓','download');
    b.disabled=!data.length;b.onclick=()=>download(name);td.append(b);tr.append(td);$('coverage').append(tr);
  }
  showFields();
}
function metrics(){
  const m=meta.tables.TableRV, data=rows.TableRV;
  const col=k=>m.keys.indexOf(k)+2;
  const series=k=>data.map(r=>r[col(k)]).filter(v=>v!=null);
  const last=k=>data.at(-1)?.[col(k)];
  const rain=rainRows.map(r=>r[2]).filter(v=>v!=null),bat=series('BattV_Avg');
  const filled=rainRows.filter(r=>r[3]==='Rancho Venada Ambient');
  $('rain-note').hidden=!filled.length;
  $('rain-source').textContent=filled.length?'Rain includes '+filled.length+' half hours from the Rancho Ambient gauge ('+
    Number(filled.reduce((sum,r)=>sum+r[2],0).toFixed(3))+' mm, gold bars).':'';
  $('rain-download').onclick=downloadRain;
  const cards=$('metrics');cards.replaceChildren();
  const partial=rain.length!==slots.length;
  const items=[
    ['Air temp · last',last('AirTemp_C_Avg'),'°C',1],['Wind · last',last('WS_ms_Avg'),'m/s',1],
    ['Battery · last',last('BattV_Avg'),'V',2],['Rain · '+(partial?'partial':'window'),rain.length?rain.reduce((a,b)=>a+b,0):null,'mm',1],
    ['Battery · min',bat.length?bat.reduce((a,b)=>Math.min(a,b)):null,'V',2]
  ];
  items.forEach(([name,val,u,places])=>{
    const box=el('div'),v=el('strong',val==null?'—':val.toFixed(places));
    v.append(el('span',' '+u));box.append(el('small',name),v);cards.append(box);
  });
  const warnings=[];
  if(!Object.values(rows).some(rs=>rs.length))warnings.push('No Campbell rows in this period.');
  else{
    if(partial)warnings.push('Rainfall includes '+rain.length+' of '+slots.length+' intervals.');
    const solar=series('SlrW_Max');
    if(solar.length>=24&&solar.every(v=>v===0))warnings.push('Solar radiation is zero throughout the available record in this window.');
    const missing=(table,keys)=>keys.filter(key=>rows[table].length&&rows[table].every(r=>r[meta.tables[table].keys.indexOf(key)+2]==null));
    const soil=missing(ids.soil,meta.tables[ids.soil].keys.filter(k=>k.startsWith('VWC_'))).map(depthLabel);
    const sap=missing(ids.sap,meta.tables[ids.sap].keys.filter(k=>k.startsWith('TotalSapFlow_'))).map(k=>k.at(-1).toUpperCase());
    const gro=rows[ids.gro].length&&rows[ids.gro].every(r=>r.slice(2).every(v=>v==null));
    const gaps=[soil.length?'CS650 '+soil.join(', '):'',sap.length?'sap flow '+sap.join(', '):'',gro?'GroPoint 6–9':''].filter(Boolean);
    if(gaps.length)warnings.push('No valid readings for '+gaps.join(' · ')+'.');
  }
  if(meta.tables[ids.probe]){
    const data=rows[ids.probe],notes=[];
    if(expectedRows(ids.probe)&&!data.length)notes.push('No GroPoint P records in this period.');
    if(data.length){
      const keys=meta.tables[ids.probe].keys;
      const missing=keys.flatMap((k,i)=>{
        if(!data.every(r=>r[i+2]==null))return [];
        const temp=k.startsWith('groTP_');
        return [(temp?'temperature ':'water content ')+depthLabel(k)];
      });
      if(missing.length)notes.push('No readings for '+missing.join(', ')+'.');
    }
    $('p-note').textContent=notes.join(' ');
    $('p-note').hidden=!notes.length;
  }
  $('issue').textContent=warnings.join('  ');$('issue').hidden=!warnings.length;
}
function freshness(){
  const received=Math.max(...Object.values(meta.tables).map(t=>Date.parse(t.latestReceived)));
  const age=Math.floor((Date.now()-received)/60000);
  const late=age>90;
  $('feed-status').classList.toggle('late',late);
  $('feed-status').textContent=(late?'Delayed · ':'')+'Latest row · '+label(latest);
  $('receipt').textContent='Campbell CR1000X · Received '+(age<1?'just now':age<60?age+' min ago':age<1440?Math.floor(age/60)+' h ago':Math.floor(age/1440)+' days ago');
}
async function get(file){
  const response=await fetch('data/'+file,{cache:'no-cache'});
  if(!response.ok)throw Error('Data request failed ('+response.status+')');
  return response.json();
}
async function load(refresh=false){
  const id=++loadId;
  try{
    if(!meta||refresh){
      const next=await get('manifest.json?v=4');
      if(id!==loadId)return;
      const initial=!meta;
      const probeAdded=!initial&&!meta.tables[ids.probe]&&next.tables[ids.probe];
      meta=next;
      if(initial)setup();
      else if(probeAdded){
        setupProbe();
        $('table').add(new Option(ids.probe,ids.probe));
      }
      latest=Math.max(...Object.values(meta.tables).map(t=>asTime(t.last)));
      first=Math.min(...Object.values(meta.tables).map(t=>asTime(t.first)));
      for(const input of [$('start'),$('end')]){
        input.min=iso(first);input.max=iso(latest);
      }
      if(initial){$('start').value=iso(Math.max(first,latest-6*DAY));$('end').value=iso(latest)}
      freshness();
    }
    let a,b;
    if(selection==='custom'){
      a=Date.parse($('start').value+'T00:00:00Z');
      b=Date.parse($('end').value+'T00:00:00Z')+DAY-STEP;
      if(!Number.isFinite(a+b)||b<a)throw Error('Choose a valid start and end date.');
      a=Math.max(first,a);b=Math.min(latest,b);
    }else{
      b=latest;
      a=selection==='all'?first:Math.max(first,b-Number(selection)*DAY+STEP);
    }
    const months=Object.keys(meta.months).filter(m=>m>=iso(a).slice(0,7)&&m<=iso(b).slice(0,7));
    const files=await Promise.all(months.map(async m=>{
      const key=m+'.json?v='+meta.months[m];
      if(!cache.has(key)){
        const file=await get(key);
        for(const k of cache.keys())if(k.startsWith(m))cache.delete(k);
        cache.set(key,file);
      }
      return cache.get(key);
    }));
    if(id!==loadId)return;
    const nextRows={};
    for(const name of Object.keys(meta.tables)){
      nextRows[name]=files.flatMap(file=>file[name]??[]).filter(r=>asTime(r[0])>=a&&asTime(r[0])<=b);
      if(b===latest&&asTime(meta.tables[name].last)>=a&&nextRows[name].at(-1)?.[0]!==meta.tables[name].last)
        throw Error('Station files are updating. Refresh shortly.');
    }
    let fill={},rainUnavailable=false;
    try{fill=await rainForWindow(a,b)}catch(e){rainUnavailable=true;console.warn(e)}
    if(id!==loadId)return;
    from=a;through=b;rows=nextRows;selectedAt=null;selectedDepth=null;
    slots=Array.from({length:1+(b-a)/STEP},(_,i)=>a+i*STEP);
    rainRows=combineRain(fill);
    $('range').textContent=label(a)+' – '+label(b)+'  ·  logger time';
    $('error').hidden=!rainUnavailable;
    if(rainUnavailable)$('error').textContent='Ambient rainfall could not load. Showing Campbell observations only.';
    metrics();coverage();panels.forEach(plot);
    const byTable=new Map();
    for(const p of profiles){
      const table=p.g.table;
      if(!byTable.has(table))byTable.set(table,new Map(rows[table].map(r=>[asTime(r[0]),r])));
      plotProfile(p,byTable.get(table));
    }
    plotStorage(profiles[0]);
    if(id===1&&['#north-slope','#gropoint-p','#gropoint-7'].includes(location.hash))$(location.hash.slice(1)).scrollIntoView();
  }catch(e){
    if(id===loadId){
      $('error').hidden=false;
      $('error').textContent=e.message+(slots.length?' Showing the last loaded period.':'');
      if(!slots.length)$('feed-status').textContent='Observations unavailable';
      console.error(e);
    }
  }
}
function choose(v){
  selection=v;
  for(const b of $('period').children)b.setAttribute('aria-pressed',String(b.dataset.days===v));
  $('dates').hidden=v!=='custom';
  load();
}
$('period').onclick=e=>{if(meta&&e.target.dataset.days)choose(e.target.dataset.days)};
$('dates').onsubmit=e=>{e.preventDefault();choose('custom')};
$('table').onchange=showFields;$('find').oninput=showFields;
load(true);
setInterval(()=>{if(!document.hidden)load(true)},600000);
setInterval(()=>{if(meta)freshness()},60000);
