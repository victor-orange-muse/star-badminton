import { gameState } from "../../game/state.js";
import { canvasTex } from "../materials.js";
import { view3 } from "../state.js";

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
  const brand = canvasTex(512, 80, (c, w, h) => {
    c.fillStyle = "#ffffffbb";
    c.font = "italic 900 48px Arial";
    c.textAlign = "center";
    c.fillText("STAR  BADMINTON", w / 2, 59);
  });
  const logo = new THREE.Mesh(
    new THREE.PlaneGeometry(1.8, 0.28),
    new THREE.MeshBasicMaterial({ map: brand, transparent: true, depthWrite: false }),
  );
  logo.position.set(0, 0.017, 0.85);
  logo.rotation.x = -Math.PI / 2;
  fixtures.add(logo);

  view3.scoreCanvas = document.createElement("canvas");
  view3.scoreCanvas.width = 512;
  view3.scoreCanvas.height = 192;
  view3.scoreTex = new THREE.CanvasTexture(view3.scoreCanvas);
  view3.lastScoreDrawn = "";
  panel(2.24, 0.96, 4.74, 1, -5.6, view3.scoreTex, -0.37);

  const number = canvasTex(128, 256, (c) => {
    c.fillStyle = "#fff";
    c.font = "bold 120px Arial";
    c.fillText("1", 33, 138);
  });
  panel(0.69, 1.57, -4.28, 1.04, 0.392, number).material.transparent = true;
}

export function drawScoreBoard3() {
  const key = gameState.scoreYou + ":" + gameState.scoreCpu + ":" + gameState.rally;
  if (key === view3.lastScoreDrawn || !view3.scoreCanvas) return;
  view3.lastScoreDrawn = key;
  const c = view3.scoreCanvas.getContext("2d");
  const { width: w, height: h } = view3.scoreCanvas;
  c.fillStyle = "#09182a";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#416477";
  c.fillRect(16, 94, w - 32, 3);
  c.font = "bold 54px Arial";
  c.fillStyle = "#e4f8ff";
  c.fillText("YOU", 26, 68);
  c.fillText("CPU", 26, 165);
  c.fillStyle = "#ffda72";
  c.textAlign = "right";
  c.fillText(gameState.scoreYou, 465, 68);
  c.fillText(gameState.scoreCpu, 465, 165);
  if (view3.scoreTex) view3.scoreTex.needsUpdate = true;
}
