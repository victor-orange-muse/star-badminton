import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CORK_DIAMETER, groundPose, groundTrack, SKIRT_DIAMETER, SKIRT_OFFSET,
} from "../src/game/physics/shuttleGround.js";

function track(vx, vy, vz) {
  return groundTrack({ x: -0.3, y: 2.4, vx, vy, vz });
}

test("球头和羽裙分别接触地面，俯冲、擦地、近乎竖直下落均能停稳", () => {
  for (const h of [0, 0.05, 0.7, 2.83, 4.05, 9, 14, 23, 32]) {
    for (const down of [1.6, 4, 5.5, 7.25, 8.77, 12.47]) {
      const path = track(h * 0.6, h * 0.8, -down);
      assert.ok(path.duration > 0 && path.duration <= 1);
      const first = groundPose(path, 0);
      assert.equal(first.x, -0.3);
      assert.equal(first.y, 2.4);
      for (let i = 0; i <= 300; i++) {
        const p = groundPose(path, path.duration * i / 300);
        const axis = Math.hypot(p.nx, p.ny);
        const tip = p.z - CORK_DIAMETER / 2;
        const edge = p.z - SKIRT_OFFSET * p.nz - axis * SKIRT_DIAMETER / 2;
        assert.ok(Math.abs(Math.hypot(axis, p.nz) - 1) < 1e-8);
        assert.ok(Math.min(tip, edge) >= -1e-8 && p.z < 0.45);
        if (!i || i === 300) assert.ok(Math.min(tip, edge) < 0.0005);
      }
      const end = groundPose(path, path.duration);
      assert.equal(end.speed, 0);
      assert.ok(Math.abs(end.nz) < 0.26 || end.nz > 0.99, [h, down, end.nz].join(", "));
      assert.deepEqual(end, groundPose(path, 2));
    }
  }
  assert.equal(track(0, 22, -3).first, "feather");
  assert.equal(track(0, 1, -7).first, "cork");
});

test("同一来向依触地速度改变位移，网前轻落、高远反弹、重杀滑行", () => {
  const net = track(0, 1.24, -5.55), clear = track(0, 0.87, -7.25);
  const drive = track(0, 4.05, -4.8), smash = track(0, 9.04, -3.94), hard = track(0, 23.07, -12.47);
  const travel = path => path.frames.at(-1).y - path.frames[0].y;
  const peak = path => Math.max(...path.frames.map((_, i) =>
    groundPose(path, path.duration * i / (path.frames.length - 1)).z));
  assert.ok(peak(clear) > peak(net) && peak(clear) > peak(drive));
  assert.ok(travel(net) < 0.1 && travel(drive) > travel(net));
  assert.ok(travel(hard) > travel(smash) && travel(smash) > travel(drive));
  assert.ok(hard.strength > smash.strength && smash.strength > net.strength);
  assert.ok(clear.tap && clear.tap.time < clear.duration);
});

test("只读首次落点，回放任意跳转与逐帧采样一致，左右镜像对称", () => {
  const hit = Object.freeze({ x: 2.56, y: 4, vx: 8, vy: 4, vz: -4 });
  const path = groundTrack(hit);
  assert.ok(path.frames.at(-1).x > 2.59);
  const mirror = groundTrack({ ...hit, x: -hit.x, vx: -hit.vx });
  const pose = groundPose(path, 0.125);
  for (const t of [1, 0.44, 0.02, 0, 0.125]) {
    const a = groundPose(path, t), b = groundPose(mirror, t);
    assert.deepEqual(a, { ...b, x: -b.x, nx: -b.nx });
  }
  assert.deepEqual(groundPose(path, 0.125), pose);
  assert.deepEqual(groundTrack(hit), path);
});
