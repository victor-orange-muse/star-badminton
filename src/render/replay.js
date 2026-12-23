import { view3, trailSprites } from "./state.js";

let actors, replay;
function collect(roots) {
  const nodes = [];
  for (const root of roots) root.traverse((n) => nodes.push(n));
  return nodes;
}

// Local transforms preserve the actual animated joints, racket and footwork.
export function recordPose(poses, t) {
  if (!view3.starYou || (poses.length && t - poses.at(-1).t < 1 / 30 - 0.001)) return;
  actors ??= collect([view3.starYou.root, view3.starCpu.root]);
  const values = new Float32Array(actors.length * 10);
  actors.forEach((node, i) => {
    node.position.toArray(values, i * 10);
    node.quaternion.toArray(values, i * 10 + 3);
    node.scale.toArray(values, i * 10 + 7);
  });
  poses.push({ t, values });
}

function makeReplay() {
  const scene = view3.scene3.clone();
  const mapping = new Map();
  const original = collect([view3.scene3]),
    copies = collect([scene]);
  original.forEach((o, i) => mapping.set(o, copies[i]));
  for (const o of [
    view3.landRing,
    view3.landBeam,
    view3.windowRing,
    view3.chargeRing,
    view3.serveZoneA,
    view3.serveZoneB,
    view3.arena.chair,
    ...view3.arena.signs,
    ...trailSprites,
  ]) {
    if (mapping.has(o)) mapping.get(o).visible = false;
  }
  const roots = [view3.starYou.root, view3.starCpu.root].map((o) => mapping.get(o));
  return {
    scene,
    roots,
    nodes: collect(roots),
    camera: new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 90),
    shuttle: mapping.get(view3.shuttle3),
    shadow: mapping.get(view3.shuttleShadow),
    crowd: mapping.get(view3.arena.crowdMesh),
    stands: mapping.get(view3.arena.standMesh),
    q: new THREE.Quaternion(),
    v: new THREE.Vector3(),
  };
}

// Fit once per angle, avoiding zoom changes while scrubbing.
function frameCourt(camera, clip, angle) {
  const top = angle === "top",
    side = angle === "side";
  camera.position.set(side ? 14 : top ? 0 : 5, top ? 20 : side ? 4.4 : 6.4, top ? 0.01 : side ? 0 : 13);
  camera.up.set(0, top ? 0 : 1, top ? -1 : 0);
  camera.lookAt(0, top ? 0 : 1.6, 0);
  camera.zoom = 1;
  camera.fov = top ? 42 : side ? 42 : 51;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const p = new THREE.Vector3();
  let factor = 1;
  function include(x, y, z) {
    p.set(x, y, z).project(camera);
    factor = Math.max(factor, Math.abs(p.x) / 0.93, Math.abs(p.y) / 0.93);
  }
  for (const x of [-3.1, 3.1]) for (const z of [-6.7, 6.7]) include(x, 0, z);
  for (const shot of clip.list) for (const f of shot.frames) include(f[6], f[2], f[1]);
  camera.zoom = 1 / factor;
  camera.updateProjectionMatrix();
}

export function renderReplay(ctx, clip, t, v, a, b, angle) {
  const poses = clip.poses;
  const r = (replay ??= makeReplay());
  const { scene, camera, nodes, roots, shuttle, shadow } = r;
  scene.background.copy(view3.scene3.background);
  scene.fog.color.copy(scene.background);
  r.crowd.visible = r.stands.visible = view3.theme !== "C" && angle !== "side";
  let j = 0;
  while (j < poses.length - 1 && poses[j].t < t) j++;
  if (poses.length) {
    const left = poses[Math.max(0, j - 1)],
      right = poses[j];
    const u = Math.max(0, Math.min(1, (t - left.t) / (right.t - left.t || 1)));
    nodes.forEach((node, i) => {
      const k = i * 10;
      node.position.fromArray(left.values, k).lerp(r.v.fromArray(right.values, k), u);
      node.quaternion.fromArray(left.values, k + 3).slerp(r.q.fromArray(right.values, k + 3), u);
      node.scale.fromArray(left.values, k + 7).lerp(r.v.fromArray(right.values, k + 7), u);
    });
  }
  roots[0].position.set(v(7), 0, v(4));
  roots[1].position.set(v(8), 0, v(5));
  shuttle.visible = shadow.visible = true;
  shuttle.position.set(v(6), v(2), v(1));
  shadow.position.set(v(6), 0.025, v(1));
  const dir = r.v.set(b[6] - a[6], b[2] - a[2], b[1] - a[1]);
  if (dir.lengthSq() > 0) shuttle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
  shuttle.scale.setScalar(1.95);
  if (r.angle !== angle || r.clip !== clip) {
    frameCourt(camera, clip, angle);
    r.angle = angle;
    r.clip = clip;
  }
  const renderer = view3.renderer3;
  renderer.render(scene, camera);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(renderer.domElement, 0, 0, ctx.canvas.width, ctx.canvas.height);
}
