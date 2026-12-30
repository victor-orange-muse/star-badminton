import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { createRally, pointMoment, scoreStory } from "../src/ui/battle/moments.js";
import { createAudience } from "../src/audio/reactions.js";
import { reactCrowd } from "../src/render/environment/crowd.js";

function executable() {
  return ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe"].find(existsSync);
}

function history(sequence) {
  let you=0, cpu=0;
  return Array.from(sequence, c => {
    if (c==="A") you++; else cpu++;
    return {you,cpu,winner:c==="A"?"you":"cpu"};
  });
}

test("连续得分、真正反超、双方连救赛点和终场逆转只读连续的逐分历史",()=>{
  const story = sequence=>{
    const h=history(sequence);
    return scoreStory(h,h.at(-1),7);
  };
  assert.equal(story("AAA").title,"我方连得 3 分");
  assert.equal(story("ABA").swing,false);
  assert.equal(story("ABBAA").title,"我方反超");
  assert.equal(story("AAABBBBBBAA").title,"我方连救 2 个赛点");
  assert.equal(story("AAABBBBBBAAA").phase,"双赛点");
  assert.equal(story("AAABBBBBBAAAA").title,"我方逆转获胜");
  assert.equal(story("BBBAAAAAABBBB").saved,3);
  assert.equal(story("BBBAAAAAABBBB").title,"对手逆转获胜");
  const discontinuous = [...history("AAABBBBBBAAA"),{you:7,cpu:3,winner:"you"}];
  const restart = scoreStory(discontinuous,discontinuous.at(-1),7);
  assert.equal(restart.run,1);
  assert.equal(restart.saved,0);
  assert.equal(restart.comeback,false);
});

test("只统计接回的扣杀，防守反击、近线、多拍、失误和固定节奏分别处理",()=>{
  const r=createRally();
  const a=createAudience(7), h=history("ABA"), score=h.at(-1);
  const moment=(line=null,compact=false,fault=null)=>pointMoment(7,h,{...score,fault},
    r.finish("you",10),a.point(score),line,compact);
  r.hit("cpu","serveShort",0,false);
  assert.equal(moment().hold,1.05);
  for(const sequence of ["AAA","AAAAAA"]){
    const streak=history(sequence);
    const simple=pointMoment(7,streak,streak.at(-1),r.finish("you",1),a.point(score),null,false);
    assert.equal(simple.hold,1.05);
    assert.equal(simple.reaction,"claps");
  }
  assert.ok(moment(null,false,"out").hold < moment().hold);
  const line=moment({near:true,painted:true});
  assert.ok(line.hold>1.6 && line.delay>moment().delay);
  assert.equal(line.ruling,"压线得分");
  r.hit("you","lift",1,false);
  r.hit("cpu","smash",2,false);
  assert.equal(r.finish("you",3).blocks,0);
  r.hit("you","drive",3,false);
  assert.equal(moment().note,"防守反击");
  r.hit("cpu","smash",4,false);
  r.hit("you","lift",5,true);
  assert.equal(moment().note,"接住 2 次扣杀");
  assert.equal(moment().reaction,"cheer");
  for(let i=6;i<20;i++) r.hit(i%2?"you":"cpu","drive",i,false);
  assert.ok(moment().hold>=2);
  assert.equal(moment(null,true).hold,1.05);
  r.hit("you","serveShort",21,false);
  assert.equal(r.finish("you",22).dives,0);
  assert.equal(r.finish("cpu",22).replies,0);
});

test("连续接杀逐步升温，压低下一分首拍，普通球不会每拍惊呼",()=>{
  const a=createAudience(7);
  const hit=(type,t,carry=0)=>a.hit({type,fromZ:1.4},null,t,3,1,carry);
  hit("serveShort",0);
  const returns=[];
  for(let i=0;i<3;i++){
    assert.equal(hit("smash",i*2+1).reaction,null);
    returns.push(hit("lift",i*2+1.4).reaction);
  }
  assert.deepEqual(returns,[null,"catch","rise"]);
  assert.equal(hit("serveShort",7,1).pressure,0);
  const ordinary=Array.from({length:20},(_,i)=>hit("clear",8+i*0.7,1));
  assert.equal(ordinary.filter(s=>s.reaction).length,1);
});

