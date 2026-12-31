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

const {depthLabels,delta,total}=require('../../field-sites/rancho/dashboard/storage.js');
assert.deepEqual(depthLabels(4),['0–15 cm','15–30 cm','30–45 cm','45–60 cm']);
assert.deepEqual(depthLabels(5,true),[3.5,10,20,30,45,60,75].map(z=>z+' cm'));
assert.equal(depthLabels(6,true)[4],'40 cm');
assert.equal(depthLabels(6,true).length,9);
assert.equal(total('north',[.469,.438,.324]),260.7);
assert.equal(delta('north',[.469,.438,.324]),145.6);
assert.equal(delta('7',[46.1,49.2,54.5,56.9]),175.95);
assert.equal(delta('P',[28.3,31.8,29.7,8.6,25.6]),122.325);
assert.equal(delta('P',[10.3,13.7,12.2,0,6.2]),-.075);
assert.equal(total('7',[20,20,20,20]),120);
assert.equal(total('P',[20,20,20,20,20]),150);
for(const bad of [null,undefined,[],[10,10,10,10],[10,10,10,null,10],[10,10,10,NaN,10]]){
  assert.equal(delta('P',bad),null);
}
assert.equal(delta('north',[null,.3,.2]),null);
assert.equal(delta('7',[0,null,0,0]),null);

const {groDepths,atDepth,profileColumn}=require('../../field-sites/rancho/dashboard/storage.js');
const centers=groDepths(5),water=[10,12,null,0,16];
assert.deepEqual(centers,[7.5,22.5,37.5,52.5,67.5]);
assert.deepEqual(groDepths(4),[7.5,22.5,37.5,52.5]);
for(const [z,v] of [[0,10],[7.5,10],[15,11],[22.5,12],[30,null],[45,null],[52.5,0],[60,8],[67.5,16],[75,16],[76,null]]){
  assert.equal(atDepth(centers,water,z,true),v);
}
assert.equal(atDepth(centers,undefined,25,true),null);
const depths=groDepths(4,true),temps=[8,10,null,12,15,18];
assert.deepEqual(depths,[3.5,10,20,30,45,60]);
for(const [z,v] of [[0,null],[3.5,8],[6.75,9],[10,10],[15,null],[20,null],[25,null],[35,13],[60,18],[61,null]]){
  assert.equal(atDepth(depths,temps,z),v);
}
const records=[[0,8],[4,12],undefined,[10,null],[14,20]];
assert.deepEqual(profileColumn(records,.25),[1,9]);
assert.deepEqual(profileColumn(records,1),[4,12]);
assert.equal(profileColumn(records,1.75),undefined);
assert.equal(profileColumn(records,2.25),undefined);
assert.deepEqual(profileColumn(records,3.25),[11,null]);
assert.deepEqual(profileColumn(records,4),[14,20]);
