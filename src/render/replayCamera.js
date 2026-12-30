import { landingView } from "./replayDirector.js";

const tracked = new Set(["follow", "left", "right", "net", "court", "line", "save"]);

// An off-axis crop keeps the camera level and makes seeking order independent.
function frame(camera, left, right, bottom, top, padding) {
  const zoom = Math.min(1.84 / (right - left), (2 - padding.top - padding.bottom) / (top - bottom));
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
  const projection = camera.projectionMatrix;
  projection.elements[8] = (zoom * (left + right)) / 2;
  projection.elements[9] = (zoom * (bottom + top) + padding.top - padding.bottom) / 2;
  camera.projectionMatrixInverse.copy(projection).invert();
}

function setup(camera, angle, clip, cut = null) {
  const directed = !!cut;
  const across = camera.aspect >= 1;
  camera.near = tracked.has(angle) ? 0.8 : 0.1;
  camera.up.set(0, 1, 0);
  if (angle === "top") {
    camera.position.set(0, 26, 0);
    camera.up.set(across ? -1 : 0, 0, across ? 0 : -1);
  } else if (angle === "rear") camera.position.set(0, 6.25, 21.8);
  else if (angle === "side") camera.position.set(15, 4.4, 0);
  else if (angle === "reverse") camera.position.set(0, 7.4, -15.8);
  else if (cut?.high) {
    // See the apex against the court and stands. On a tall display, run
    // the two baselines along the longer screen dimension.
    if (across) camera.position.set(9.8, 17.5, cut.alternate ? 6 : 2.2);
    else camera.position.set(cut.alternate ? 7 : 4, 11, 14);
    camera.near = 12;
  } else if (cut?.alternate) {
    // Keep the side of the action axis while changing elevation and depth.
    if (angle === "court") camera.position.set(8.8, 4.1, 5.9);
    else if (angle === "net") camera.position.set(7.6, 2.05, 3.05);
    else if (angle === "save") camera.position.set(-9.2, 2.25, 4.4);
    else if (angle === "follow") camera.position.set(8.8, 5.2, 6.7);
    else camera.position.set(angle === "left" ? -6.1 : 6.1, 3.5, 10.8);
    camera.near = 3.1;
  } else if (angle === "left" || angle === "right") camera.position.set(angle === "left" ? -4.5 : 4.5, 1.65, 10.8);
  else if (angle === "save") {
    camera.position.set(-9.1, 1.28, 2.15);
    camera.near = 3.1;
  } else if (angle === "court") {
    camera.position.set(9.4, directed ? 2.45 : 1.5, directed ? 2.55 : 3.4);
    camera.near = 3.2; // Shoot over the front rows without clipping the near sideline.
  } else if (angle === "net") camera.position.set(7.25, directed ? 3.1 : 2.18, directed ? 1.55 : 0.38);
  else if (angle === "line") camera.position.set(...landingView(clip).position);
  else camera.position.set(7.1, 2.9, 3.8);
  camera.lookAt(0, angle === "top" ? 0 : 1.4, 0);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// Compute in unzoomed screen coordinates once per clip, angle and viewport.
function prepare(camera, clip, angle) {
  setup(camera, angle, clip);
  const samples = [];
  const point = new THREE.Vector3();
  function include(t, x, y, z) {
    point.set(x, y, z).project(camera);
    samples.push({ t, x: point.x, y: point.y });
  }
  const tracking = tracked.has(angle);
  if (!tracking) {
    for (const x of [-3.1, 3.1]) for (const z of [-6.7, 6.7]) include(0, x, 0, z);
  }
  for (const s of clip.list) {
    if (tracking && s.hitter && angle !== "line") {
      const f = s.frames[0], you = s.hitter === "you";
      const x = f[you ? 7 : 8], z = f[you ? 4 : 5];
      // Hold the striker through the start of the outgoing flight.
      for (const t of [s.start - 0.08, s.start + 0.08]) {
        include(t, x, angle === "net" ? 0.84 : 0, z);
        include(t, x, 2, z);
      }
    }
    for (const f of s.frames) {
      include(f[0], f[6], f[2], f[1]);
      if (angle === "line") {
        // A low close-up needs a strip of visible floor under the cork.
        include(f[0], f[6], 0, f[1]);
      } else if (angle === "net" && Math.abs(f[1]) < 2.7 && f[2] < 2.8) {
        include(f[0], f[6], 1.53, 0);
      } else if (tracking) {
        // Keep the court in view through the apex of a high clear.
        include(f[0], f[6], 0, f[1]);
        const height = Math.max(0, Math.min(1, (f[2] - 3) / 2));
        const x = f[s.hitter === "you" ? 8 : 7], z = f[s.hitter === "you" ? 5 : 4];
        include(f[0], f[6] + (x - f[6]) * height, 0, f[1] + (z - f[1]) * height);
      } else {
        for (const y of [0, 2]) {
          include(f[0], f[7], y, f[4]);
          include(f[0], f[8], y, f[5]);
        }
      }
    }
  }
  if (clip.ground) {
    const { frames, duration } = clip.ground;
    frames.forEach((f, i) => include(clip.flightEnd + duration * i / (frames.length - 1 || 1), f.x, f.h, f.y));
  }
  if (tracking) samples.sort((a, b) => a.t - b.t);
  return samples;
}

// A low broadside view holds both first contact and the final slide in frame.
// Follow the incoming shuttle only until it enters this fixed patch of court.
function groundCamera(camera, shuttle, track) {
  const { frames, ux, uy } = track;
  const first = frames[0], last = frames.at(-1);
  const span = Math.hypot(last.x - first.x, last.y - first.y);
  const distance = Math.max(1.22, (span + 0.38) / (0.58 * camera.aspect));
  const centerX = (first.x + last.x) / 2, centerZ = (first.y + last.y) / 2;
  const dx = shuttle.position.x - centerX, dz = shuttle.position.z - centerZ;
  const follow = Math.max(0, 1 - (span * 0.5 + 0.08) / (Math.hypot(dx, dz) || 1));
  const x = centerX + dx * follow, z = centerZ + dz * follow;
  const height = Math.max(0.105, shuttle.position.y - distance * 0.14);
  camera.position.set(x + uy * distance, height + distance * 0.27, z - ux * distance);
  camera.near = distance * 0.65;
  camera.up.set(0, 1, 0);
  camera.lookAt(x, height, z);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// A long lens locked to the actual contact, with room for the racket's
// follow-through. Frame the hitting player and the cork, not the full flight.
function contactCamera(camera, cut) {
  const { hit } = cut;
  const f = hit.frames[0];
  const home = hit.hitter === "you";
  const x = f[home ? 7 : 8], z = f[home ? 4 : 5];
  const side = cut.axis ?? 1;
  const low = cut.angle === "save", net = cut.angle === "net";
  const cx = (x + f[6]) * 0.5, cz = (z + f[1]) * 0.5;
  const cy = low ? Math.max(0.59, f[2]) : (f[2] + 1.32) * 0.5;
  camera.up.set(0, 1, 0);
  camera.position.set(cx + side * 6.5, low ? 0.68 : net ? 1.86 : 2.18,
    cz + (home ? -1 : 1) * (net ? 0.65 : low ? 2.25 : 4.6));
  camera.near = 4.3;
  camera.lookAt(cx, cy, cz);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// Compose an entire broadcast shot in one pass. Project both athletes and
// the real flight, including the two samples bracketing each edit boundary.
// Unlike the manual tracking lens, the camera stays locked until the next cut.
function composeShot(camera, clip, cut, height) {
  const { angle, at, end } = cut;
  if (cut.hit) contactCamera(camera, cut);
  else setup(camera, angle, clip, cut);
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  const point = new THREE.Vector3();
  const halfFov = Math.tan(camera.fov * Math.PI / 360);
  function include(x, y, z, radius) {
    point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    if (cut.high || cut.hit) camera.near = Math.min(camera.near, -point.z - radius - 0.5);
    const scale = -1 / (point.z * halfFov);
    left = Math.min(left, (point.x - radius) * scale / camera.aspect);
    right = Math.max(right, (point.x + radius) * scale / camera.aspect);
    bottom = Math.min(bottom, (point.y - radius) * scale);
    top = Math.max(top, (point.y + radius) * scale);
  }
  const detail = angle === "line";
  const hitter = cut.hit?.hitter === "you" ? 0 : 1;
  if (cut.hit) {
    const f = cut.hit.frames[0];
    include(f[6], f[2], f[1], 0.38);
  }
  if (angle === "rear") {
    for (const x of [-3.1, 3.1]) for (const z of [-6.7, 6.7]) include(x, 0, z, 0.12);
  }
  for (const { frames } of clip.list) {
    if (frames.at(-1)[0] < at || frames[0][0] > end) continue;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i + 1]?.[0] < at || frames[i - 1]?.[0] > end) continue;
      const f = frames[i];
      if (cut.hit) {
        // Include the approach and recovery, even when contact falls between
        // recorded poses. Keep the fast outgoing shuttle free to exit the frame.
        const x = f[7 + hitter], z = f[4 + hitter], low = angle === "save";
        include(x, low ? 0.58 : 1.42, z, 0.58);
        include(x, low ? 1.4 : cut.hit.jumping ? 2.14 : 1.72, z, 0.36);
        continue;
      }
      include(f[6], f[2], f[1], detail ? 0.11 : 0.24);
      if (detail) continue;
      for (const side of [0, 1]) {
        const x = f[7 + side], z = f[4 + side];
        include(x, 0.22, z, 0.45);
        include(x, 1.76, z, 0.52);
      }
    }
  }
  if (!cut.hit && clip.ground && end >= clip.flightEnd) {
    for (const f of clip.ground.frames) include(f.x, f.h, f.y, detail ? 0.16 : 0.24);
  }
  if (detail) {
    const f = clip.list.at(-1).frames.at(-1);
    include(f[6], 0, f[1], 0.38);
  }
  // Safe areas for the real controls, expressed in normalized screen units.
  const compact = height <= 480;
  const padding = {
    top: Math.min(0.36, (cut.recap ? 118 : compact ? 96 : camera.aspect < 1 ? 190 : 146) / height),
    bottom: Math.min(0.42, (cut.recap ? 94 : compact ? 122 : 202) / height),
  };
  frame(camera, left, right, bottom, top, padding);
}

