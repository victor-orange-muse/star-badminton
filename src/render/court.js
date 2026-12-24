import { COURT } from "../game/config/defaults.js";
import { buildArena } from "./arena.js";
import { gameState } from "../game/state.js";
import { box3, canvasTex, flatPlane, mat3 } from "./materials.js";
import { view3 } from "./state.js";

function courtLine3(x1, z1, x2, z2) {
  var w = Math.abs(x2 - x1) || 0.045,
    d = Math.abs(z2 - z1) || 0.045;
  var m = flatPlane(w, d, 0xffffff, (x1 + x2) / 2, (z1 + z2) / 2);
  m.position.y = 0.016;
  return m;
}

function buildCourt3() {
  var g = new THREE.Group();
  // 馆内地面 + 球场垫（真实单打线 13.40×5.18，双打外线 6.10）
  var floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), mat3(0x1d0f4a, 0.95));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.09;
  floor.receiveShadow = true;
  // Baked light pools give the court a brighter centre without extra real-time lights.
  function pool(mesh, edge) {
    mesh.material = mesh.material.clone();
    const map = canvasTex(256, 256, (ctx) => {
      const fade = ctx.createRadialGradient(128, 128, 4, 128, 128, 166);
      fade.addColorStop(0, "#ffffff");
      fade.addColorStop(0.62, "#e5e8ee");
      fade.addColorStop(1, edge);
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, 256, 256);
    });
    map.colorSpace = THREE.SRGBColorSpace;
    mesh.material.map = map;
  }
  floor.scale.set(0.39, 0.49, 1);
  pool(floor, "#3b506e");
  g.add(floor);
  var mat = box3(7.35, 0.09, 15.3, 0x0f9d68, 0, -0.045, 0, 0.85);
  g.add(mat);
  var matInner = flatPlane(6.7, 14.6, 0x12b578, 0, 0);
  matInner.position.y = 0.006;
  pool(matInner, "#b1c6c1");
  g.add(matInner);
  var S = COURT.singlesHalf,
    D = COURT.doublesHalf,
    L = COURT.halfLen,
    SS = COURT.shortServe,
    DB = COURT.doublesBack;
  /* 静态网格合并：14条场线合成1个InstancedMesh(原14 draw call) */
  var lineSpecs = [];
  [-S, S, -D, D].forEach(function (x) {
    lineSpecs.push([x, -L, x, L]);
  });
  [-L, L].forEach(function (z) {
    lineSpecs.push([-D, z, D, z]);
  });
  [-SS, SS].forEach(function (z) {
    lineSpecs.push([-S, z, S, z]);
  });
  [-DB, DB].forEach(function (z) {
    lineSpecs.push([-D, z, D, z]);
  });
  lineSpecs.push([0, -L, 0, -SS]);
  lineSpecs.push([0, SS, 0, L]);
  var lineMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    mat3(0xffffff, 0.9),
    lineSpecs.length,
  );
  var _ld = new THREE.Object3D();
  lineSpecs.forEach(function (ln, li) {
    var lw = Math.abs(ln[2] - ln[0]) || 0.045,
      ld2 = Math.abs(ln[3] - ln[1]) || 0.045;
    _ld.position.set((ln[0] + ln[2]) / 2, 0.016, (ln[1] + ln[3]) / 2);
    _ld.rotation.set(-Math.PI / 2, 0, 0);
    _ld.scale.set(lw, ld2, 1);
    _ld.updateMatrix();
    lineMesh.setMatrixAt(li, _ld.matrix);
  });
  lineMesh.instanceMatrix.needsUpdate = true;
  lineMesh.receiveShadow = true;
  g.add(lineMesh);
  // 发球区高亮（对角发球时显示）
  view3.serveZoneA = flatPlane(S, L - SS, 0xffd23f, 0, 0, 0.42);
  view3.serveZoneA.position.y = 0.02;
  view3.serveZoneA.renderOrder = 2;
  view3.serveZoneA.visible = false;
  g.add(view3.serveZoneA);
  view3.serveZoneB = flatPlane(S, L - SS, 0x37e0ff, 0, 0, 0.42);
  view3.serveZoneB.position.y = 0.02;
  view3.serveZoneB.renderOrder = 2;
  view3.serveZoneB.visible = false;
  g.add(view3.serveZoneB);
  // 球网：网柱在双打边线外，中央高1.524、柱高1.55，网面带下垂弧
  [-3.12, 3.12].forEach(function (x) {
    var post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.55, 12), mat3(0x2a2f45, 0.4, 0.6));
    post.position.set(x, 0.775, 0);
    post.castShadow = true;
    g.add(post);
    var cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), mat3(0xf2f2ed, 0.4));
    cap.position.set(x, 1.57, 0);
    g.add(cap);
  });
  var netTex = canvasTex(256, 64, function (c, w, h) {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = "rgba(6,23,37,0.55)";
    c.lineWidth = 1.4;
    for (var x = 0; x <= w; x += 10) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, h);
      c.stroke();
    }
    for (var y = 0; y <= h; y += 10) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y);
      c.stroke();
    }
  });
  netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
  netTex.repeat.set(5, 2);
  var netGeo = new THREE.PlaneGeometry(6.24, 0.76, 32, 1);
  var pos = netGeo.attributes.position;
  for (var i = 0; i < pos.count; i++) {
    var nx = pos.getX(i) / 3.12,
      ny = pos.getY(i);
    var topY = 1.55 - 0.026 * (1 - nx * nx); // 中央下垂到1.524
    pos.setY(i, ny > 0 ? topY : topY - 0.76);
  }
  netGeo.computeVertexNormals();
  var net = new THREE.Mesh(
    netGeo,
    new THREE.MeshBasicMaterial({
      map: netTex,
      transparent: true,
      side: THREE.DoubleSide,
      alphaTest: 0.025,
      depthWrite: false,
    }),
  );
  net.renderOrder = 3;
  g.add(net);
  var tapePts = [];
  for (var ti = 0; ti <= 24; ti++) {
    var tx = -3.12 + (6.24 * ti) / 24;
    tapePts.push(new THREE.Vector3(tx, 1.555 - 0.026 * (1 - Math.pow(tx / 3.12, 2)), 0));
  }
  var tape = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tapePts), 32, 0.019, 8),
    mat3(0xffffff, 0.6),
  );
  tape.scale.z = 0.55;
  tape.castShadow = true;
  g.add(tape);
  const { standMesh, crowdMesh, signs } = buildArena(g);
  // 裁判椅（网侧）
  var chair = new THREE.Group();
  chair.add(box3(0.7, 0.1, 0.7, 0x182a42, 0, 1.95, 0));
  chair.add(box3(0.7, 0.85, 0.1, 0x182a42, -0.32, 2.4, 0));
  [
    [-0.3, -0.3],
    [0.3, -0.3],
    [-0.3, 0.3],
    [0.3, 0.3],
  ].forEach(function (p) {
    chair.add(box3(0.08, 1.95, 0.08, 0x8a93b8, p[0], 0.98, p[1], 0.4));
  });
  for (const x of [-0.26, 0.26]) {
    const rail = box3(0.035, 2.05, 0.035, 0x7992ae, x, 0.96, 0.76);
    rail.rotation.x = -0.38;
    chair.add(rail);
  }
  for (let i = 0; i < 6; i++)
    chair.add(box3(0.54, 0.042, 0.06, 0xa4b8c9, 0, 0.21 + 0.29 * i, 1.06 - 0.116 * i));
  chair.position.set(-4.35, 0, 0);
  chair.rotation.y = Math.PI / 2;
  g.add(chair);
  view3.arena = { floor, mat, matInner, crowdMesh, standMesh, signs, chair };
  // 落点标记环 + 光柱
  view3.landRing = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.4, 40),
    new THREE.MeshBasicMaterial({
      color: 0xffd23f,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  view3.landRing.rotation.x = -Math.PI / 2;
  view3.landRing.position.y = 0.025;
  view3.landRing.visible = false;
  view3.landRing.renderOrder = 5;
  view3.landRing.material.depthTest = false;
  g.add(view3.landRing); // 落点圈不被网/人遮挡，永远看得见
  view3.landBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.16, 1.6, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffd23f,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  view3.landBeam.visible = false;
  view3.landBeam.renderOrder = 5;
  view3.landBeam.material.depthTest = false;
  g.add(view3.landBeam);
  view3.windowRing = new THREE.Mesh(
    new THREE.RingGeometry(0.52, 0.62, 40),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  view3.windowRing.rotation.x = -Math.PI / 2;
  view3.windowRing.position.y = 0.022;
  view3.windowRing.renderOrder = 2;
  g.add(view3.windowRing);
  view3.chargeRing = new THREE.Mesh(
    new THREE.RingGeometry(0.66, 0.78, 40),
    new THREE.MeshBasicMaterial({
      color: 0xff5e3a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  view3.chargeRing.rotation.x = -Math.PI / 2;
  view3.chargeRing.position.y = 0.024;
  view3.chargeRing.renderOrder = 2;
  g.add(view3.chargeRing);
  return g;
}
function drawScoreBoard3() {
  var key = gameState.scoreYou + ":" + gameState.scoreCpu + ":" + gameState.rally;
  if (key === view3.lastScoreDrawn || !view3.scoreCanvas) return;
  view3.lastScoreDrawn = key;
  var c = view3.scoreCanvas.getContext("2d"),
    w = 512,
    h = 192;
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

export { buildCourt3, drawScoreBoard3 };
