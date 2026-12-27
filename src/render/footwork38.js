import { clamp, lerp, sstep } from "../game/math.js";

// All lengths in player-local metres. Only this visual state owns foot anchors.
// Cadence uses simulation seconds, corrected by travel. The gameplay root is read-only.
export function gait38(m, a, time, state, run, sign, mirror, scale, airborne, lunge, split) {
  let g = m.gait;
  const reset = !g || time < g.time || time - g.time > 0.16 || state !== g.state ||
    g.mirror !== mirror || Math.hypot(a.x - g.x, a.y - g.y) > 1.35;
  if (reset) {
    g = m.gait = { x: a.x, y: a.y, time, state, mirror, phase: 0, motion: 0, lagX: 0, lagZ: 0, feet: [], facing: 1 };
  }
  const dt = time - g.time;
  if (dt > 0) {
    const dx = (a.x - g.x) * sign * mirror / scale, dz = (a.y - g.y) * sign / scale;
    const travel = Math.hypot(dx, dz);
    const running = travel > .16*dt && !airborne && lunge < .3 && split < .01;
    g.moving = running;
    if (running) {
      const dxn = dx/travel, dzn = dz/travel;
      const turn = g.dx !== undefined && g.dx*dxn + g.dz*dzn < .4;
      if (!g.motion || turn || g.interrupted) {
        // Select a lead foot once per push, independent of frame count.
        g.facing = Math.abs(dxn) > .72 ? Math.sign(dxn) : -1;
        g.phase = 0;
        g.cadence = 0;
        g.distance = 0;
        for (const f of g.feet) { f.start = null; f.cycle = -1; }
      }
      g.dx = dxn;
      g.dz = dzn;
      g.speed = travel/dt;
      g.distance += travel;
      const long = sstep(.55,4.65,g.speed);
      const across = sstep(.48,.9,Math.abs(dxn));
      // On a deep retreat the non-racket foot passes behind once. The
      // final chasse keeps the racket leg to the rear for the scissor.
      // Cover distance during flight. Don't increase the distance a
      // planted shoe must reach behind the hip to lengthen a stride.
      g.stride = lerp(.68,lerp(1.40,1.21,across),long);
      // The initial support starts under the hip, not a full stride ahead.
      if (g.phase === 0) g.phase = Math.min(.53,lerp(.43,.145,across)/g.stride);
      // A foot already swinging carries through a small speed change.
      // Bound the phase correction on sharp accelerations and decelerations.
      const rate = g.speed/g.stride;
      g.cadence = g.cadence ? lerp(g.cadence,rate,1-Math.exp(-dt/.067)) : rate;
      g.phase += dt*clamp(g.cadence,.86*rate,1.14*rate);
      g.interrupted = false;
    } else g.interrupted = true;
    // Only the trunk eases in and out. Keep the simulation root untouched.
    const trail = running ? Math.min(.055,travel/dt*.011) : 0;
    const ease = 1-Math.exp(-dt/.061);
    g.lagX = lerp(g.lagX,(g.dx || 0)*trail,ease);
    g.lagZ = lerp(g.lagZ,(g.dz || 0)*trail,ease);
    g.motion = airborne ? 0 : clamp(g.motion + dt*(running ? 10 : -7),0,1);
    g.x = a.x;
    g.y = a.y;
    g.time = time;
  }
  const u = g.phase % 1;
  const weight = g.motion * (1 - lunge) * (airborne ? 0 : 1);
  // The knees absorb each weight transfer without bouncing the whole torso.
  const pace = sstep(1.9,4.8,g.speed || 0);
  const lateral = sstep(.48,.90,Math.abs(g.dx || 0));
  const stance = lerp(1,lerp(.78,.445,lateral)/(g.stride || .68),sstep(.45,3.6,g.speed || 0));
  // A passing step has a brief unsupported interval. Sink as the
  // leading knee accepts weight, then unload just before toe-off.
  const flight = Math.sin(Math.PI*clamp((u-stance)/Math.max(.001,1-stance),0,1));
  const load = Math.sin(Math.PI*clamp(u/stance,0,1));
  const target = weight * (.043 + .012*load - .018*flight*pace);
  g.flex ??= 0;
  if (dt > 0) {
    g.flex += (target-g.flex)*(1-Math.exp(-dt/.085));
    const shift=weight*pace*Math.cos(Math.PI*(g.phase-.12))*g.facing;
    g.shift=lerp(g.shift || 0,shift,1-Math.exp(-dt/.08));
  }
  const transfer = (g.shift || 0)*(1-lunge)*(airborne ? 0 : 1);
  return { g, weight, pace, stance, transfer, lift: 0, dip: g.flex,
    free: airborne || lunge > 0.3 || split > 0.01, scale, sign, mirror };
}

