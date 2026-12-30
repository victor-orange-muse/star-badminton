import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { cropAt, finishWeight, planClear } from "../src/render/broadcastLens.js";
import { directReplay, reelWindow, replayShot } from "../src/render/replayDirector.js";
import { positionReplayCamera } from "../src/render/replayCamera.js";

const ctx = {};
runInNewContext(readFileSync(new URL("../src/vendor/three.iife.js", import.meta.url), "utf8"), ctx);
globalThis.THREE = ctx.THREE;

test("主机位只为高球让位，单峰变焦不依赖帧率，短分和赛点各自平稳收镜", () => {
  const path = Array.from({ length: 241 }, (_, i) => ({ t: i / 120 }));
  const shot = { dur: 2, path };
  assert.equal(planClear(shot, 0.67, () => 0.4), null);
  const plan = planClear(shot, 0.67, p => 1.1 - (p.t - 1) ** 2);
  const at = time => cropAt(plan, time);
  assert.equal(at(0), 0);
  assert.equal(at(2), 0);
  assert.ok(at(1) > 0.22);
  for (const hz of [30, 60, 90, 120]) {
    for (let i = 1; i <= 2 * hz; i++) {
      const delta = at(i / hz) - at((i - 1) / hz);
      assert.ok(i <= hz ? delta >= -1e-5 : delta <= 1e-5);
    }
  }
  for (const duration of [0.92, 1.78, 3.12]) {
    assert.equal(finishWeight(duration, duration), 0);
    assert.equal(finishWeight(duration, duration / 2), 1);
    assert.equal(finishWeight(duration, 0), 0);
    assert.ok(finishWeight(duration, 0.001) < 0.0001);
  }
});

function stroke(start, end, data = {}) {
  const frame = (time, y, z) => [time, y, z, 0, 4.5, -4.8, 1, 0.8, -1.1];
  return { start, frames: [frame(start, -4, 2.6), frame(end, 4, 0.3)], ...data };
}

test("极限接杀从攻方挥拍前开始，两个触拍都有慢放，接防不被集锦边界截断", () => {
  for (const attack of [{ smash: true }, { type: "netKill" }]) {
    const list = [stroke(0, 2), stroke(2, 2.28, attack), stroke(2.28, 3.6, { diving: true }), stroke(3.6, 5)];
    const clip = { list, duration: 5 };
    for (const focus of [1, 2]) {
      const window = reelWindow(clip, { focus, through: focus });
      assert.equal(window.start, 1.35);
      assert.equal(window.end, 3.6);
      assert.deepEqual(window.contacts, [2, 2.28]);
      const cuts = directReplay(clip, list[focus], window);
      assert.equal(replayShot(cuts, 1.87).angle, "save");
      assert.equal(replayShot(cuts, 1.87), replayShot(cuts, 2.48));
    }
  }
});

test("集锦同类动作交替同侧机位，横竖屏都保留球和双人，倒回可复现", () => {
  for (const data of [{ smash: true }, { diving: true }, { type: "netKill" }, {}, { high: true }]) {
    const hit = stroke(0, 1.2, data);
    if (data.high) hit.frames.splice(1, 0, [0.6, -1, 9.2, 0, 4.5, -4.8, 1, 0.8, -1.1]);
    const clip = { list: [hit], duration: 1.2 };
    const first = reelWindow(clip);
    const second = reelWindow(clip, null, first);
    assert.deepEqual(reelWindow(clip, null, second), first);
    assert.equal(directReplay(clip, hit, second, true)[0].angle, "rear");
    for (const [clientWidth, clientHeight] of [[844,390], [390,844], [1280,720]]) {
      const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 150);
      const rig = { camera };
      const pose = w => {
        const cut = directReplay(clip, hit, w)[0];
        assert.equal(!!cut.high, !!data.high);
        positionReplayCamera(rig, clip, cut.angle, 0.5, { clientWidth, clientHeight }, cut);
        for (const f of hit.frames) {
          for (const xyz of [[f[6],f[2],f[1]], [f[7],0,f[4]], [f[7],1.9,f[4]], [f[8],0,f[5]], [f[8],1.9,f[5]]]) {
            const p = new THREE.Vector3(...xyz).project(camera);
            assert.ok(Math.abs(p.x) < 0.96 && Math.abs(p.y) < 0.9 && Math.abs(p.z) < 1);
          }
        }
        return [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements];
      };
      const a = pose(first), b = pose(second);
      assert.notDeepEqual(a, b);
      assert.equal(Math.sign(a[12]), Math.sign(b[12]));
      assert.deepEqual(pose(first), a);
    }
  }
});
