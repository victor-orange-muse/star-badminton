import { canvasTex } from "../materials.js";

// The light bars are instanced geometry. Only the key light casts real shadows.
export function buildLighting(scene) {
  scene.add(new THREE.HemisphereLight(0xe2efff, 0x647d87, 0.81));
  const key = new THREE.DirectionalLight(0xfff5e6, 1.97);
  key.position.set(5.8, 14, 4.3);
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  key.shadow.camera.left = -8.6;
  key.shadow.camera.right = 8.6;
  key.shadow.camera.top = 10;
  key.shadow.camera.bottom = -10;
  key.shadow.camera.near = 2;
  key.shadow.camera.far = 34;
  key.shadow.bias = -0.0006;
  key.shadow.radius = 2.7;
  key.shadow.intensity = 0.56;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xb4dbff, 0.96);
  fill.position.set(-8, 9, -8);
  scene.add(fill);
  return key;
}


// Keep the central flight path dark. Lit panels sit in separate banks on the truss.
export function addLightRig(place, blocks, lights, wall, glows) {
  const length = wall ? 30 : 24;
  place(blocks, 0, 9.05, 4.3, length + 6, 0.32, 9, 0x1e2f48);
  for (const y of [7.48, 8.16]) place(blocks, 0, y, 2.75, length, 0.09, 0.16, 0x46596e);
  for (let x = -length / 2; x < length / 2; x++) {
    place(blocks, x + 0.5, 7.82, 2.75, 1.21, 0.055, 0.08, 0x3f526a, x % 2 ? 0.6 : -0.6);
    if (x % 3 === 0) place(blocks, x, 8.57, 2.75, 0.055, 0.91, 0.075, 0x596b80);
  }
  for (let i = -4; i <= 4; i++) {
    if (!wall && Math.abs(i) < 2) continue;
    const x = i * (wall ? 3 : 2.55);
    place(glows, x, 7.82, 2.09, 4.8, 2.7, 1, 0x8fc6ff);
    place(blocks, x, 7.8, 2.42, 1.97, 0.6, 0.51, 0x0e1d32);
    place(lights, x, 7.54, 2.14, 1.91, 0.022, 0.06, 0x6198b8);
    for (let n = -3; n <= 3; n++) {
      place(lights, x + n * 0.252, 7.82, 2.15, 0.192, 0.174, 0.05, 0xe3f5ff);
      place(lights, x + n * 0.252, 7.61, 2.15, 0.19, 0.064, 0.05, 0x6fb3ce);
    }
    // Aim the spill down the tiers. Keep both ends of the centre lane clear.
    place(glows, x, 6.08, 1.92, 3.46, 5.14, 1, 0x305674);
  }
  place(lights, 0, 8.92, -0.21, length, 0.04, 0.05, 0x1c526b);
  if (wall === 0) {
    // The roof stays above the 20 m custom camera limit.
    place(lights, 0, 21.5, -11.8, 66, 0.2, 74, 0x081223);
    for (let i = -5; i <= 5; i++) {
      place(lights, 0, 21.24, -11.8 + i * 5.4, 50, 0.32, 0.26, 0x112337);
      place(lights, 0, 21.06, -11.8 + i * 5.4, 50, 0.045, 0.35, 0x1c3042);
    }
    for (let i = -3; i <= 3; i++) {
      place(lights, i * 4.4, 21.29, -11.8, 0.16, 0.17, 62, 0x102039);
    }
  }
}

// Only the emitting faces get a soft halo. One additive draw, no screen-sized bloom pass.
export function glowMaterial() {
  const map = canvasTex(128, 128, (c) => {
    const glow = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    glow.addColorStop(0, "#ffffff88");
    glow.addColorStop(0.34, "#ffffff40");
    glow.addColorStop(0.6, "#ffffff14");
    glow.addColorStop(1, "#ffffff00");
    c.fillStyle = glow;
    c.fillRect(0, 0, 128, 128);
  });
  return new THREE.MeshBasicMaterial({
    map, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false,
  });
}
