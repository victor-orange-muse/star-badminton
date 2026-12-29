import { barrier } from "./stands.js";
import { canvasTex } from "../materials.js";

const ink = 0x0b1a2c, steel = 0x7594a8, trim = 0x42c5b4, gold = 0xf1b960;

// Local +Z is the direction the official is facing.
function official({ boxes, tubes, rounds }, x, y, z, yaw, skin, umpire = false) {
  function part(list, dx, dy, dz, w, h, d, color, pitch = 0) {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    list.push([x + c * dx + s * dz, y + dy, z - s * dx + c * dz, w, h, d, color, yaw, 0, pitch]);
  }
  part(boxes, 0, -0.04, 0, 0.53, 0.08, 0.48, ink);
  part(boxes, 0, 0.15, -0.23, 0.49, 0.43, 0.06, 0x204057, -0.1);
  part(tubes, 0, 0.29, 0, 0.405, 0.49, 0.26, 0x234b68, 0.08);
  part(rounds, 0, 0.497, 0.016, 0.431, 0.145, 0.241, 0x234b68);
  part(tubes, 0, 0.558, 0.03, 0.137, 0.108, 0.14, skin);
  part(tubes, 0, 0.543, 0.026, 0.215, 0.04, 0.209, trim);
  part(rounds, 0, 0.693, 0.052, 0.225, 0.28, 0.242, skin, 0.16);
  part(rounds, 0, 0.76, 0.027, 0.243, 0.182, 0.262, 0x191d2a, 0.19);
  for (const s of [-1, 1]) {
    part(rounds, s * 0.107, 0.686, 0.04, 0.039, 0.063, 0.04, skin);
    part(boxes, s * 0.046, 0.68, 0.163, 0.025, 0.028, 0.012, ink);
  }
  part(boxes, 0.083, 0.453, 0.136, 0.065, 0.04, 0.008, gold);
  for (const s of [-1, 1]) {
    if (!umpire) for (const edge of [-1, 1])
      part(tubes, s * 0.226, -0.26, edge * 0.18, 0.035, 0.43, 0.035, steel);
    part(tubes, s * 0.209, 0.391, 0.057, 0.135, 0.225, 0.15, 0x234b68, -0.21);
    part(tubes, s * 0.209, 0.293, 0.077, 0.137, 0.025, 0.151, trim, -0.21);
    part(tubes, s * 0.209, 0.236, 0.086, 0.105, 0.105, 0.107, skin);
    part(rounds, s * 0.209, 0.179, 0.195, 0.102, 0.117, 0.32, skin);
    part(rounds, s * 0.195, 0.181, 0.347, 0.11, 0.09, 0.13, skin);
    part(rounds, s * 0.112, 0.073, 0.169, 0.19, 0.18, 0.596, ink);
    part(tubes, s * 0.112, -0.139, 0.375, 0.143, 0.44, 0.15, ink, 0.09);
    part(rounds, s * 0.112, -0.396, 0.401, 0.155, 0.119, 0.268, 0x152339);
  }
}

export function layoutEquipment() {
  const boxes = [], tubes = [], rounds = [];
  const parts = { boxes, tubes, rounds };
  boxes.push(
    [0, barrier.y, -barrier.z, 13.6, barrier.height, 0.45, 0x0f2742],
    [0, 0.77, -barrier.z, 13.6, 0.045, 0.47, 0x32758a],
    [4.78, 0.67, -5.7, 2.36, 1.01, 0.16, ink, -0.37],
  );
  for (const s of [-1, 1]) {
    const sx = 4.78 + s * 0.71, sz = -5.7 + s * 0.275;
    boxes.push(
      [sx, 0.09, sz, 0.068, 0.18, 0.065, steel, -0.37],
      [sx, 0.036, sz, 0.11, 0.072, 0.63, ink, -0.37],
    );
    // Broadcast camera, tripod, lens hood, focus ring and tally.
    const x = s * 5.78, z = -7.76, yaw = -s * 0.67;
    boxes.push(
      [x, 1.36, z, 0.38, 0.29, 0.64, 0x253a4e, yaw],
      [x, 1.56, z, 0.23, 0.12, 0.24, ink, yaw],
      [x, 1.635, z, 0.086, 0.031, 0.083, 0xff583a, yaw],
    );
    for (const [dist, size, length, color] of [
      [0.36, 0.225, 0.22, ink], [0.45, 0.249, 0.033, steel],
      [0.55, 0.32, 0.161, 0x071329], [0.63, 0.223, 0.01, 0x245585],
    ]) tubes.push([x + Math.sin(yaw) * dist, 1.36, z + Math.cos(yaw) * dist,
      size, length, size, color, yaw, 0, Math.PI / 2]);
    for (let leg = 0; leg < 3; leg++) {
      const angle = (leg * 2 * Math.PI) / 3;
      tubes.push([x + Math.cos(angle) * 0.21, 0.61, z - Math.sin(angle) * 0.21,
        0.048, 1.3, 0.048, steel, angle, 0.33]);
    }
    bench(parts, s);
  }
  // Service judge and low desk opposite the umpire.
  official(parts, 4.77, 0.47, 0, -Math.PI / 2, 0xab7455);
  boxes.push([4.13, 0.33, 0, 0.39, 0.666, 1.03, 0x11334b],
    [4.13, 0.68, 0, 0.46, 0.042, 1.08, trim],
    [4.12, 0.715, 0.126, 0.225, 0.02, 0.313, 0xcad6cb]);
  for (const x of [-5.2, -3.65, 3.65, 5.2]) official(parts, x, 0.47, -10.14, 0, 0xb18267);
  return parts;
}

