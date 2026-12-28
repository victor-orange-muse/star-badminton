import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {chromium} from "playwright";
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
 const executablePath=process.env.EDGE_PATH||[
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
 ].find(existsSync);
 const browser=await chromium.launch({executablePath,args:["--enable-unsafe-swiftshader","--mute-audio"]});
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
