import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { createAudience, createFootwork } from "../src/audio/reactions.js";

test("看台只回应实际回球，连续救球有间隔，下一次发球重置走势", () => {
  const crowd = createAudience(7);
  const hit = (type, time, fromZ = 2, diving = false) =>
    crowd.hit({type,fromZ}, {ext372:{diving}}, time, 0, 0);
  assert.equal(hit("serveShort",0).pressure,0);
  assert.equal(hit("smash",1).reaction,null);
  assert.equal(hit("lift",1.35,0.42).reaction,"catch");
  hit("smash",2);
  assert.equal(hit("drive",2.3,0.3,true).reaction,null);
  assert.equal(hit("push",3.2,0.3,true).reaction,"gasp");
  assert.equal(crowd.point({you:1,cpu:0}).reaction,"cheer");
  assert.equal(hit("serveFlick",4).pressure,0);
  assert.equal(crowd.point({you:0,cpu:1,fault:"net"}).reaction,"sigh");
  assert.equal(crowd.point({you:0,cpu:1}).reaction,"claps");
  assert.equal(crowd.point({you:6,cpu:6}).reaction,"cheer");
  assert.deepEqual(crowd.point({you:6,cpu:7,fault:"out"}),{reaction:"roar",energy:1});
  for (let i = 0; i < 25; i++) assert.ok(hit("clear",5+i).pressure <= 1);
  assert.equal(crowd.point({you:0,cpu:1,fault:"out"}).reaction,"cheer");
});

test("鞋底声按真实位移、反向急停和落地触发，跳帧、瞬移和空中移动不发声", () => {
  const foot = createFootwork();
  const move = (t,x,jumpT = -1) => foot.read({x,y:1,jumpT},t);
  assert.equal(move(0,0),null);
  assert.equal(move(0.08,0.6),null);
  assert.equal(move(0.16,1.22),"step");
  assert.equal(move(0.24,1.6),null);
  assert.equal(move(0.32,1.2),"brake");
  assert.equal(move(0.4,1.2),null);
  assert.equal(move(0.5,0.7,0),null);
  assert.equal(move(0.6,0.1,0.1),null);
  assert.equal(move(0.7,0),"land");
  assert.equal(move(0.8,0),null);
  assert.equal(move(0.81,2),null);
  assert.equal(move(1.6,1),null);
  foot.reset();
  assert.equal(move(1.7,0),null);
});

test("断网实战只解码一次，静音、暂停、后台、重开和训练都及时停止球馆声", {timeout:60000}, async t => {
  const executablePath = process.env.EDGE_PATH || [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ].find(existsSync);
  const browser = await chromium.launch({executablePath,args:["--enable-unsafe-swiftshader","--mute-audio"]});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true});
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => {
    window.__installMotionAudit = a => window.audit = a;
    window.played = [];
    const proto = AudioBufferSourceNode.prototype, start = proto.start, stop = proto.stop;
    proto.start = function (...args) {
      if (this.buffer?.duration > 40) played.push({src:this,offset:args[1]});
      return start.apply(this,args);
    };
    proto.stop = function (when) {
      const source = played.find(v => v.src === this);
      if (source) source.fade = when - this.context.currentTime;
      return stop.apply(this,arguments);
    };
  });
  await page.goto(new URL("../index.html",import.meta.url).href);
  await page.tap("#startBtn");
  await page.waitForFunction(() => played.some(v => v.src.loop));
  const stats = await page.evaluate(() => {
    const g = __gameTest, a = audit, id = n => document.getElementById(n);
    const loops = () => played.filter(v => v.src.loop && v.fade == null).length;
    const counts = [loops()];
    const check = () => { a.draw(); counts.push(loops()); };
    const slider = id("crowdLevel");
    slider.value = "35";
    slider.dispatchEvent(new Event("input"));
    g.setPaused(true); check();
    id("arenaLive").click();
    const disabled = slider.disabled;
    g.setPaused(false); check();
    id("arenaLive").click(); check();
    id("soundBtn").click(); check();
    id("soundBtn").click(); check();
    Object.defineProperty(document,"hidden",{value:true,configurable:true});
    document.dispatchEvent(new Event("visibilitychange"));
    counts.push(loops());
    delete document.hidden;
    g.start();
    g.forceServe(6,6,"you");
    g.setPaused(false);
    g.serve("flick");
    check();
    for (let i=0; i<500 && a.gameState.state==="rally"; i++) g.step(1/60);
    check();
    const cheers = played.filter(v => v.offset >= 30.426 && v.offset < 30.48);
    const final = a.gameState.state;
    g.step(1.3);
    const tail = cheers[0]?.fade;
    if (id("point37").open) id("point37").close();
    g.start(); check();
    const cut = cheers[0]?.fade;
    g.scenario("deep-clear"); check();
    return {counts,disabled,final,tail,cut,cheers:cheers.length,buffers:new Set(played.map(v=>v.src.buffer)).size};
  });
  assert.deepEqual(stats.counts,[2,0,0,2,0,2,0,2,2,2,0]);
  assert.equal(stats.final,"over");
  assert.equal(stats.cheers,1);
  assert.equal(stats.buffers,1);
  assert.ok(stats.disabled && stats.tail > 2 && stats.cut < 0.06);
  await page.reload();
  assert.equal(await page.inputValue("#crowdLevel"),"35");
  assert.equal(await page.textContent("#crowdValue"),"35%");
  assert.deepEqual(errors,[]);
});
