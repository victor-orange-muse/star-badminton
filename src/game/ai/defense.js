import { aiSpeedNow } from "./difficulty.js";
import { profile } from "./profile.js";
import { COURT, motionConfig } from "../config/defaults.js";
import { clamp, rand, sstep } from "../math.js";
import { moveActor, moveFactorOf, reachEllipse, reachOf, startJump } from "../movement.js";
import { PHYS, physKFor } from "../physics/drag.js";
import { PUSH36, isPush36, pushClock37 } from "../physics/solver.js";
import { cpu, gameState } from "../state.js";

function travelTime(dist, speed, accel) {
  if (dist <= 0.02) return 0;
  var tAcc = speed / accel,
    dAcc = 0.5 * accel * tAcc * tAcc;
  return dist <= dAcc ? Math.sqrt((2 * dist) / accel) : tAcc + (dist - dAcc) / speed;
}
// Only previous strokes can influence the decision to commit.
const memory32 = [];
const playback = {};
playback.practice32 = "auto";
function pick32(feed) {
  if (gameState.scenario === "combo34" || gameState.scenario === "escape34") return 0;
  if (feed.actualDepth < 3.8 || feed.type.startsWith("serve")) return 0;
  if (gameState.scenario && playback.practice32 !== "auto") return Number(playback.practice32);
  const n = memory32.length,
    sum = memory32.reduce((a, b) => a + b, 0);
  const repeated = n >= 2 && memory32[n - 1] && memory32[n - 2] === memory32[n - 1];
  const side = repeated ? memory32[n - 1] : Math.sign(sum) || Math.sign(feed.toX) || 1;
  const chance = repeated ? 0.76 : Math.min(0.54, 0.1 + 0.11 * Math.abs(sum));
  return Math.random() < chance ? side : 0;
}
function track32(s, p, dt) {
  const side = s.bet32,
    v = aiSpeedNow() * moveFactorOf(cpu);
  cpu.react -= dt;
  if (cpu.react > 0) {
    waitForRead(s, dt);
    return;
  }
  // Estimate the lateral line from current velocity. No future trajectory samples.
  const slope = p.vx / Math.min(-0.1, p.vy),
    depth = -p.y;
  // Estimate the descending contact from measured velocity. Keep the initial
  // reaction delay and committed jump, and refresh the estimate at 20 Hz.
  const view = s.view35;
  view.clock += dt;
  if (view.clock >= view.next) {
    view.next = view.clock + 0.05;
    let { x, y, z, vx, vy, vz } = p;
    const h = 0.014,
      k = physKFor("flatClear"),
      g = PHYS.g * 1.4 ** 2;
    for (let i = 0; i < 150 && z > 0.06; i++) {
      if (y < 0 && vz < 0 && z < 1.85) break;
      const drag = 1 / (1 + k * Math.hypot(vx, vy, vz) * h);
      x += vx * h * (1 + drag) * 0.5;
      y += vy * h * (1 + drag) * 0.5;
      z += (vz * (1 + drag) - g * h) * h * 0.5;
      vx *= drag;
      vy *= drag;
      vz = vz * drag - g * h;
    }
    view.flatY = clamp(y - 0.42, -6.42, -0.68);
    view.flatX = clamp(x + s.bias32, -2.65, 2.65);
  }
  const x = clamp(p.x + slope * (-4.65 - p.y) + s.bias32, -2.65, 2.65);
  if (!s.seen32) {
    s.seen32 = true;
    cpu.misread = !!side && side * x < 0.45;
    s.chase32 = !!side && !cpu.misread && Math.abs(x - cpu.x) < 1.04 && -cpu.y > 4.05;
    cpu.planLabel = cpu.misread ? "押错回追" : s.chase32 ? "预判跳截" : "退后接球";
  }
  if (cpu.misread && cpu.react > -0.12) {
    moveActor(cpu, cpu.x, cpu.y, v, dt, false);
    return;
  }
  cpu.targetX = x;
  if (s.chase32 && !s.jumped32 && view.flatY > -4.58) s.chase32 = false;
  cpu.targetY = s.chase32 ? -4.99 : view.flatY;
  if (s.chase32 && !s.jumped32 && p.z > 3.1 && p.vz < 0.8 && depth > 1.18 && depth < 3.85) {
    const until = (p.vz + Math.sqrt(p.vz * p.vz + 30 * (p.z - 3.0))) / 15;
    if (
      until < 0.33 &&
      until > 0.17 &&
      cpu.recover <= 0.05 &&
      cpu.balance > 0.62 &&
      Math.abs(x - cpu.x) < 0.73 &&
      Math.abs(cpu.y + 5) < 0.65
    )
      s.jumped32 = startJump(cpu, "hop", x - cpu.x, -5 - cpu.y, 0.34);
  }
  if (!s.jumped32 && depth > 3.85) {
    s.chase32 = false;
    cpu.targetY = view.flatY;
  }
  if (!s.chase32) {
    cpu.targetX = view.flatX;
    cpu.planLabel = view.flatY > -5.16 ? "收步接短平高" : "跟踪平高";
  }
  moveActor(cpu, cpu.targetX, cpu.targetY, v, dt, false);
}

