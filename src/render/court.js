import { COURT } from "../game/config/defaults.js";
import { buildArena, buildFloor } from "./arena.js";
import { canvasTex, flatPlane, mat3 } from "./materials.js";
import { view3 } from "./state.js";

// The far service line and net hem project to less than one pixel on phones.
// Expand only the raster footprint, then integrate the physical stripe over a pixel.
function stripeMaterial(color, bandHeight = 0) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, forceSinglePass: true,
    uniforms: { ink: { value: new THREE.Color(color) }, band: { value: bandHeight } },
    vertexShader: `
      uniform float band;
      varying float across;
      void main() {
        vec3 p = position;
        #ifdef USE_INSTANCING
          bool vertical = length(instanceMatrix[0].xyz) < length(instanceMatrix[1].xyz);
          across = 8.0 * (vertical ? p.x : p.y);
          if (vertical) p.x = across;
          else p.y = across;
          p = (instanceMatrix * vec4(p, 1.0)).xyz;
        #else
          across = 8.0 * (uv.y - 0.5);
          p.y += 7.0 * band * (uv.y - 0.5);
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 ink;
      varying float across;
      void main() {
        float pixel = clamp(fwidth(across), 0.001, 6.0);
        float halfWidth = max(0.5, pixel * 0.39);
        float coverage = clamp((halfWidth - abs(across)) / pixel + 0.5, 0.0, 1.0);
        gl_FragColor = vec4(ink, coverage);
        #include <colorspace_fragment>
      }`,
  });
}

export function buildCourt3() {
  var g = new THREE.Group();
  const surface = buildFloor(g);
  var S = COURT.singlesHalf,
    D = COURT.doublesHalf,
    L = COURT.halfLen,
    SS = COURT.shortServe,
    DB = COURT.doublesBack;
  // The boundary is measured to the outside edge of the 40 mm stripe.
  const stripe = 0.04;
  var lineSpecs = [];
  [-S, S, -D, D].forEach(function (x) {
    const at = x - Math.sign(x) * stripe / 2;
    lineSpecs.push([at, -L, at, L]);
  });
  [-L, L, -DB, DB, -SS, SS].forEach(function (z) {
    const at = z + Math.sign(z) * (Math.abs(z) === SS ? 1 : -1) * stripe / 2;
    lineSpecs.push([-D, at, D, at]);
  });
  lineSpecs.push([0, -L, 0, -SS]);
  lineSpecs.push([0, SS, 0, L]);
  var lineMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    stripeMaterial(0xe0ece6),
    lineSpecs.length,
  );
  lineMesh.name = "courtLines";
  var _ld = new THREE.Object3D();
  lineSpecs.forEach(function (ln, li) {
    var lw = Math.abs(ln[2] - ln[0]) || stripe,
      ld2 = Math.abs(ln[3] - ln[1]) || stripe;
    _ld.position.set((ln[0] + ln[2]) / 2, 0.016, (ln[1] + ln[3]) / 2);
    _ld.rotation.set(-Math.PI / 2, 0, 0);
    _ld.scale.set(lw, ld2, 1);
    _ld.updateMatrix();
    lineMesh.setMatrixAt(li, _ld.matrix);
  });
  lineMesh.instanceMatrix.needsUpdate = true;
  lineMesh.renderOrder = -1;
  g.add(lineMesh);
  // 发球区高亮（对角发球时显示）
  view3.serveZoneA = flatPlane(S, L - SS, 0xffd23f, 0, 0, 0.27);
  view3.serveZoneA.position.y = 0.02;
  view3.serveZoneA.renderOrder = 2;
  view3.serveZoneA.visible = false;
  g.add(view3.serveZoneA);
  view3.serveZoneB = flatPlane(S, L - SS, 0x37e0ff, 0, 0, 0.27);
  view3.serveZoneB.position.y = 0.02;
  view3.serveZoneB.renderOrder = 2;
  view3.serveZoneB.visible = false;
  g.add(view3.serveZoneB);
  // All three strips follow the same tension curve, including the folded 75 mm tape.
  function strip(name, from, to, material) {
    const geo = new THREE.PlaneGeometry(2 * D, 1, 32, 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / D;
      const top = COURT.netH + (1.55 - COURT.netH) * u * u;
      pos.setY(i, top - (pos.getY(i) > 0 ? from : to));
    }
    material.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.renderOrder = 4;
    g.add(mesh);
    return mesh;
  }
  const weave = canvasTex(256, 256, (c) => {
    c.fillStyle = "#051523da";
    for (let i = 0; i < 256; i += 16) {
      c.fillRect(i, 0, 2, 256);
      c.fillRect(0, i, 256, 2);
    }
  });
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.repeat.set(20, 38 / 16);
  const net = strip("net", 0.0375, 0.752, new THREE.MeshBasicMaterial({
    map: weave, transparent: true, depthWrite: false, forceSinglePass: true,
  }));
  net.renderOrder = 3;
  strip("headband", 0, 0.0375, stripeMaterial(0xe4e9e5, 0.0375)).castShadow = true;
  strip("hem", 0.752, 0.76, stripeMaterial(0x142533, 0.008));
  for (const x of [-D, D]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.043, 1.55, 12), mat3(0x1c394b, 0.45, 0.4));
    post.position.set(x, 0.775, 0);
    post.castShadow = true;
    g.add(post);
  }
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
