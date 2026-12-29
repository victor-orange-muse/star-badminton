import {test} from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import audit from "../tools/ground392.cjs";
import {modernPlan,manualStroke} from "../src/input/modern.js";

test("锁定球组和长短按，晚点不代选，前场不触发劈吊",()=>{
  const weak={canFlat:false,canHeavy:false,canPoint:false,canSmash:false};
  for(const [zone,types] of Object.entries({
    back:["flatClear","clear","drop","drop","smash","smash"],
    net:["push","lift","push","net","netKill","netKill"],
    guard:["lift","lift","push","push","drive","drive"]
  })) for(const [slot,type] of types.entries())for(const dir of [-1,0,1]){
    const plan=modernPlan(slot>>1,-1,!!(slot%2),dir,zone);
    const result=manualStroke(plan,weak,.7,{z:.7,rel:-.9,jumpH:0});
    assert.equal(result.type,type);
    assert.equal(result.farBlock,zone==="net"&&slot===2);
    if(type==="drop")assert.equal(result.dropVariant,slot===2?"fast":"slow");
    const air=manualStroke(plan,weak,.5,{z:2.6,jumpH:.25,rel:.3});
    assert.equal(air.slice,zone==="back"&&slot===2);
  }
});

test("固定来球的晚点 J/K、挡远网弧顶与 AI 回接",{timeout:50000},async t=>{
  const b=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader","--mute-audio"]});
  t.after(()=>b.close());
  const p=await b.newPage({offline:true});
  await p.addInitScript(audit.setupGroundAudit);
  await p.goto(new URL("../index.html",import.meta.url).href);
  await p.click("#startBtn");
  const data=await p.evaluate(()=>{
    const api=__gameTest,{gameState:g,cpu}=motionAudit;
    api.start();
    const fire=(scenario,key,t,hold,seed=777)=>{
      Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
      api.scenario(scenario);api.setPaused(false);
      api.step(g.shot.dur*t-hold);
      window.dispatchEvent(new KeyboardEvent("keydown",{key}));
      api.step(hold);
      window.dispatchEvent(new KeyboardEvent("keyup",{key}));
      for(let i=0;i<240&&g.shot?.hitter==="cpu"&&g.state==="rally";i++)api.step(.008);
      if(g.shot?.hitter!=="you")throw Error("lost contact "+scenario+" "+key);
      return api.getState().shot;
    };
    const rear=[.52,.74].map(t=>["j","k"].flatMap(k=>[.03,.21].map(h=>{
      const s=fire("flat-clear",k,t,h);return [s.type,s.variant,s.actualDepth];
    })));
    const normal=fire("net-shot","k",.58,.21);
    const returns=[];
    for(const loc of [1.4,2.65,3.8])for(let seed=1;seed<=32;seed++){
      const s=fire("net-shot","k",.58,.03,seed);
      const shot=g.shot;
      g.scenario=null;
      cpu.y=-loc;cpu.x=cpu.vy=cpu.vx=0;
      for(let j=0;j<240&&g.shot===shot&&g.state==="rally";j++)api.step(.008);
      returns.push([s.variant,s.maxZ,s.actualDepth,s.netZ,
        g.shot!==shot&&g.shot?.hitter==="cpu"?g.shot.type:"miss",g.shot?.variant]);
    }
    return {rear,normal,returns};
  });
  for(const [flat,clear,press,slow] of data.rear){
    assert.equal(flat[0],"flatClear");assert.equal(clear[0],"clear");
    assert.equal(press[1],"fastDrop");assert.equal(slow[1],"slowDrop");
    assert.ok(press[2]>2.6&&press[2]<3.4&&slow[2]<1.98);
  }
  assert.equal(data.normal.type,"net");assert.ok(data.normal.actualDepth>.6);
  const counts={};
  for(const [v,peak,depth,netZ,reply,variant] of data.returns){
    assert.equal(v,"farBlock");
    assert.ok(peak<1.95&&depth>2.15&&netZ>1.524,JSON.stringify({peak,depth,netZ}));
    const key=reply+"/"+variant;
    counts[key]=(counts[key]||0)+1;
  }
  t.diagnostic(JSON.stringify(counts));
  assert.ok(data.returns.filter(r=>["drive","lift","push"].includes(r[4])).length>60);
});
