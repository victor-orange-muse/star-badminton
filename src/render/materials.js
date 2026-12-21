var _matCache = {};
function mat3(color, rough, metal) {
  // 材质合并：同色同参数共享一个材质，减少program切换/draw call开销
  var key = color + "|" + (rough === undefined ? 0.65 : rough) + "|" + (metal || 0);
  if (!_matCache[key])
    _matCache[key] = new THREE.MeshStandardMaterial({
      color: color,
      roughness: rough === undefined ? 0.65 : rough,
      metalness: metal || 0,
    });
  return _matCache[key];
}
function canvasTex(w, h, drawFn) {
  var c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  drawFn(c.getContext("2d"), w, h);
  var t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}
function box3(w, h, d, color, x, y, z, rough) {
  var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat3(color, rough));
  m.position.set(x, y, z);
  m.receiveShadow = true;
  return m;
}
function flatPlane(w, d, color, x, z, opacity) {
  var m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    opacity === undefined
      ? mat3(color, 0.9)
      : new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: opacity, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.012, z);
  m.receiveShadow = true;
  return m;
}

export { box3, canvasTex, flatPlane, mat3 };
