import { buildChair, addEquipmentShadows, layoutEquipment } from "./environment/equipment.js";
import { buildSignage } from "./environment/signage.js";
import { layoutStands } from "./environment/stands.js";

export { buildFloor } from "./environment/floor.js";
export { buildLighting } from "./environment/lighting.js";
export { drawScoreBoard3 } from "./environment/signage.js";

// Batch repeated stadium parts by geometry to keep the spectator count independent of draw calls.
function batch(parent, geometry, items, lit = true) {
  const material = lit
    ? new THREE.MeshStandardMaterial({ roughness: 0.88 })
    : new THREE.MeshBasicMaterial({ toneMapped: false });
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const o = new THREE.Object3D(),
    color = new THREE.Color();
  items.forEach(([x, y, z, w, h, d, c, ry = 0, rz = 0], i) => {
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.rotation.set(0, ry, rz);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, color.setHex(c));
  });
  parent.add(mesh);
  return mesh;
}

export function buildArena(g) {
  const { blocks, people, heads, lights } = layoutStands();
  const cube = new THREE.BoxGeometry(1, 1, 1);
  // Theme and replay visibility propagate to the heads, light bars and courtside props.
  const standMesh = batch(g, cube, blocks);
  const crowdMesh = batch(g, new THREE.CylinderGeometry(0.53, 0.42, 1, 6), people);
  batch(crowdMesh, new THREE.IcosahedronGeometry(1, 0), heads);
  batch(standMesh, cube, lights, false);
  const fixtures = new THREE.Group();
  g.add(fixtures);
  buildSignage(fixtures);
  const props = batch(fixtures, cube, layoutEquipment());
  props.castShadow = true;
  props.receiveShadow = true;
  addEquipmentShadows(fixtures);
  const chair = buildChair(g);
  return { crowdMesh, standMesh, signs: [fixtures], chair };
}