// Until recognition, only brake or complete an existing commitment.
function waitForRead(s, dt) {
  const v = s.view35;
  const speed = aiSpeedNow() * moveFactorOf(cpu);
  if (v.cover) moveActor(cpu, v.coverX, v.coverY, speed, dt, false);
  else if (s.bet32) moveActor(cpu, s.bet32 * 1.68, -4.95, cpu.y > -2.3 ? speed * 0.53 : speed, dt, false);
  else moveActor(cpu, cpu.x, cpu.y, speed, dt, false);
}

// Choose before the opponent strikes. No access to their keys or outgoing path.
export function commitCover(ownShot) {
  if (ownShot.coverSide !== undefined || ownShot.committed32 || gameState.scenario) return;
  const rate = { rookie: 0, amateur: 0.06, standard: 0.14, expert: 0.24, pro: 0.34 };
  // More incentive to gamble when our own lift is short.
  const chance = rate[profile.aiStrengthId] * (ownShot.actualDepth < 4.8 ? 1.4 : 1);
  ownShot.coverSide = Math.random() < chance ? (Math.random() < 0.5 ? -1 : 1) : 0;
}

// Before recognition a guessed block must actually cross the pre-positioned racket.
export function canDefend(s, p) {
  const v = s.view35;
  if (!v || !s.attack35) return cpu.react <= 0;
  const dx = p.x - cpu.x;
  const rel = p.y - cpu.y;
  const ready = s.attack35.ready;
  if (v.cover && ready > 0.55 && v.clock >= 0.105 && cpu.stunT <= 0 &&
      dx * v.cover > 0.16 && dx * v.cover < 0.94 && rel >= -0.08 && rel < 0.55 &&
      p.z > 0.38 && p.z < 1.65) return true;
  if (cpu.react > 0 || cpu.stunT > 0) return false;
  // A high-speed pass behind the shoulder needs room to turn before reaching wide.
  if (rel < -0.84 + 0.34 * sstep(0.3, 1.25, Math.abs(dx))) return false;
  // A shuttle passing the hip must not restart the lateral preparation timer.
  const reach = Math.hypot(dx, Math.max(0, rel - 0.28));
  const wrong = v.cover && dx * v.cover < -0.12;
  const setTime = 0.028 + 0.065 * (1 - ready) + (wrong ? 0.085 : 0);
  return v.clock >= v.delay + setTime + Math.max(0, reach - 0.52) / 7;
}

