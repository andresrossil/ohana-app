import test from "node:test";
import assert from "node:assert/strict";
import { supplyTarget, comparableDifference, offerValue, estimatedPurchaseAmount, summarizeCurrencyAmounts, supplierQuoteMessage } from "../src/supply-planning.ts";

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

test("suggested purchase estimate uses the comparable base-unit price and leaves missing prices pending",()=>{
  assert.equal(estimatedPurchaseAmount(30,0.4),12);
  assert.equal(estimatedPurchaseAmount(0,0.4),0);
  assert.equal(estimatedPurchaseAmount(30,null),null);
  assert.equal(estimatedPurchaseAmount(-1,0.4),null);
});

test("currency summaries keep currencies separate and count unpriced materials",()=>{
  assert.deepEqual(summarizeCurrencyAmounts([
    {currency:"GTQ",amount:48},{currency:"GTQ",amount:null},{currency:"USD",amount:10},
  ]),[
    {currency:"GTQ",total:48,priced:1,pending:1},{currency:"USD",total:10,priced:1,pending:0},
  ]);
});

test("supplier quote messages include compact presentations and exact line notes without internal amounts",()=>{
  const message=supplierQuoteMessage([
    {name:"Aceite de jojoba",packageCount:1,packageQuantity:120,packageUnit:"ml",totalQuantity:120,totalUnit:"ml"},
    {name:"Manteca de karité",totalQuantity:17,totalUnit:"oz",note:"Preferiblemente sin refinar.\nEvitar envase dañado."},
    {name:"Manteca de cacao",packageCount:1,packageQuantity:35,packageUnit:"oz",note:"Confirmar disponibilidad de la presentación."},
    {name:"Aceite de coco",totalQuantity:1,totalUnit:"L",note:"   "},
  ]);
  assert.match(message,/1 presentación de 120 ml/);
  assert.doesNotMatch(message,/120 ml en total/);
  assert.match(message,/Manteca de karité — 17 oz\.\nNota: Preferiblemente sin refinar.\nEvitar envase dañado./);
  assert.match(message,/Manteca de cacao — 1 presentación de 35 oz.\nNota: Confirmar disponibilidad de la presentación./);
  assert.doesNotMatch(message,/Nota: Aceite de coco/);
  assert.match(message,/confirmarme disponibilidad y precios/);
  assert.doesNotMatch(message,/Q48|USD|subtotal|presupuesto|existencia|descuento/i);
});