// Manual tracking keeps its closer framing. Each spline control contains
// all flight samples it can influence. Blending the bounds, rather than
// the camera's last position, gives the same smooth pan in either direction.
const step = 0.16;
function trackingPlan(points, duration, angle, aspect) {
  const plan = [];
  const radius = angle === "line" ? 0.18 : angle === "net" ? 0.30 : 0.43;
  let lo = 0;
  for (let k = -1; k <= Math.ceil(duration / step) + 2; k++) {
    const time = Math.max(0, Math.min(duration, k * step));
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    while (lo < points.length && points[lo].t < time - 0.9) lo++;
    for (let i = lo; i < points.length && points[i].t <= time + 0.9; i++) {
      const p = points[i];
      const penalty = 10 * Math.max(0, Math.abs(p.t - time) - 2 * step - 0.04) ** 2;
      const dx = (0.10 - penalty) / aspect, dy = 0.12 - penalty;
      left = Math.min(left, p.x - dx);
      right = Math.max(right, p.x + dx);
      bottom = Math.min(bottom, p.y - dy);
      top = Math.max(top, p.y + dy);
    }
    const center = (top + bottom) / 2;
    plan.push([left, right, Math.min(bottom, center - radius), Math.max(top, center + radius)]);
  }
  return plan;
}

