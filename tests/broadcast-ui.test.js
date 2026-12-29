import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";

test("横屏开场、双赛点、触地判罚、静音拖动和关闭转播互不影响比分", {timeout:60000}, async t => {
  const executablePath = process.env.EDGE_PATH || [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ].find(existsSync);
  const browser = await chromium.launch({ executablePath, args:["--enable-unsafe-swiftshader","--mute-audio"] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport:{ width:844, height:390 }, isMobile:true, hasTouch:true, offline:true });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => {
    window.__installMotionAudit = a => window.audit = a;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = fn => fn.name === "frame" ? 0 : raf(fn);
    const start = AudioBufferSourceNode.prototype.start;
    window.strikes = [];
    AudioBufferSourceNode.prototype.start = function(...args) {
      if (Math.abs(this.buffer.duration - 0.17) < 0.001) strikes.push(this.playbackRate.value);
      return start.apply(this, args);
    };
  });
  await page.goto(new URL("../index.html", import.meta.url).href);
  await page.tap("#startBtn");
  const result = await page.evaluate(() => {
    const g = __gameTest, a = audit;
    const id = name => document.getElementById(name);
    g.start();
    g.forceServe(0,0,"you");
    g.setPaused(false);
    a.draw();
    const opener = !id("airIntro").hidden && !!id("airAway").textContent;
    g.forceServe(6,6,"you");
    a.draw();
    const key = id("airStage").textContent;
    g.forceServe(0,0,"you");
    g.serve("flick");
    const s = a.gameState.shot;
    a.cpu.tried = true;
    const end = s.path.at(-1);
    end.x = s.toX = 2.58;
    end.y = s.toY = -5;
    s.fault = null;
    s.t = 0.9999;
    g.step(0.19);
    a.draw();
    strikes.length = 0;
    id("pauseReplay").click();
    return { opener, key, live: id("lineLive").getAttribute("aria-label"), gone: id("airIntro").hidden };
  });
  assert.ok(result.opener && result.gone);
  assert.match(result.key,/双赛点/);
  assert.match(result.live,/压线.*10 mm/);
  await page.waitForFunction(() => strikes.length);
  assert.ok(await page.evaluate(() => strikes.length === 1 && strikes[0] < 0.85));
  await page.tap("#more37");
  await page.tap("#reviewLine37");
  assert.equal(await page.getAttribute("#lineReplay","alt"),result.live);
  assert.ok(await page.isVisible("#lineReplay"));
  assert.equal(await page.textContent("#toggle37"), "播放");
  await page.tap("#prevFrame37");
  assert.equal(await page.isVisible("#lineReplay"),false);
  await page.tap("#nextFrame37");
  await page.tap("#close37");
  await page.evaluate(() => {
    document.getElementById("broadcastLive").click();
    document.getElementById("replaySound").click();
    audit.draw();
    document.getElementById("pauseReplay").click();
  });
  await page.waitForFunction(() => Number(document.querySelector("#point37 input").value) > 0.04);
  assert.deepEqual(await page.evaluate(() => [strikes.length, document.getElementById("lineLive").hidden,
    audit.gameState.scoreYou, audit.gameState.scoreCpu]), [1,true,1,0]);
  assert.deepEqual(errors, []);
});
