import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createRig39, solveRig39 } from "../src/render/rig39.js";
import { savePose39, replayRig39, seekPose39 } from "../src/render/pose39.js";

const ctx={};
ctx.window=ctx;
runInNewContext(readFileSync(new URL("../src/vendor/three.iife.js",import.meta.url),"utf8"),ctx);
const T=globalThis.THREE=ctx.THREE;
const V=(...a)=>new T.Vector3(...a);
function model() {
  const root=new T.Group(), bodyG=new T.Group();
  root.add(bodyG);
  const add=()=>{const o=new T.Group(); bodyG.add(o);return o;};
  const m={root,bodyG,torso:add(),shorts:add(),head:add(),racket:add(),blob:add(),
    limbs:[-1,1].map(side=>({side,ankleGoal:V(side*.3,.1,0),bearing:true,
      knee:add(),joint:add(),elbow:add(),hand:add(),shoe:add(),sole:add(),panel:add(),roll39:0}))};
  m.rig=createRig39(m,0xbd2438,0xffc05a);
  m.rig.shapes=[];m.rig.old=[];
  return m;
}
function pose(m,u) {
  m.shorts.position.set(0,.86,0);
  m.head.position.set(0,1.53,.03);
  m.racket.rotation.x=u;
  for(const l of m.limbs) {
    const s=l.side;
    l.joint.position.set(s*.195,1.34,0);
    l.knee.position.set(s*.22,.45,.2);
    l.elbow.position.set(s*.4,1.15,.1);
    l.hand.position.set(s*.38,1.35+.49*u,.41-.21*u);
  }
  solveRig39(m,{time:u,state:"rally",mirror:1,air:0,transfer:u,service:0,windUp:u,guide:0,
    across:0,reach:u,drive:u,lunge:0,direction:V(0,0,1),travel:V(),guard:0,opening:0});
}
const world=n=>n.getWorldPosition(V());
function length(a,b,d) {
  const actual=world(a).distanceTo(world(b));
  assert.ok(Math.abs(actual-d)<1e-6,a.name+" to "+b.name+" = "+actual);
}
test("V39 蒙皮权重归一，抬臂时骨长、脚底支撑与拍柄位置稳定",()=>{
  const m=model(), {mesh,sides}=m.rig;
  assert.ok(mesh.isSkinnedMesh);
  const w=mesh.geometry.attributes.skinWeight.array;
  for(let i=0;i<w.length;i+=4) assert.ok(Math.abs(w[i]+w[i+1]+w[i+2]+w[i+3]-1)<1e-6);
  for(let i=0;i<=60;i++) {
    pose(m,i/60);
    sides.forEach(({upper,fore,palm,thigh,shin,ankle},j)=>{
      length(upper.node,fore.node,.335);length(fore.node,palm.node,.335);
      length(thigh.node,shin.node,.44);length(shin.node,ankle.node,.44);
      assert.ok(world(ankle.node).distanceTo(m.limbs[j].ankleGoal)<1e-6);
      length(palm.node,m.limbs[j].hand,0);
    });
    length(sides[0].palm.node,m.racket,0);
    length(m.racket,mesh.skeleton.bones.at(-1),.6);
  }
});
test("V39.1 肩胛随上臂抬起，锁骨和肩窝间距保持，单转拍柄不会耸肩",()=>{
  const m=model();
  const {clav,scap,upper}=m.rig.sides[0];
  pose(m,0);
  const low=scap.node.quaternion.clone();
  const solve=()=>{
    m.limbs[0].elbow.position.set(-.46,1.53,.13);
    m.limbs[0].hand.position.set(-.415,1.75,.12);
    solveRig39(m,{time:.4,state:"rally",mirror:1,air:0,transfer:0,service:0,windUp:0,
      guide:0,across:0,reach:0,drive:0,lunge:0,direction:V(0,0,1),travel:V(),guard:0,opening:0});
  };
  solve();
  length(clav.node,scap.node,.145);
  length(scap.node,upper.node,.05);
  const raised=scap.node.quaternion.clone();
  assert.ok(low.angleTo(raised)>.20);
  pose(m,0);
  m.racket.rotation.z=1;
  solve();
  assert.ok(raised.angleTo(scap.node.quaternion)<1e-6);
});
test("V39 慢放独立骨架，双向拖动不拉长手臂或令球拍脱手",()=>{
  const m=model();
  pose(m,0);const a=savePose39([m]);
  pose(m,1);const b=savePose39([m]);
  const copy=T.SkeletonUtils.clone(m.root);
  const nodes=[],map=new Map();
  m.root.traverse(n=>nodes.push(n));
  copy.traverse(n=>map.set(nodes.shift(),n));
  const rig=replayRig39(m,map);
  const {upper,fore,palm}=m.rig.sides[0];
  assert.notEqual(rig.links[0].node,m.rig.pelvis.node);
  for(const u of [0,.25,.5,.75,1,.5,0]) {
    seekPose39([rig],a,b,u,V());
    length(map.get(upper.node),map.get(fore.node),.335);
    length(map.get(fore.node),map.get(palm.node),.335);
    length(map.get(palm.node),map.get(m.racket),0);
    length(map.get(palm.node),map.get(m.limbs[0].hand),0);
    assert.deepEqual(savePose39([m]),b);
  }
});