function bench({ boxes, tubes }, side) {
  const x = side * 4.91;
  boxes.push(
    [x, 0.215, 2.64, 1.36, 0.35, 0.68, 0x133349],
    [x, 0.392, 2.64, 1.38, 0.033, 0.69, trim],
    [x, 0.444, 2.64, 1.4, 0.08, 0.71, 0x122237],
    [x, 0.249, 2.99, 0.285, 0.051, 0.038, steel],
    [x + side * 0.324, 0.529, 2.65, 0.425, 0.09, 0.48, 0xbed3dc],
    [x + side * 0.352, 0.6, 2.645, 0.392, 0.062, 0.456, 0xeff6f0],
  );
  for (const s of [-1, 1]) {
    boxes.push([x + s * 0.6, 0.215, 2.64, 0.042, 0.43, 0.693, steel]);
    const bx = x - side * (0.328 + s * 0.102);
    for (const [y, d, h, color] of [
      [0.614, 0.102, 0.26, 0xb3d7e2], [0.617, 0.106, 0.104, s > 0 ? trim : 0x31769f],
      [0.75, 0.076, 0.034, 0xcae8e7], [0.78, 0.055, 0.031, gold],
    ]) tubes.push([bx, y, 2.57, d, h, d, color]);
  }
  for (const [xoff, len, color] of [[0, 0.59, ink], [0.252, 0.046, gold], [-0.263, 0.052, trim]])
    tubes.push([x + xoff, 0.538, 2.884, 0.097, len, 0.097, color, 0, Math.PI / 2]);
}

export function layoutChair() {
  const boxes = [], tubes = [], rounds = [];
  const parts = { boxes, tubes, rounds };
  official(parts, -4.32, 1.55, 0, Math.PI / 2, 0xc08d66, true);
  boxes.push(
    [-4.28, 0.725, 0, 0.666, 1.45, 0.69, 0x0f3247],
    [-4.28, 1.435, 0, 0.748, 0.066, 0.746, trim],
    [-4.28, 0.047, 0, 0.748, 0.094, 0.746, trim],
    [-3.94, 1.731, 0, 0.054, 0.234, 0.34, ink, 0, -0.31],
  );
  for (const s of [-1, 1]) {
    const z = s * 0.339;
    for (const x of [-4.609, -3.952])
      tubes.push([x, 0.749, z, 0.05, 1.491, 0.05, steel]);
    boxes.push([-3.716, 0.72, z, 0.043, 1.51, 0.045, steel, 0, 0.31]);
    boxes.push([-4.3, 1.715, z, 0.565, 0.044, 0.056, ink]);
    for (const x of [-4.54, -4.07]) tubes.push([x, 1.58, z, 0.033, 0.264, 0.033, steel]);
  }
  for (let i = 0; i < 5; i++)
    boxes.push([-3.552 - 0.082 * i, 0.209 + 0.257 * i, 0, 0.127, 0.036, 0.677, 0xabc0ce]);
  return parts;
}

export function addEquipmentShadows(fixtures) {
  const shadow = canvasTex(64, 64, (c) => {
    const shade = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    shade.addColorStop(0, "#020818ec");
    shade.addColorStop(0.55, "#020818af");
    shade.addColorStop(1, "#02081800");
    c.fillStyle = shade;
    c.fillRect(0, 0, 64, 64);
  });
  const spots = [
    [4.74, -5.6, 3.8, 1.85], [4.38, 0, 2.1, 2.2], [-4.3, 0, 1.9, 1.7], [0, -9.76, 17, 2],
  ];
  for (const s of [-1, 1]) spots.push([s * 4.91, 2.64, 2.6, 1.58], [s * 5.78, -7.76, 1.56, 1.38]);
  const blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(),
    new THREE.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false }), spots.length);
  const object = new THREE.Object3D();
  object.rotation.x = -Math.PI / 2;
  spots.forEach(([x, z, w, h], i) => {
    object.position.set(x, 0.002, z);
    object.scale.set(w, h, 1);
    object.updateMatrix();
    blob.setMatrixAt(i, object.matrix);
  });
  fixtures.add(blob);
}
