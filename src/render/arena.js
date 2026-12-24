import { canvasTex } from "./materials.js";
import { view3 } from "./state.js";

// Batch repeated stadium parts by geometry to keep the spectator count independent of draw calls.
export function buildArena(g) {
  const T = THREE;
  const blocks = [],
    people = [],
    heads = [],
    lights = [],
    equipment = [];
  function batch(parent, geometry, items, lit = true) {
    const material = lit
      ? new T.MeshStandardMaterial({ roughness: 0.88 })
      : new T.MeshBasicMaterial({ toneMapped: false });
    const mesh = new T.InstancedMesh(geometry, material, items.length);
    const o = new T.Object3D(),
      color = new T.Color();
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
  const cube = new T.BoxGeometry(1, 1, 1);
  const tones = [0x34425b, 0x17263b, 0x63697a, 0x24324c, 0x67313f, 0x152232, 0x364879, 0x614b4b];
  for (const wall of [-1, 0, 1]) {
    const ry = (-wall * Math.PI) / 2;
    function place(list, a, b, depth, w, h, d, color) {
      list.push([wall ? wall * (7.8 + depth) : a, b, wall ? a : -11.8 - depth, w, h, d, color, ry]);
    }
    for (let row = 0; row < 10; row++) {
      const z = row * 0.77,
        h = row * 0.49 + (row > 4 ? 0.6 : 0);
      const count = wall ? 36 + row * 2 : 24 + row * 2;
      place(blocks, 0, h + 0.16, z, count * 0.65, 0.62, 0.83, row === 5 ? 0x672439 : 0x141c2b);
      for (let col = 0; col < count; col++) {
        const a = (col - (count - 1) / 2) * 0.64;
        const seed = (col * 157 + row * 53 + wall * 67 + 173) % 101;
        if (col % 9 === 4) {
          place(lights, a, h + 0.46, z - 0.38, 0.34, 0.032, 0.05, 0x8f8a78);
          continue;
        }
        place(blocks, a, h + 0.72, z + 0.23, 0.55, 0.57, 0.11, row < 5 ? 0x442036 : 0x232338);
        if (seed % 8 === 0) continue;
        const y = h + 0.82 + (seed % 5) * 0.03;
        const shirt = tones[seed % tones.length];
        place(people, a, y, z, 0.39, 0.56, 0.29, shirt);
        for (const s of [-1, 1]) {
          place(people, a + s * 0.206, y - 0.018, z - 0.054, 0.115, 0.36, 0.145, shirt);
          place(people, a + s * 0.125, y - 0.233, z - 0.132, 0.178, 0.18, 0.36, 0x161c2c);
        }
        place(heads, a, y + 0.4, z - 0.035, 0.126, 0.164, 0.135, seed % 3 ? 0x775746 : 0x4a3835);
        place(heads, a, y + 0.485, z - 0.01, 0.134, 0.109, 0.14, 0x101827);
      }
    }
    place(blocks, 0, 4.7, 8.1, 42, 10, 0.25, 0x101525);
    place(blocks, 0, 8.56, 3.9, 42, 0.22, 9, 0x0c1829);
    for (let i = -5; i <= 5; i++) {
      place(blocks, i * 2, 7.15, 4, 1.98, 0.39, 0.46, 0x202c3c);
      for (let n = -4; n <= 4; n++) place(lights, i * 2 + n * 0.188, 7.15, 3.75, 0.139, 0.16, 0.04, 0xc4e4ff);
    }
    place(blocks, 0, 2.89, 3.46, 22, 0.49, 0.15, 0x55162c);
    place(lights, 0, 3.12, 3.35, 22, 0.025, 0.05, 0x896058);
    if (wall) {
      place(blocks, 0, 0.32, -1, 20, 0.78, 0.22, 0x123a82);
      place(blocks, 0, 0.71, -1, 20, 0.045, 0.26, 0x3782bc);
    }
  }
  const standMesh = batch(g, cube, blocks);
  const crowdMesh = batch(g, new T.CylinderGeometry(0.53, 0.42, 1, 7), people);
  batch(crowdMesh, new T.IcosahedronGeometry(1, 0), heads);
  batch(standMesh, cube, lights, false);
  const fixtures = new T.Group();
  g.add(fixtures);
  function panel(w, h, x, y, z, texture, rotation = 0) {
    texture.colorSpace = T.SRGBColorSpace;
    const m = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map: texture, toneMapped: false }),
    );
    m.position.set(x, y, z);
    m.rotation.y = rotation;
    fixtures.add(m);
  }
  const banner = canvasTex(2048, 256, (c, w, h) => {
    const grad = c.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#ec3547");
    grad.addColorStop(1, "#790820");
    c.fillStyle = grad;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) {
      c.fillStyle = i % 2 ? "#ff786c21" : "#79072227";
      c.beginPath();
      c.moveTo((i - 3) * 160, 0);
      c.lineTo(i * 167, h);
      c.lineTo(i * 158 + 215, h);
      c.fill();
    }
    c.textAlign = "center";
    c.fillStyle = "#fff6ed";
    c.font = "900 italic 124px Microsoft YaHei";
    c.fillText("星 星 对 打", w * 0.5, 153);
    c.font = "bold 34px Arial";
    c.fillText("S T A R    •    B A D M I N T O N", w * 0.5, 213);
    c.font = "italic 900 52px Arial";
    c.fillText("STAR   /   01", w * 0.13, 146);
    c.fillText("OPEN   SERIES", w * 0.86, 146);
  });
  panel(14, 1.86, 0, 1.41, -10.65, banner);
  equipment.push([0, 0.3, -9.76, 14, 0.76, 0.45, 0x8d1535], [0, 0.72, -9.7, 14, 0.06, 0.55, 0xe54e56]);
  const brand = canvasTex(512, 80, (c, w, h) => {
    c.fillStyle = "#ffffffbb";
    c.font = "italic 900 48px Arial";
    c.textAlign = "center";
    c.fillText("STAR  BADMINTON", w / 2, 59);
  });
  const logo = new T.Mesh(
    new T.PlaneGeometry(1.8, 0.28),
    new T.MeshBasicMaterial({ map: brand, transparent: true, depthWrite: false }),
  );
  logo.position.set(0, 0.017, 0.85);
  logo.rotation.x = -Math.PI / 2;
  fixtures.add(logo);
  view3.scoreCanvas = document.createElement("canvas");
  view3.scoreCanvas.width = 512;
  view3.scoreCanvas.height = 192;
  view3.scoreTex = new T.CanvasTexture(view3.scoreCanvas);
  panel(2.24, 0.96, 4.74, 1, -5.6, view3.scoreTex, -0.37);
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
  const number = canvasTex(128, 256, (c) => {
    c.fillStyle = "#fff";
    c.font = "bold 120px Arial";
    c.fillText("1", 33, 138);
  });
  panel(0.69, 1.57, -4.28, 1.04, 0.392, number);
  fixtures.children.at(-1).material.transparent = true;
  const props = batch(fixtures, cube, equipment);
  props.castShadow = true;
  props.receiveShadow = true;
  const shadow = canvasTex(64, 64, (c) => {
    const shade = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    shade.addColorStop(0, "#020818cd");
    shade.addColorStop(0.55, "#0208187a");
    shade.addColorStop(1, "#02081800");
    c.fillStyle = shade;
    c.fillRect(0, 0, 64, 64);
  });
  const shade = new T.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false });
  for (const [x, z, w, h] of [
    [4.74, -5.6, 3.6, 1.45],
    [-4.86, 2.64, 2.4, 1.6],
    [4.86, 2.64, 2.4, 1.6],
    [4.38, 0, 2.1, 2.7],
    [-4.3, 0, 1.9, 1.7],
    [0, -9.76, 17, 2],
  ]) {
    const blob = new T.Mesh(new T.PlaneGeometry(w, h), shade);
    blob.position.set(x, -0.06, z);
    blob.rotation.x = -Math.PI / 2;
    fixtures.add(blob);
  }
  return { crowdMesh, standMesh, signs: [fixtures] };
}
