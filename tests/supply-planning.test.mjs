import test from "node:test";
import assert from "node:assert/strict";
import { supplyTarget, comparableDifference, offerValue } from "../src/supply-planning.ts";

test("suggestion uses the minimum as threshold, preserves zero and caps negative results",()=>{
  for(const [available,min,max,target,suggested] of [
    [20,40,100,70,50],[40,40,100,70,30],[50,40,100,70,0],[10,40,null,40,30],
    [10,null,null,0,0],[10,null,100,0,0],[0,20,60,40,40],[0,0,60,30,30],
  ]){
    const result=supplyTarget(available,min,max);
    assert.deepEqual([result.target,result.suggested],[target,suggested]);
  }
  assert.equal(supplyTarget(0,null,0).missingMinimum,true);
  assert.equal(supplyTarget(0,40,20).invalid,true);
  assert.equal(supplyTarget(0,40,100,false).suggested,0);
});
test("supplier comparisons use comparable currency and valid prices",()=>{
  assert.ok(Math.abs(comparableDifference(2.10,2.40,"GTQ","GTQ")+12.5)<1e-10);
  assert.equal(comparableDifference(2.10,2.40,"GTQ","USD"),null);
  assert.equal(comparableDifference(2.10,0,"GTQ","GTQ"),null);
  assert.equal(offerValue(0),true);
  for(const missing of [null,"",Infinity,-1])assert.equal(offerValue(missing),false);
});
