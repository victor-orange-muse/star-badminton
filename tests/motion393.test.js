import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import audit from "../tools/ground392.cjs";
import { tracks393, fullBody393 } from "../src/render/motion393.js";

test("全身参考帧有序、有限，正反手上网均对齐唯一触球时刻", () => {
  for(const [name,track] of Object.entries(tracks393)){
    let last=-Infinity;
    const studio=name.endsWith("Net");
    for(const k of track){
      assert.ok(k[0]>last,name);
      last=k[0];
      const pose=studio?k.slice(1):k[1];
      assert.equal(pose.length,19,name);
      assert.ok(pose.every(Number.isFinite),name);
    }
    if(studio){
      assert.equal(track.filter(k=>k[0]===0).length,1);
      assert.ok(track[0][0]<0 && last>0);
    } else assert.equal(last,1);
  }
});

test("重复绘制不推进动作，起跳和触球不受地面动画牵引",()=>{
  const gait={g:{time:1,moving:false},dt:1/60};
  const ctx={rally:true,net:0,split:0,guard:1,ready:0,raised:0,lunge:0,
    follow:0,takeoff:0,release:0,close:0};
  const first=fullBody393(gait,ctx);
  assert.ok(first.weight>0);
  const copy=first.pose.slice();
  const repeat=fullBody393(gait,ctx);
  assert.deepEqual(copy,repeat.pose);
  assert.equal(first.weight,repeat.weight);
  // Changing guard affects the final blend immediately, but sampling
  // again at the same simulation time must not advance the base track.
  const {weight}=gait.g.body393;
  fullBody393(gait,{...ctx,guard:0});
  assert.equal(gait.g.body393.weight,weight);
  assert.deepEqual(copy,gait.g.body393.pose);
  assert.equal(fullBody393(gait,{...ctx,follow:1}).weight,0);
  assert.equal(fullBody393({...gait,airborne:true},ctx).armWeight,0);
});

test("实战按键驱动左右手全身动作，急停换脚与网前未出手保持连续", {timeout:90000},async()=>{
  const executablePath=process.env.EDGE_PATH || [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].find(existsSync);
  const browser=await chromium.launch({executablePath,args:["--enable-unsafe-swiftshader","--mute-audio"]});
  try{
    for(const mirror of [false,true]){
      const page=await browser.newPage();
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.addInitScript(audit.setupGroundAudit);
      await page.goto(new URL("../index.html",import.meta.url).href);
      await page.click("#startBtn");
      const result=await page.evaluate(audit.runGroundAudit,{hz:60,extended:true,mirror});
      assert.deepEqual(errors,[]);
      assert.equal(Object.keys(result).length,12);
      for(const [name,s] of Object.entries(result)){
        const report=JSON.stringify({mirror,name,s});
        assert.ok(s.frames>=50 && s.hand<.24 && s.sole<.26 && s.hip<.08,report);
      }
      assert.ok(result.reverse.phrases.includes(mirror?"cutRight":"cutLeft"));
      assert.ok(result.back.phrases.includes("backBrake"));
      assert.ok(result.downUp.phrases.includes("front"));
      assert.ok(result.upDown.phrases.includes("back"));
      assert.ok(result.rightNet.phrases.includes(mirror?"backNet":"foreNet"));
      assert.ok(result.leftNet.phrases.includes(mirror?"foreNet":"backNet"));
      await page.close();
    }
  }finally{
    await browser.close();
  }
});
