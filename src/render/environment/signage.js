import { gameState } from "../../game/state.js";
import { canvasTex } from "../materials.js";
import { view3 } from "../state.js";
import { balcony, barrier } from "./stands.js";

function star(c, x, y, size) {
  c.save();
  c.translate(x, y);
  c.transform(1, 0, -0.18, 1, 0, 0);
  c.fillStyle = "#ffbd52";
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI * (i / 5 - 0.5);
    const r = size * (i % 2 ? 0.46 : 1);
    c.lineTo(r * Math.cos(angle), r * Math.sin(angle));
  }
  c.fill();
  c.restore();
}

// Swept ribbons frame the event name without running bright graphics behind the net.
function eventBanner(c, w, h) {
  const grad = c.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#133556");
  grad.addColorStop(1, "#08192f");
  c.fillStyle = grad;
  c.fillRect(0, 0, w, h);
  for (const sign of [-1, 1]) {
    c.save();
    if (sign < 0) {
      c.translate(w, 0);
      c.scale(-1, 1);
    }
    for (const [i, color] of ["#126081", "#108792", "#31bfad", "#ffc15c"].entries()) {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, h);
      c.lineTo(0, i * 58 - 38);
      c.quadraticCurveTo(200, h + i * 22, 621 - i * 93, i * 31 - 24);
      c.quadraticCurveTo(246, h + 110, 0, h);
      c.fill();
    }
    c.strokeStyle = "#81d7ce73";
    c.lineWidth = 3;
    for (let n = 0; n < 8; n++) {
      c.beginPath();
      c.moveTo(0, 24 + n * 7);
      c.quadraticCurveTo(210, 310, 545 + n * 9, -10);
      c.stroke();
    }
    c.restore();
  }
  star(c, w / 2 - 352, 102, 76);
  c.fillStyle = "#88b5ca";
  c.textAlign = "center";
  c.font = "italic 900 126px Arial";
  c.fillText("STAR OPEN", w / 2 + 66, 146, 676);
  c.fillStyle = "#5db7b5";
  c.font = "bold 50px Microsoft YaHei";
  c.fillText("星 星 国 际 公 开 赛", w / 2, 218);
}

function ribbon(c, w, h, upper) {
  c.fillStyle = upper ? "#0a2137" : "#0b2944";
  c.fillRect(0, 0, w, h);
  const count = upper ? 4 : 3;
  const span = w / count;
  for (let i = 0; i < count; i++) {
    const x = i * span;
    if (i % 2) {
      c.fillStyle = upper ? "#0d3b50" : "#085365";
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + span, 0);
      c.lineTo(x + span - 58, h);
      c.lineTo(x - 58, h);
      c.fill();
    }
    c.textAlign = "center";
    const mid = x + span / 2 - 29;
    if (upper) {
      c.font = "bold 42px Arial";
      c.fillStyle = "#5596a6";
      c.fillText(i % 2 ? "S T A R    O P E N" : "CENTRE COURT", mid, 78, 340);
      for (const side of [-1, 1]) {
        c.fillRect(mid + side * 200 - 22, 62, 44, 4);
      }
    } else if (i === 1) {
      // Negative space behind the far player, including when the camera pans.
      for (const side of [-1, 1]) {
        for (let n = 0; n < 6; n++) {
          c.fillStyle = n === 0 ? "#3fb7a9" : "#197b89";
          const x = w / 2 + side * (196 + n * 43);
          c.beginPath();
          c.moveTo(x, 0);
          c.lineTo(x + 19, 0);
          c.lineTo(x - 39, h);
          c.lineTo(x - 58, h);
          c.fill();
        }
      }
    } else {
      star(c, mid - 133, 64, 32);
      c.fillStyle = "#83bfc7";
      c.font = "italic 900 54px Arial";
      c.fillText(i === 0 ? "STAR OPEN" : "星星羽毛球", mid + 40, 84, 248);
    }
  }
}

// One instanced draw for all boards sharing a ribbon texture.
function boards(parent, texture, sections) {
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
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

export function buildSignage(fixtures) {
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
  boards(fixtures, upper, fascia);
  boards(fixtures, lower, perimeter);
  panel(14.6, 2.04, 0, 1.77, -10.68, canvasTex(2048, 256, eventBanner));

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

  view3.scoreCanvas = document.createElement("canvas");
  view3.scoreCanvas.width = 512;
  view3.scoreCanvas.height = 224;
  view3.scoreTex = new THREE.CanvasTexture(view3.scoreCanvas);
  view3.lastScoreDrawn = "";
  panel(2.24, 1, 4.74, 1.03, -5.6, view3.scoreTex, -0.37);

  const number = canvasTex(128, 256, (c) => {
    c.fillStyle = "#d0f5ef";
    c.textAlign = "center";
    c.font = "bold 28px Arial";
    c.fillText("COURT", 64, 54);
    c.font = "900 93px Arial";
    c.fillText("01", 64, 151);
    star(c, 64, 207, 29);
  });
  panel(0.69, 1.46, -4.28, 1.11, 0.392, number).material.transparent = true;
}

export function drawScoreBoard3() {
  const key = gameState.scoreYou + ":" + gameState.scoreCpu + ":" + gameState.rally;
  if (key === view3.lastScoreDrawn || !view3.scoreCanvas) return;
  view3.lastScoreDrawn = key;
  const c = view3.scoreCanvas.getContext("2d");
  const { width: w, height: h } = view3.scoreCanvas;
  c.fillStyle = "#061527";
  c.fillRect(0, 0, w, h);
  c.font = "bold 80px Arial";
  const rows = [["YOU", gameState.scoreYou, "#f65a6c"], ["CPU", gameState.scoreCpu, "#51c8df"]];
  rows.forEach(([name, score, color], i) => {
    const y = i * h / 2;
    c.fillStyle = "#112d44";
    c.fillRect(0, y, w - 138, 108);
    c.fillStyle = color;
    c.fillRect(0, y, 18, 108);
    c.textAlign = "left";
    c.fillStyle = "#d4e5ec";
    c.fillText(name, 43, y + 82);
    c.textAlign = "center";
    c.fillStyle = "#ffc85c";
    c.fillText(score, w - 69, y + 82);
  });
  view3.scoreTex.needsUpdate = true;
}
