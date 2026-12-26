import { AI_KINDS } from "./profile.js";
import { aiErrorNow, aiSpeedNow } from "./difficulty.js";
import { clamp, rand, randn, sstep } from "../math.js";
import { moveActor, moveFactorOf } from "../movement.js";
import { PHYS, physKFor } from "../physics/drag.js";
import { cpu } from "../state.js";

// One imperfect read per incoming stroke. Keep its sign as the player corrects
// the estimate instead of introducing random jitter at every simulation step.
export function readRookieShot(shot, point, dt) {
  const view = shot.view35;
  const fast = shot.type === "smash" || shot.type === "netKill";
  view.clock += dt;
  if (!view.read) {
    view.read = true;
    // Rushing or being pulled away from centre increases the chance of a late read.
    const offBase = sstep(0.8, 2.7, Math.hypot(cpu.x, cpu.y + 3.35));
    cpu.misread = Math.random() < 0.1 + 0.16 * offBase + (fast ? 0.08 : 0);
    const spread = cpu.misread ? 1.02 : 0.42;
    view.dx = randn() * spread;
    view.dy = randn() * spread;
    // A compact block can start sooner than a full swing.
    view.delay = cpu.react * (fast ? 0.66 : 1) + rand(-0.025, 0.045) + (cpu.misread ? 0.075 : 0);
    cpu.react = view.delay;
  }
  cpu.react -= dt;
  if (cpu.react > 0) return;
  if (view.clock >= view.next) {
    view.next = view.clock + 0.16;
    // Follow a single coarse downward crossing, without ranking interception
    // windows, reading the intended landing point or committing to a jump.
    let { x, y, z, vx, vy, vz } = point;
    const h = 0.06;
    const contactHeight = fast || shot.type === "serveShort" ? 1.05 : 1.95;
    const drag = physKFor(shot.type);
    let ahead = 0;
    while (ahead < 1.65 && z > 0.05 && (y > -0.25 || vz > 0 || z > contactHeight)) {
      const factor = 1 / (1 + drag * Math.hypot(vx, vy, vz) * h);
      const step = h * (1 + factor) / 2;
      x += vx * step;
      y += vy * step;
      z += vz * step - PHYS.g * h * h * 0.6;
      vx *= factor;
      vy *= factor;
      vz = vz * factor - PHYS.g * h * 1.2;
      ahead += h;
    }
    const error = cpu.misread ? 0.85 : 0.52 + 0.48 * sstep(0, 0.75, ahead);
    const behind = shot.type === "serveShort" ? 0.84 : fast ? 0.48 : 0.38;
    cpu.targetX = clamp(x + view.dx * error, -2.65, 2.65);
    cpu.targetY = clamp(y - behind + view.dy * error, -6.45, -0.62);
    cpu.intercept = { at: view.clock + ahead, x: cpu.targetX, y: cpu.targetY, z, jump: false };
    cpu.planLabel = "观察后跟球";
    view.depth = Math.abs(y);
  }
  moveActor(cpu, cpu.targetX, cpu.targetY, aiSpeedNow() * moveFactorOf(cpu), dt, false);
}

// Recover without using opponent movement, charge cues or learned lane bias.
export function recoverRookie(dt) {
  cpu.baseX = 0;
  moveActor(cpu, 0, -3.35, aiSpeedNow() * 0.87 * moveFactorOf(cpu), dt, false);
}

// Pick a playable stroke from the contact alone. Early exchanges favour a
// high central return. Later, only a settled forehand can initiate an attack.
export function rookieChoice(o) {
  const early = (o.rallyLen ?? 0) <= 4 || o.incomingType?.startsWith("serve");
  const low = o.z < 1.68 || o.low || o.overTopLate;
  const defending = o.incomingType === "smash" || o.incomingType === "netKill";
  const ready = !low && o.canSmash && o.hand !== "反手" && o.rel > 0 && o.z > 2.05 && o.opp > 0.56;
  const roll = Math.random();
  let kind = low || defending ? "lift" : "clear";
  if (!early && !defending && ready && o.lastType !== "smash" && roll < 0.13) {
    kind = "smash";
  } else if (!low && !defending && roll > (early ? 0.93 : 0.76)) {
    kind = "dropSlow";
  } else if (low && !defending && Math.abs(o.cpuY) < 2.45 && roll > (early ? 0.9 : 0.72)) {
    kind = "net";
  }
  const wide = !defending && !o.prevLane && Math.random() < (early ? 0.12 : 0.38);
  const lane = wide ? (Math.random() < 0.5 ? -1 : 1) : 0;
  const { type, variant = null, flight } = AI_KINDS[kind];
  return { type, variant, flight, kind, lane, intent: "稳回中路" };
}

// Placement errors change the aim and scatter *before* the regular flight,
// net and boundary checks. A poor swing may still produce a legal short ball.
export function rookieAim(contact, sit, lane) {
  const stress = Math.max(
    sit.pressure,
    contact.ext372?.effort || 0,
    contact.save35?.stress || 0,
    sstep(0.55, 1.5, contact.dxy),
  );
  const rushed = Math.random() * 100 < aiErrorNow() * (0.54 + stress);
  return {
    x: lane * 1.32 + rand(-0.25, 0.25),
    depthMargin: rand(0.55, 0.95),
    lateral: 0.24 + 0.25 * stress + (rushed ? 0.56 : 0),
    length: 0.32 + 0.27 * stress + (rushed ? 0.7 : 0),
  };
}