function trackAt(camera, plan, t, padding) {
  const i = Math.floor(t / step), u = t / step - i;
  const a = (1 - u) ** 3 / 6, d = u ** 3 / 6;
  const b = (4 - 6 * u * u + 3 * u ** 3) / 6;
  const c = 1 - a - b - d;
  const bound = j => a * plan[i][j] + b * plan[i + 1][j] + c * plan[i + 2][j] + d * plan[i + 3][j];
  frame(camera, bound(0), bound(1), bound(2), bound(3), padding);
}

export function positionReplayCamera(r, clip, angle, t, canvas, cut = null) {
  const { camera } = r;
  const height = Math.max(1, canvas.clientHeight);
  const aspect = canvas.clientWidth / height || 1;
  const changed = camera.aspect !== aspect || r.height !== height || r.angle !== angle ||
    r.clip !== clip || r.cut !== cut;
  if (angle === "ground" && clip.ground) {
    camera.aspect = aspect;
    r.angle = angle;
    r.cut = null;
    groundCamera(camera, r.shuttle, clip.ground);
    return;
  }
  if (changed) {
    camera.aspect = aspect;
    r.angle = angle;
    r.clip = clip;
    r.height = height;
    r.cut = cut;
    r.tracking = null;
    if (cut) return composeShot(camera, clip, cut, height);
    const compact = height <= 480;
    r.padding = {
      top: Math.min(0.34, (compact ? 92 : canvas.clientWidth <= 650 ? 186 : 142) / height),
      bottom: Math.min(0.42, (compact ? 128 : 202) / height),
    };
    const points = prepare(camera, clip, angle);
    if (tracked.has(angle)) {
      r.tracking = trackingPlan(points, clip.duration, angle, aspect);
    } else {
      let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
      for (const p of points) {
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
        bottom = Math.min(bottom, p.y);
        top = Math.max(top, p.y);
      }
      frame(camera, left - 0.035 / aspect, right + 0.035 / aspect, bottom - 0.045, top + 0.045, r.padding);
    }
  }
  if (r.tracking) trackAt(camera, r.tracking, t, r.padding);
}
