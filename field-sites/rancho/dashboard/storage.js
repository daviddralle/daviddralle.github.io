/* North-slope CS650 nest. Input water contents are fractions (m³/m³). */
const RanchoStorage=(()=>{
  const nest=[{id:1,cm:20},{id:2,cm:40},{id:5,cm:60}];

  // One common reference across all depths and all dates in the station feed.
  function reference(minima){
    let ref=null;
    for(const {id,cm} of nest){
      const m=minima?.['VWC_'+id+'_Avg'];
      if(Number.isFinite(m?.value)&&(!ref||m.value<ref.value))ref={...m,id,cm};
    }
    return ref;
  }

  // Hold the shallowest VWC constant to the surface, then integrate linearly to the last probe.
  function mm(values,baseline){
    if(!Number.isFinite(baseline)||values?.length!==nest.length||!values.every(Number.isFinite))return null;
    let sum=nest[0].cm*10*(values[0]-baseline);
    for(let i=1;i<nest.length;i++){
      const thickness=(nest[i].cm-nest[i-1].cm)*10;
      sum+=thickness*((values[i-1]+values[i])/2-baseline);
    }
    return Math.round(sum*1e6)/1e6;
  }
  // Nominal positions from the GroPoint Profile specification, by segment count.
  const thermistors={
    4:[3.5,10,20,30,45,60],5:[3.5,10,20,30,45,60,75],
    6:[3.5,10,20,30,40,45,60,75,90]
  };
  function depthLabels(segments,temperature=false){
    if(!thermistors[segments])throw Error('Unknown GroPoint profile length');
    if(temperature)return thermistors[segments].map(cm=>cm+' cm');
    return Array.from({length:segments},(_,i)=>15*i+'–'+15*(i+1)+' cm');
  }
  // Fixed daily medians from complete days. Never re-zero at the viewport edge.
  const dry={
    north:{cm:60,day:'2025-10-13',mm:115.1},
    7:{cm:60,day:'2025-10-13',mm:134.1},
    P:{cm:75,day:'2026-12-24',mm:63.675,estimated:true}
  };
  function total(profile,values){
    if(profile==='north')return mm(values,0);
    const depth=dry[profile]?.cm;
    if(!depth||values?.length!==depth/15||!values.every(Number.isFinite))return null;
    return Math.round(values.reduce((sum,pct)=>sum+1.5*pct,0)*1e6)/1e6;
  }
  function delta(profile,values){
    const water=total(profile,values);
    return water==null?null:Math.round((water-dry[profile].mm)*1e6)/1e6;
  }
  return {nest,reference,mm,depthLabels,dry,total,delta};
})();
if(typeof module!=='undefined')module.exports=RanchoStorage;
