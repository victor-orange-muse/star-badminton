import { bindContactShade } from "./environment/contact.js";
import { animateStar3 } from "./character.js";
import { savePose39, replayRig39, seekPose39 } from "./pose39.js";
import { positionReplayCamera } from "./replayCamera.js";
import { approachFloor, makeShuttle3, MESH_DIAMETER, pixelsPerMeter, placeGroundShuttle, SKIRT_DIAMETER } from "./shuttle.js";
import { view3, trailSprites } from "./state.js";

let actors, replay;
function collect(roots) {
  const nodes = [];
  for (const root of roots) root.traverse((n) => nodes.push(n));
  return nodes;
}

// Contacts can fall between display frames. Sample the actual hitter once at
// the event; replace an equal-time pre-hit sample instead of interpolating
// through a wrist rotation or moving the recorded arm after the fact.
export function recordContact(poses, t, actor, me) {
  const model = me ? view3.starYou : view3.starCpu;
  if (!model?.studio) return;
  animateStar3(model, actor, me, 0);
  if (poses.length && Math.abs(poses.at(-1).t - t) < .00001) poses.pop();
  recordPose(poses, t, true, true);
}

// Local transforms preserve the actual animated joints, racket and footwork.
export function recordPose(poses, t, strike, force = false) {
  const studio = view3.starYou?.studio;
  const interval = studio || strike ? 1 / 60 : 1 / 30;
  if (!view3.starYou || (!force && poses.length && t - poses.at(-1).t < interval - 0.001)) return;
  if (studio) {
    poses.push({t, studio, values:savePose39([view3.starYou,view3.starCpu])});
    return;
  }
  actors ??= collect([view3.starYou.root, view3.starCpu.root]);
  const values = new Float32Array(actors.length * 10);
  actors.forEach((node, i) => {
    node.position.toArray(values, i * 10);
    node.quaternion.toArray(values, i * 10 + 3);
    node.scale.toArray(values, i * 10 + 7);
  });
  poses.push({ t, values, studio: view3.starYou.studio });
}

