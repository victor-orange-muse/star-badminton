import { clamp, lerp, sstep } from "../game/math.js";

// All lengths in player-local metres. Only this visual state owns foot anchors.
// Integrate translation, never wall time or draw count. The gameplay root is read-only.
export function gait38(m, a, time, state, run, sign, mirror, scale, airborne, lunge, split) {
  let g = m.gait;
  const reset = !g || time < g.time || time - g.time > 0.16 || state !== g.state ||
    g.mirror !== mirror || Math.hypot(a.x - g.x, a.y - g.y) > 1.35;
  if (reset) {
    g = m.gait = { x: a.x, y: a.y, time, state, mirror, phase: 0, motion: 0, feet: [], facing: 1 };
  }
  const dt = time - g.time;
  if (dt > 0) {
    const dx = (a.x - g.x) * sign * mirror / scale, dz = (a.y - g.y) * sign / scale;
    const travel = Math.hypot(dx, dz);
    const running = travel > 0.15 * dt && !airborne && lunge < 0.30;
    if (running) {
      // A short gathering step precedes the long push. Lead with the outside foot.
      const turn = g.dx !== undefined && g.dx * dx + g.dz * dz < -0.2 * travel;
      g.dx = dx / travel;
      g.dz = dz / travel;
      if (g.motion < 0.06 || turn) {
        for (const f of g.feet) f.start = null;
        g.facing = Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) : -Math.sign(dz);
        g.phase = 0;
      }
      const stride = lerp(0.36, 1.04, sstep(0.25, 6.8, travel / dt));
      // Chassé: the trailing foot gathers over a shorter distance than the lead step.
      const lateral = sstep(0.38, 0.9, Math.abs(g.dx));
      const odd = Math.floor(g.phase) % 2;
      const length = stride * lerp(odd ? 1 : 0.78, odd ? 0.59 : 0.88, lateral);
      g.phase += travel / length;
    }
    g.motion = airborne ? 0 : clamp(g.motion + dt * (running ? 14 : -9), 0, 1);
    g.x = a.x;
    g.y = a.y;
    g.time = time;
  }
  const u = g.phase % 1;
  const weight = g.motion * (1 - lunge) * (airborne ? 0 : 1);
  // Compress under load, extend through the ankle, float briefly between contacts.
  const load = Math.sin(Math.PI * clamp(u / 0.68, 0, 1));
  const float = Math.sin(Math.PI * clamp((u - 0.68) / 0.32, 0, 1));
  const lift = (0.021 + 0.019 * run) * weight * float;
  return { g, weight, lift, dip: weight * (0.045 * load - 0.017 * float),
    free: airborne || lunge > 0.3 || split > 0.01, scale, sign, mirror };
}

// A foot rolls around its forefoot, not the ankle. Local +Z points towards the net.
// Anchor is the projected forefoot on the court, so raising the heel doesn't slide it.
export function placeFoot38(ctx, foot, side, yaw, speed, threat, lead, lunge, air) {
  const { g, weight, sign, mirror, scale, free } = ctx;
  const sx = sign * mirror * scale, sz = sign * scale;
  const phase = (g.phase + (side === g.facing ? 1 : 0)) % 2;
  const support = phase < 0.68;
  const swing = clamp((phase - 0.68) / 1.32, 0, 1);
  const push = sstep(0.28, 0.68, phase);
  const toeYaw = yaw + side * (0.15 + 0.12 * threat) * (1 - lunge);
  let pitch = lerp(0.19 - 0.09 * threat, support ? 0.095 + 0.39 * push :
    lerp(0.48, 0.095, sstep(0, 0.92, swing)), weight);
  pitch = lerp(pitch, lead ? -0.065 : 0.47, lunge);
  pitch = lerp(pitch, 0.34, air);
  const id = side < 0 ? 0 : 1;
  const toe = 0.166;
  const x = Math.sin(toeYaw), z = Math.cos(toeYaw);
  const tx = g.x + (foot.x + toe * x) * sx;
  const tz = g.y + (foot.z + toe * z) * sz;
  let f = g.feet[id];
  if (!f || free || f.time > g.time) {
    f = g.feet[id] = { x: tx, z: tz, time: g.time, yaw: toeYaw, contact: false, height: 0 };
  }
  if (f.time !== g.time && !free) {
    const dt = g.time - f.time;
    const dist = Math.hypot(tx - f.x, tz - f.z) / scale;
    if (weight > 0.04) {
      f.settle = null;
      if (support && dist < 0.57) {
        f.contact = true;
        f.height = 0;
        f.start = null;
      } else {
        if (!f.start) f.start = { x: f.x, z: f.z, yaw: f.yaw };
        // Predict only the next footprint from current body velocity.
        const travel = (0.23 + 0.10 * speed) * weight;
        const outside = side * ctx.dirX > 0;
        const endX = tx + (outside ? travel : travel * 0.46) * ctx.dirX * sx;
        const endZ = tz + travel * ctx.dirZ * sz;
        const u = support ? 0.36 : sstep(0, 1, swing);
        f.x = lerp(f.start.x, endX, u);
        f.z = lerp(f.start.z, endZ, u);
        f.yaw = lerp(f.start.yaw, toeYaw, u);
        f.height = (0.075 + 0.09 * speed) * Math.sin(Math.PI * swing) * weight;
        f.contact = false;
      }
    } else {
      // At rest gather the trailing foot with a small hop, rather than dragging both.
      f.start = null;
      if (!f.settle && (dist > 0.065 || Math.abs(f.yaw - toeYaw) > 0.26 || f.height > 0)) {
        f.settle = { x: f.x, z: f.z, yaw: f.yaw, height: f.height, t: 0, tx, tz, toeYaw };
      }
      const k = f.settle;
      if (k) {
        k.t = Math.min(1, k.t + dt / 0.115);
        const u = sstep(0, 1, k.t);
        f.x = lerp(k.x, k.tx, u);
        f.z = lerp(k.z, k.tz, u);
        f.yaw = lerp(k.yaw, k.toeYaw, u);
        f.height = k.height * (1 - u) + 0.055 * Math.sin(k.t * Math.PI);
        if (k.t === 1) { f.settle = null; f.height = 0; }
      }
      f.contact = !f.settle;
    }
    f.time = g.time;
  }
  const angle = free ? toeYaw : f.yaw;
  const roll = Math.max(0, pitch);
  const lever = toe * Math.cos(roll) - 0.085 * Math.sin(roll);
  if (!free) {
    foot.x = (f.x - g.x) / sx - Math.sin(angle) * lever;
    foot.z = (f.z - g.y) / sz - Math.cos(angle) * lever;
    foot.y += f.height;
    // Keep the inside leg on its side of the midline during the gather.
    if (foot.x * side < 0.078 && weight > 0 && Math.abs(ctx.dirX) > 0.52) {
      foot.x = 0.078 * side;
      f.x = g.x + (foot.x + Math.sin(angle) * lever) * sx;
      f.contact = false;
      f.start = null;
    }
  }
  // The sole is an ellipsoid offset from the ankle; use its exact support plane.
  const sin = Math.sin(pitch), cos = Math.cos(pitch);
  foot.y += 0.06 * cos + 0.045 * sin + Math.hypot(0.025 * cos, 0.16 * sin) - 0.078;
  return { angle, pitch };
}