function planAiDefense(s) {
  cpu.leaveIt = false;
  cpu.jumpPlan = null;
  cpu.intercept = null;
  cpu.misread = false;
  const view = (s.view35 = {
    clock: 0,
    next: 0,
    noise: rand(-1, 1) * profile.aiNoise,
    cover: s.coverSide || 0,
    coverX: cpu.baseX,
    coverY: cpu.y,
    base: clamp((motionConfig.params.aiReact + rand(0, 24)) / 1000, 0.17, 0.55),
  });
  cpu.react = view.delay = view.base + (s.bet32 && s.type !== "flatClear" ? 0.105 : 0);
  cpu.defReady = false;
  if (s.type === "flatClear") {
    cpu.react += 0.175 * (cpu.load34 || 0);
    s.bias32 = view.noise;
    cpu.planLabel = s.bet32 ? "预判后场" : "观察平高";
    return;
  }
  cpu.planLabel = "观察来球";
}
function read35(s, p, dt) {
  const v = s.view35;
  v.clock += dt;
  cpu.react = v.delay - v.clock;
  if (cpu.react > 0) {
    waitForRead(s, dt);
    return;
  }
  cpu.defReady = (s.attack35?.ready ?? 0) > 0.68;
  if (v.clock >= v.next) {
    v.next = v.clock + 0.043;
    forecast35(
      v,
      p,
      s.type,
      isPush36(s) ? pushClock37(s) : 0,
      s.bridge36 ? "bridge" : s.slice38 ? "slice" : s.variant,
    );
  }
  const q = cpu.intercept;
  if (cpu.leaveIt || !q) return;
  const left = q.at - v.clock;
  if (
    q.jump &&
    left <= 0.34 &&
    left > 0.2 &&
    cpu.recover < 0.06 &&
    cpu.balance > 0.62 &&
    cpu.jumpT < 0 &&
    Math.hypot(cpu.x - cpu.targetX, cpu.y - cpu.targetY) < 0.8
  ) {
    if (startJump(cpu, "smash", 0, 0, 0.15)) v.jumped = true;
  }
  moveActor(cpu, cpu.targetX, cpu.targetY, aiSpeedNow() * moveFactorOf(cpu), dt, false);
}
function forecast35(v, p, type, push36, variant) {
  let { x, y, z, vx, vy, vz } = p;
  const fast = type === "smash" || type === "netKill",
    short = type === "serveShort";
  const k = physKFor(type) * (push36 ? PUSH36.drag : variant === "slice" ? 1.16 : 1),
    g =
      PHYS.g *
      (push36
        ? Math.round(push36 * 50) ** 2 / 2500
        : {
            drop:
              (variant === "bridge"
                ? 1.19
                : variant === "slice"
                  ? 1.18
                  : variant === "fastDrop"
                    ? 1.26
                    : variant === "chopDrop"
                      ? 1.12
                      : 1.04) ** 2,
            clear: 1.28,
            lift: 1.17,
            serveFlick: 1.12,
            push: 1.21,
            drive: 1.12,
          }[type] || 1.05);
  const speed = aiSpeedNow(),
    standing = reachOf(cpu),
    step = 0.012;
  let best = null,
    rank = -1e6;
  const bias = v.noise * (0.42 + 0.9 * Math.max(0, 0.5 - v.clock));
  for (let i = 1; i <= 200 && z > 0.035; i++) {
    const t = i * step,
      drag = 1 / (1 + k * Math.hypot(vx, vy, vz) * step);
    x += vx * step * (1 + drag) * 0.5;
    y += vy * step * (1 + drag) * 0.5;
    z += (vz * (1 + drag) - g * step) * step * 0.5;
    vx *= drag;
    vy *= drag;
    vz = vz * drag - g * step;
    if (y > -0.12 || z < 0.065 || z > standing + 0.54 || (!fast && vz > 1.2 && z > 2)) continue;
    if (short && (y > -1.46 || z > 1.62)) continue;
    const sy = clamp(
      y - (short ? 0.94 : fast ? 0.52 : type === "net" || (type === "drop" && y > -1.6) ? 1.05 : 0.32),
      -6.5,
      fast ? -1.38 : -0.55,
    );
    const off373 = fast ? 0.42 : short ? 0.08 : type === "net" || (type === "drop" && y > -1.6) ? 0.26 : 0;
    const sx = clamp(x + bias - clamp(x - cpu.x, -off373, off373), -2.82, 2.82),
      dist = Math.hypot(sx - cpu.x, sy - cpu.y);
    const slack = t - travelTime(Math.max(0, dist - (fast ? 0.95 : 0.48)), speed, motionConfig.MOVE_ACCEL);
    const jump = z > standing + 0.05;
    if (jump && !(v.jumped || (!short && sy > -5.7 && t > 0.23 && slack > 0.105 && vz < 0))) continue;
    const score =
      (fast ? -Math.abs(z - 1.02) * 0.65 : z * 0.9) -
      t * 0.45 -
      dist * 0.09 +
      Math.min(0.09, slack) * 2.6 +
      Math.min(0, slack) * 12 -
      (short ? Math.abs(z - 1.12) : 0);
    if (score > rank) {
      rank = score;
      best = { at: v.clock + t, x: sx, y: sy, z, jump };
    }
  }
  // Only leave a visibly long ball late in its descent.
  v.depth = Math.abs(y);
  if (push36) {
    // Use visible descent, never hidden landing coordinates or the player's aim.
    const outside =
      z <= 0.06 &&
      p.vz < 0 &&
      p.z < 1.65 &&
      (Math.abs(x) > COURT.singlesHalf + 0.24 || -y > COURT.halfLen + 0.26);
    v.outReads = outside ? (v.outReads || 0) + 1 : 0;
    cpu.leaveIt = v.outReads >= 2;
    if (!best && p.y < 0 && p.vz < 0 && p.z > 0.05)
      best = {
        x: clamp(p.x + bias, -2.82, 2.82),
        y: clamp(p.y - 0.16, -6.5, -0.55),
        at: v.clock,
        z: p.z,
        jump: false,
      };
  } else
    cpu.leaveIt =
      z <= 0.06 &&
      p.y < -2 &&
      p.vz < 0 &&
      (Math.abs(x + bias) > COURT.singlesHalf + 0.13 || -y > COURT.halfLen + 0.16);
  if (best) {
    cpu.intercept = best;
    cpu.targetX = best.x;
    cpu.targetY = best.y;
    cpu.planLabel = cpu.leaveIt ? "判断出界" : best.jump ? "抢高点" : fast ? "架拍防守" : "跟踪来球";
  }
}
function attack35(s, a, d, c) {
  if (!["smash", "netKill"].includes(s.type)) return;
  const vx = d.vx || 0,
    vy = d.vy || 0,
    run = Math.hypot(vx, vy);
  const ready = clamp(
    1 -
      0.43 * sstep(0.75, 5.3, run) -
      0.38 * (1 - (d.balance ?? 1)) -
      0.29 * sstep(0.04, 0.52, d.recover || 0) -
      0.35 * sstep(0, 0.25, d.stunT || 0) -
      0.18 * (d.load34 || 0),
    0,
    1,
  );
  const air = c?.jumpH > 0.12;
  const tag =
    s.type === "netKill"
      ? "扑压"
      : air && s.fromZ >= 2.75 && Math.abs(s.fromY) < 5.35
        ? "抢点跳杀"
        : air
          ? "起跳下压"
          : s.smashClass === "point"
            ? "点杀"
            : "站杀";
  const rest = air ? Math.max(0, (a.jumpLock?.dur || a.jumpDur) - a.jumpT) : 0;
  // Recovery overlaps flight. Guarantee a short landing brace, never stack full timers.
  if (air && s.type === "smash") {
    const brace =
      (s.smashClass === "heavy" ? 0.135 : s.smashClass === "half" ? 0.082 : 0.038) +
      (c.jumpKind === "hop" ? 0.058 : 0);
    a.stunT = Math.max(a.stunT || 0, rest + brace);
  }
  s.attack35 = {
    tag,
    ready,
    x: d.x,
    y: d.y,
    vx,
    vy,
    stun: d.stunT || 0,
    rest,
    brace: Math.max(0, (a.stunT || 0) - rest),
    start: gameState.timeNow,
  };
  if (s.review33) s.review33.attack35 = s.attack35;
}
function defend35(s, a, x, y, z) {
  const f = s.attack35,
    dx = x - f.x,
    dy = y - f.y,
    dist = Math.hypot(dx, dy);
  const wrong = clamp(-(f.vx * dx + f.vy * dy) / Math.max(0.4, dist) / 5.4, 0, 1);
  const elapsed = gameState.timeNow - f.start;
  const reaction = a === cpu && s.view35 ? s.view35.delay : 0.126;
  const prep = reaction + 0.085 * (1 - f.ready) + 0.072 * wrong;
  const need = travelTime(Math.max(0, dist - 1.14), motionConfig.params.playerSpeed, motionConfig.MOVE_ACCEL);
  const margin = elapsed - Math.max(f.stun, prep) - need;
  const reach = clamp(
    Math.hypot(x - a.x, y - a.y) / reachEllipse(motionConfig.params.hitRadius, x - a.x, y - a.y),
    0,
    1,
  );
  const stress = clamp(
    0.61 * (1 - sstep(-0.121, 0.059, margin)) +
      0.25 * sstep(0.53, 1, reach) +
      0.19 * (1 - f.ready) +
      0.15 * wrong +
      0.12 * (1 - sstep(0.25, 0.85, z)),
    0,
    1,
  );
  return {
    stress,
    wrong,
    margin,
    elapsed,
    label: stress > 0.66 ? "极限挡救" : stress > 0.39 ? "仓促接杀" : stress > 0.21 ? "受压防守" : "站稳接杀",
  };
}

export { attack35, defend35, memory32, pick32, planAiDefense, playback, read35, track32, travelTime };
