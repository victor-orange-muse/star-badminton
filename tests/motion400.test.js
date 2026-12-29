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
    assert.ok(hit.metrics.tipSpeed>2 && hit.metrics.tipSpeed<45,hz+" Hz racket "+hit.metrics.tipSpeed);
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

// Moving diagonal interception. The usual lower, later prediction still
// lies behind the player as the shuttle crosses the shoulder line.
function intercept({speed,jumping,hz,queued}){
  const {player:a,gameState:g,view3,ball,animateStar3,readBody}=motionAudit;
  const m=view3.starYou;
  const pivot={x:-1.08,y:jumping?4.69:3.84};
  const hit={x:jumping?-1.07:-1.38,y:jumping?4.61:4.29,z:jumping?3.05:2.55,pivot};
  const point=d=>({x:hit.x-1.8*d,y:hit.y+speed*d,z:hit.z-d*5,t:d+.7,vx:-1.8,vy:speed,vz:-5});
  const feed={type:"push",variant:"push",hitter:"cpu",dur:1.1,pred:point(.092),path:[point(-.7),point(.4)]};
  const ret={type:jumping?"smash":"drive",hitter:"you",dur:.9,pred:{x:1,y:-3,z:1,t:.41},
    fromX:hit.x,fromY:hit.y,fromZ:hit.z,toX:1,toY:-5};
  m.gait=m.lastCoil=m.splitShot=m.anchor374=m.net393=null;m.rig.time=undefined;
  let prev,max=0;
  const dist=(x,y)=>Math.hypot(...x.map((v,i)=>v-y[i]));
  for(let i=-Math.round(.3*hz);i<=0;i++){
    const d=i/hz,shot=i?feed:ret,jump=jumping&&d>=-.12;
    shot.t=(i?d+.7:d)/shot.dur;
    Object.assign(g,{state:"rally",timeNow:50+d,shot,pendingHit:queued&&i&&d>=-.135?
      {forShot:feed,until:50.08,decided:true,key:"c"}:null});
    const v=jump?1.82:5.8;
    const travel=v*d+(jumping&&!jump?.12*(v-1.82):0);
    Object.assign(a,{x:pivot.x-travel,y:pivot.y+travel,vx:-v,vy:v,jumpT:jump?d+.12:-1,
      jumpLock:jump?{amp:.55,dur:.51}:null,landSquashT:0,charging:false,charge:0,
      swing:i?0:1,stroke30:i?"":"正手",swingKind:ret.type,left372:false,strikeTime30:i?-5:50,
      impact37:i?null:hit,plant373:0,step372:null,brace374:null});
    Object.assign(ball,point(d));animateStar3(m,a,true,1/hz);m.root.updateMatrixWorld(true);
    const joints=readBody(m,a).joints;
    const palm=joints["palm.bat"];
    if(!i)return {max,delta:dist(palm,prev),miss:dist(joints.sweetSpot,[hit.x,hit.z,hit.y])};
    if(prev)max=Math.max(max,dist(palm,prev));
    prev=palm;
  }
}

test("移动中截推球，晚点预判不能把高点引拍拉回腰间",{timeout:45000},async t=>{
  const p=await open(t);
  for(const jumping of [false,true])for(const speed of [9,14])
    for(const queued of [false,true])for(const hz of [120,240]){
      const row=await p.evaluate(intercept,{jumping,speed,queued,hz});
      const info=JSON.stringify({jumping,speed,queued,hz,...row});
      assert.ok(row.max*hz<22, info);
      assert.ok(row.delta<(jumping?.18:.12), info);
      assert.ok(row.miss<.018, info);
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
  assert.equal(download.suggestedFilename(),"Star402-rally.json");
  const data=JSON.parse((await import("node:fs")).readFileSync(await download.path(),"utf8"));
  assert.equal(data.frames.length,size);
  assert.ok(data.frames.at(-1).shot.ball.every(Number.isFinite));
  assert.ok(Number.isFinite(data.frames.at(-1).you.lift));
  await p.click("#mClear");
  assert.equal(await p.isVisible("#mReview"),false);
});
