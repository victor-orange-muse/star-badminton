import { test } from "node:test";
import assert from "node:assert/strict";
import { planAiDefense, canDefend, read35, track32 } from "../src/game/ai/defense.js";
import { applyAiProfile } from "../src/game/ai/profile.js";
import { player, cpu, input, gameState } from "../src/game/state.js";
import { step361, release361, resetStep36, run36, tryRushJump } from "../src/game/movement.js";
import { evaluateContact } from "../src/game/contact.js";
import { computeShot } from "../src/game/shots.js";
import { measureTrajectory } from "../src/game/physics/trajectory.js";

test("五档均先观察，快球不缩短反应，押边只覆盖该侧", () => {
  const p = { x: 0.55, y: -3.28, z: 0.85, vx: 3, vy: -22, vz: -4, speed: 23 };
  for (const [id, seconds] of Object.entries({ rookie: .42, amateur: .35, standard: .3, expert: .26, pro: .225 })) {
    applyAiProfile("rallyAttack", id);
    for (const type of ["smash", "flatClear"]) {
      Object.assign(cpu, { x: 0, y: -3.55, vx: 0, vy: 0, stunT: 0, jumpT: -1 });
      const s = { type, attack35: type === "smash" ? { ready: 1 } : null };
      planAiDefense(s);
      assert.ok(s.view35.delay >= seconds);
      for (let i = 1; i < seconds * 1000; i++) {
        if (type === "flatClear") track32(s, p, .001);
        else read35(s, p, .001);
        assert.equal(canDefend(s, p), false);
      }
      assert.deepEqual([cpu.x, cpu.y], [0, -3.55]);
      if (type === "smash") {
        s.view35.cover = 1;
        assert.equal(canDefend(s, p), true);
        assert.equal(canDefend(s, { ...p, x: -p.x }), false);
        s.view35.cover = 0;
        read35(s, p, .075);
        assert.ok(canDefend(s, p));
      }
    }
  }
});

test("前场 Shift 等方向，单点仍跳，长按取消和失效输入不会补跳", () => {
  const press=()=>{
    resetStep36(player);
    Object.assign(gameState,{state:"rally",paused:false,pendingHit:null,shot:null});
    Object.assign(input,{keys:{},joyX:0,joyY:0});
    Object.assign(player,{x:0,y:1.6,vx:0,vy:0,jumpT:-1,hopCd:0,stunT:0,recover:0});
    step361(player,"keyboard");
  };
  for(const hz of [30,60,120,144])for(const wait of [.018,.15,.35]){
    press();
    for(let i=0;i<wait*hz;i++)run36(player,0,0,1/hz);
    run36(player,0,1,1/hz);
    assert.equal(player.jumpT,-1);
    assert.ok(player.dash36>0);
    release361(player,"keyboard");
  }
  press();
  release361(player,"keyboard");
  run36(player,0,0,.04);
  run36(player,0,1,.02);
  assert.ok(player.dash36>0);
  assert.equal(player.jumpT,-1);
  press();
  run36(player,0,0,.32);
  release361(player,"keyboard");
  run36(player,0,0,.02);
  assert.equal(player.jumpT,-1);
  press();
  release361(player,"keyboard");
  run36(player,0,0,.10);
  assert.ok(player.jumpT>=0);
  resetStep36(player);
  Object.assign(player,{jumpT:-1,hopCd:0});
});

test("Shift 原地跳，跑动时只有选择杀球且有可达高点才辅助起跳", () => {
  const shot = { type: "lift", hitter: "cpu", path: [], t: 0, dur: 1 };
  Object.assign(gameState, { state: "rally", paused: false, shot, pendingHit: null });
  Object.assign(input, { keys: {}, joyX: 0, joyY: 0 });
  Object.assign(player, { jumpT: -1, x: 0, y: 4, recover: 0, stunT: 0, balance: 1 });
  step361(player, "keyboard");
  assert.equal(player.jumpKind, "smash");
  resetStep36(player);
  Object.assign(player, { jumpT: -1, hopCd: 0, vx: 4 });
  input.keys.right = true;
  step361(player, "touch");
  run36(player, 1, 0, 1 / 60);
  assert.ok(player.dash36 > 0);
  const attempt = (index, z) => tryRushJump(player, 1, 0, { source: shot, index }, () => ({
    x: 1.0, y: 3.65, z, vz: -2,
  }));
  attempt(0, 2.6);
  attempt(1, 2.6);
  attempt(2, 1.9);
  attempt(2, 3.8);
  assert.equal(player.jumpT, -1);
  attempt(2, 2.6);
  assert.equal(player.jumpLock.auto376, true);
  assert.equal(gameState.shot, shot);
});

test("稳定高点击球，平高落在双线间，高远更深且更陡，主动打浅仍生效", () => {
  const random = Math.random;
  Math.random = () => 0.51;
  try {
    Object.assign(player, { x: 0, y: 5.8, vx: 0, vy: 0, jumpT: -1, balance: 1 });
    const c = evaluateContact(player, true, { x: 0, y: 5.4, z: 2.5 });
    const hit = (type, deep = 0) => measureTrajectory({
      ...computeShot("you", type, c, 0, 0, { plan: { x: 0, deep } }),
      fromX: 0, fromY: 5.4, fromZ: 2.5,
    });
    const flat = hit("flatClear"), clear = hit("clear");
    assert.ok(flat.actualDepth > 5.94 && flat.actualDepth < 6.70);
    assert.ok(clear.actualDepth > 6.48 && clear.actualDepth <= 6.70);
    assert.ok(clear.actualDepth > flat.actualDepth && clear.maxZ > flat.maxZ + 2);
    const slope = s => -s.path.at(-1).vz / s.path.at(-1).hSpeed;
    assert.ok(slope(clear) > slope(flat));
    for (const s of [flat, clear]) assert.ok(hit(s.type, -1).actualDepth < s.actualDepth - .25);
  } finally {
    Math.random = random;
  }
});
