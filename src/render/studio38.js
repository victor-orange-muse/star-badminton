// MotionStudio056.html, person / place(). The match looks down +Z; Studio uses -Z.
// Keep the match hand and racket nodes so replay and service use the same transforms.
import { mat3 } from "./materials.js";
import { createRig39 } from "./rig39.js";

export const motion38 = { enabled: true, pose: "auto" };
const key = "star.motion38";
export function initMotion38() {
  const button = document.getElementById("motion38");
  try { motion38.enabled = localStorage.getItem(key) !== "classic"; } catch {}
  const pose = document.getElementById("pose38");
  const choices = { auto: "自动", low: "林丹式低架拍", side: "剪刀步侧身" };
  try {
    const saved = localStorage.getItem(key + ".pose");
    if (Object.hasOwn(choices, saved)) motion38.pose = saved;
  } catch {}
  pose.onclick = () => {
    const modes = Object.keys(choices);
    motion38.pose = modes[(modes.indexOf(motion38.pose) + 1) % modes.length];
    try { localStorage.setItem(key + ".pose", motion38.pose); } catch {}
    sync();
  };
  function sync() {
    pose.disabled = !motion38.enabled;
    pose.textContent = "架拍 · " + choices[motion38.pose];
    button.textContent = motion38.enabled ? "人偶 · Studio 40.2" : "人偶 · 经典";
    button.setAttribute("aria-pressed", String(motion38.enabled));
  }
  button.onclick = () => {
    motion38.enabled = !motion38.enabled;
    try { localStorage.setItem(key, motion38.enabled ? "studio" : "classic"); } catch {}
    sync();
  };
  sync();
}

// Add the Studio joints once. No re-parenting while recording a point.
export function attachStudio(m, team, accent, band) {
  const T = THREE, skin = 0xf1ae80, navy = 0x182542;
  const sphere = new T.SphereGeometry(1, 12, 9);
  // Share the small-joint mesh budget between the elbow, fingers and grip.
  const elbowMesh = new T.SphereGeometry(1, 8, 7);
  const gripMesh = new T.SphereGeometry(1, 8, 5);
  const changes = [];
  function shape(node, x, y, z, extra = false) {
    const old = extra ? new T.Vector3() : node.scale.clone();
    changes.push([node, old, new T.Vector3(x, y, z)]);
    return node;
  }
  function oval(parent, color, x, y, z, geometry = sphere) {
    const obj = new T.Mesh(geometry, mat3(color));
    parent.add(obj);
    return shape(obj, x, y, z, true);
  }
  const classic = new T.Group();
  classic.add(...m.head.children.slice());
  m.head.add(classic);
  shape(classic, 0, 0, 0);
  const studio = new T.Group();
  m.head.add(studio);
  shape(studio, 1, 1, 1, true);
  oval(studio, skin, .108, .135, .112);
  oval(studio, 0x161d33, .116, .096, .121).position.set(0, .064, -.015);
  oval(studio, band, .116, .027, .125).position.y = .043;
  oval(studio, skin, .015, .022, .019).position.set(0, -.026, .107);
  for (const sign of [-1, 1]) {
    oval(studio, navy, .012, .013, .009).position.set(.041 * sign, .003, .105);
    oval(studio, skin, .018, .034, .017).position.set(.107 * sign, -.008, 0);
  }
  shape(m.shorts, .188, .132, .137);
  shape(m.torso, .85, 1, .58);
  shape(m.neck, .91, 1, .91);
  m.stripe = new T.Mesh(new T.CylinderGeometry(.198, .194, 1, 16), mat3(accent));
  m.bodyG.add(m.stripe);
  shape(m.stripe, 1, .025, .68, true);
  for (const l of m.limbs) {
    const arm = l.hand.parent;
    l.knee = oval(m.bodyG, skin, .085, .092, .085);
    l.joint = oval(arm, team, .084, .081, .083);
    l.elbow = oval(arm, skin, .053, .055, .053, elbowMesh);
    l.panel = oval(m.bodyG, accent, .068, .026, .075);
    shape(l.hand, .047, .067, .043);
    if (l.side < 0) {
      // Grip details share the racket transform, including mirror and replay.
      const thumb = oval(m.racket, skin,.018,.039,.017,gripMesh);
      thumb.position.set(.032,.012,.025);
      thumb.rotation.z = -.49;
      const finger = oval(m.racket, skin,.032,.017,.025,gripMesh);
      finger.position.set(-.017,.051,.024);
      const butt = oval(m.racket, navy,.024,.052,.024,gripMesh);
      butt.position.y = -.040;
    }
    shape(l.shoe, .067, .064, .154);
    shape(l.sole, .071, .025, .16);
    // Tube radii are relative to the classic segment meshes, Y is solved per frame.
    shape(l.thigh, 1.11, 1, 1.11);
    shape(l.shin, 1.08, 1, 1.08);
    shape(l.sleeve, .94, 1, .94);
  }
  m.rig = createRig39(m,team,accent);
  m.rig.shapes = changes;
  m.useStudio = enabled => {
    if (enabled === m.studio) return;
    m.studio = enabled;
    m.rig.time = undefined;
    m.rig.mesh.visible = enabled;
    for (const part of m.rig.old) part.visible = !enabled;
    m.gait = null;
    m.rearAction = m.rearDone = null;
    for (const [node, old, next] of changes) node.scale.copy(enabled ? next : old);
    for (const l of m.limbs) {
      l.hand.quaternion.identity();
      l.shoe.rotation.set(0, 0, 0);
      l.sole.rotation.set(0, 0, 0);
    }
  };
  return m;
}

export function dressFoot(l, ankle, angle, pitch) {
  const shoe = l.shoe;
  shoe.rotation.set(pitch, angle, 0, "YXZ");
  for (const [part, y, z] of [[shoe, -.019, .044], [l.sole, -.06, .045], [l.panel, -.031, .018]]) {
    part.quaternion.copy(shoe.quaternion);
    part.position.set(0, y, z).applyQuaternion(shoe.quaternion).add(ankle);
  }
}
