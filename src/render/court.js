import { COURT } from "../game/config/defaults.js";
import { buildArena, buildFloor } from "./arena.js";
import { canvasTex, flatPlane, mat3 } from "./materials.js";
import { view3 } from "./state.js";

export function buildCourt3() {
  var g = new THREE.Group();
  const surface = buildFloor(g);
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
  view3.arena = { ...surface, ...buildArena(g) };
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
