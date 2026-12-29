import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";

async function openLive(t, mobile) {
  const executablePath = process.env.EDGE_PATH || [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ].find(existsSync);
  const browser = await chromium.launch({executablePath,args:["--enable-unsafe-swiftshader"]});
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport:mobile ? {width:844,height:390} : {width:800,height:450},
    isMobile:mobile, hasTouch:mobile, offline:true });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => {
    window.__installMotionAudit = a => window.audit = a;
    window.calls = [];
    window.taps = [];
    window.stops = 0;
    window.StarCourt = {
      hasVoice:()=>true, hasMotor:()=>true,
      score:(a,b)=>calls.push([a,b]), stopCall:()=>stops++, pulse:ms=>taps.push(ms)
    };
  });
  await page.goto(new URL("../index.html", import.meta.url).href);
  await page.click("#startBtn");
  t.after(() => assert.deepEqual(errors, []));
  return page;
}

test("正式单打的报分、运镜、震动和观众只读取比赛结果，重开和训练不留残影", {timeout:60000}, async t => {
  const page = await openLive(t, true);
  for (const reduce of [false,true]) {
    if (reduce) {
      await page.emulateMedia({reducedMotion:"reduce"});
      await page.reload();
      await page.tap("#startBtn");
    }
    const stats = await page.evaluate(() => {
      const g = __gameTest, a = audit, v = a.view3, s = a.gameState;
      const byId = id => document.getElementById(id);
      const base = v.arena.crowdMesh.instanceMatrix.array.slice();
      const lit = () => v.arena.ribbonLight.age.value >= 0;
      const changed = () => base.some((x,i) => x !== v.arena.crowdMesh.instanceMatrix.array[i]);
      g.start();
      g.camPreset("match");
      g.forceServe(6,6,"you");
      g.setPaused(false);
      g.serve("flick");
      let out = 0, count = 0;
      const p = new THREE.Vector3();
      while (s.state === "rally" && count++ < 500) {
        g.step(1/60);
        a.updateCamera3(1/60);
        p.set(a.ball.x,a.ball.z,a.ball.y).project(v.camera3);
        if (!(Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1)) out++;
      }
      g.step(0.38);
      a.draw();
      const slate = byId("pointSlate"), rect = slate.getBoundingClientRect();
      const report = {
        out, final:s.state, visible:!slate.hidden && rect.top >= 0 && rect.bottom < innerHeight/3,
        score: byId("pointScore").textContent === s.scoreYou + " ∶ " + s.scoreCpu,
        serverFirst: calls.length === 1 && calls[0][0] === 7 && calls[0][1] === 6,
        taps:taps.length, crowd:changed(), lights:lit(), camera:v.liveLens,
        tip:getComputedStyle(byId("serveTip")).visibility,
      };
      g.start();
      a.draw();
      report.restored = !lit() && !changed() && slate.hidden;
      byId("soundBtn").click();
      if (byId("touchPulse").getAttribute("aria-pressed") === "true") byId("touchPulse").click();
      g.forceServe(0,0,"you");
      g.serve("short");
      for(let i=0; i<500 && s.state==="rally"; i++) g.step(1/60);
      report.muted = calls.length===1 && taps.length===report.taps;
      g.scenario("deep-clear");
      a.draw();
      report.practice = slate.hidden && !v.focus && !changed() && !lit();
      byId("soundBtn").click();
      return report;
    });
    assert.deepEqual(stats, {out:0,final:"over",visible:true,score:true,serverFirst:true,
      taps:reduce?0:1,crowd:!reduce,lights:!reduce,camera:!reduce,tip:"hidden",restored:true,muted:true,practice:true});
  }
});

test("报分保留到发球，暂停止声，静音与减少动态效果不覆盖玩家原来的选择", {timeout:45000}, async t => {
  const page = await openLive(t, true);
  const result = await page.evaluate(() => {
    const g = __gameTest, s = audit.gameState;
    g.start();
    g.forceServe(1, 3, "you");
    g.serve("short");
    for (let i = 0; i < 600 && s.state === "rally"; i++) g.step(0.01);
    audit.draw();
    const winnerScore = s.server === "you" ? [s.scoreYou,s.scoreCpu] : [s.scoreCpu,s.scoreYou];
    const count = document.getElementById("chipRally").textContent;
    const detail = document.getElementById("pointDetail").textContent;
    g.step(1.07);
    audit.draw();
    const wait = [s.state, stops, document.getElementById("pointSlate").hidden];
    document.getElementById("battlePause").click();
    return { wait, stops, calls, winnerScore, count, detail };
  });
  assert.deepEqual(result.wait, ["serveWait", 0, true]);
  assert.deepEqual(result.calls, [result.winnerScore]);
  assert.equal(result.stops, 1);
  assert.ok(result.detail.endsWith(result.count));
  await page.click('[data-tab="visuals"]');
  await page.click("#soundBtn");
  assert.ok(await page.isDisabled("#scoreVoice"));
  await page.click("#soundBtn");
  assert.equal(await page.getAttribute("#scoreVoice","aria-pressed"), "true");
  for (const reduce of [true,false]) {
    await page.emulateMedia({ reducedMotion:reduce ? "reduce" : "no-preference" });
    await page.waitForFunction(reduce => audit.view3.liveLens !== reduce, reduce);
    for (const id of ["cameraLive","touchPulse"]) {
      assert.equal(await page.isDisabled("#" + id), reduce);
      assert.equal(await page.getAttribute("#" + id,"aria-pressed"), String(!reduce));
    }
  }
});

test("窄屏星际街机主题的视角按钮、比分和得分条互不遮挡", {timeout:45000}, async t => {
  const page = await openLive(t, false);
  const state = await page.evaluate(() => {
    const g = __gameTest;
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    document.querySelector('[data-theme="B"]').click();
    g.forceServe(6, 6, "you");
    const button = box("#openView"), opponent = box(".hud .cpu");
    const separate = button.left > opponent.right || button.top > opponent.bottom;
    g.serve("flick");
    for (let i=0; i<600 && audit.gameState.state==="rally"; i++) g.step(0.01);
    audit.draw();
    const score = document.querySelector(".hud .cpu");
    const hidden = getComputedStyle(score).visibility === "hidden";
    const ribbon = box("#pointSlate");
    g.start();
    audit.draw();
    return [separate, hidden, ribbon.width > 0 && ribbon.right < button.left,
      getComputedStyle(score).visibility, document.getElementById("pointSlate").hidden];
  });
  assert.deepEqual(state, [true, true, true, "visible", true]);
});
