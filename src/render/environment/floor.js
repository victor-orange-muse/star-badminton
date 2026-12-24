import { box3, canvasTex, flatPlane, mat3 } from "../materials.js";

// Baked light pools give the court a brighter centre without extra real-time lights.
function pool(mesh, edge, outer = false) {
  mesh.material = mesh.material.clone();
  const map = canvasTex(256, 256, (ctx) => {
    const fade = ctx.createRadialGradient(128, 128, 4, 128, 128, 166);
    fade.addColorStop(0, "#ffffff");
    fade.addColorStop(0.62, outer ? "#627b96" : "#e5e8ee");
    fade.addColorStop(1, edge);
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 256, 256);
    if (outer) {
      // Side falloff and contact shadow where the raised mat meets the surround.
      const side = ctx.createLinearGradient(48, 0, 208, 0);
      side.addColorStop(0, "#040d28c9");
      side.addColorStop(0.22, "#04123500");
      side.addColorStop(0.78, "#04123500");
      side.addColorStop(1, "#040d28c9");
      ctx.fillStyle = side;
      ctx.fillRect(0, 0, 256, 256);
      ctx.shadowColor = "#020912";
      ctx.shadowBlur = 7;
      ctx.fillStyle = "#122036";
      ctx.fillRect(88, 62, 80, 132);
    }
  });
  map.colorSpace = THREE.SRGBColorSpace;
  mesh.material.map = map;
}

export function buildFloor(g) {
  // 馆内地面 + 球场垫（真实单打线 13.40×5.18，双打外线 6.10）
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), mat3(0x1d0f4a, 0.95));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.09;
  floor.receiveShadow = true;
  floor.scale.set(0.39, 0.49, 1);
  pool(floor, "#13223c", true);
  g.add(floor);
  const mat = box3(7.35, 0.09, 15.3, 0x0f9d68, 0, -0.045, 0, 0.85);
  g.add(mat);
  const matInner = flatPlane(6.7, 14.6, 0x12b578, 0, 0);
  matInner.position.y = 0.006;
  pool(matInner, "#b1c6c1");
  g.add(matInner);
  return { floor, mat, matInner };
}
