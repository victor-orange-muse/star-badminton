import { mat3 } from "./materials.js";

// Diameters at the feather tips, in metres.
export const SKIRT_DIAMETER = 0.063;
export const MESH_DIAMETER = 0.244;

export function pixelsPerMeter(camera, position, height) {
  // Use optical depth rather than distance so panning does not enlarge the shuttle.
  const m = camera.matrixWorldInverse.elements;
  const depth = -(m[2] * position.x + m[6] * position.y + m[10] * position.z + m[14]);
  const lens = camera.projectionMatrix.elements;
  const focalLength = (height * Math.max(lens[5], lens[0] * camera.aspect)) / 2;
  return focalLength / Math.max(camera.near, depth);
}

// The simulator tracks the cork centre. Keep the same physical dimensions
// in every camera, including first person and the duplicate replay mesh.
const units = metres => metres * MESH_DIAMETER / SKIRT_DIAMETER;
export const CORK_DIAMETER = .026;
export const FEATHER_LENGTH = .066;
export function makeShuttle3(count = 12) {
  const group = new THREE.Group();
  const cork = new THREE.Mesh(new THREE.SphereGeometry(units(CORK_DIAMETER / 2), 10, 7), mat3(0xfffaf0, 0.7));
  group.add(cork);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(units(.013), units(.013), units(.006), 12), mat3(0xe14343, 0.6));
  band.rotation.x = Math.PI / 2;
  band.position.z = -units(.010);
  group.add(band);
  // Feather roots join the cork at -Z. Each folded vane shares one draw call.
  const vertices = [];
  const seat = units(.013);
  const length = Math.sqrt(units(FEATHER_LENGTH)**2 - (MESH_DIAMETER/2 - units(.009))**2);
  function point(angle, r, z) {
    return [Math.cos(angle) * r, Math.sin(angle) * r, z];
  }
  for (let i = 0; i < count; i++) {
    const a = (i * 2 * Math.PI) / count;
    const root = point(a, units(.009), -seat),
      tip = point(a, MESH_DIAMETER / 2, -seat-length);
    for (const side of [-1, 1]) {
      const edge = a + (side * 0.249 * 12) / count;
      const base = point(edge, .045, -seat-.22*length),
        end = point(edge, .104, -seat-.91*length);
      vertices.push(...root, ...base, ...tip, ...base, ...end, ...tip);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  const skirt = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, flatShading: true, emissive: 0x777777 }),
  );
  group.add(skirt);
  return group;
}
