import { clamp, lerp, sstep } from "../game/math.js";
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

// Only the first-person lens resizes the 3D mesh. Other views use the flight overlay.
export function firstPersonDiameter(camera, position, height, shot, highContrast) {
  // Ease into the tracking aid on serve, with a physical cap even on small screens.
  const serving = shot?.type === "serveShort" || shot?.type === "serveFlick";
  const flight = !shot ? 0 : serving ? sstep(0, 0.12, shot.t * shot.dur) : 1;
  const target = lerp(5.5, highContrast ? 9 : 8, flight);
  return clamp(target / pixelsPerMeter(camera, position, height), SKIRT_DIAMETER, lerp(0.095, 0.15, flight));
}

export function makeShuttle3(count = 12) {
  const group = new THREE.Group();
  const cork = new THREE.Mesh(new THREE.SphereGeometry(0.047, 10, 7), mat3(0xfffaf0, 0.7));
  group.add(cork);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.049, 0.049, 0.025, 12), mat3(0xe14343, 0.6));
  band.rotation.x = Math.PI / 2;
  band.position.z = -0.03;
  group.add(band);
  // Feather roots join the cork at -Z. Each folded vane shares one draw call.
  const vertices = [];
  function point(angle, r, z) {
    return [Math.cos(angle) * r, Math.sin(angle) * r, z];
  }
  for (let i = 0; i < count; i++) {
    const a = (i * 2 * Math.PI) / count;
    const root = point(a, 0.032, -0.039),
      tip = point(a, MESH_DIAMETER / 2, -0.234);
    for (const side of [-1, 1]) {
      const edge = a + (side * 0.249 * 12) / count;
      const base = point(edge, 0.045, -0.08),
        end = point(edge, 0.104, -0.215);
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