test("靠近落点的看台先动，重复绘制不漂移，收势后精确复位",()=>{
  const n=240, data=new Float32Array(n*80), heads=new Float32Array(n*32);
  for(let k=0;k<n;k++){
    const i=k*80,side=k%2?1:-1;
    data[i+8]=-side*.29; data[i+12]=side*8; data[i+13]=.8;
    data[i+30]=.2; data[i+62]=-.2;
  }
  const mesh={visible:true,count:5*n,instanceMatrix:{array:data},children:[{instanceMatrix:{array:heads}}]};
  const base=data.slice(),wave={energy:1,side:1,delay:.1,duration:2.2,kind:"roar"};
  reactCrowd(mesh,.21,wave);
  const moved=side=>Array.from({length:n/2},(_,i)=>data[(2*i+side)*80+13]>.801).filter(Boolean).length;
  assert.ok(moved(1)>40);
  assert.equal(moved(0),0);
  reactCrowd(mesh,.76,wave);
  assert.ok(moved(0)>40);
  const frame=data.slice();
  reactCrowd(mesh,.76,wave);
  assert.deepEqual(data,frame);
  reactCrowd(mesh,-1,null);
  assert.deepEqual(data,base);
  assert.ok(heads.every(v=>v===0));
});

test("手机横屏连救赛点，快进不误发球，固定节奏可保存，重开与训练不串场", {timeout:60000},async t=>{
  const executablePath=process.env.EDGE_PATH||executable();
  const browser=await chromium.launch({executablePath,args:["--mute-audio","--enable-unsafe-swiftshader"]});
  t.after(()=>browser.close());
  const page=await browser.newPage({offline:true,isMobile:true,hasTouch:true,viewport:{width:844,height:390}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const raf=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>fn.name==="frame"?0:raf(fn);
    window.__installMotionAudit=a=>window.audit=a;
    window.calls=[];
    window.StarCourt={hasVoice:()=>true,hasMotor:()=>false,score:(a,b)=>calls.push([a,b]),stopCall:()=>{}};
  });
  await page.goto(new URL("../index.html",import.meta.url).href);
  await page.tap("#startBtn");
  const result=await page.evaluate(()=>{
    const g=__gameTest,a=audit,s=a.gameState;
    g.start();g.setPaused(false);
    window.linePoint=you=>{
      g.forceServe(you,6,"you");a.draw();g.serve("flick");a.cpu.tried=true;
      const shot=s.shot,end=shot.path.at(-1);
      end.x=shot.toX=2.58;end.y=shot.toY=-5;shot.fault=null;shot.t=.9999;
      g.step(.17);a.draw();
      return s.pointHold;
    };
    for(let i=3;i<5;i++){linePoint(i);g.step(2);a.draw()}
    calls.length=0;
    const hold=linePoint(5),before=calls.length;
    g.step(.21);a.draw();a.draw();
    return [hold,before,calls.slice(),s.scoreYou,s.scoreCpu];
  });
  assert.deepEqual(result,[1.78,0,[[6,6]],6,6]);
  assert.equal(await page.textContent("#pointTitle"),"我方连救 3 个赛点");
  for(const [width,height] of [[844,390],[568,320],[480,320],[390,844],[320,640]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>audit.draw());
    await page.waitForTimeout(90);
    assert.ok(await page.evaluate(()=>{
      const rect=id=>document.getElementById(id).getBoundingClientRect();
      const r=rect("skipBreak"),slate=rect("pointSlate");
      return r.width>=43 && r.right<=innerWidth && slate.left>=0 && slate.right<=rect("battlePause").left &&
        !!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest("#skipBreak");
    }),"layout "+width);
  }
  await page.tap("#skipBreak");
  assert.deepEqual(await page.evaluate(()=>{
    __gameTest.step(.02);audit.draw();
    const s=audit.gameState;
    return [s.state,s.server,s.scoreYou,s.scoreCpu,!!s.shot,document.getElementById("pointSlate").hidden];
  }),["serveWait","you",6,6,false,true]);
  const end=await page.evaluate(()=>linePoint(6));
  assert.ok(end>3);
  assert.equal(await page.textContent("#pointTitle"),"我方逆转获胜");
  await page.evaluate(()=>{__gameTest.start();audit.draw();document.getElementById("dynamicBreaks").click()});
  await page.reload();
  assert.equal(await page.getAttribute("#dynamicBreaks","aria-pressed"),"false");
  await page.tap("#startBtn");
  assert.deepEqual(await page.evaluate(()=>{
    const g=__gameTest;
    g.start();g.forceServe(5,6,"you");g.serve("short");
    audit.cpu.tried=true;g.step(.02);
    audit.gameState.shot.t=.9999;
    g.step(.4);audit.draw();
    const hold=audit.gameState.pointHold;
    g.scenario("net-shot");audit.draw();
    return [hold,document.getElementById("pointSlate").hidden,document.body.classList.contains("point-live")];
  }),[1.05,true,false]);
  assert.deepEqual(errors,[]);
});

