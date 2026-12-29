import {test} from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import audit from "../tools/ground392.cjs";
import {shotBinding,initialSchemes} from "../src/input/bindings.js";

test("模式只接受本布局的键，旧设置在普通入口迁移",()=>{
  const allowed={modern:"jkl",classic:"uiojkl",dynamic:"",3:"jkl",6:"uiojkl"};
  for(const [m,keys] of Object.entries(allowed)){
    for(const k of "zxcuiojkl") assert.equal(!!shotBinding(m,k),keys.includes(k));
    for(const k of ["JK","Enter","", "ArrowDown"]) assert.equal(shotBinding(m,k), null);
  }
  for(const [prefs,mode] of [[{},"modern"],[{sixKeys:false,modern:false},"modern"],
    [{sixKeys:true,classic:false},"classic"],[{dynamic:true},"dynamic"]]){
    assert.equal(initialSchemes((k,d)=>prefs[k]??d,false).selected,mode);
  }
});

test("现代模式发接球、按键顺序、方向锁定、切换及失焦",async t=>{
  const b=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader","--mute-audio"]});
  t.after(()=>b.close());
  const p=await b.newPage({offline:true});
  await p.addInitScript(audit.setupGroundAudit);
  await p.goto(new URL("../index.html",import.meta.url).href);
  assert.deepEqual(await p.locator("[data-scheme]").evaluateAll(nodes=>nodes.map(x=>x.dataset.scheme)),["dynamic","modern","classic"]);
  await p.click("#startBtn");
  const sample=await p.evaluate(()=>{
    const g=__gameTest, a=motionAudit, send=(k,d)=>window.dispatchEvent(new KeyboardEvent(d?"keydown":"keyup",{key:k}));
    const tap=k=>{send(k,true);send(k,false)};
    const shot=()=>{g.scenario("flat-clear");g.setPaused(false)};
    g.start();g.forceServe(0,0,"you");
    for(const k of "zxcuio")tap(k);
    const waiting=a.gameState.state;tap("j");
    const serve=a.gameState.shot?.type;
    shot();
    for(const k of "zxcuio")tap(k);
    const idle=!a.gameState.pendingHit&&!document.querySelector(".six.down");
    const runs=[];
    for(const keys of ["dj","jd","wj","jw"]){
      shot();
      for(const k of keys)send(k,true);
      g.step(.06);
      runs.push([a.player.x,a.player.y,a.player.vx,a.player.vy]);
      for(const k of keys)send(k,false);
    }
    shot();send("j",true);tap("ArrowRight");tap("ArrowUp");send("j",false);
    const aim=a.gameState.pendingHit.plan;
    shot();send("k",true);window.dispatchEvent(new Event("blur"));send("k",false);
    const clean=!a.gameState.pendingHit&&!document.querySelector(".six.down");
    shot();send("l",true);document.querySelector("#switch26").click();send("l",false);
    const switched=!a.gameState.pendingHit&&!document.querySelector(".six.down");
    return {waiting,serve,idle,runs,aim,clean,switched};
  });
  assert.equal(sample.waiting,"serveWait");assert.equal(sample.serve,"serveFlick");
  assert.ok(sample.idle&&sample.clean&&sample.switched);
  const [a,b1,c,d]=sample.runs;
  assert.deepEqual(a,b1);assert.deepEqual(c,d);
  assert.ok(a[2]>0&&c[3]<0);
  assert.ok(sample.aim.x>0&&sample.aim.depthStep===1);
});
