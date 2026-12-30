'use strict';
const assert=require('node:assert/strict');
const {reference,mm,nest}=require('../../field-sites/rancho/dashboard/storage.js');
assert.deepEqual(nest.map(s=>s.id),[1,2,5]);
const ref=reference({VWC_1_Avg:{value:.25},VWC_2_Avg:{value:.18},VWC_3_Avg:{value:.01},
  VWC_4_Avg:{value:.02},VWC_5_Avg:{value:.121,stamp:'2026-11-23 13:00:00'}});
assert.deepEqual(ref,{value:.121,id:5,cm:60,stamp:'2026-11-23 13:00:00'});
assert.equal(reference({VWC_2_Avg:{value:0}}).value,0);
assert.equal(reference({VWC_3_Avg:{value:.1}}),null);
assert.equal(mm([.3,.235,.125],ref.value),76.9);
assert.equal(mm([.331,.248,.125],ref.value),88.8);
assert.equal(mm([.121,.121,.121],ref.value),0);
assert.equal(mm([0,.3,.4],0),100);
assert.equal(mm([.2,.2,.2],.1),60);
// A 0.1 increase at just one depth contributes its effective thickness times 0.1.
assert.equal(mm([.2,.1,.1],.1),30);
assert.equal(mm([.1,.2,.1],.1),20);
assert.equal(mm([.1,.1,.2],.1),10);
for(const v of [null,undefined,[],[.2,.3],[.2,null,.3],[NaN,.4,.2],[.2,.3,Infinity]])assert.equal(mm(v,.1),null);
assert.equal(mm([.2,.2,.2],null),null);
console.log('Rancho nest reference, depth integration and missing observations passed.');
