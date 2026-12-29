import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { impactOf, recoilAt } from "../src/impact.js";
import { synthesize, voiceFor } from "../src/audio/strike.js";

test("击球反馈读取实际球种和质量，镜头回弹按触球时间衰减", () => {
  const feel = (type, smashClass, quality, hitter = "you") =>
    impactOf(Object.freeze({ type, smashClass, quality, hitter }));
  const heavy = feel("smash", "heavy");
  const half = feel("smash", "half");
  const point = feel("smash", "point");
  const net = feel("net");
  assert.ok(heavy.ms > half.ms && half.ms > point.ms && point.ms > net.ms);
  assert.ok(heavy.kick > point.kick && point.kick > net.kick && !net.kick);
  assert.equal(feel("smash", "heavy", "perfect", "cpu").ms, 0);
  assert.equal(impactOf({type:"drop",variant:"chopDrop"}).kind, "cut");
  assert.equal(impactOf({type:"push",variant:"farBlock"}).kind, "block");
  assert.ok(feel("drive", null, "weak").energy < feel("drive", null, "perfect").energy);
  assert.equal(recoilAt(0, 1), 0);
  assert.ok(recoilAt(0.025, 1) > 0.5);
  assert.ok(recoilAt(0.075, 1) < 0);
  assert.equal(recoilAt(0.132, 1), 0);
  assert.equal(recoilAt(0.025, 0), 0);
});

test("六类触球声音在常用采样率下起止无跳变，峰值留有余量", () => {
  const voices = new Set(["heavy","point","drive","clear","cut","net"].map(voiceFor));
  assert.equal(voices.size, 6);
  for (const rate of [44100, 48000]) {
    for (const voice of voices) {
      const energies = [];
      for (const grade of ["weak","good","perfect"]) {
        const samples = new Float32Array(Math.ceil(rate * 0.17));
        synthesize(samples, rate, voice, grade);
        assert.ok(samples[0] === 0 && samples.at(-1) === 0);
        assert.ok(samples.every(v => Number.isFinite(v) && Math.abs(v) < 1));
        energies.push(samples.reduce((sum, v) => sum + v * v, 0));
      }
      assert.ok(energies[0] > 0 && energies[0] < energies[1] && energies[1] < energies[2]);
    }
  }
});

test("离线对局每次触球仅播放一个合成采样，减少动态、静音和关闭特效互不覆盖", { timeout: 45000 }, async t => {
  const executablePath = process.env.EDGE_PATH || [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ].find(existsSync);
  const b = await chromium.launch({executablePath,args:["--enable-unsafe-swiftshader","--mute-audio"]});
  t.after(() => b.close());
  const p = await b.newPage({viewport:{width:844,height:390},offline:true,isMobile:true,hasTouch:true});
  const errors = [];
  p.on("pageerror", error => errors.push(error.message));
  await p.addInitScript(() => {
    window.__installMotionAudit = a => window.audit = a;
    window.taps = [];
    window.plays = [];
    window.StarCourt = {
      hasMotor: () => true, hasVoice: () => false,
      pulseImpact: (ms, amplitude) => taps.push([ms, amplitude]),
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer?.duration >= 0.17 && this.buffer.duration < 0.171) plays.push(this.buffer);
      return start.apply(this,args);
    };
  });
  await p.goto(new URL("../index.html", import.meta.url).href);
  await p.tap("#startBtn");
  for (const reduced of [false, true]) {
    await p.emulateMedia({reducedMotion:reduced ? "reduce" : "no-preference"});
    await p.waitForFunction(r => audit.view3.liveLens === !r, reduced);
    const results = await p.evaluate(() => {
      const a = audit, g = __gameTest, id = name => document.getElementById(name);
      const rounds = [];
      for (const charge of [1,0]) {
        plays.length = taps.length = 0;
        g.start();
        g.camPreset("match");
        g.forceServe(2,3,"cpu");
        g.setPaused(false);
        g.serve("flick");
        const serve = [plays.length,taps.length];
        const y = charge ? 3.35 : 4.3;
        g.setPlayer(-0.98,y);
        Object.assign(a.ball,{x:-0.64,y:y-0.31,z:charge ? 2.53 : 2.47,visible:true});
        a.gameState.shot.t = 0.81;
        if (charge) Object.assign(a.gameState.shot,{type:"lift",actualDepth:4.25});
        const ok = a.tryPlayerHit("c",charge,{zMode:"long"});
        g.step(0.036);
        g.setPaused(true);
        a.draw();
        const s = a.gameState.shot;
        const coords = () => [s.t,a.ball.x,a.ball.y,a.ball.z];
        const before = coords();
        const offset = () => a.view3.camera3.projectionMatrix.elements[9];
        const on = offset();
        id("impactFx").click();
        a.draw();
        const off = offset();
        id("impactFx").click();
        a.draw();
        rounds.push({ok,serve,plays:plays.length,taps:taps.slice(),kind:s.smashClass,
          stable:on === offset() && before.every((v,i) => v === coords()[i]),
          kick:on !== off,tag:id("contactTag").textContent});
      }
      id("soundBtn").click();
      plays.length = 0;
      g.forceServe(0,0,"you");
      g.setPaused(false);
      g.serve("short");
      const muted = plays.length === 0;
      id("soundBtn").click();
      g.setPaused(true);
      return {rounds,muted};
    });
    assert.ok(results.muted);
    for (const r of results.rounds) {
      assert.deepEqual(r.serve,[1,0]);
      assert.equal(r.plays,2);
      assert.equal(r.taps.length,reduced ? 0 : 1);
      assert.ok(r.ok && r.stable);
      assert.equal(r.kick,!reduced);
    }
    const [heavy,point] = results.rounds;
    assert.equal(heavy.kind,"heavy");
    assert.equal(point.kind,"point");
    assert.match(heavy.tag,/重杀/);
    assert.match(point.tag,/点杀/);
    if (!reduced) assert.ok(heavy.taps[0][0] > point.taps[0][0] && heavy.taps[0][1] > point.taps[0][1]);
  }
  assert.deepEqual(errors,[]);
});
