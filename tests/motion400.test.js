import {test} from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import audit from "../tools/ground392.cjs";
import fixture from "../tools/motion400.cjs";
import {createMotionStream} from "../src/dev/motionState.js";

async function open(t){
  const b=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader","--mute-audio"]});
  t.after(()=>b.close());
  const p=await b.newPage({offline:true});
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  t.after(()=>assert.deepEqual(errors,[]));
  p.setDefaultTimeout(6500);
  await p.addInitScript(audit.setupGroundAudit);
  await p.goto(new URL("../index.html",import.meta.url).href);
  await p.click("#startBtn");
  await p.evaluate(()=>{__gameTest.start();__gameTest.scenario("short-high")});
  return p;
}

test("临时换反手交接连续，后交叉脚底不随帧率爬升，左右手五档帧率",{timeout:90000},async t=>{
  const p=await open(t);
  for(const hz of [30,60,120,144,240])for(const left of [false,true]){
    const {frames,lead,samples}=await fixture.sample(p,hz,left,
      ["头顶临时变反手","反手过渡","后场反手","反手高远","正手推球"]);
    const hit=frames[lead].you;
    assert.equal(hit.hand,left?"左":"右");
    assert.ok(hit.metrics.tipSpeed>0);
    assert.ok(hit.com.every(Number.isFinite));
    const label=hz+" "+left;
    assert.ok(hit.metrics.grip<.09,label+" hand "+hit.metrics.grip);
    for(const {name,frames:rows} of samples) {
      const maxSole=Math.max(...rows.flatMap(f=>f.you.feet.map(s=>s.floor)));
      assert.ok(maxSole<.15,label+" "+name+" sole "+maxSole);
      assert.ok(rows.every(f=>Object.values(f.you.joints).flat().every(Number.isFinite)),name);
      if(hz>=120) assert.ok(rows.every(f=>!f.you.flags.includes("骨盆突移")),label+" "+name);
    }
    if(hz>=60)assert.ok(frames.every(f=>!f.you.flags.includes("持拍手突移")),label);
  }
});

function body(x){
  const hand=[x,1.2,0],base=[0,.9,0];
  return {root:[0,0,0],com:base,feet:[],hull:[],joints:{pelvis:base,shoulderLine:base,
    "upper.bat":base,"elbow.bat":hand,"palm.bat":hand,sweetSpot:hand}};
}
test("连续快速挥拍保持通过，孤立突移报警，不跨分、重复帧或时间跳跃拼接",()=>{
  const s=createMotionStream(6);
  const add=(t,x)=>s.append(t,{}, {you:body(x)});
  [0,.15,.3,.45].forEach((x,i)=>add(i/60,x));
  assert.ok(s.frames().every(f=>!f.you.flags.length));
  s.end();
  [0,.006,.299,.313].forEach((x,i)=>add(i/120,x));
  assert.deepEqual(s.frames()[2].you.flags,["持拍手突移"]);
  add(3/120,1);
  assert.equal(s.frames().length,4);
  add(.8,0);
  assert.equal(s.frames().at(-1).you.metrics,undefined);
  for(let i=0;i<20;i++)add(1+i/60,1);
  assert.equal(s.frames().length,6);
  add(.1,1);
  assert.equal(s.frames().length,1);
});

test("诊断只读取实战，能查看两方、切角度和清空，暂停不追加样本",{timeout:45000},async t=>{
  const p=await open(t);
  const panel=async()=>{
    await p.click("#battlePause");
    await p.click('[data-tab="visuals"]');
    await p.click("#motionCheck");
  };
  const step=n=>p.evaluate(n=>{
    const a=motionAudit;
    for(let i=0;i<n;i++)advanceGround(window.tick=(window.tick??100)+1000/60);
    return a.motionCapture.frames().length;
  },n);
  assert.equal(await step(3),0);
  await panel();
  await p.click("#mArm");
  await p.click("#mClose");
  await p.click("#resumeBattle");
  const size=await step(14);
  assert.ok(size>=10);
  await panel();
  assert.equal(await step(2),size);
  await p.selectOption("#mSide","cpu");
  await p.selectOption("#mAngle","2");
  await p.locator("#mSlider").press("Home");
  assert.equal(await p.inputValue("#mSlider"),"0");
  await p.click("#mNext");
  assert.equal(await p.inputValue("#mSlider"),"1");
  await p.click("#mPrev");
  assert.equal(await p.inputValue("#mSlider"),"0");
  assert.ok(await p.locator("#mPose circle").count()>8);
  const result=await p.evaluate(()=>{
    const a=motionAudit, g=a.gameState;
    const snapshot=()=>JSON.stringify([g.timeNow,g.shot.t,a.player.x,a.player.y,a.player.vx,
      a.player.vy,a.cpu.x,a.cpu.y,a.view3.starYou.rig.sides[0].palm.p,a.view3.starYou.gait?.time]);
    const before=snapshot();
    const samples=Array.from({length:10},()=>JSON.stringify(a.readBody(a.view3.starYou,a.player)));
    const last=a.motionCapture.frames().at(-1);
    return [before===snapshot(),new Set(samples).size,last.you.joints["palm.bat"].every(Number.isFinite),
      last.cpu.feet.length,last.you.feet.map(f=>f.floor)];
  });
  assert.deepEqual(result.slice(0,4),[true,1,true,2]);
  assert.ok(result[4].every(Number.isFinite));
  const downloaded=p.waitForEvent("download");await p.click("#mSave");
  const download=await downloaded;
  assert.equal(download.suggestedFilename(),"Star401-rally.json");
  const data=JSON.parse((await import("node:fs")).readFileSync(await download.path(),"utf8"));
  assert.equal(data.frames.length,size);
  await p.click("#mClear");
  assert.equal(await p.isVisible("#mReview"),false);
});
