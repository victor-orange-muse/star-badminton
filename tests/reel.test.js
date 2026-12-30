import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { advanceReplay, replayClock } from "../src/render/replayTime.js";
import { matchReplayWindow } from "../src/render/replayDirector.js";
import { createPointArchive } from "../src/ui/result/pointArchive.js";

test("长帧不追赶进度，固定倍速和变速都完整经过触拍与首次落地", () => {
  const marks = [0.157,0.191,0.405,0.654,0.773];
  for (const clock of [null, replayClock({ start:0, end:1, speed:0.53 },marks)]) {
    let state = { pos:0, elapsed:0 };
    const hits = [];
    for (let i = 0; i < 200 && state.pos < 1; i++) {
      const boundary = marks.find(m => m > state.pos);
      const next = advanceReplay({ ...state, delta:i % 3 === 0 ? 8 : 1/60, clock, rate:1, boundary, end:1 });
      assert.ok(next.pos >= state.pos && next.pos - state.pos < 0.102);
      if (next.pos === boundary) hits.push(boundary);
      state = next;
    }
    assert.equal(state.pos, 1);
    assert.deepEqual(hits, marks);
  }
});

test("一局只认出一拍杀球时也能挑选不同回合，丢失录像与发球失误不充数", () => {
  const archive = createPointArchive();
  function clip(type) {
    const list = ["serveShort", type].map((type,i) => ({
      type, start:i, hitter:i ? "you" : "cpu", smash:type === "smash",
      frames:[[i,4,1,0,0,0,1],[i+1,-4,0,0,0,0,1]],
    }));
    return { list, winner:"you", duration:2.3, ground:{}, flightEnd:2, poses:[] };
  }
  archive.add(null);
  for (const type of ["drive","smash","clear","push"]) archive.add(clip(type));
  const fault = clip("drive");
  fault.list.pop();
  archive.add(fault);
  assert.deepEqual(archive.reel().map(p=>p.index), [1,2,3,4]);
  assert.equal(archive.featured().index,2);
  const c = clip("drive");
  const moment = { focus:0, through:0 };
  assert.equal(matchReplayWindow(c,moment).end, c.duration);
  c.duration = 5;
  assert.equal(matchReplayWindow(c,moment).end, 1);
  archive.reset();
  assert.deepEqual(archive.reel(), []);
});

