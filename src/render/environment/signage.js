import { gameState } from "../../game/state.js";
import { canvasTex } from "../materials.js";
import { view3 } from "../state.js";
import { balcony, barrier } from "./stands.js";

function star(c, x, y, size, color = "#ffbd52") {
  c.save();
  c.translate(x, y);
  c.transform(1, 0, -0.18, 1, 0, 0);
  c.fillStyle = color;
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI * (i / 5 - 0.5);
    const r = size * (i % 2 ? 0.46 : 1);
    c.lineTo(r * Math.cos(angle), r * Math.sin(angle));
  }
  c.fill();
  c.restore();
}

// Swept feather vanes on the wings leave a quiet background behind high clears.
function wing(c, scale) {
  c.save();
  c.scale(scale, scale);
  for (let i = 0; i < 16; i++) {
    const y = 230 - i * 13;
    const end = 812 - i * 38;
    const grad = c.createLinearGradient(0, y, end, 0);
    grad.addColorStop(0, i % 5 === 0 ? "#efb455" : "#11778c");
    grad.addColorStop(0.45, i % 5 === 0 ? "#e0ac63" : "#41c1bc");
    grad.addColorStop(1, "#16436b00");
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(0, y);
    c.bezierCurveTo(231, y + 65, end * 0.73, 22, end, -40);
    c.bezierCurveTo(end * 0.67, 7, 228, y + 61, 0, y - (i % 5 ? 7 : 3));
    c.fill();
  }
  c.restore();
}

function eventBanner(c, w, h) {
  const grad = c.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#081528");
  grad.addColorStop(1, "#103251");
  c.fillStyle = grad;
  c.fillRect(0, 0, w, h);
  for (const side of [-1, 1]) {
    c.save();
    if (side === 1) {
      c.translate(w, 0);
      c.scale(-1, 1);
    }
    wing(c, 1);
    c.restore();
  }
  c.textAlign = "center";
  c.fillStyle = "#345870";
  c.font = "italic 900 78px Arial";
  c.fillText("STAR OPEN", w / 2, 135);
  c.fillStyle = "#387083";
  c.font = "bold 30px Microsoft YaHei";
  c.fillText("星 星 国 际 公 开 赛", w / 2, 188);
  for (const side of [-1, 1]) c.fillRect(w / 2 + side * 190 - 40, 174, 80, 2);
}

function ribbon(c, w, h, upper) {
  c.fillStyle = upper ? "#071a30" : "#0a2340";
  c.fillRect(0, 0, w, h);
  c.textAlign = "center";
  if (upper) {
    // Keep the high-clear corridor dark, including the middle of the balcony.
    for (const side of [-1, 1]) {
      const x = w / 2 + side * 740;
      c.fillStyle = "#568ca5";
      c.font = "bold 47px Arial";
      c.fillText("S T A R   O P E N", x, 80, 345);
      star(c, x - 223, 64, 21, "#72acae");
      for (let i = 0; i < 3; i++) {
        c.fillStyle = ["#1a465e", "#16374d", "#10283e"][i];
        c.fillRect(w / 2 + side * 460, 40 + i * 23, -side * (90 + 42 * i), 5);
      }
    }
    return;
  }
  for (const side of [-1, 1]) {
    c.save();
    c.translate(w / 2, 0);
    c.scale(side, 1);
    const g = c.createLinearGradient(108, 0, 635, 0);
    g.addColorStop(0, "#0a2340");
    g.addColorStop(1, "#106577");
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(108, 0);
    c.lineTo(642, 0);
    c.lineTo(574, h);
    c.lineTo(108, h);
    c.fill();
    for (let i = 0; i < 12; i++) {
      c.fillStyle = i === 11 ? "#ecbb6c" : "#46c0bb";
      c.beginPath();
      const x = 315 + 26 * i;
      c.moveTo(x, 0);
      c.lineTo(x + i + 1, 0);
      c.lineTo(x - 66, h);
      c.lineTo(x - 67 - i, h);
      c.fill();
    }
    c.restore();
  }
  star(c, 83, 65, 41);
  c.fillStyle = "#a5d0dc";
  c.font = "italic 900 60px Arial";
  c.fillText("STAR OPEN", 255, 85, 246);
  c.font = "bold 51px Microsoft YaHei";
  c.fillText("星 星 羽 毛 球", w - 221, 84, 269);
  // Panel joins and the recessed kick strip sit outside the type.
  c.fillStyle = "#020b1f88";
  for (let i = 0; i < 8; i++) c.fillRect(i * 256, 0, 3, h);
  c.fillRect(0, h - 9, w, 9);
}
// One instanced draw for all boards sharing a ribbon texture.
function boards(parent, texture, sections, material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })) {
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    material,
    sections.length,
  );
  const panel = new THREE.Object3D();
  sections.forEach(([x, y, z, width, height, rotation], i) => {
    panel.position.set(x, y, z);
    panel.scale.set(width, height, 1);
    panel.rotation.y = rotation;
    panel.updateMatrix();
    mesh.setMatrixAt(i, panel.matrix);
  });
  parent.add(mesh);
}

