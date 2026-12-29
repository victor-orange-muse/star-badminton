import { layoutChair, addEquipmentShadows, layoutEquipment } from "./environment/equipment.js";
import { glowMaterial } from "./environment/lighting.js";
import { buildSignage } from "./environment/signage.js";
import { layoutStands } from "./environment/stands.js";

export { buildFloor } from "./environment/floor.js";
export { buildLighting } from "./environment/lighting.js";
export { drawScoreBoard3 } from "./environment/signage.js";

// Batch repeated stadium parts by geometry to keep the spectator count independent of draw calls.
function batch(parent, geometry, items, material = new THREE.MeshStandardMaterial({ roughness: 0.88 })) {
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const o = new THREE.Object3D(),
    color = new THREE.Color();
  items.forEach(([x, y, z, w, h, d, c, ry = 0, rz = 0, rx = 0], i) => {
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.rotation.set(rx, ry, rz, "YXZ");
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, color.setHex(c));
  });
  parent.add(mesh);
  return mesh;
}

export function buildArena(g) {
  const { blocks, people, heads, lights, glows } = layoutStands();
  const cube = new THREE.BoxGeometry(1, 1, 1);
  // Theme and replay visibility propagate to the heads, light bars and courtside props.
  const standMesh = batch(g, cube, blocks);
  const crowdMesh = batch(g, new THREE.CylinderGeometry(0.53, 0.42, 1, 5), people);
  batch(crowdMesh, new THREE.IcosahedronGeometry(1, 0), heads);
  batch(standMesh, cube, lights, new THREE.MeshBasicMaterial({ toneMapped: false }));
  batch(standMesh, new THREE.PlaneGeometry(), glows, glowMaterial());
  const fixtures = new THREE.Group();
  g.add(fixtures);
  const ribbonLight = buildSignage(fixtures, standMesh);
  const tube = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  const round = new THREE.IcosahedronGeometry(0.5, 1);
  function equipment(parent, { boxes, tubes, rounds }) {
    for (const [geometry, items] of [[cube, boxes], [tube, tubes], [round, rounds]]) {
      const mesh = batch(parent, geometry, items);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  }
  equipment(fixtures, layoutEquipment());
  addEquipmentShadows(fixtures);
  const chair = new THREE.Group();
  g.add(chair);
  equipment(chair, layoutChair());
  // The post hardware stays with the net in clean mode and in replays.
  const feet = [];
  for (const s of [-1, 1]) {
    feet.push(
      [s * 3.206, 0.061, 0, 0.347, 0.116, 0.56, 0x11283e],
      [s * 3.206, 0.124, 0, 0.347, 0.019, 0.56, 0x3a918d],
      [s * 3.064, 0.194, 0, 0.106, 0.158, 0.115, 0x194659],
      [s * 3.05, 1.533, 0, 0.079, 0.034, 0.079, 0xf2bd65],
      [s * 3.096, 1.29, 0, 0.081, 0.116, 0.065, 0x658097],
    );
  }
  batch(g, cube, feet).castShadow = true;
  return { crowdMesh, standMesh, signs: [fixtures], chair, ribbonLight };
}
