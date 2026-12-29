const tones = [0x304060, 0x442c48, 0x36476b, 0x32727c, 0x713942, 0x263350, 0x547187, 0x64483d];
const faces = [0x7c5441, 0x533c36, 0x8a6854, 0x674739];

// Seated pose, generated without consuming game randomness.
export function addSpectator(place, people, heads, { wall, row, col, a, h, z }) {
  const seat = col + 71 * row + 1021 * (wall + 1);
  const seed = Math.imul(seat ^ (seat << 7), 0x45d9f3b) >>> 0;
  if ((seed >>> 24) < 27) return;
  const y = h + 0.8 + ((seed >>> 9) % 5) * 0.03;
  // Cool falloff across the tiers, with brighter patches under the side banks.
  const light = (wall ? 0.53 : 0.4) * (row < 5 ? 1 : 0.76) * (1 + Math.cos(2 * a + row * 0.34) * 0.24);
  function shade(rgb) {
    const r = (rgb >>> 16) * light;
    const g = ((rgb >>> 8) & 255) * light;
    const b = (rgb & 255) * light;
    return ((r + 3) << 16) | ((g + 10) << 8) | (b + 21);
  }
  const shirt = shade(tones[(seed >>> 20) & 7]);
  const lean = ((seed >>> 14) % 3 - 1) * 0.065;
  place(people, a, y, z, 0.39, 0.56, 0.29, shirt, lean);
  for (const s of [-1, 1]) {
    const cheer = ((seed >>> 17) & 7) === 0;
    place(people, a + s * 0.214, y + (cheer ? 0.25 : -0.04), z - 0.07,
      0.115, 0.41, 0.145, shirt, s * (cheer ? -0.47 : 0.16));
    place(people, a + s * 0.115, y - 0.235, z - 0.14, 0.18, 0.18, 0.36, 0x162033);
  }
  place(heads, a - lean, y + 0.4, z - 0.042, 0.13, 0.164, 0.14, shade(faces[(seed >>> 7) & 3]));
  place(heads, a - lean, y + 0.49, z - 0.01, 0.14, 0.11, 0.15, seed & 8 ? 0x171728 : 0x291c22);
}

// Animate the two existing instanced meshes. Each section hears a different
// arrival time. No game RNG, timer callbacks or per-seat scene nodes.
const poses = new WeakMap();
function seating(mesh, heads) {
  const body = mesh.instanceMatrix.array.slice();
  const seats = [];
  for (let seat = 0; seat < mesh.count / 5; seat++) {
    const i = seat * 80;
    const seed = Math.imul(seat + 31, 0x9e3779b1) >>> 0;
    const x = body[i+12], z = body[i+14];
    const row = Math.max(0, body[i+13] - 0.8);
    const section = Math.abs(body[i+10]) > 0.1 ? 0 : Math.sign(x);
    const block = Math.floor((section ? z : x) / 3.5);
    seats.push({ i, h:seat * 32, section, rx:body[i+10]/0.29, rz:-body[i+8]/0.29,
      lag:row*0.013 + (seed >>> 24)*0.00042 + Math.abs(block % 3)*0.017,
      threshold:(seed & 255)/256, tempo:16 + ((seed >>> 10) & 7),
      stand:((seed >>> 16) & 255)/255, phase:((seed >>> 8) & 255)/41 });
  }
  return {body, head:heads.instanceMatrix.array.slice(), seats, tick:-1};
}