// A single travelling accent runs along the boards after a point. The live boards
// stay out of replay clones, so a previous winner never colours a recorded rally.
function pointRibbon(map) {
  return new THREE.ShaderMaterial({
    uniforms: { banner: { value: map }, age: { value: -1 }, home: { value: false } },
    vertexShader: `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 st;
      uniform sampler2D banner;
      uniform float age;
      uniform bool home;
      void main() {
        vec3 rgb = texture2D(banner, st).rgb;
        if (age >= 0.0 && age < 1.0) {
          float x = abs(st.x - 0.5) * 2.0 + 0.045 * st.y;
          float wave = 1.0 - smoothstep(0.0, 0.34, abs(x - age * 1.38));
          float rim = smoothstep(0.32, 0.45, abs(st.y - 0.5));
          vec3 accent = home ? vec3(1.0, 0.56, 0.12) : vec3(0.17, 0.55, 1.0);
          rgb += accent * wave * sin(3.14159 * age) * (0.23 + 0.56 * rim);
        }
        gl_FragColor = vec4(rgb, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

export function buildSignage(fixtures, stands) {
  function panel(w, h, x, y, z, texture, rotation = 0) {
    texture.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
    );
    m.position.set(x, y, z);
    m.rotation.y = rotation;
    fixtures.add(m);
    return m;
  }
  const upper = canvasTex(2048, 128, (c, w, h) => ribbon(c, w, h, true));
  const lower = canvasTex(2048, 128, (c, w, h) => ribbon(c, w, h, false));
  const fascia = [[0, balcony.y, -balcony.z + 0.01, balcony.x * 2, balcony.height, 0]];
  const perimeter = [[0, barrier.y, -barrier.z + 0.24, barrier.x * 2, barrier.height, 0]];
  for (const side of [-1, 1]) {
    const ry = (-side * Math.PI) / 2;
    fascia.push([side * (balcony.x - 0.01), balcony.y, 0, 30, balcony.height, ry]);
    perimeter.push([side * (barrier.x - 0.12), barrier.y, 0, 20, barrier.height, ry]);
  }
  boards(stands, upper, fascia);
  const ribbonLight = pointRibbon(lower);
  boards(fixtures, lower, perimeter, ribbonLight);
  boards(stands, canvasTex(2048, 256, eventBanner), [[0, 1.77, -10.68, 14.6, 2.04, 0]]);

  const brand = canvasTex(512, 80, (c) => {
    star(c, 66, 40, 33);
    c.fillStyle = "#ffffffbb";
    c.font = "italic 900 60px Arial";
    c.textAlign = "center";
    c.fillText("STAR OPEN", 294, 62);
  });
  const logo = panel(1.96, 0.31, 0, 0.017, 0.85, brand);
  logo.material.transparent = true;
  logo.material.depthWrite = false;
  logo.rotation.x = -Math.PI / 2;

  const apron = canvasTex(1024, 128, (c, w, h) => {
    c.fillStyle = "#92b6c5";
    c.font = "bold 66px Arial";
    c.textAlign = "center";
    c.fillText("C E N T R E   C O U R T", 426, 88, 703);
    c.fillStyle = "#e0bb76";
    c.fillRect(816, 26, 4, 72);
    c.font = "italic 900 91px Arial";
    c.fillText("01", 910, 96);
  });
  apron.colorSpace = THREE.SRGBColorSpace;
  const decal = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.93, 0.37),
    new THREE.MeshBasicMaterial({ map: apron, transparent: true, opacity: 0.75, depthWrite: false }), 2);
  for (const s of [-1, 1]) {
    const pose = new THREE.Object3D();
    pose.position.set(s * 4.33, 0.004, 5.56);
    pose.rotation.set(-Math.PI / 2, 0, -s * Math.PI / 2);
    pose.updateMatrix();
    decal.setMatrixAt((s + 1) / 2, pose.matrix);
  }
  fixtures.add(decal);

  view3.scoreCanvas = document.createElement("canvas");
  view3.scoreCanvas.width = 512;
  view3.scoreCanvas.height = 224;
  view3.scoreTex = new THREE.CanvasTexture(view3.scoreCanvas);
  view3.lastScoreDrawn = "";
  panel(2.24, 0.9, 4.747, 0.67, -5.613, view3.scoreTex, -0.37);

  const number = canvasTex(128, 256, (c) => {
    c.fillStyle = "#d0f5ef";
    c.textAlign = "center";
    c.font = "bold 28px Arial";
    c.fillText("COURT", 64, 54);
    c.font = "900 93px Arial";
    c.fillText("01", 64, 151);
    star(c, 64, 207, 29);
  });
  panel(0.566, 1.19, -4.28, 0.75, 0.35, number).material.transparent = true;
  return ribbonLight.uniforms;
}

export function drawScoreBoard3() {
  const key = (gameState.lan ? "lan" : "") + gameState.scoreYou + ":" + gameState.scoreCpu + ":" + (gameState.state === "over" ? "end" : gameState.server);
  if (key === view3.lastScoreDrawn || !view3.scoreCanvas) return;
  view3.lastScoreDrawn = key;
  const c = view3.scoreCanvas.getContext("2d");
  const { width: w, height: h } = view3.scoreCanvas;
  c.fillStyle = "#061527";
  c.fillRect(0, 0, w, h);
  c.font = "bold 80px Arial";
  const rows = [["YOU", gameState.scoreYou, "#ffcb60"], [gameState.lan ? "P2" : "CPU", gameState.scoreCpu, "#80c0f6"]];
  rows.forEach(([name, score, color], i) => {
    const y = i * h / 2;
    c.fillStyle = "#0e263c";
    c.fillRect(0, y, w - 138, 108);
    c.fillStyle = color;
    c.fillRect(0, y, 18, 108);
    c.textAlign = "left";
    c.fillStyle = "#d4e5ec";
    c.fillText(name, 43, y + 82);
    c.textAlign = "center";
    if (gameState.state !== "over" && gameState.server === (i ? "cpu" : "you")) {
      c.fillStyle = "#56e7bd";
      c.beginPath();
      c.arc(326, y + 54, 14, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = color;
    c.fillText(score, w - 69, y + 82);
  });
  view3.scoreTex.needsUpdate = true;
}
