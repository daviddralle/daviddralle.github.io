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
  return {nest,reference,mm};
})();
if(typeof module!=='undefined')module.exports=RanchoStorage;
