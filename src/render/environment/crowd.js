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

// The instanced layout above has five body and two head parts per seat.
// Reuse both draw calls and restore exact bind matrices before the next serve.
const poses = new WeakMap();
export function reactCrowd(mesh, age, energy) {
  if (!mesh) return;
  const heads = mesh.children[0];
  const moving = mesh.visible && age >= 0 && age < 1;
  let pose = poses.get(mesh);
  if (!moving && !pose?.active) return;
  const body = mesh.instanceMatrix.array, head = heads.instanceMatrix.array;
  if (!pose) {
    pose = { body:body.slice(), head:head.slice(), tick:-1 };
    poses.set(mesh, pose);
  }
  const tick = moving ? Math.floor(age * 30) : -1;
  if (tick === pose.tick) return;
  pose.tick = tick;
  pose.active = moving;
  body.set(pose.body);
  head.set(pose.head);
  mesh.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
  if (!moving) return;
  for (let seat = 0; seat < mesh.count / 5; seat++) {
    const seed = Math.imul(seat + 31, 0x9e3779b1) >>> 0;
    if ((seed & 255) > 180 * energy) continue;
    const t = (age - 0.045 - (seed >>> 24) * 0.00091) / 0.71;
    if (t <= 0 || t >= 1) continue;
    const phase = Math.sin(Math.PI * t);
    const lift = phase * phase * (0.08 + 0.13 * energy);
    const base = seat * 80;
    body[base+13] += lift;
    for (let j = 0; j < 2; j++) {
      head[seat * 32 + j * 16 + 13] += lift;
      const arm = base + 16 + j * 32;
      const side = j ? 1 : -1;
      // Resolve which shoulder this is along the mesh's own rotated X axis.
      const rx = body[base + 10] / 0.29, rz = -body[base + 8] / 0.29;
      const shoulder = (body[arm + 12] - body[base + 12]) * rx +
        (body[arm + 14] - body[base + 14]) * rz;
      const angle = (Math.sign(shoulder) || side) * (0.16 + phase * (2.31 + 0.14 * Math.sin(t * 24)));
      const sin = Math.sin(angle), cos = Math.cos(angle);
      // Local X axis follows the row on all three sides of the court.
      for (let axis = 0; axis <= 2; axis += 2) {
        const along = axis === 0 ? rx : rz;
        body[arm + axis] = 0.115 * cos * along;
        body[arm + 4 + axis] = -0.41 * sin * along;
        body[arm + 12 + axis] += 0.18 * sin * along;
      }
      body[arm + 1] = 0.115 * sin;
      body[arm + 5] = 0.41 * cos;
      body[arm + 13] = body[base + 13] + 0.16 - 0.2 * cos;
    }
  }
}
