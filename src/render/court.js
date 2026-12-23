import { COURT } from "../game/config/defaults.js";
import { rand } from "../game/math.js";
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
  g.add(floor);
  var mat = box3(8.8, 0.09, 17.8, 0x0f9d68, 0, -0.045, 0, 0.85);
  g.add(mat);
  var matInner = flatPlane(6.7, 14.6, 0x12b578, 0, 0);
  matInner.position.y = 0.006;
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
    var cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), mat3(0xffd23f, 0.4));
    cap.position.set(x, 1.57, 0);
    g.add(cap);
  });
  var netTex = canvasTex(256, 64, function (c, w, h) {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = "rgba(240,246,255,0.9)";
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
  netTex.repeat.set(3, 1);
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
      alphaTest: 0.08,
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
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tapePts), 32, 0.032, 8),
    mat3(0xffffff, 0.6),
  );
  tape.scale.z = 0.55;
  tape.castShadow = true;
  g.add(tape);
  // 围挡广告板（原创文案）+ 远端记分牌 + 裁判椅
  var boardTex = canvasTex(1024, 96, function (c, w, h) {
    var cols = ["#3d2a8f", "#ff3860", "#0b6e7a", "#b25b00"];
    for (var i = 0; i < 4; i++) {
      c.fillStyle = cols[i];
      c.fillRect((i * w) / 4, 0, w / 4, h);
    }
    c.fillStyle = "#ffffff";
    c.font = "900 52px 'PingFang SC','Microsoft YaHei',sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("★ 星星对打", w * 0.125, h / 2);
    c.fillText("STAR RALLY", w * 0.375, h / 2);
    c.fillText("★ 高远 · 吊球 · 杀球", w * 0.625, h / 2);
    c.fillText("先到 7 分", w * 0.875, h / 2);
  });
  function board(w, x, z, ry) {
    // 单面Plane(原Box六材质≈6 draw call/块)
    var m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, 0.72),
      new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.7, side: THREE.DoubleSide }),
    );
    m.position.set(x, 0.36, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    return m;
  }
  g.add(board(11, 0, -9.6, 0));
  g.add(board(15, -5.6, 0, Math.PI / 2));
  g.add(board(15, 5.6, 0, -Math.PI / 2));
  g.add(board(11, 0, 10.4, Math.PI));
  // 记分牌
  view3.scoreCanvas = document.createElement("canvas");
  view3.scoreCanvas.width = 512;
  view3.scoreCanvas.height = 192;
  view3.scoreTex = new THREE.CanvasTexture(view3.scoreCanvas);
  var scoreBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 1.65),
    new THREE.MeshBasicMaterial({ map: view3.scoreTex }),
  );
  scoreBoard.position.set(0, 3.1, -10.6);
  g.add(scoreBoard);
  const signs = [scoreBoard, ...g.children.filter((o) => o.material?.map === boardTex)];
  [-1.8, 1.8].forEach(function (x) {
    var leg = box3(0.16, 2.4, 0.16, 0x2a2f45, x, 1.2, -10.6, 0.5);
    g.add(leg);
    signs.push(leg);
  });
  // 裁判椅（网侧）
  var chair = new THREE.Group();
  chair.add(box3(0.7, 0.1, 0.7, 0x3d2a8f, 0, 1.95, 0));
  chair.add(box3(0.7, 0.85, 0.1, 0x3d2a8f, -0.32, 2.4, 0));
  [
    [-0.3, -0.3],
    [0.3, -0.3],
    [-0.3, 0.3],
    [0.3, 0.3],
  ].forEach(function (p) {
    chair.add(box3(0.08, 1.95, 0.08, 0x8a93b8, p[0], 0.98, p[1], 0.4));
  });
  var stair = box3(0.62, 0.06, 1.55, 0x8a93b8, 0, 1.0, 0.42);
  stair.rotation.x = 0.85;
  chair.add(stair); // 台阶合并为一斜板
  chair.position.set(-4.35, 0, 0);
  chair.rotation.y = Math.PI / 2;
  g.add(chair);
  // 看台 + 观众（实例化小圆点，远景氛围）
  /* 看台12级台阶合并为1个InstancedMesh */
  var standMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(20, 0.55, 1.1), mat3(0x241257, 0.95), 12);
  var _sd = new THREE.Object3D(),
    _si = 0;
  [
    [-8.6, 0, Math.PI / 2],
    [8.6, 0, -Math.PI / 2],
    [0, -13.5, 0],
  ].forEach(function (s) {
    for (var tier = 0; tier < 4; tier++) {
      var backOff = -tier * 1.05;
      _sd.position.set(s[0] + Math.sin(s[2]) * backOff, 0.8 + tier * 0.62, s[1] + Math.cos(s[2]) * backOff);
      _sd.rotation.set(0, s[2], 0);
      _sd.scale.set(1, 1, 1);
      _sd.updateMatrix();
      standMesh.setMatrixAt(_si++, _sd.matrix);
    }
  });
  standMesh.instanceMatrix.needsUpdate = true;
  g.add(standMesh);
  var crowdGeo = new THREE.LatheGeometry(
    [
      [0, -0.31],
      [0.175, -0.31],
      [0.185, -0.13],
      [0.16, -0.07],
      [0.075, -0.028],
      [0.07, 0.012],
      [0.1, 0.06],
      [0.105, 0.14],
      [0.08, 0.19],
      [0, 0.21],
    ].map((v) => new THREE.Vector2(...v)),
    8,
  );
  var crowdMesh = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), 240); // 观众实例再减
  var dummy = new THREE.Object3D(),
    ccol = new THREE.Color();
  var crowdCols = [0xff5e7a, 0xffd23f, 0x7df9ff, 0xb388ff, 0x8dffb0, 0xffffff, 0xff9f43];
  var ci3 = 0;
  function crowdRow(cx, cz, ry, len) {
    for (var tier = 0; tier < 4 && ci3 < 240; tier++) {
      for (var k = 0; k < len && ci3 < 240; k++) {
        if (Math.random() < 0.22) continue;
        var along = -8.6 + k * (17.2 / len) + rand(-0.14, 0.14);
        var back = tier * 1.05;
        var lx = Math.cos(ry) * along - Math.sin(ry) * -back;
        var lz = -Math.sin(ry) * along - Math.cos(ry) * -back;
        dummy.position.set(cx + lx, 1.35 + tier * 0.62 + rand(-0.05, 0.08), cz + lz);
        dummy.scale.set(1, rand(1.15, 1.45), 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        crowdMesh.setMatrixAt(ci3, dummy.matrix);
        crowdMesh.setColorAt(
          ci3,
          ccol.setHex(crowdCols[ci3 % crowdCols.length]).multiplyScalar(rand(0.55, 1)),
        );
        ci3++;
      }
    }
  }
  crowdRow(0, -13.5, 0, 34);
  crowdRow(-8.6, 0, Math.PI / 2, 24);
  crowdRow(8.6, 0, -Math.PI / 2, 24);
  crowdMesh.count = ci3;
  crowdMesh.instanceMatrix.needsUpdate = true;
  if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
  g.add(crowdMesh);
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
  c.fillStyle = "#0d0630";
  c.fillRect(0, 0, w, h);
  c.strokeStyle = "#ffd23f";
  c.lineWidth = 6;
  c.strokeRect(8, 8, w - 16, h - 16);
  c.textAlign = "center";
  c.fillStyle = "#7df9ff";
  c.font = "900 34px 'PingFang SC','Microsoft YaHei',sans-serif";
  c.fillText("★ 星星对打 · 先到7分", w / 2, 48);
  c.font = "900 84px 'PingFang SC','Microsoft YaHei',sans-serif";
  c.fillStyle = "#ffd23f";
  c.fillText(String(gameState.scoreYou), w * 0.3, 148);
  c.fillStyle = "#ffffff";
  c.fillText(":", w / 2, 140);
  c.fillStyle = "#b388ff";
  c.fillText(String(gameState.scoreCpu), w * 0.7, 148);
  c.font = "700 26px 'PingFang SC','Microsoft YaHei',sans-serif";
  c.fillStyle = "#ffd23f";
  c.fillText("你", w * 0.3, 182);
  c.fillStyle = "#b388ff";
  c.fillText("星云AI", w * 0.7, 182);
  if (view3.scoreTex) view3.scoreTex.needsUpdate = true;
}

export { buildCourt3, drawScoreBoard3 };