test("终场及战报使用同一份五段集锦，暂停、切后台、前后切换和重开不串分", {timeout:60000}, async t => {
  const executablePath = process.env.EDGE_PATH || [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ].find(existsSync);
  const browser = await chromium.launch({ executablePath, args:["--enable-unsafe-swiftshader","--mute-audio"] });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport:{width:844,height:390}, hasTouch:true, isMobile:true, offline:true });
  const errors = [];
  p.on("pageerror", e=>errors.push(e.message));
  await p.addInitScript(() => {
    window.__installMotionAudit = a => window.audit = a;
    const raf = requestAnimationFrame.bind(window), cancel = cancelAnimationFrame.bind(window);
    let id = -1, now = 0;
    const pending = new Map();
    window.requestAnimationFrame = f => {
      if (f.name === "frame") { window.advance = f; return 0; }
      if (f.name !== "tick") return raf(f);
      pending.set(--id,f);
      return id;
    };
    window.cancelAnimationFrame = n => n < 0 ? pending.delete(n) : cancel(n);
    window.stepReplay = (ms=100) => {
      now = Math.max(performance.now(),now) + ms;
      if (pending.size > 1) throw Error("重复的回放循环");
      for (const [key, callback] of [...pending]) { pending.delete(key); callback(now); }
      return pending.size;
    };
  });
  await p.goto(new URL("../index.html",import.meta.url).href);
  await p.tap("#startBtn");
  await p.evaluate(() => {
    const {gameState:s,player,cpu,ball}=audit, g=__gameTest;
    g.start();
    window.advance(100);
    let seed=20261224, now=100;
    Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    for(let round=0;round<7;round++){
      const attack=round%2===0;
      g.forceServe(0,round,"cpu");
      g.setPaused(false);
      g.serve(attack?"flick":"short");
      const serve=s.shot;
      for (let frame=0;frame<480 && s.state==="rally";frame++){
        if(attack && s.shot===serve && serve.t>.44 && ball.z<2.54 && ball.y>1.7){
          player.y=ball.y+.41;player.x=ball.x-.38;g.hit("c",1);
        }
        if(s.shot!==serve)cpu.tried=true;
        if(frame%20===0)window.advance(now+=1000/60);
        else g.step(1/60);
      }
    }
    if(s.state!=="over"){g.forceServe(0,6,"cpu");g.serve("short");}
    g.step(3);
  });
  assert.equal(await p.textContent("#reelCount"), "1 / 5");
  const result = await p.evaluate(() => {
    // Keep real camera and replay transforms, omit GPU work during simulated stalls.
    const id = s=>document.getElementById(s);
    const renderer = audit.view3.renderer3, render = renderer.render;
    renderer.render = ()=>{};
    const seen=[], held = new Set(), second = new Set();
    let lastProgress = 0, wipePaused = false;
    const progress=()=>Number(id("recapProgress").style.transform.slice(7,-1));
    stepReplay(8000);
    const afterStall=progress();
    Object.defineProperty(document,"hidden",{value:true,configurable:true});
    document.dispatchEvent(new Event("visibilitychange"));
    stepReplay(9000);
    const background=progress();
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
    for(let i=0;i<500 && id("point37").open;i++){
      const title=id("point37").querySelector("strong").textContent;
      if(seen.at(-1)!==title)seen.push(title);
      if(/得分$/.test(id("airLens").textContent))held.add(title);
      if (id("airLens").textContent.startsWith("2/2")) second.add(title);
      if (!wipePaused && !id("replayWipe").hidden) {
        const frame = id("replayWipe").style.transform;
        id("reelPause").click();
        if (stepReplay(1000) || id("replayWipe").style.transform !== frame) throw Error("暂停后转场继续");
        id("reelPause").click();
        wipePaused = true;
      }
      if (progress() + 1e-6 < lastProgress) throw Error("二次慢放进度倒退");
      lastProgress = progress();
      stepReplay();
    }
    renderer.render = render;
    return { seen, second:second.size, wipePaused, held:held.size, afterStall, background, open:id("point37").open, pending:stepReplay() };
  });
  assert.ok(result.afterStall>0 && result.afterStall<0.02);
  assert.equal(result.background, result.afterStall);
  assert.equal(new Set(result.seen).size,5);
  assert.equal(result.seen.length,5);
  assert.equal(result.held,5);
  assert.equal(result.second,4);
  assert.ok(result.wipePaused);
  assert.equal(result.open,false);
  assert.equal(result.pending,0);
  assert.equal(await p.locator("#pointStrip .reel-pick").count(),5);
  await p.tap("#matchReel");
  assert.equal(await p.textContent("#point37 strong"), result.seen[0]);
  await p.tap("#reelNext");
  assert.equal(await p.textContent("#point37 strong"), result.seen[1]);
  await p.tap("#reelPause");
  assert.equal(await p.evaluate(()=>stepReplay(5000)),0);
  await p.tap("#reelPause");
  assert.equal(await p.evaluate(()=>stepReplay()),1);
  await p.keyboard.press("ArrowLeft");
  assert.equal(await p.textContent("#point37 strong"), result.seen[0]);
  await p.tap("#close37");
  assert.equal(await p.evaluate(()=>stepReplay(5000)),0);
  await p.tap("#pointStrip .featured");
  await p.tap("#lastReplay");
  assert.equal(await p.inputValue("#point37 input"),"0");
  await p.tap("#more37");
  await p.tap("#twoAngles37");
  assert.match(await p.textContent("#airLens"), /^1\/2/);
  await p.evaluate(() => {
    for (let i=0; i<120 && !document.getElementById("airLens").textContent.startsWith("2/2"); i++) stepReplay();
  });
  assert.match(await p.textContent("#airLens"), /^2\/2/);
  await p.tap("#reelPause");
  assert.equal(await p.evaluate(()=>stepReplay(5000)),0);
  await p.tap("#close37");
  await p.tap("#againBtn");
  assert.ok(await p.evaluate(()=>document.getElementById("matchReel").hidden));
  assert.deepEqual(errors,[]);
});
