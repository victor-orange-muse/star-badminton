import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { pointPortrait, servePortrait, renderPortrait } from "../src/render/portrait.js";
import { secondLook } from "../src/render/replayDirector.js";
import { positionReplayCamera } from "../src/render/replayCamera.js";

const context = {};
runInNewContext(readFileSync(new URL("../src/vendor/three.iife.js", import.meta.url), "utf8"), context);
globalThis.THREE = context.THREE;

test("普通得分、失误、救赛点与逆转按实际剩余时间切换，快进直接退出", () => {
  const basic = { winner:"cpu", count:4, hold:1.05 };
  assert.equal(pointPortrait(basic, 1), null);
  assert.equal(pointPortrait(basic, 0.5).mood, "point");
  const fault = pointPortrait({ ...basic, fault:"net" }, 0.5);
  assert.equal(fault.mood, "regret");
  assert.equal(fault.side, "you");
  const save = { ...basic, hold:1.78, near:true, saving:true };
  assert.equal(pointPortrait(save, 0.8), null);
  assert.equal(pointPortrait(save, 0.55).mood, "save");
  const win = { ...basic, final:true, comeback:true, hold:3.12 };
  assert.equal(pointPortrait(win, 2.4).side, "you");
  assert.equal(pointPortrait(win, 1.7).mood, "comeback");
  assert.equal(pointPortrait(win, 1.7).side, "cpu");
  assert.equal(pointPortrait(win, 0.001), null);
  const serve = { state:"serveWait", serveInfo:{}, server:"cpu", scoreYou:6, scoreCpu:4, stateTimer:0.66 };
  assert.equal(servePortrait(serve, 0.34, 7).mood, "focus");
  assert.equal(servePortrait(serve, 0.55, 7), null);
  assert.equal(servePortrait({ ...serve, state:"rally" }, 0, 7), null);
  assert.equal(servePortrait({ ...serve, scoreYou:5 }, 0, 7), null);
});

test("特写仅在绘制时生效，经典和骨骼模型即使中断也原样恢复", () => {
  for (const studio of [true, false]) {
    const node = () => new THREE.Group();
    const arm = Object.fromEntries(["hand","wrist","upper","fore","sleeve"].map(k => [k,node()]));
    const chain = { scap:{q:new THREE.Quaternion()}, upper:{p:new THREE.Vector3(0.2,1.4,0),node:node()}, fore:{node:node()} };
    const actor = { root:node(), bodyG:node(), head:node(), limbs:[null,arm], rig:{ sides:[null,chain] }, studio };
    actor.head.position.y = 1.6;
    actor.root.add(actor.head, ...Object.values(arm), chain.upper.node, chain.fore.node);
    const arena = { crowdMesh:node(), standMesh:node() };
    const snapshot = () => [...actor.root.children,...Object.values(arena)].map(n =>
      [...n.position.toArray(), ...n.quaternion.toArray(), ...n.scale.toArray()]);
    const initial = snapshot();
    const view = { starYou:actor, W:844, H:390, arena, renderer3:{ render() {
      assert.notDeepEqual(snapshot(), initial);
      throw Error("中断绘制");
    } } };
    for (const mood of ["point","regret","focus","save","comeback"]) {
      assert.throws(() => renderPortrait(view, { side:"you", mood, t:0.36 }), /中断绘制/);
      assert.deepEqual(snapshot(), initial);
    }
  }
});

test("二次慢放只选当前片段真实触拍或落线，保留引拍人的移动范围", () => {
  const f = (t, x, z, y) => [t,y,z,180,4,-4,x,-0.6,0.6];
  const hit = { hitter:"you", start:1, type:"smash", smash:true, frames:[f(1,0,2.6,4),f(1.28,1,0.3,-4)] };
  const block = { hitter:"cpu", start:1.28, type:"lift", diving:true, z:0.3,
    frames:[f(1.28,1,0.3,-4),f(2.8,1,0,6)] };
  const clip = { list:[hit,block], winner:"cpu", poses:[{}], flightEnd:2.8, duration:3.2, ground:{frames:[]} };
  const moment = { focus:0, through:1, score:96 }, w = { start:0.35, end:2.6 };
  const pass = secondLook(clip,moment,w);
  assert.equal(pass.shot.hit,block);
  assert.ok(pass.start < 1.28 && pass.end > 1.28 && pass.end <= w.end);
  assert.equal(secondLook(clip,moment,w,true),null);
  assert.equal(secondLook({...clip,poses:[]},moment,w),null);
  const first = secondLook(clip,moment,{...w,end:1.28});
  assert.equal(first.shot.hit,hit);
  block.frames[1][6] = 2.58;
  assert.equal(secondLook(clip,moment,{...w,end:3.2}).shot.angle,"line");
  assert.equal(secondLook(clip,moment,w).shot.angle,"save");
  for (const [clientWidth,clientHeight] of [[844,390],[390,844],[568,320]]) {
    const camera = new THREE.PerspectiveCamera(40,1,0.1,90);
    positionReplayCamera({camera},clip,"save",1.28,{clientWidth,clientHeight},pass.shot);
    const p = new THREE.Vector3(1,0.3,-4).project(camera);
    assert.ok(Math.abs(p.x)<0.93 && Math.abs(p.y)<0.81 && Math.abs(p.z)<1);
  }
});
