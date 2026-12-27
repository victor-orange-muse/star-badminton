import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { gait38, placeFoot38 } from "../src/render/footwork38.js";
import { stroke383, lowAxis384 } from "../src/render/swing383.js";
import { ready38 } from "../src/render/ready38.js";

const ctx = {};
runInNewContext(readFileSync(new URL("../src/vendor/three.iife.js", import.meta.url),"utf8"),ctx);
globalThis.THREE = ctx.THREE;
const v = (...args) => new THREE.Vector3(...args);

test("高速换脚有短腾空，后退大步、横向不交叉，支撑期锁定前掌", () => {
  for (const hz of [30,60,120,144]) for (const [x,y] of [[1,0],[-1,0],[0,-1]]) {
    const model = {};
    let transfer = 0, lead = 0, trailing = 0, steps = 0, slide = 0;
    const previous = [];
    for (let i=0;i<hz;i++) {
      const time = i/hz, actor = {x:x*time*5.4,y:y*time*5.4};
      const frame = () => gait38(model,actor,time,"rally",1,1,1,1,false,0,0);
      const gait = frame();
      gait.dirX=x;
      gait.dirZ=y;
      assert.equal(gait.lift,0);
      for (const side of [-1,1])
        placeFoot38(gait,v(side*.26,.078,0),side,0,1,0,false,0,0);
      const feet = gait.g.feet;
      transfer = Math.max(transfer,Math.min(feet[0].height,feet[1].height));
      if (x) assert.ok(feet[1].x-feet[0].x > .16);
      feet.forEach((f,j) => {
        const last = previous[j];
        if (last) {
          const d = Math.hypot(f.x-last.x,f.z-last.z);
          if (last.contact && f.contact) assert.ok(d < 1e-6);
          if (last.height < .015 && f.height < .015) slide += d;
          if (last.height > .02 && f.height <= .02) steps++;
        }
        previous[j] = {...f};
      });
      const front = gait.g.facing < 0 ? 0 : 1;
      lead=Math.max(lead,feet[front].height);
      trailing=Math.max(trailing,feet[1-front].height);
      assert.equal(frame().dip,gait.dip);
    }
    assert.ok(transfer>.05 && transfer<.09);
    assert.ok(lead>(x ? .12 : .17) && trailing>(x ? .09 : .13) && trailing<lead);
    assert.ok(slide < .2);
    // V39.1 covers the 5.4 m lateral lane in four landings (formerly six).
    assert.equal(steps,4);
  }
});

test("架拍朝前，出手时抬肘、拍头后拖，只有劈吊保留斜拍面", () => {
  const sample = (load,follow,slice=false) => {
    const hand=v(),racket={position:v(),quaternion:new THREE.Quaternion()};
    stroke383({hand, sh:v(), pole:v(), racket, stored:ready38("auto",1.4,1,-1.5,1),
      ready:1,guard:0,release:0,back:0,follow,age:0,high:1,strike:follow,axis:v(0,1,0),
      hit:v(0,.64,0),type:"drop",lane:0,depth:6,lunge:0,attackLoad:load,slice});
    return {hand, shaft:v(0,1,0).applyQuaternion(racket.quaternion),
      normal:v(0,0,1).applyQuaternion(racket.quaternion)};
  };
  const lift=sample(0,0), lag=sample(1,0);
  assert.ok(lift.normal.z>.85 && lag.hand.y>lift.hand.y);
  assert.ok(lag.shaft.z<-.18 && lag.shaft.y<-.92);
  assert.ok(sample(0,1).normal.z>.999);
  assert.ok(sample(0,1,true).normal.z<.96);
});

test("V39.1 正手上手球从朝内的引拍转到正面，随挥继续内旋",()=>{
  const normal=(lead,age)=>{
    const racket={position:v(),quaternion:new THREE.Quaternion()};
    const follow=lead<=0 ? 1 : 0;
    stroke383({hand:v(),sh:v(),pole:v(),racket,stored:ready38("auto",1.4,1,-1.5,1),
      ready:1-follow,guard:0,release:.52,back:0,follow,age,high:1,strike:follow,
      lead,axis:v(0,1,0),hit:v(-.12,.62,.2),type:"smash",lane:0,depth:6,lunge:0,attackLoad:1-follow});
    return v(0,0,1).applyQuaternion(racket.quaternion);
  };
  assert.ok(normal(.020,0).x>.8);
  assert.ok(normal(0,0).z>.99);
  assert.ok(normal(0,.025).x<-.5);
});

test("低位推挑利用屈肘空间打开拍面，保留可达距离", () => {
  for (const type of ["net","push","lift"]) for (const x of [-.42,.42]) {
    const ray=v(x,-.46,.65), d=ray.length(), dir=ray.clone().normalize();
    const rod=dir.clone();
    lowAxis384(rod,dir,d,type,0,6,1);
    assert.ok(ray.clone().addScaledVector(rod,-.60).length()<=.666);
    assert.ok(rod.z<dir.z);
  }
});
