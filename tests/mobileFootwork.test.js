import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { dynamicNetLead, readyToSwing } from "../src/game/dynamic.js";
import { dynamicStep } from "../src/game/footworkAssist.js";
import { stickVector, flickIntent } from "../src/input/thumb.js";
import { frameBudget } from "../src/render/frameBudget.js";

test("摇杆中心防漂移，起步可微调，斜滑选边不在两轴间抖动", () => {
  assert.equal(stickVector(0.11,0,false,true).x,0);
  assert.ok(stickVector(0.11,0,true,true).x > 0);
  assert.equal(stickVector(0.04,0,true,true).x,0);
  const speeds = [0.13,0.24,0.45,0.68,0.79,1].map(x=>stickVector(x,0,false,true).x);
  assert.ok(speeds[0] < 0.2);
  assert.deepEqual(speeds,[...speeds].sort((a,b)=>a-b));
  assert.ok(Math.abs(speeds.at(-1) - 1) < 1e-6);
  const diag = stickVector(1,1,false,true);
  assert.ok(Math.abs(Math.hypot(diag.x,diag.y)-1) < 1e-6);
  assert.equal(flickIntent(20,21,"left",14),"right");
  assert.equal(flickIntent(20,21,"deep",14),"deep");
  assert.equal(flickIntent(13,22,"right",14),"deep");
  assert.equal(flickIntent(1,4,"deep",14),"auto");
});

test("均衡档只为朝来球的主动满推使用冲刺，反向输入和松杆不被抢走", () => {
  const actor = {x:-1.8,y:3.1,vx:0,vy:0,height:1.78,cool36:0,jumpT:-1,stunT:0};
  const ball = {hitter:"cpu",type:"drive",toX:2.25,toY:3,dur:0.48,t:0.12,path:[
    {t:0,x:1,y:-3,z:1.9,vz:-3},{t:0.48,x:2.25,y:3,z:0,vz:-4},
  ]};
  const step = (x,mode="balanced")=>dynamicStep(ball,actor,5.45,mode,x,0,false,1/120);
  assert.equal(step(0).dash,false);
  assert.equal(step(-1).x,-1);
  assert.equal(step(0.45).dash,false);
  assert.ok(step(1).dash);
  assert.equal(step(1).dash,false);
  assert.equal(step(0).auto,false);
  ball.t+=0.26;
  assert.equal(step(0).auto,true);
  assert.equal(step(0,"manual").auto,false);
  assert.equal(step(0,"easy").dash,true);
});

test("网前主动上抢可以提前截击，引拍和出拍共享时机，来球预测保持不变", () => {
  const a = {x:0.13,y:3.31,height:1.78,jumpT:-1,cool36:0,stunT:0};
  const shot = {hitter:"cpu",type:"drop",t:0,dur:1.06,pred:{x:0.64,y:1.5,z:1.9,t:0.625},
    path:[{t:0,x:1.74,y:-2.29,z:0.34,vz:7},{t:0.42,x:0.9,y:0.64,z:2.15,vz:-0.2},
      {t:0.625,x:0.64,y:1.5,z:1.9,vz:-2},{t:1.06,x:0.24,y:2.87,z:0,vz:-6}]};
  dynamicStep(shot,a,5.45,"balanced",0,0,false,1/120);
  const passive = dynamicNetLead(shot);
  dynamicStep(shot,a,5.45,"balanced",0,-1,false,1/120);
  const early = dynamicNetLead(shot);
  assert.ok(early > 0 && early + 0.08 < passive);
  assert.equal(shot.pred.t,0.625);
  for (const delta of [-0.005,0.005]) {
    shot.t = (early + delta) / shot.dur;
    assert.equal(readyToSwing(shot,a,{y:1,z:2},{rel:0.6},5.45),delta>0);
  }
});

test("持续掉帧降低渲染分辨率，短抖动不降档，回合中不突然升档", () => {
  const adapt = frameBudget();
  let dpr=1.5;
  const frames = (count,dt,restore=true) => {
    for(let i=0;i<count;i++)dpr=adapt(dt,dpr,restore);
  };
  frames(1,0.1); frames(60,1/60);
  assert.equal(dpr,1.5);
  frames(30,1/30);
  assert.equal(dpr,1.25);
  frames(100,1/30);
  assert.equal(dpr,1);
  frames(420,1/60,false);
  assert.equal(dpr,1);
  frames(60,1/60);
  assert.equal(dpr,1.25);
  frames(360,1/60);
  assert.equal(dpr,1.5);
});

