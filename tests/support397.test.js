import {test} from "node:test";
import assert from "node:assert/strict";
import { launchBrowser } from "./support/browser.js";
import audit from "../tools/ground392.cjs";
import transitions from "../tools/transition395.cjs";
import {laneWidth,openLane,brakeTravel} from "../src/render/support397.js";

test("下肢承重区分前后跨度和侧向宽度，制动有上限",()=>{
  const lead={x:0,z:1},other={x:0,z:0};
  assert.equal(laneWidth(lead,other,0),0);
  openLane(lead,other,-1,0,.34);
  assert.equal(laneWidth(lead,other,0),.34);
  assert.deepEqual(other,{x:0,z:0});
  assert.equal(brakeTravel(1,5,1),.1);
  assert.ok(brakeTravel(.5,5,1)<brakeTravel(1,5,1));
});

test("实战后场双脚承重不并线，左右手、临时转反手不丢触球", {timeout:120000},async()=>{
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({offline:true});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(audit.setupGroundAudit);
  await page.goto(new URL("../index.html",import.meta.url).href);
  await page.click("#startBtn");
  await page.evaluate(()=>{__gameTest.start();__gameTest.scenario("short-high")});
  for(const hz of [30,60,100,144])for(const mirror of [false,true]){
   const clips=await page.evaluate(transitions.sampleTransition,{hz,mirror,stance:true,extra:true});
   for(const {name,lead,metrics:m} of clips){
    const info=name+" "+hz+" "+mirror;
    assert.ok(m[lead].miss<.012,info+" miss="+m[lead].miss);
    for(const [i,f] of m.entries()){
      const label=info+" frame="+(i-lead);
      assert.ok(f.gazeStep*hz<780,label+" gaze step="+f.gazeStep);
      assert.ok(f.neckTurn<82,label+" head vs chest="+f.neckTurn);
      assert.ok(f.guideSpeed<11,label+" free hand="+f.guideSpeed);
      // In the Studio model the face extends about 11 cm from its centre.
      assert.ok(f.forearmGap>.155,label+" forearm vs face="+f.forearmGap);
      assert.ok(f.shaftGap>.137,label+" racket vs face="+f.shaftGap);
    }
    if(!["反手过渡","后场反手","反手高远","临时变反手","头顶临时变反手","正手低点","正手过渡"].includes(name))continue;
    const width=Math.min(...m.slice(lead,lead+Math.floor(.10*hz)+1).map(q=>q.width));
    assert.ok(width>.18,info+" width="+width);
    for(const key of ["pelvis","grip"]){
      const jump=Math.hypot(...m[lead][key].map((v,i)=>v-m[lead-1][key][i]));
      assert.ok(jump<(key==="pelvis"?.14:.43),info+" "+key+" delta="+jump);
    }
   }
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