function gesture(body, head, s, t, w, kind, energy) {
  const {i,h,rx,rz} = s;
  const rally = kind === "rally", sigh = kind === "sigh";
  const up = !rally && !sigh && kind !== "claps" &&
    s.stand < (kind === "roar" ? 0.78 : 0.41) * energy;
  const beat = Math.sin(s.phase + s.tempo*t);
  const lift = w * (sigh ? -0.043 : rally ? 0.045 : up ? 0.28 + 0.03*beat : 0.055 + 0.016*beat);
  const lean = w * (sigh ? 0.065 : rally ? 0.112 : 0.033);
  body[i+13] += lift;
  body[i+12] -= rz * lean * 0.5;
  body[i+14] += rx * lean * 0.5;
  for (let j = 0; j < 2; j++) {
    const face = h + j * 16;
    head[face+13] += lift;
    head[face+12] -= rz * lean;
    head[face+14] += rx * lean;
    const arm = i + 16 + j * 32;
    if (rally || sigh) {
      body[arm+13] += lift;
      continue;
    }
    // Lift from the shoulder, or bring both hands together in front of
    // the torso. Keep the two horizontal directions local to each stand.
    const side = Math.sign((body[arm+12]-body[i+12])*rx + (body[arm+14]-body[i+14])*rz);
    const pitch = w * (up ? 2.48 + 0.21*beat : 1.12 + 0.09*beat);
    const yaw = w * (up ? 0.8 : -0.33 - 0.29*beat);
    const lateral = side * Math.sin(yaw), forward = Math.cos(yaw);
    const dx = rx*lateral - rz*forward, dz = rz*lateral + rx*forward;
    const sin = Math.sin(pitch), cos = Math.cos(pitch);
    // Rotate the arm as a rigid cylinder. Preserve its resting tilt
    // through the blend so it doesn't shrink during a large rotation.
    const tilt = Math.asin(body[arm+1] / 0.115) * (1-w);
    const st = Math.sin(tilt), ct = Math.cos(tilt);
    const ux = -sin*dx, uz = -sin*dz;
    body[arm]   = 0.115*(dz*ct + ux*st);
    body[arm+1] = 0.115*cos*st;
    body[arm+2] = 0.115*(-dx*ct + uz*st);
    body[arm+4] = 0.41*(ux*ct - dz*st);
    body[arm+5] = 0.41*cos*ct;
    body[arm+6] = 0.41*(uz*ct + dx*st);
    body[arm+8] = 0.145*cos*dx;
    body[arm+9] = 0.145*sin;
    body[arm+10] = 0.145*cos*dz;
    body[arm+12] += (body[i+12] + side*0.19*rx - body[arm+12])*w - 0.20*ux;
    body[arm+13] += (body[i+13] + 0.16 - body[arm+13])*w - 0.20*cos*w;
    body[arm+14] += (body[i+14] + side*0.19*rz - body[arm+14])*w - 0.20*uz;
    body[arm+16+13] += lift * 0.52;
  }
}

export function reactCrowd(mesh, age, wave) {
  if (!mesh) return;
  const heads = mesh.children[0];
  const moving = mesh.visible && age >= 0 && wave && age < wave.duration;
  let pose = poses.get(mesh);
  if (!moving && !pose?.active) return;
  if (!pose) {
    pose = seating(mesh, heads);
    poses.set(mesh, pose);
  }
  const tick = moving ? Math.floor(age * 24) : -1;
  if (tick === pose.tick && pose.wave === wave) return;
  pose.tick = tick;
  pose.active = !!moving;
  pose.wave = moving ? wave : null;
  const body = mesh.instanceMatrix.array, head = heads.instanceMatrix.array;
  body.set(pose.body);
  head.set(pose.head);
  mesh.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
  if (!moving) return;
  const {energy, kind, side, duration, delay} = wave;
  const reach = kind === "sigh" ? 0.21 : kind === "rally" ? energy * 0.68 : 0.16 + 0.78*energy;
  for (const s of pose.seats) {
    if (s.threshold > reach) continue;
    const t = age - delay - s.lag - Math.abs(side-s.section)*0.074;
    if (t <= 0) continue;
    const envelope = Math.min(1, t / 0.22, (duration-age) / 0.26);
    const w = envelope * envelope * (3-2*envelope);
    gesture(body, head, s, t, w, kind, energy);
  }
}
