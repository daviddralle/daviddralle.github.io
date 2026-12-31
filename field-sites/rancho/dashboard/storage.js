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
  function groDepths(segments,temperature=false){
    if(!thermistors[segments])throw Error('Unknown GroPoint profile length');
    // Moisture channels represent intervals. Temperature channels are points.
    return temperature?thermistors[segments]:Array.from({length:segments+1},(_,i)=>15*i);
  }
  function depthLabels(segments,temperature=false){
    const z=groDepths(segments,temperature);
    if(temperature)return z.map(cm=>cm+' cm');
    return z.slice(1).map((cm,i)=>z[i]+'–'+cm+' cm');
  }
  // Only interpolate between adjacent probes in the same logger record.
  function atDepth(depths,values,z,layers=false){
    if(!values||z<depths[0]||z>depths.at(-1))return null;
    // A boundary belongs to the deeper layer, except at the bottom of the probe.
    if(layers){
      const next=depths.findIndex(d=>d>z);
      return values[next<0?values.length-1:next-1]??null;
    }
    const j=depths.findIndex(d=>d>=z);
    if(z===depths[j])return values[j];
    const a=values[j-1],b=values[j];
    if(!Number.isFinite(a)||!Number.isFinite(b))return null;
    return a+(b-a)*(z-depths[j-1])/(depths[j]-depths[j-1]);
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
  return {nest,reference,mm,atDepth,groDepths,depthLabels,dry,total,delta};
})();
if(typeof module!=='undefined')module.exports=RanchoStorage;
