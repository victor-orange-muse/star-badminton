import { clamp } from "./math.js";
import { trajectoryPoint } from "./physics/trajectory.js";

// Keep the target stable while tracking. Replan when the player takes control
// or releases it, using the remaining flight and actual momentum.
const routes = new WeakMap();
const swingAdvance = 0.018;
export const preparationWindow = 1.05;

export function interceptRoute(shot, actor, speed, { replan = false, coverNet = false } = {}) {
  const saved = routes.get(shot);
  if (saved && !replan) return saved;
  const hand = actor.left372 ? -1 : 1;
  // Passive cover meets a short ball at the normal reception height.
  // A player who steps in can still take it early above the net.
  const ceiling = coverNet && shot.pred?.y < 2.5
    ? Math.min(actor.height + 0.7, shot.pred.z)
    : actor.height + 0.7;
  let best, lowest = Infinity;
  for (let i = 0; i <= 48; i++) {
    const t = shot.t + (1 - shot.t) * i / 48;
    const p = trajectoryPoint(shot, t);
    if (p.y < 0.12 || p.z > ceiling || p.z < 0.18 || p.vz > 0) continue;
    const side = p.x - actor.x;
    const reachSide = Math.abs(side) > 0.85 && p.z < 1.75 ? Math.sign(side) : hand;
    const x = clamp(p.x - reachSide * 0.26, -2.72, 2.72);
    const y = clamp(p.y + (p.z < 1.6 ? 0.63 : 0.33), 0.7, 6.6);
    const distance = Math.hypot(x - actor.x, y - actor.y);
    const time = (t - shot.t) * shot.dur;
    const along = ((actor.vx || 0) * (x - actor.x) + (actor.vy || 0) * (y - actor.y)) / (distance || 1);
    const settle = 0.058 + clamp(-along / 78, -0.035, 0.085);
    const shortfall = Math.max(0, distance - speed * Math.max(0, time - settle));
    const cost = shortfall * 1.5 + (ceiling - p.z) * 0.46 + distance * 0.1 + time * 0.16;
    if (cost < lowest) {
      lowest = cost;
      best = { x, y, t };
    }
  }
  best ??= { x: clamp(shot.toX, -2.72, 2.72), y: clamp(shot.toY + 0.35, 0.65, 6.6), t: 0.97 };
  routes.set(shot, best);
  return best;
}

export function autoPosition(shot, actor, speed) {
  if (shot.hitter === "you" || shot.fault === "net") {
    // Recover slightly towards the line of play. Stay forward after a tight net shot.
    const front = shot.type === "net" || shot.type === "drop";
    const attack = shot.type === "smash" || shot.type === "netKill";
    const deep = shot.type === "lift" || shot.type === "clear";
    const depth = front ? 2.58 : attack ? 2.94 : deep ? 3.62 : 3.32;
    const lane = clamp(shot.toX * (front ? 0.28 : 0.18), -0.58, 0.58);
    return { x: lane, y: depth };
  }
  return interceptRoute(shot, actor, speed);
}

export function wantsJump(shot, actor, plan) {
  if (!plan?.dynamic || plan.direction === "deep" || plan.direction === "short" ||
      actor.jumpT >= 0 || actor.hopCd > 0 || Math.hypot(actor.vx, actor.vy) > 1.35 ||
      !["clear", "lift", "serveFlick", "flatClear"].includes(shot.type)) return false;
  const p = trajectoryPoint(shot, shot.t + 0.27 / shot.dur);
  return p.vz < 0 && p.z > actor.height + 0.9 && p.z < actor.height + 1.29 &&
    actor.y - p.y > 0.05 && actor.y - p.y < 0.88 && Math.abs(p.x - actor.x) < 0.72;
}

// For a committed early interception, start the wind-up on the same
// clock used by the swing trigger. Do not alter the shared prediction.
export function dynamicNetLead(shot) {
  const route = routes.get(shot);
  return route ? (route.t - shot.t) * shot.dur - swingAdvance : Infinity;
}

export function readyToSwing(shot, actor, point, contact, speed) {
  if (point.y < 0.025) return false;
  const remaining = (interceptRoute(shot, actor, speed).t - shot.t) * shot.dur;
  return remaining <= swingAdvance || contact.rel <= 0.08 || point.z < 0.86 ||
    (actor.jumpT > 0.12 && point.vz < 0 && point.z < actor.height + 1.25 && contact.dxy < 0.86);
}

// Choose only a tactical intent. The normal resolver still checks the player's
// hand, posture, height and available power at the precise frame of contact.
export function chooseDynamic(contact, actor, opponent, shot, direction) {
  const near = actor.y - contact.rel < 2.25 && contact.z < 2.28;
  const opponentDepth = Math.abs(opponent.y);
  const projectedX = opponent.x + clamp(opponent.vx * 0.16, -0.58, 0.58);
  const risk = contact.score < 0.37 || contact.rel < -0.35 || contact.z < 0.78;
  const high = contact.z >= 2 && contact.rel > -0.1 && contact.hand !== "反手";
  const opening = Math.abs(projectedX) > 0.62;
  let key;
  if (direction === "deep") key = "z";
  else if (direction === "short") key = "x";
  else if (shot.type === "smash") {
    key = risk || opponentDepth < 2.6 ? "z" : opening && contact.z > 1.1 ? "c" : "x";
  } else if (risk) key = "z";
  else if (near && contact.z > 1.78 && contact.rel > 0) key = "c";
  else if (opponentDepth < 2.4) key = "z";
  else if (opponentDepth > 4.65 && (!high || actor.y > 4.45)) key = "x";
  else if (high && actor.y < 5.6) key = "c";
  else if (!near && contact.z > 1.1 && opening && actor.y < 4.1) key = "c";
  else key = opponentDepth > 3.55 ? "x" : "z";

  const manual = direction === "left" || direction === "right";
  const side = manual ? (direction === "left" ? -1 : 1) :
    opening ? -Math.sign(projectedX) : actor.x >= 0 ? -1 : 1;
  const x = risk && !manual ? 0 : side * (manual ? 1.85 : key === "c" ? 1.68 : 1.8);
  return { key, x, ctx: near ? "net" : "back" };
}
