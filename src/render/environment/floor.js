import { box3, canvasTex, flatPlane } from "../materials.js";

// Bake the diffuse side-light reflections and fine vinyl grain once, in court coordinates.
function finish(mesh, w, h, paint) {
  const map = canvasTex(w, h, (c) => {
    paint(c, w, h);
    const pixels = c.getImageData(0, 0, w, h);
    let seed = 71;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const grain = (seed >>> 28) - 7;
      for (let k = i; k < i + 3; k++) pixels.data[k] += grain;
    }
    c.putImageData(pixels, 0, 0);
  });
  map.colorSpace = THREE.SRGBColorSpace;
  mesh.material = mesh.material.clone();
  mesh.material.map = map;
}

function pool(c, x, y, w, h, color) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const light = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  light.addColorStop(0, color);
  light.addColorStop(1, color.slice(0, 7) + "00");
  c.fillStyle = light;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

function surround(c, w, h) {
  c.fillStyle = "#142337";
  c.fillRect(0, 0, w, h);
  c.translate(w / 2, h / 2);
  c.scale(w / 23.4, h / 29.4);
  pool(c, 0, 0, 9, 13, "#dae9ff");
  for (const sign of [-1, 1]) {
    for (const z of [-6, 0, 6]) pool(c, sign * 4.2, z, 2.3, 4.2, "#c4eeffad");
    c.fillStyle = "#bde8ff58";
    c.fillRect(sign * 6.22, -9, 0.026, 18);
    for (let j = -8; j <= 8; j++)
      c.fillRect(sign * 6.1 - 0.05, j, 0.1, 0.04);
  }
  c.shadowBlur = 3;
  c.shadowColor = "#061026";
  c.fillStyle = "#112434";
  c.fillRect(-3.63, -7.61, 7.26, 15.22);
}

function vinyl(c, w, h) {
  c.fillStyle = "#d3dcdd";
  c.fillRect(0, 0, w, h);
  pool(c, w / 2, h / 2, w, h, "#ffffffc0");
  for (const side of [0.12, 0.88])
    for (const y of [0.19, 0.5, 0.81])
      pool(c, side * w, y * h, w * 0.21, h * 0.19, "#ffffffdc");
  // Welded seams run lengthwise, with a narrow highlight on the light-facing edge.
  for (const x of [-2.25, -0.75, 0.75, 2.25]) {
    const at = Math.round(w * (0.5 + x / 6.7));
    c.fillStyle = "#172e3417";
    c.fillRect(at, 0, 1, h);
    c.fillStyle = "#ffffff66";
    c.fillRect(at + 1, 0, 1, h);
  }
}

// One print around the playing surface. The type sits entirely outside the lines.
function border(c, w, h) {
  c.fillStyle = "#c8dcdf";
  c.fillRect(0, 0, w, h);
  c.strokeStyle = "#719b9c";
  c.lineWidth = 2;
  c.strokeRect(5, 5, w - 10, h - 10);
  c.translate(w / 2, h / 2);
  for (let n = 0; n < 2; n++) {
    c.rotate(Math.PI);
    c.fillStyle = "#ffffff";
    for (const s of [-1, 1]) {
      c.save();
      c.translate(s * (w / 2 - 16), h / 2 - 17);
      c.scale(s, 1);
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.moveTo(-i * 12, 5);
        c.lineTo(-i * 12 - 7, 5);
        c.lineTo(-i * 12 - 15, -5);
        c.lineTo(-i * 12 - 8, -5);
        c.fill();
      }
      c.fillRect(-189, 0, 102, 1.5);
      c.restore();
    }
  }
}

export function buildFloor(g) {
  const floor = flatPlane(23.4, 29.4, 0x315e86, 0, 0);
  floor.position.y = -0.0045;
  finish(floor, 512, 640, surround);
  const mat = box3(7.35, 0.0045, 15.3, 0x1a7565, 0, -0.00225, 0, 0.85);
  finish(mat, 512, 1024, border);
  const matInner = flatPlane(6.7, 14.6, 0x249c76, 0, 0);
  matInner.position.y = 0.003;
  finish(matInner, 512, 1024, vinyl);
  g.add(floor, mat, matInner);
  return { floor, mat, matInner };
}