test("横屏双指抢位与出拍互不干扰，跑位档位独立保存，远角手动抢位有实际收益", { timeout:60000 }, async t => {
  const executablePath=process.env.EDGE_PATH||["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe"].find(existsSync);
  const browser=await chromium.launch({executablePath,args:["--enable-unsafe-swiftshader","--mute-audio"]});
  t.after(()=>browser.close());
  const p=await browser.newPage({isMobile:true,hasTouch:true,offline:true,viewport:{width:844,height:390}});
  p.setDefaultTimeout(8000);
  const errors=[];
  p.on("pageerror", e=>errors.push(e.message));
  await p.addInitScript(()=>{
    window.__installMotionAudit=a=>window.audit=a;
    const raf=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=f=>f.name==="frame"?(window.advance=f,0):raf(f);
  });
  await p.goto(new URL("../index.html",import.meta.url).href);
  await p.tap("#openScheme");
  await p.tap('[data-scheme="dynamic"]');
  assert.equal(await p.getAttribute('[data-assist="balanced"]',"aria-pressed"),"true");
  for(const [width,height] of [[568,320],[844,390],[390,844]]){
    await p.setViewportSize({width,height});
    assert.ok(await p.evaluate(()=>[...document.querySelectorAll("[data-assist]")].every(b=>{
      const r=b.getBoundingClientRect();
      return r.width>=44 && r.height>=36 && r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight;
    })));
  }
  await p.tap('[data-assist="manual"]');
  await p.tap("#resumeBattle");
  await p.reload();
  assert.equal(await p.evaluate(()=>audit.gameState.dynamicAssist),"manual");
  await p.setViewportSize({width:844,height:390});
  await p.tap("#openScheme");
  await p.tap('[data-assist="balanced"]');
  await p.tap("#resumeBattle");
  await p.tap("#startBtn");
  await p.evaluate(()=>{
    const g=__gameTest;
    g.start();window.advance(100);g.scenario("deep-clear");g.setPaused(false);
    g.setPlayer(-2,1.25);g.step(.1);audit.draw();
  });
  assert.ok(await p.isVisible("#joyGuide"));
  const cdp=await p.context().newCDPSession(p);
  const touch=(type,...touchPoints)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints});
  const joy={id:1,x:117,y:256};
  const rect=await p.locator("#dynamicHit").boundingBox();
  const shot={id:2,x:rect.x+rect.width/2,y:rect.y+rect.height/2};
  await touch("touchStart",joy);
  await touch("touchMove",{...joy,x:154,y:306});
  await p.waitForFunction(()=>audit.input.joyY>0.6);
  const moving={...joy,x:154,y:306};
  await touch("touchStart",moving,shot);
  await touch("touchMove",moving,{...shot,x:shot.x-36});
  await p.waitForFunction(()=>document.querySelector("#dynamicHit small").textContent==="打左路");
  await touch("touchEnd",{...shot,x:shot.x-36});
  await p.waitForFunction(()=>audit.gameState.pendingHit?.plan?.direction==="left");
  assert.ok(await p.evaluate(()=>audit.input.joyY>0.6));
  await touch("touchCancel");
  await p.waitForFunction(()=>audit.input.joyY===0);
  const cases=await p.evaluate(()=>{
    const g=__gameTest, a=audit,s=a.gameState;
    const run=(mode,steer)=>{
      g.scenario("deep-clear");g.setPaused(false);s.dynamicAssist=mode;g.setPlayer(-2,1.25);
      const incoming=s.shot;
      let ready=false;
      for(let i=0;i<330&&s.shot===incoming;i++){
        a.input.joyX=steer&&i<34 ? 0.47:0;
        a.input.joyY=steer&&i<34 ? 0.88:0;
        if(!ready&&(1-incoming.t)*incoming.dur<.92){
          for(const k of ["keydown","keyup"]) dispatchEvent(new KeyboardEvent(k,{key:" "}));
          ready=true;
        }
        g.step(1/120);
      }
      return [s.shot?.hitter??null,a.player.y];
    };
    return [run("easy",false),run("balanced",false),run("balanced",true),run("manual",false)];
  });
  assert.deepEqual(cases.map(r=>r[0]),["you",null,"you",null]);
  assert.equal(cases[3][1],1.25);
  assert.deepEqual(errors,[]);
});