async function meter({source,bank}) {
  const {createVenue,decodeVenue}=await import(source);
  const hz=32000, length=hz*2;
  const buffer=await decodeVenue(new OfflineAudioContext(2,length,hz),bank);
  async function render({side=0,voice=false,key=0,serve=false,cut=false}={}){
    const ac=new OfflineAudioContext(2,length,hz);
    const mix=createVenue(ac,ac.destination,ac.destination,buffer);
    mix.setPhase(serve?"serveWait":"pointEnd",1,key);
    if(!serve)mix.point({reaction:"roar",energy:1,extended:true,side,delay:0.095,voiceAt:0.24},voice);
    if(cut)mix.quiet();
    const audio=await ac.startRendering();
    const channels=[audio.getChannelData(0),audio.getChannelData(1)];
    const rms=(lo,hi,c)=>{
      let sum=0;
      for(let i=lo*hz;i<hi*hz;i++)sum+=c[i]*c[i];
      return Math.sqrt(sum/((hi-lo)*hz));
    };
    let peak=0;
    for(const c of channels)for(const x of c)peak=Math.max(peak,Math.abs(x));
    return {early:channels.map(c=>rms(.12,.25,c)),middle:channels.map(c=>rms(.42,.85,c)),
      tail:channels.map(c=>rms(1.5,1.9,c)),peak};
  }
  return {left:await render({side:-1}),right:await render({side:1}),duck:await render({side:1,voice:true}),
    ordinary:await render({serve:true}),tight:await render({serve:true,key:1}),mute:await render({cut:true})};
}

test("真实离线声库分区响应，报分让出声场，决胜发球前收声，静音取消待播欢呼", {timeout:30000},async t=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH||executable(),
    args:["--mute-audio","--enable-unsafe-swiftshader"]});
  t.after(()=>browser.close());
  const page=await browser.newPage({offline:true});
  const jsURL=code=>"data:text/javascript;base64,"+Buffer.from(code).toString("base64");
  const reactions=jsURL(readFileSync(new URL("../src/audio/reactions.js",import.meta.url),"utf8"));
  const source=jsURL(readFileSync(new URL("../src/audio/venue.js",import.meta.url),"utf8").replace("./reactions.js",reactions));
  const bank="data:audio/mpeg;base64,"+readFileSync(new URL("../src/audio/arena.mp3",import.meta.url)).toString("base64");
  const {left,right,duck,ordinary,tight,mute}=await page.evaluate(meter,{source,bank});
  assert.ok(left.early[0]>left.early[1] && right.early[1]>right.early[0]);
  assert.ok(right.peak>0.05 && right.peak<1 && left.peak<1);
  for(let i=0;i<2;i++){
    assert.ok(duck.middle[i]<right.middle[i]*0.6 && duck.tail[i]>right.tail[i]*0.9);
    assert.ok(tight.middle[i]>0 && tight.middle[i]<ordinary.middle[i]*0.6);
  }
  assert.equal(mute.peak,0);
});
