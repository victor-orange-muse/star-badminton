// The light bars are instanced geometry. Only the key light casts real shadows.
export function buildLighting(scene) {
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x2a1b6e, 0.95));
  const key = new THREE.DirectionalLight(0xffffff, 2.1);
  key.position.set(6, 13, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512); // 阴影512(原1024)
  key.shadow.camera.left = -9;
  key.shadow.camera.right = 9;
  key.shadow.camera.top = 12;
  key.shadow.camera.bottom = -12;
  key.shadow.camera.near = 2;
  key.shadow.camera.far = 34;
  key.shadow.bias = -0.0006;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x9fd8ff, 0.55);
  fill.position.set(-7, 8, -6);
  scene.add(fill);
  return key;
}

export function addLightRig(place, blocks, lights) {
  for (let i = -5; i <= 5; i++) {
    place(blocks, i * 2, 7.15, 4, 1.98, 0.39, 0.46, 0x202c3c);
    for (let n = -4; n <= 4; n++) place(lights, i * 2 + n * 0.188, 7.15, 3.75, 0.139, 0.16, 0.04, 0xc4e4ff);
  }
  place(lights, 0, 3.12, 3.35, 22, 0.025, 0.05, 0x896058);
}
