import { clamp, sstep } from "../game/math.js";

// Cut only during the existing dead time. A close call stays on the court
// until the line graphic has had time to be read.
export function pointPortrait(story, remaining) {
  if (!story || remaining <= 0.002) return null;
  const { winner, fault, final, comeback, saving, near, hold, count, level } = story;
  const loser = winner === "you" ? "cpu" : "you";
  const age = hold - remaining;
  const start = near ? 1.09 : final ? 0.38 : fault ? 0.22 : 0.34;
  if (age < start || hold - start < 0.56) return null;
  if (!fault && !final && !saving && !level && count <= 1) return null;
  const both = final && hold - start >= 1.7;
  const split = !both ? hold : comeback ? start + 0.76 : hold - 0.68;
  // End a comeback on the winner. Other finals show the winner first.
  const second = age >= split;
  const disappointed = both ? second !== comeback : !!fault && !saving && !final;
  const from = second ? split : start, until = second ? hold : split;
  return {
    side: disappointed ? loser : winner,
    mood: disappointed ? "regret" : comeback ? "comeback" : final ? "victory" : saving ? "save" : "point",
    t: clamp((age - from) / (until - from), 0, 1),
  };
}

export function servePortrait(state, elapsed, goal) {
  if (state.state !== "serveWait" || !state.serveInfo || Math.max(state.scoreYou, state.scoreCpu) !== goal - 1)
    return null;
  const cpu = state.server === "cpu";
  const span = cpu ? 0.52 : 0.92;
  if (elapsed < 0 || elapsed >= span || (cpu && state.stateTimer < 0.45)) return null;
  return { side: state.server, mood: "focus", t: elapsed / span };
}

const V = (...args) => new THREE.Vector3(...args);
let camera;

// Apply a gesture to the visible model for this one render only. Store local
// transforms, leaving the solver's pose history and recorded replay intact.
function gesture(m, { mood, t }, restore) {
  function save(node) {
    restore.push([node, node.position.clone(), node.quaternion.clone(), node.scale.clone()]);
  }
  const regret = mood === "regret", focus = mood === "focus";
  const big = mood === "victory" || mood === "comeback";
  const lift = sstep(0, 0.36, t);
  const relax = sstep(0.45, 0.96, t);
  save(m.head);
  if (focus) {
    m.head.rotation.x += 0.19 - 0.25 * sstep(0.18, 0.72, t);
    return;
  }
  m.head.rotation.x = regret ? 0.12 + 0.42 * lift - 0.15 * relax
    : (big ? -0.25 : -0.11) * lift + 0.18 * relax;
  m.head.rotation.y = regret ? 0.16 * Math.sin(2 * Math.PI * t) : 0.16 * lift;
  m.head.rotation.z = regret ? -0.08 * lift : 0.04 * (lift - relax);
  const l = m.limbs[1], chain = m.rig.sides[1];
  const shoulder = m.studio ? chain.upper.p : l.upper.position.clone().multiplyScalar(2)
    .sub(l.fore.position.clone().multiplyScalar(2).sub(l.hand.position));
  const pull = sstep(0.25, 0.58, t);
  const rise = 0.22 + (big ? 0.67 : 0.39) * lift - 0.22 * pull - 0.14 * relax;
  const upper = regret ? V(0.14, -1, 0.08) : V(0.42, -1 + rise, 0.75 - 0.44 * pull);
  const fore = regret ? V(-0.1, -0.94, 0.34) : V(-0.24, 0.28 + rise, 0.48 - 0.28 * lift);
  const elbow = shoulder.clone().addScaledVector(upper.normalize(), 0.335);
  const hand = elbow.clone().addScaledVector(fore.normalize(), 0.335);
  save(l.hand);
  l.hand.position.copy(hand);
  l.hand.quaternion.setFromUnitVectors(V(0, 1, 0), fore);
  if (m.studio) {
    const parent = chain.scap.q.clone().invert();
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), upper);
    save(chain.upper.node);
    save(chain.fore.node);
    chain.upper.node.quaternion.copy(parent.multiply(q));
    chain.fore.node.quaternion.copy(q.invert().multiply(
      new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), fore)));
  } else {
    function link(node, a, b, lo, hi) {
      save(node);
      node.position.lerpVectors(a, b, (lo + hi) / 2);
      node.scale.y = (hi - lo) * a.distanceTo(b) + 0.024;
      node.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
    }
    link(l.upper, shoulder, elbow, 0, 1);
    link(l.sleeve, shoulder, elbow, 0, 0.53);
    link(l.fore, elbow, hand, 0, 1);
    link(l.wrist, elbow, hand, 0.72, 0.94);
  }
}

export function renderPortrait(view, shot) {
  const m = shot.side === "you" ? view.starYou : view.starCpu;
  const undo = [];
  camera ??= new THREE.PerspectiveCamera(30, 1, 0.1, 90);
  const focus = shot.mood === "focus";
  const big = shot.mood === "comeback" || shot.mood === "victory";
  const drift = sstep(0, 1, shot.t);
  const sign = shot.side === "you" ? -1 : 1;
  const target = m.head.getWorldPosition(V());
  target.y -= focus ? 0.32 : 0.195;
  const distance = 3.9;
  // Ordinary points stay wider. A save earns a closer look, and a comeback
  // settles on a low three-quarter view after showing the opponent.
  const ordinary = shot.mood === "point";
  const pan = (focus ? -0.78 : shot.mood === "regret" ? -0.43 : ordinary ? 0.76 :
    shot.mood === "comeback" ? 0.57 - 0.17 * drift : 0.48) * Math.sign(m.bodyG.scale.x);
  camera.aspect = view.W / view.H;
  const height = Math.max(1.08 / camera.aspect, (focus ? 1.54 : ordinary ? 1.65 : 1.24) - drift * (big ? 0.12 : 0.07));
  camera.fov = Math.atan(height / (2 * distance)) * 360 / Math.PI;
  camera.near = distance - 1.02;
  camera.position.set(target.x + sign * Math.sin(pan) * distance,
    target.y + (big ? -0.21 : focus ? 0.26 : 0.11), target.z + sign * Math.cos(pan) * distance);
  camera.lookAt(target);
  // Leave looking room towards the racket or the opponent.
  camera.setViewOffset(view.W, view.H, Math.round(view.W * (camera.aspect > 1.2 ? 0.07 : 0)
    * (focus ? 1 : -1)), 0, view.W, view.H);
  camera.updateProjectionMatrix();
  const { crowdMesh, standMesh } = view.arena;
  const seats = standMesh.rotation.y, crowd = crowdMesh.rotation.y;
  try {
    if (sign < 0) standMesh.rotation.y = crowdMesh.rotation.y = Math.PI;
    gesture(m, shot, undo);
    view.renderer3.render(view.scene3, camera);
  } finally {
    standMesh.rotation.y = seats;
    crowdMesh.rotation.y = crowd;
    for (const [node, p, q, s] of undo) {
      node.position.copy(p);
      node.quaternion.copy(q);
      node.scale.copy(s);
    }
    m.root.updateMatrixWorld(true);
  }
}
