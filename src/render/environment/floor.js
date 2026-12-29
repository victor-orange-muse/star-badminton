import { box3, canvasTex } from "../materials.js";

// The roughness and colour maps share court UVs, so scuffs stay fixed to the mat
// while the specular highlights move with the broadcast and replay cameras.
function finish(mesh, w, h, paint) {
  const map = canvasTex(w, h, (c) => {
    paint(c, w, h);
    const pixels = c.getImageData(0, 0, w, h);
    let seed = 71;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const grain = ((seed >>> 28) - 7.5) * 0.68;
      for (let k = i; k < i + 3; k++) pixels.data[k] += grain;
    }
    c.putImageData(pixels, 0, 0);
  });
  map.colorSpace = THREE.SRGBColorSpace;
  mesh.material.map = map;
  mesh.material.roughness = 0.79;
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

// One small, repeating height/roughness tile for embossed non-slip vinyl.
// Mip filtering removes the grain in distant shots. Do not consume match RNG.
function emboss(material) {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  let seed = 377;
  for (let i = 0; i < n * n; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grain = seed >>> 24;
    data[i * 4] = grain;
    data[i * 4 + 1] = 162 + (grain >> 2) + ((seed >>> 16) & 15);
    data[i * 4 + 3] = 255;
  }
  const tile = new THREE.DataTexture(data, n, n);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.repeat.set(7, 15);
  tile.generateMipmaps = true;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.magFilter = THREE.LinearFilter;
  tile.needsUpdate = true;
  material.roughness = 0.87;
  material.roughnessMap = material.bumpMap = tile;
  material.bumpScale = 0.0022;
}

function surround(c, w, h) {
  c.fillStyle = "#142337";
  c.fillRect(0, 0, w, h);
  c.translate(w / 2, h / 2);
  c.scale(w / 23.4, h / 29.4);
  pool(c, 0, 0, 9.4, 13.5, "#bcdbf3");
  for (const sign of [-1, 1]) {
    // Recessed LED boards spill onto the blue apron, not across the lines.
    for (const z of [-6, -3, 0, 3, 6]) {
      pool(c, sign * 4.14, z, 2.15, 3.9, "#d6f5ffac");
      pool(c, sign * 6.77, z, 1.55, 3.3, "#33e8ffce");
      pool(c, sign * 6.66, z, .3, 2.65, "#58fcff8a");
    }
    for (const x of [-5, -2, 2, 5]) {
      pool(c, x, sign * 7.86, 2.9, 2.45, "#adcfe4a4");
      if (sign < 0) pool(c, x, -9.5, 3.7, 1.52, "#33b8dca8");
    }
    c.fillStyle = "#bde8ff58";
    c.fillRect(sign * 6.22, -9, 0.026, 18);
    for (let j = -8; j <= 8; j++)
      c.fillRect(sign * 6.1 - 0.05, j, 0.1, 0.04);
  }
  c.shadowBlur = 6;
  c.shadowColor = "#061026";
  c.fillStyle = "#112434";
  c.fillRect(-3.63, -7.61, 7.26, 15.22);
}

function vinyl(c, w, h) {
  c.fillStyle = "#92b8b6";
  c.fillRect(0, 0, w, h);
  pool(c, w * .5, h * .5, w * .82, h * .68, "#ecf8eddf");
  for (const side of [.16, .84]) {
    for (const y of [.155, .385, .615, .845]) {
      pool(c, side * w, y * h, w * .4, h * .23, "#f3ffefbc");
      pool(c, side * w, y * h, w * .18, h * .125, "#ffffffac");
    }
  }
  // Soft wear marks at the front court and the two recovery areas.
  let seed = 1327;
  const next = () => (seed = Math.imul(16807, seed) >>> 0) / 4294967296;
  c.lineCap = "round";
  for (let i = 0; i < 230; i++) {
    const x = w * (.12 + .76 * next());
    const y = h * (.5 + (i % 2 ? 1 : -1) * (.11 + .29 * next()));
    c.strokeStyle = i % 3 ? "#ffffff12" : "#24403e0c";
    c.lineWidth = 0.65 + next() * 2;
    const a = next() * 6.28;
    c.beginPath();
    c.arc(x, y, 8 + 28 * next(), a, a + next() * .76);
    c.stroke();
  }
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
  c.fillStyle = "#98b6c1";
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

// The two painted planes own their materials. Avoid allocating and then
// replacing cached materials when assigning their unique surface maps.
function floorPlane(w, d, color, y) {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w,d), new THREE.MeshStandardMaterial({color}));
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = y;
  plane.receiveShadow = true;
  return plane;
}

export function buildFloor(g) {
  const floor = floorPlane(23.4, 29.4, 0x315e86, -0.0045);
  finish(floor, 512, 640, surround);
  floor.material.roughness = 0.76;
  const mat = box3(7.35, 0.0045, 15.3, 0x1a7565, 0, -0.00225, 0, 0.85);
  mat.material = mat.material.clone(); // box3 uses a shared material.
  finish(mat, 512, 1024, border);
  const matInner = floorPlane(6.7, 14.6, 0x249c76, 0.003);
  finish(matInner, 512, 1024, vinyl);
  emboss(matInner.material);
  g.add(floor, mat, matInner);
  return { floor, mat, matInner };
}
