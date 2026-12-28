import {
  CORK_DIAMETER, FEATHER_LENGTH, groundPose, SKIRT_DIAMETER, SKIRT_OFFSET,
} from "../game/physics/shuttleGround.js";
import { mat3 } from "./materials.js";
import { sstep } from "../game/math.js";

// Diameters at the feather tips, in metres.
export { CORK_DIAMETER, FEATHER_LENGTH, SKIRT_DIAMETER };
export const MESH_DIAMETER = 0.244;

// The painted mat is raised above the arena floor. Ease the mesh over its lip.
function floorHeight(x, y) {
  const edge = Math.max(Math.abs(x) - 3.675, Math.abs(y) - 7.65);
  return 0.009 * (1 - sstep(-0.35, -0.25, edge)) - 0.09 * sstep(0.02, 0.17, edge);
}

// Shot z=0 denotes first contact, whereas the mesh origin is the cork centre.
// Blend in just the missing clearance in the final centimetres of descent.
export function approachFloor(mesh, shadow) {
  const p = mesh.position;
  if (p.y >= 0.16) return;
  const ny = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion).y;
  const rim = SKIRT_OFFSET * ny + (SKIRT_DIAMETER / 2) * Math.sqrt(Math.max(0, 1 - ny * ny));
  const floor = floorHeight(p.x, p.z);
  p.y += (floor + Math.max(CORK_DIAMETER / 2, rim)) * (1 - sstep(0, 0.16, p.y));
  shadow.position.y = floor + (floor > 0 ? 0.008 : 0.002);
}

// Local +Z points at the cork. Game axes are width, depth, height.
export function placeGroundShuttle(mesh, shadow, track, seconds) {
  const p = groundPose(track, seconds);
  const floor = floorHeight(p.x, p.y);
  mesh.position.set(p.x, floor + p.z, p.y);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(p.nx, p.nz, p.ny));
  const offset = SKIRT_OFFSET * 0.44;
  shadow.position.set(p.x - offset * p.nx, floor + (floor > 0 ? 0.008 : 0.002), p.y - offset * p.ny);
  shadow.rotation.z = -Math.atan2(p.ny, p.nx);
  shadow.scale.set((0.045 + 0.058 * Math.hypot(p.nx, p.ny)) / 0.28, 0.19, 1);
  shadow.material.opacity = 0.42 / (1 + 9 * p.z);
}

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
  const seat = units(CORK_DIAMETER / 2);
  const length = units(SKIRT_OFFSET) - seat;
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
