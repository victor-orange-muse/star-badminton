import { clamp, lerp } from "../math.js";

// Geometry shared with the mesh, in metres. The flight path tracks the cork.
export const CORK_DIAMETER = 0.026;
export const SKIRT_DIAMETER = 0.063;
export const FEATHER_LENGTH = 0.066;
const cork = CORK_DIAMETER / 2;
const rim = SKIRT_DIAMETER / 2;
export const SKIRT_OFFSET = cork + Math.sqrt(FEATHER_LENGTH ** 2 - (rim - 0.009) ** 2);

// Approximate a weighted cork and a light, flexible skirt in the vertical
// plane of arrival. Inertia is per unit mass. Material response is tuned for
// a court mat, not a measured coefficient for any particular shuttle brand.
const head = 0.019; // centre of mass to cork centre
const tail = SKIRT_OFFSET - head;
const inertia = 0.00096;
const fps = 120, steps = 6, dt = 1 / (fps * steps);

function support(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const tip = head * s - cork;
  const edge = -tail * s - rim * Math.abs(c);
  const feather = edge < tip;
  return {
    feather,
    x: feather ? -tail * c + Math.sign(c) * rim * s : head * c,
    z: Math.min(tip, edge),
  };
}

// Build once, only for an unreturned shot. Live play and random-access
// replays sample the same short track without advancing the match clock.
export function groundTrack({ x, y, vx, vy, vz }) {
  const horizontal = Math.hypot(vx, vy);
  const ux = horizontal ? vx / horizontal : 0;
  const uy = horizontal ? vy / horizontal : 1;
  let angle = Math.atan2(Math.min(0, vz), Math.max(0.035, horizontal));
  let foot = support(angle);
  const first = foot.feather ? "feather" : "cork";
  let d = -head * Math.cos(angle), h = -foot.z;
  let u = horizontal, w = Math.min(vz, 0), spin = 0;
  const frames = [];
  let tap = null;
  function save() {
    const distance = d + head * Math.cos(angle);
    frames.push({ x: x + ux * distance, y: y + uy * distance, h, angle, speed: Math.hypot(u, w) });
  }
  function impact(time) {
    const normal = w + spin * foot.x;
    if (normal >= 0) return;
    if (!tap && time > 0.055 && normal < -0.65) {
      tap = { time, feather: foot.feather, strength: Math.min(1, -normal / 3) };
    }
    const bounce = foot.feather ? 0.055 : 0.13 + 0.105 * clamp((-normal - 4) / 8, 0, 1);
    const restitution = -normal < 0.4 ? 0 : bounce;
    const target = Math.min(2.15, -normal * restitution);
    // Solve normal and tangential impulses together. A skid also torques the cork.
    let total = 0, slip = 0;
    for (let k = 0; k < 4; k++) {
      const j = Math.max(-total, (target - w - spin * foot.x) / (1 + foot.x ** 2 / inertia));
      total += j;
      w += j;
      spin += foot.x * j / inertia;
      const limit = total * (foot.feather ? 0.76 : 0.53);
      const next = clamp(slip + (spin * foot.z - u) / (1 + foot.z ** 2 / inertia), -limit, limit);
      u += next - slip;
      spin -= foot.z * (next - slip) / inertia;
      slip = next;
    }
  }

  save();
  impact(0);
  // Lump the brief skirt flex and skid loss into the first contact only.
  u /= 1 + 0.156 * Math.abs(u);
  let quiet = 0;
  // Allow a nearly vertical shuttle extra solver time to tip off its cork.
  for (let i = 1; i <= 2 * fps * steps; i++) {
    const drag = 1 + dt * (0.34 * Math.hypot(u, w) + 0.025 * Math.abs(spin));
    u /= drag;
    w = w / drag - 9.81 * dt;
    spin /= 1 + dt * (2 + 0.155 * Math.abs(spin));
    d += u * dt;
    h += w * dt;
    angle += spin * dt;
    foot = support(angle);
    if (h + foot.z <= 0) {
      h = -foot.z;
      impact(i * dt);
    }
    if (i % steps === 0) {
      save();
      // A vertical cork can look stationary just before tipping over.
      const s = Math.sin(angle), c = Math.cos(angle);
      const resting = Math.abs(SKIRT_OFFSET * s + rim * Math.abs(c) - cork) < 0.0004 ||
        (s > 0 && Math.abs(c) < 0.01);
      quiet = resting && Math.abs(u) + Math.abs(w) < 0.04 && Math.abs(spin) < 0.7 ? quiet + 1 : 0;
      if (quiet >= 4) break;
    }
  }
  // The next serve starts after 1.05 s. Fit rare long rolls into this interval.
  const duration = Math.min(1, (frames.length - 1) / fps);
  if (tap && frames.length > fps + 1) tap.time *= fps / (frames.length - 1);
  const strength = clamp((Math.hypot(horizontal, vz) - 3) / 11, 0, 1);
  return { frames, duration, ux, uy, first, strength, tap };
}

export function groundPose(track, seconds) {
  const { frames, ux, uy } = track;
  const f = clamp(seconds / track.duration, 0, 1) * (frames.length - 1);
  const i = Math.min(Math.floor(f), frames.length - 2);
  const a = frames[i], b = frames[i + 1], k = f - i;
  const angle = lerp(a.angle, b.angle, k), c = Math.cos(angle), s = Math.sin(angle);
  const h = Math.max(lerp(a.h, b.h, k), -support(angle).z);
  return {
    x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: h + head * s,
    nx: ux * c, ny: uy * c, nz: s,
    speed: seconds >= track.duration ? 0 : lerp(a.speed, b.speed, k),
  };
}