// A foot rolls around its forefoot, not the ankle. Local +Z points towards the net.
// Anchor is the projected forefoot on the court, so raising the heel doesn't slide it.
export function placeFoot38(ctx, foot, side, yaw, speed, threat, lead, lunge, air) {
  const { g, weight, sign, mirror, scale, free } = ctx;
  const sx = sign * mirror * scale, sz = sign * scale;
  const gather = side !== g.facing;
  const lateral = sstep(.48,.90,Math.abs(g.dx || 0));
  const stride = g.stride || .45;
  const period = g.phase + (gather ? 0 : 1);
  const phase = period%2;
  // The support interval is limited by leg reach, not half the animation.
  // At speed allow a brief low transfer rather than towing the planted shoe.
  const stance = ctx.stance;
  const support = phase < stance;
  const swing = clamp((phase-stance)/(2-stance),0,1);
  const push = sstep(.1,1,phase/stance);
  const toeYaw = yaw + side * (0.15 + 0.12 * threat) * (1 - lunge);
  let pitch = lerp(0.19 - 0.09 * threat, support ? 0.065 + 0.31 * push :
    lerp(.375, .065, sstep(0, .94, swing)), weight);
  if (!support && g.moving && !free)
    pitch += .38*weight*ctx.pace*Math.sin(Math.PI*swing)**2;
  pitch = lerp(pitch, lead ? -0.065 : 0.47, lunge);
  pitch = lerp(pitch, 0.34, air);
  if(ctx.service) pitch=lerp(pitch,.035,ctx.service);
  const id = side < 0 ? 0 : 1;
  const toe = .166;
  const planned = !free && g.moving;
  const x = Math.sin(toeYaw), z = Math.cos(toeYaw);
  const tx = g.x + (foot.x + toe * x) * sx;
  const tz = g.y + (foot.z + toe * z) * sz;
  let f = g.feet[id];
  if (!f || free || f.time > g.time) {
    f = g.feet[id] = { x: tx, z: tz, time: g.time, yaw: toeYaw, contact: false, height: 0, cycle:-1 };
  }
  if (f.time !== g.time && !free) {
    const dt = g.time - f.time;
    const dist = Math.hypot(tx - f.x, tz - f.z) / scale;
    if (planned) {
      f.settle = null;
      const cycle = Math.floor(period/2);
      const travel = stance*stride;
      const sideLane = side*lerp(.162,gather ? .29 : .316,lateral);
      const behind = g.dz < -.48 && gather && cycle === 0;
      // Separate the crossing leg in depth as well as width. The toe target
      // is recorded in court coordinates and remains fixed through stance.
      const chase = g.dz < -.48 ? .084*(gather ? -1 : 1)*sstep(2.5,3.8,g.distance) : 0;
      const px = sideLane + g.dx*(.5*travel+chase);
      const pz = g.dz*(.5*travel+chase) - .07*side*lateral;
      const lever = toe*Math.cos(.065)-.085*Math.sin(.065);
      const x0 = g.x+(px+lever*x)*sx;
      const z0 = g.y+(pz+lever*z)*sz;
      if (support) {
        if (f.cycle !== cycle) {
          // Preserve the initial push-off foot. Otherwise land at the
          // sub-frame crossing, not at the end of this display frame.
          if (cycle > 0) {
            f.x = x0-g.dx*phase*stride*sx;
            f.z = z0-g.dz*phase*stride*sz;
            f.yaw = toeYaw;
          }
          f.cycle = cycle;
        }
        f.contact = true;
        f.start = null;
        f.height = 0;
      } else {
        const remain = (2-phase)*stride;
        if (!f.start) f.start = { x:f.x, z:f.z, yaw:f.yaw, u:Math.max(0,swing-dt*g.speed/((2-stance)*stride)) };
        const k = f.start;
        const u = clamp((swing-k.u)/Math.max(.01,1-k.u),0,1);
        // Let the rear foot push through before gathering. The lead shoe
        // opens before the other foot lands. Ease into the floor at both ends.
        const arc = Math.sin(Math.PI*u);
        const p = u + lateral*ctx.pace*(gather ? -.055 : .080)*arc*arc;
        const blend = lerp(p*p*(3-2*p),p*p*p*(10-15*p+6*p*p),.36);
        f.x = lerp(k.x,x0+g.dx*remain*sx,blend);
        f.z = lerp(k.z,z0+g.dz*remain*sz,blend);
        f.yaw = lerp(k.yaw,toeYaw,blend);
        if (behind) f.x += .095*arc*arc*sx;
        // Start opening the lead leg before the gathering foot closes
        // the gap. Endpoints and velocities stay unchanged at toe-off.
        const open = gather ? u : 1-u;
        f.x += side*.73*lateral*arc*arc*open**1.62*sx;
        // Fold the trailing shin as it passes the support foot. A lateral
        // chasse stays lower than a deep approach or crossover.
        const clearance = lerp(gather ? .15 : .189,gather ? .113 : .138,lateral);
        // The rear shoe clears early after push-off and settles softly.
        const lift = Math.sin(Math.PI*(u+.07*arc*arc*(gather ? 1 : -.35)));
        const rise = lift*(1-.66*lift*(1-lift));
        f.height = lerp(gather ? .048 : .076,clearance,ctx.pace)*rise;
        f.contact = false;
      }
    } else {
      // At rest gather the trailing foot with a low draw, rather than dragging both.
      f.start = null;
      // On braking, one foot absorbs the stop while the other comes in.
      const partner = g.feet[1-id];
      // Finish a swing already in progress before releasing the other
      // support. A stop may arrive at any point of the stride.
      const canStep = f.height > 0 || (partner?.settle ? partner.settle.t > .93 : !partner?.height);
      if (canStep && !f.settle && (dist > 0.065 || Math.abs(f.yaw - toeYaw) > 0.26 || f.height > 0)) {
        f.settle = { x: f.x, z: f.z, yaw: f.yaw, height: f.height, t: 0, tx, tz, toeYaw };
      }
      const k = f.settle;
      if (k) {
        k.t = Math.min(1, k.t + dt / .145);
        const u = sstep(0, 1, k.t);
        f.x = lerp(k.x, k.tx, u);
        f.z = lerp(k.z, k.tz, u);
        f.yaw = lerp(k.yaw, k.toeYaw, u);
        f.height = k.height * (1 - u) + Math.max(0,.047-k.height) * Math.sin(k.t * Math.PI);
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
  }
  // The sole is an ellipsoid offset from the ankle; use its exact support plane.
  const sin = Math.sin(pitch), cos = Math.cos(pitch);
  foot.y += 0.06 * cos + 0.045 * sin + Math.hypot(0.025 * cos, 0.16 * sin) - 0.078;
  return { angle, pitch, planned, planted: !free && f.contact };
}
