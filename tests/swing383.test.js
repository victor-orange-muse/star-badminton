import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { chain383, sample383, stroke383, wrist383 } from "../src/render/swing383.js";
import { smash, clear, backhand } from "../src/render/strokes383.js";

const context = {};
runInNewContext(readFileSync(new URL("../src/vendor/three.iife.js", import.meta.url), "utf8"), context);
globalThis.THREE = context.THREE;
const vec = (...a) => new THREE.Vector3(...a);
const bat = () => ({position:vec(), quaternion:new THREE.Quaternion()});

test("高点击球三段长度、拍心和拍面，正反手左右两侧", () => {
  for (const back of [true,false]) for (const x of [-.4,.05,.4]) {
    const point = vec(x,2.38,.31), axis = vec(0,1,0), sh = vec(0,1.36,0);
    const elbow = chain383(sh,point,axis,back,0).multiplyScalar(.335).add(sh);
    const hand = vec(), racket = bat();
    stroke383({hand,sh,pole:vec(),racket,ready:0,guard:0,release:0,back,follow:1,
      age:0,high:1,strike:1,axis,hit:point.clone().addScaledVector(axis,-.6),
      type:"smash",lunge:0,lane:0,depth:8});
    assert.ok(Math.abs(hand.distanceTo(elbow)-.335)<1e-6);
    const center = vec(0,.6,0).applyQuaternion(racket.quaternion).add(hand);
    assert.ok(center.distanceTo(point)<1e-6);
    const normal = vec(0,0,1).applyQuaternion(racket.quaternion);
    assert.ok(normal.dot(vec(0,-.26,1).normalize())>.7);
  }
});

test("低位防守拍头在身前下方，拍面朝来球，腕点和握柄分离", () => {
  const racket=bat(), hand=vec();
  stroke383({hand,sh:vec(),pole:vec(),racket,guard:1,ready:0,release:0,follow:0,strike:0,axis:vec(0,1,0)});
  const wrist = wrist383({hand:bat()},racket,vec(-.2,-.29,.03),hand,1,1);
  assert.ok(Math.abs(wrist.distanceTo(hand)-.052)<1e-6);
  const dir=vec(0,1,0).applyQuaternion(racket.quaternion);
  const face=vec(0,0,1).applyQuaternion(racket.quaternion);
  assert.ok(dir.y<-.4 && dir.x>0 && dir.z>0 && face.z>.85 && face.y>0);
});

test("Studio 三条动作的触球前后四元数连续，正反手旋转方向相反", () => {
  for (const clip of [smash,clear,backhand]) {
    let last = sample383(clip,-130);
    for (let t=-129;t<=165;t++) {
      const now = sample383(clip,t);
      assert.ok(now.q.angleTo(last.q)<.3);
      last = now;
    }
    const delta = sample383(clip,20).twist - sample383(clip,-20).twist;
    assert.ok(clip===backhand ? delta<0 : delta>0);
  }
});

test("正手上手球共用挥拍，触球后拍头越过手，拍面按出球方向调整", () => {
  const sample = (type,age) => {
    const racket=bat(),hand=vec(),pole=vec();
    const twist=stroke383({hand,sh:vec(),pole,racket,ready:0,guard:0,release:0,
      back:false,follow:1,age,high:1,strike:1,axis:vec(0,.96,.28),
      hit:vec(-.13,.59,.22),type,lunge:0,lane:0,depth:7});
    const axis=vec(0,1,0).applyQuaternion(racket.quaternion);
    return {hand,pole,twist,axis};
  };
  for (const age of [0,.005,.015,.03,.075,.12]) {
    const ref=sample("smash",age);
    for (const type of ["clear","flatClear","drop"]) {
      const other=sample(type,age);
      assert.ok(other.hand.distanceTo(ref.hand)<1e-6 && other.pole.distanceTo(ref.pole)<1e-6);
      assert.equal(other.twist,ref.twist);
    }
  }
  assert.ok(sample("smash",.025).axis.y<0 && sample("smash",.04).axis.y<-.4);
  assert.ok(sample("smash",.015).twist>sample("smash",0).twist+.5);
});
