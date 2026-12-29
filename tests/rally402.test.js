import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import audit from "../tools/ground392.cjs";

async function game(t,dynamic=false) {
  const browser=await chromium.launch({channel:"chrome",args:["--mute-audio","--enable-unsafe-swiftshader"]});
  t.after(()=>browser.close());
  const p=await browser.newPage({offline:true});
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  t.after(()=>assert.deepEqual(errors,[]));
  await p.addInitScript(audit.setupGroundAudit);
  await p.goto(new URL("../index.html",import.meta.url).href);
  if(dynamic){
    await p.click("#openScheme");
    await p.click('[data-scheme="dynamic"]');
    await p.click("#resumeBattle");
  }
  await p.click("#startBtn");
  await p.evaluate(()=>__gameTest.start());
  return p;
}

test("实战键盘先按 Shift 后按 S 不抢跳，前场松开轻点仍可起跳",async t=>{
  const p=await game(t);
  const cases=await p.evaluate(()=>{
    const key=(key,down)=>dispatchEvent(new KeyboardEvent(down?"keydown":"keyup",{key}));
    const api=__gameTest, a=motionAudit.player;
    return [0,4,13,22,null].map(delay=>{
      api.scenario("net-shot");
      api.setPaused(false);
      key("Shift",true);
      for(let i=0;i<delay;i++)api.step(1/60);
      if(delay===null)key("Shift",false);
      else key("s",true);
      for(let i=0;i<7;i++)api.step(1/60);
      const result=[a.jumpT>=0,a.dash36>0];
      key("s",false);
      key("Shift",false);
      return result;
    });
  });
  assert.deepEqual(cases,[[false,true],[false,true],[false,true],[false,true],[true,false]]);
});

// Keep playing after the initial drill. In particular a second, rising
// push can arrive while the earlier stroke still has a follow-through.
function continuousRallies(dynamic) {
  const {gameState:g,view3,player,cpu,animateStar3,readBody}=motionAudit, api=__gameTest;
  const hz=120, peaks={}, shots=[];
  const feeds=["short-high","flat-clear","deep-clear","lift-out","net-shot","heavy-smash","intercept"];
  for(const [n,id] of feeds.entries()){
    api.scenario(id);
    api.setPaused(false);
    g.scenario=null;
    let sent=null;
    const prev={};
    for(let i=0;g.state==="rally" && i<7*hz;i++){
      const s=g.shot;
      if(!s)break;
      if(s.hitter==="cpu" && sent!==s && (s.t*s.dur>.14 || s.t>.33)){
        const key=dynamic?" ":["l","k","j","j","k","j","l"][n];
        for(const event of ["keydown","keyup"])dispatchEvent(new KeyboardEvent(event,{key}));
        sent=s;
      }
      api.step(1/hz);
      if(g.state!=="rally")break;
      if(s!==g.shot)shots.push([id,g.shot.type]);
      for(const [me,a,m] of [[true,player,view3.starYou],[false,cpu,view3.starCpu]]){
        animateStar3(m,a,me,1/hz);
        m.root.updateMatrixWorld(true);
        const j=readBody(m,a).joints, last=prev[me];
        prev[me]=j;
        if(i<4)continue;
        for(const k of ["palm.bat","elbow.bat","upper.bat","ankle.bat","ankle.free","sweetSpot"]){
          const distance=Math.hypot(...j[k].map((v,l)=>v-last[k][l]));
          if(!Number.isFinite(distance))throw Error(id+" invalid "+k);
          if(distance>(peaks[k]?.distance||0))peaks[k]={distance,id,i,me};
        }
      }
    }
  }
  return {peaks,shots};
}

for(const dynamic of [false,true])test("连续对局的关节跳变 "+(dynamic?"动感":"现代"),{timeout:90000},async t=>{
  const p=await game(t,dynamic);
  const {peaks,shots}=await p.evaluate(continuousRallies,dynamic);
  assert.ok(shots.length>=8 && shots.filter(([id])=>id==="net-shot").length>=2);
  for(const [k,bound] of Object.entries({"palm.bat":.32,"elbow.bat":.28,"upper.bat":.18,
    "ankle.bat":.3,"ankle.free":.3,sweetSpot:.85})){
    assert.ok(peaks[k].distance<bound,k+" "+JSON.stringify(peaks[k]));
  }
});
