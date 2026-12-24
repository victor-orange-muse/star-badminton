import { barrier } from "./stands.js";
import { box3, canvasTex } from "../materials.js";

export function layoutEquipment() {
  const equipment = [];
  equipment.push(
    [0, barrier.y, -barrier.z, 13.6, barrier.height, 0.45, 0x0f2742],
    [0, 0.77, -barrier.z, 13.6, 0.045, 0.47, 0x349b9c],
    [4.78, 1.03, -5.7, 2.36, 1.11, 0.16, 0x081329, -0.37],
  );
  for (const sign of [-1, 1]) {
    equipment.push(
      [4.74 + sign * 0.75, 0.23, -5.6 + sign * 0.29, 0.06, 0.62, 0.06, 0x101a2f],
      [sign * 3.12, 0.067, 0, 0.34, 0.14, 0.65, 0x0a338b],
    );
    // Courtside camera, tripod, lens hood and tally light.
    const x = sign * 5.78, z = -7.76, yaw = -sign * 0.67;
    equipment.push(
      [x, 0.7, z, 0.07, 1.45, 0.07, 0x172439],
      [x, 1.55, z, 0.45, 0.37, 0.68, 0x142137, yaw],
      [x - sign * 0.28, 1.55, z + 0.35, 0.29, 0.3, 0.36, 0x070f1c, yaw],
      [x - sign * 0.41, 1.55, z + 0.52, 0.2, 0.2, 0.035, 0x316189, yaw],
      [x, 1.76, z, 0.12, 0.053, 0.11, 0xf5473c, yaw],
    );
    for (let leg = 0; leg < 3; leg++) {
      const angle = (leg * 2 * Math.PI) / 3;
      equipment.push([x + Math.cos(angle) * 0.21, 0.55, z - Math.sin(angle) * 0.21,
        0.062, 1.37, 0.062, 0x42627b, angle, 0.33]);
    }
    equipment.push(
      [sign * 4.86, 0.17, 2.64, 1.28, 0.47, 0.78, 0x0b2739],
      [sign * 4.86, 0.42, 2.64, 1.22, 0.05, 0.69, 0x227580],
    );
    for (let k = 0; k < 4; k++)
      equipment.push([
        sign * 4.86 + k * 0.14 - 0.25,
        0.57,
        2.52,
        0.09,
        0.25,
        0.09,
        k % 2 ? 0x64bbc4 : 0xf0edec,
      ]);
  }
  function official(x, y, z, angle) {
    equipment.push(
      [x, y + 0.3, z, 0.41, 0.54, 0.26, 0x1e3f64, angle],
      [x, y + 0.7, z, 0.25, 0.29, 0.24, 0xbc845f, angle],
      [x, y + 0.84, z, 0.27, 0.12, 0.26, 0x141621, angle],
    );
    for (const side of [-1, 1]) {
      equipment.push([
        x + side * Math.cos(angle) * 0.245,
        y + 0.34,
        z - side * Math.sin(angle) * 0.245,
        0.1,
        0.36,
        0.13,
        0x30577a,
        angle,
      ]);
      equipment.push([
        x + side * Math.cos(angle) * 0.245 + Math.sin(angle) * 0.11,
        y + 0.18,
        z - side * Math.sin(angle) * 0.245 + Math.cos(angle) * 0.11,
        0.1,
        0.095,
        0.31,
        0xc88d6b,
        angle,
      ]);
      equipment.push([
        x + side * Math.cos(angle) * 0.114 + Math.sin(angle) * 0.17,
        y,
        z - side * Math.sin(angle) * 0.114 + Math.cos(angle) * 0.17,
        0.16,
        0.17,
        0.47,
        0x15192c,
        angle,
      ]);
    }
  }
  official(-4.32, 2.06, 0, Math.PI / 2);
  equipment.push([-4.28, 1, 0, 0.75, 1.94, 0.76, 0x0a4151], [4.28, 0.33, 0, 0.8, 0.86, 1.46, 0x103549]);
  official(4.79, 0.51, 0, -Math.PI / 2);
  for (const x of [-5.2, -3.65, 3.65, 5.2]) official(x, 0.47, -10.14, 0);
  for (const y of [0.1, 1.92]) equipment.push([-4.28, y, 0, 0.77, 0.065, 0.78, 0x40beb0]);
  equipment.push([4.28, 0.72, 0, 0.82, 0.08, 1.48, 0x21827f]);
  return equipment;
}

export function addEquipmentShadows(fixtures) {
  const shadow = canvasTex(64, 64, (c) => {
    const shade = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    shade.addColorStop(0, "#020818cd");
    shade.addColorStop(0.55, "#0208187a");
    shade.addColorStop(1, "#02081800");
    c.fillStyle = shade;
    c.fillRect(0, 0, 64, 64);
  });
  const shade = new THREE.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false });
  for (const [x, z, w, h] of [
    [4.74, -5.6, 3.6, 1.45],
    [-4.86, 2.64, 2.4, 1.6],
    [4.86, 2.64, 2.4, 1.6],
    [4.38, 0, 2.1, 2.7],
    [-4.3, 0, 1.9, 1.7],
    [0, -9.76, 17, 2],
  ]) {
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(w, h), shade);
    blob.position.set(x, -0.06, z);
    blob.rotation.x = -Math.PI / 2;
    fixtures.add(blob);
  }
}

export function buildChair(g) {
  // 裁判椅（网侧）
  const chair = new THREE.Group();
  chair.add(box3(0.7, 0.1, 0.7, 0x182a42, 0, 1.95, 0));
  chair.add(box3(0.7, 0.85, 0.1, 0x182a42, -0.32, 2.4, 0));
  [
    [-0.3, -0.3],
    [0.3, -0.3],
    [-0.3, 0.3],
    [0.3, 0.3],
  ].forEach(function (p) {
    chair.add(box3(0.08, 1.95, 0.08, 0x8a93b8, p[0], 0.98, p[1], 0.4));
  });
  for (const x of [-0.26, 0.26]) {
    const rail = box3(0.035, 2.05, 0.035, 0x7992ae, x, 0.96, 0.76);
    rail.rotation.x = -0.38;
    chair.add(rail);
  }
  for (let i = 0; i < 6; i++)
    chair.add(box3(0.54, 0.042, 0.06, 0xa4b8c9, 0, 0.21 + 0.29 * i, 1.06 - 0.116 * i));
  chair.position.set(-4.35, 0, 0);
  chair.rotation.y = Math.PI / 2;
  g.add(chair);
  return chair;
}
