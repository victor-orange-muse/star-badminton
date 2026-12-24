import { box3, canvasTex } from "../materials.js";

export function layoutEquipment() {
  const equipment = [];
  equipment.push([0, 0.3, -9.76, 14, 0.76, 0.45, 0x8d1535], [0, 0.72, -9.7, 14, 0.06, 0.55, 0xe54e56]);
  for (const sign of [-1, 1]) {
    equipment.push(
      [4.74 + sign * 0.75, 0.23, -5.6 + sign * 0.29, 0.06, 0.62, 0.06, 0x101a2f],
      [sign * 3.12, 0.067, 0, 0.34, 0.14, 0.65, 0x0a338b],
    );
    equipment.push([sign * 5.45, -0.077, 0, 3.34, 0.018, 2.46, 0x993a2b]);
    equipment.push(
      [sign * 4.86, 0.17, 2.64, 1.28, 0.47, 0.78, 0x0e2141],
      [sign * 4.86, 0.42, 2.64, 1.22, 0.05, 0.69, 0x405670],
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
  equipment.push([-4.28, 1, 0, 0.75, 1.94, 0.76, 0x741f36], [4.28, 0.33, 0, 0.8, 0.86, 1.46, 0x1c314f]);
  official(4.79, 0.51, 0, -Math.PI / 2);
  for (const x of [-3.4, -1.7, 1.7, 3.4]) official(x, 0.41, -10.14, 0);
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
