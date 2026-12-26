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
      // A chassé opens with the outside foot, then gathers with the other.
      // A small adjustment does not start an entire running cycle.
      const speed = travel/dt;
      const stride = lerp(.34,1.04,sstep(.25,5.9,speed));
      const gather = Math.floor(g.phase)%2;
      const length = stride * (gather ? .81 : 1.08);
      g.phase += Math.min(travel/length, dt*6.15);
      g.speed = speed;
    }
    g.motion = airborne ? 0 : clamp(g.motion + dt * (running ? 14 : -9), 0, 1);
    g.x = a.x;
    g.y = a.y;
    g.time = time;
  }
  const u = g.phase % 1;
  const weight = g.motion * (1 - lunge) * (airborne ? 0 : 1);
  // Knees absorb loading. Only an explicit jump or a split step lifts both feet.
  const target = weight * (.013 + .012 * Math.sin(Math.PI*u)**2);
  g.flex ??= 0;
  if (dt > 0) g.flex += (target-g.flex)*(1-Math.exp(-dt/.064));
  return { g, weight, lift: 0, dip: g.flex,
    free: airborne || lunge > 0.3 || split > 0.01, scale, sign, mirror };
}

// A foot rolls around its forefoot, not the ankle. Local +Z points towards the net.
// Anchor is the projected forefoot on the court, so raising the heel doesn't slide it.
export function placeFoot38(ctx, foot, side, yaw, speed, threat, lead, lunge, air) {
  const { g, weight, sign, mirror, scale, free } = ctx;
  const sx = sign * mirror * scale, sz = sign * scale;
  const phase = (g.phase + (side === g.facing ? 1 : 0)) % 2;
  const support = phase < 1;
  const swing = clamp(phase-1,0,1);
  const push = sstep(.30,.97,phase);
  const gather = side !== g.facing;
  const toeYaw = yaw + side * (0.15 + 0.12 * threat) * (1 - lunge);
  let pitch = lerp(0.19 - 0.09 * threat, support ? 0.065 + 0.31 * push :
    lerp(.375, .065, sstep(0, .94, swing)), weight);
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
      if (support && dist < .64) {
        f.contact = true;
        f.height = 0;
        f.start = null;
      } else {
        // Move low across the floor. The back foot only closes part of
        // the gap. Keep the predicted touchdown fixed at take-off unless
        // the player changes direction or the target leaves leg reach.
        const lateral = Math.abs(ctx.dirX);
        const stride = Math.min(.39, (g.speed || 0)*.069)*weight;
        const close = gather ? lerp(.8,.44,lateral) : .91;
        const ex = tx + stride*close*ctx.dirX*sx;
        const ez = tz + stride*close*ctx.dirZ*sz;
        if (!f.start) {
          const ahead = Math.min(.56,(g.speed || 0)*.13)*(1-swing);
          f.start = {x:f.x,z:f.z,yaw:f.yaw,
            endX:ex+ahead*ctx.dirX*sx, endZ:ez+ahead*ctx.dirZ*sz};
        }
        const k = f.start;
        const u = sstep(0,1,swing);
        const adjust = sstep(.57,1,swing);
        const x = lerp(k.x,lerp(k.endX,ex,adjust),u);
        const z = lerp(k.z,lerp(k.endZ,ez,adjust),u);
        const limit = dt*scale*(gather ? 11 : 14);
        const alpha = Math.min(1,limit/Math.max(.001, Math.hypot(x-f.x,z-f.z)));
        if (!support) {
          f.x = lerp(f.x,x,alpha);
          f.z = lerp(f.z,z,alpha);
          f.yaw = lerp(k.yaw,toeYaw,u);
        } else {
          // A hard turn can exhaust reach before the next step. Release
          // the old anchor progressively rather than snapping to mid-stride.
          f.x = lerp(f.x,tx,1-Math.exp(-dt/.085));
          f.z = lerp(f.z,tz,1-Math.exp(-dt/.085));
          f.start = null;
        }
        const height = gather ? .023 : .036 + .019*speed;
        f.height = height*Math.sin(Math.PI*swing)**2*weight;
        f.contact = false;
      }
    } else {
      // At rest gather the trailing foot with a low draw, rather than dragging both.
      f.start = null;
      // On braking, one foot absorbs the stop while the other comes in.
      const partner = g.feet[1-id];
      const canStep = !partner?.settle || partner.settle.t > .93;
      if (canStep && !f.settle && (dist > 0.065 || Math.abs(f.yaw - toeYaw) > 0.26 || f.height > 0)) {
        f.settle = { x: f.x, z: f.z, yaw: f.yaw, height: f.height, t: 0, tx, tz, toeYaw };
      }
      const k = f.settle;
      if (k) {
        k.t = Math.min(1, k.t + dt / 0.115);
        const u = sstep(0, 1, k.t);
        f.x = lerp(k.x, k.tx, u);
        f.z = lerp(k.z, k.tz, u);
        f.yaw = lerp(k.yaw, k.toeYaw, u);
        f.height = k.height * (1 - u) + 0.018 * Math.sin(k.t * Math.PI);
        if (k.t === 1) { f.settle = null; f.height = 0; }
      }
      if (!f.settle) f.height = 0;
      f.contact = !f.settle;
    }
    f.time = g.time;
  }
  const angle = free ? toeYaw : f.yaw;
  if (!free && f.contact) {
    // Pivot through a modest heel rise. Rapid travel is handled by the next foot.
    pitch = Math.min(pitch,.375);
  }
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