function makeReplay() {
  const scene = THREE.SkeletonUtils.clone(view3.scene3);
  const mapping = new Map();
  const original = collect([view3.scene3]),
    copies = collect([scene]);
  original.forEach((o, i) => mapping.set(o, copies[i]));
  for (const o of [
    view3.hands,
    view3.shuttle3,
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
  bindContactShade(view3.starYou, mapping);
  bindContactShade(view3.starCpu, mapping);
  const shuttle = makeShuttle3(16);
  const shadow = mapping.get(view3.shuttleShadow);
  shadow.material = shadow.material.clone();
  shuttle.scale.setScalar(SKIRT_DIAMETER / MESH_DIAMETER);
  scene.add(shuttle);
  const arms = [view3.starYou, view3.starCpu].map((actor) => {
    const arm = actor.limbs[0];
    return {
      racket: mapping.get(actor.racket),
      hand: mapping.get(arm.hand),
      upper: mapping.get(arm.upper),
      sleeve: mapping.get(arm.sleeve),
      fore: mapping.get(arm.fore),
      wrist: mapping.get(arm.wrist),
    };
  });
  return {
    arms,
    rigs: [view3.starYou,view3.starCpu].map(actor=>replayRig39(actor,mapping)),
    scene,
    key: mapping.get(view3.keyLight3),
    roots,
    nodes: collect(roots),
    camera: new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 90),
    shuttle,
    shadow,
    crowd: mapping.get(view3.arena.crowdMesh),
    stands: mapping.get(view3.arena.standMesh),
    q: new THREE.Quaternion(),
    v: new THREE.Vector3(),
  };
}

// Seek by timestamp, including when jumping back to a previous clip.
function poseIndex(poses, t) {
  let lo = 0, hi = poses.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (poses[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
function poseAt(r, poses, t, j = poseIndex(poses, t)) {
  const { nodes } = r;
  if (poses.length) {
    const right = poses[j], previous = poses[Math.max(0,j-1)];
    // A pause-menu model change is a cut between two clip formats.
    const left = previous.studio === right.studio ? previous : right;
    const u = Math.max(0, Math.min(1, (t - left.t) / (right.t - left.t || 1)));
    for (const rig of r.rigs) rig.show(!!right.studio);
    if (right.studio) {
      seekPose39(r.rigs,left.values,right.values,u,r.v);
      return;
    }
    nodes.forEach((node, i) => {
      const k = i * 10;
      node.position.fromArray(left.values, k).lerp(r.v.fromArray(right.values, k), u);
      node.quaternion.fromArray(left.values, k + 3).slerp(r.q.fromArray(right.values, k + 3), u);
      node.scale.fromArray(left.values, k + 7).lerp(r.v.fromArray(right.values, k + 7), u);
    });
  }
}

// Only the duplicate meshes are resized. Keep the grip on the recorded hand.
function sizeRacket({ racket }) {
  const [shaft, hoop, strings] = racket.children;
  shaft.scale.set(0.59, 0.41 / 0.46, 0.59);
  shaft.position.y = 0.205;
  for (const part of [hoop, strings]) {
    part.position.y = 0.532;
    part.scale.set(0.22 / 0.346, 0.143 / 0.173, 0.64);
  }
}

const up = new THREE.Vector3(0, 1, 0);
function link(node, from, to) {
  const axis = to.clone().sub(from);
  node.position.lerpVectors(from, to, 0.5);
  node.scale.y = axis.length() + 0.024;
  node.quaternion.setFromUnitVectors(up, axis.normalize());
}

// The match animation targets a longer racket. Compute one adjustment per
// contact in arm space, never chasing the moving shuttle or changing the shot.
function fitGrip(r, clip, shot, arm) {
  poseAt(r, clip.poses, shot.start);
  const f = shot.frames[0];
  r.roots[0].position.set(f[7], 0, f[4]);
  r.roots[1].position.set(f[8], 0, f[5]);
  const contact = arm.racket.parent.worldToLocal(new THREE.Vector3(f[6], f[2], f[1]));
  const axis = up.clone().applyQuaternion(arm.racket.quaternion);
  const offset = contact.sub(arm.hand.position).addScaledVector(axis, -0.532);
  // Allow off-centre hits on the strings and bound the extra reach.
  return offset.setLength(Math.min(0.16, Math.max(0, offset.length() - 0.085)));
}

function adjustGrip(arm, offset, weight) {
  const { hand, racket, fore, upper, sleeve, wrist } = arm;
  const elbow = fore.position.clone().multiplyScalar(2).sub(hand.position);
  const shoulder = upper.position.clone().multiplyScalar(2).sub(elbow);
  hand.position.addScaledVector(offset, weight);
  racket.position.copy(hand.position);
  elbow.addScaledVector(offset, weight * 0.5);
  link(upper, shoulder, elbow);
  link(sleeve, shoulder, shoulder.clone().lerp(elbow, 0.53));
  link(fore, elbow, hand.position);
  link(wrist, elbow.clone().lerp(hand.position, 0.72), elbow.clone().lerp(hand.position, 0.9));
}

// A short exposure ending behind the cork. Never cross the contact boundary.
function drawTrail(ctx, r, shot, t, diameterPx) {
  if (t <= shot.start || shot.frames.length < 2) return;
  const frames = shot.frames;
  const from = Math.max(shot.start, t - 0.024);
  let j = 1;
  while (j < frames.length - 1 && frames[j][0] < from) j++;
  const a = frames[j - 1], b = frames[j];
  const u = (from - a[0]) / (b[0] - a[0] || 1);
  const at = (i) => a[i] + u * (b[i] - a[i]);
  const tail = r.v.set(at(6), at(2), at(1)).project(r.camera);
  const tip = r.shuttle.position.clone().project(r.camera);
  const { width, height, clientHeight } = ctx.canvas;
  const unit = height / clientHeight;
  const x = (tip.x + 1) * width / 2, y = (1 - tip.y) * height / 2;
  const dx = (tail.x - tip.x) * width / 2, dy = (tip.y - tail.y) * height / 2;
  const dist = Math.hypot(dx, dy);
  const length = Math.min(dist, 0.13 * height);
  const gap = diameterPx * unit * 0.65;
  const halfWidth = Math.min(1.6 * unit, gap * 0.5);
  if (length < gap + 3 * unit) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dy, dx));
  const gradient = ctx.createLinearGradient(gap, 0, length, 0);
  gradient.addColorStop(0, "rgba(255,237,157,.85)");
  gradient.addColorStop(1, "rgba(255,237,157,0)");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(gap, -halfWidth);
  ctx.lineTo(length, 0);
  ctx.lineTo(gap, halfWidth);
  ctx.fill();
  ctx.restore();
}

export function renderReplay(ctx, clip, t, v, a, b, angle, assist, shot, cut) {
  const poses = clip.poses;
  const r = (replay ??= makeReplay());
  const { scene, camera, roots, shuttle, shadow } = r;
  scene.background.copy(view3.scene3.background);
  scene.fog.color.copy(scene.background);
  r.crowd.visible = r.stands.visible = view3.theme !== "C" && angle !== "side" && angle !== "top";
  // Studio records the grip and the fingers as one rigid assembly.
  const sample = poseIndex(poses, t);
  const studio = poses[sample]?.studio;
  const strokes = poses.length && !studio ? clip.list.filter((s) => s.hitter && Math.abs(s.start - t) < 0.09) : [];
  for (const shot of strokes) {
    shot.gripOffset ??= fitGrip(r, clip, shot, r.arms[shot.hitter === "you" ? 0 : 1]);
  }
  poseAt(r, poses, t, sample);
  if (!studio) r.arms.forEach(sizeRacket);
  for (const shot of strokes) {
    const w = 0.5 + 0.5 * Math.cos((Math.PI * (t - shot.start)) / 0.09);
    adjustGrip(r.arms[shot.hitter === "you" ? 0 : 1], shot.gripOffset, w);
  }
  roots[0].visible = true;
  roots[0].position.set(v(7), 0, v(4));
  roots[1].position.set(v(8), 0, v(5));
  shuttle.visible = shadow.visible = true;
  const grounded = clip.ground && t >= clip.flightEnd;
  if (grounded) {
    placeGroundShuttle(shuttle, shadow, clip.ground, t - clip.flightEnd);
  } else {
    shuttle.position.set(v(6), v(2), v(1));
    shadow.position.set(v(6), 0.025, v(1));
    shadow.rotation.z = 0;
    shadow.material.opacity = 0.4;
    shadow.scale.setScalar((SKIRT_DIAMETER + 0.025) / 0.28);
    const dir = r.v.set(b[6] - a[6], b[2] - a[2], b[1] - a[1]);
    if (dir.lengthSq() > 0) shuttle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
    else shuttle.quaternion.identity();
    approachFloor(shuttle, shadow);
  }
  positionReplayCamera(r, clip, angle, t, ctx.canvas, cut);
  // Turn the three-sided seating bowl only in the replay clone for reverse angles.
  r.crowd.rotation.y = r.stands.rotation.y = camera.position.z < 0 ? Math.PI : 0;
  const renderer = view3.renderer3;
  r.key.castShadow = view3.shadowOn;
  renderer.render(scene, camera);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(renderer.domElement, 0, 0, ctx.canvas.width, ctx.canvas.height);
  if (assist && !grounded) {
    const scale = pixelsPerMeter(camera, shuttle.position, ctx.canvas.clientHeight);
    drawTrail(ctx, r, shot, t, SKIRT_DIAMETER * scale);
  }
  // Place the review graphic opposite the first mark, even on a reverse angle.
  if (grounded) {
    const first = clip.ground.frames[0];
    return r.v.set(first.x, first.h, first.y).project(camera).x;
  }
}
