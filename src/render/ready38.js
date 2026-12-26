// Victor, StarMotion 0.5. Low = 林丹式低架拍. Side = 剪刀步1, frame 0.
// Local arm offsets and angles only. Do not import court or shuttle coordinates.
import { lerp, sstep } from "../game/math.js";
const poses = {
  "low": {
    "hip": 109.7,
    "yaw": -16,
    "lean": -0.726631,
    "side": 8.192144,
    "Lhx": -0.367296,
    "Lhy": 0.312258,
    "Lhz": -0.083899,
    "Le": -22.631077,
    "Rhx": 0.377859,
    "Rhy": -0.246016,
    "Rhz": 0.052523,
    "Re": -20.749556,
    "az": -33.698251,
    "el": 27.442562,
    "face": -42.9,
    "grip": -78
  },
  "side": {
    "hip": 27,
    "yaw": 0,
    "lean": 9,
    "side": 0,
    "Lhx": -0.27,
    "Lhy": -0.18,
    "Lhz": 0.32,
    "Le": 0,
    "Rhx": 0.135,
    "Rhy": -0.18,
    "Rhz": 0.43,
    "Re": 0,
    "az": -13,
    "el": 57,
    "face": 6,
    "grip": -78
  }
};

const rad = Math.PI / 180;
export function ready38(mode, seconds, weight, yaw, raise) {
  const mix = mode === "low" ? 1 : mode === "side" ? 0 : sstep(.85, 1.4, seconds);
  const channel = k => lerp(poses.side[k], poses.low[k], mix);
  // Convert Studio (-Z forward, right +X) to the game's +Z forward, right -X.
  // Partial turn on a rushed clear. Full pose only when the player has time.

  const spine = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(channel("lean") * rad, yaw, channel("side") * rad, "YXZ"));
  const az = channel("az") * rad, el = channel("el") * rad;
  const rod = new THREE.Vector3(0, Math.sin(el), Math.cos(el))
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), -az).applyQuaternion(spine);
  return {
    weight, rod, yaw, raise,
    lateral: new THREE.Vector3(-1, 0, 0)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), -az).applyQuaternion(spine),
    roll: (channel("face") + channel("grip")) * rad,
    arm(s) {
      const id = s < 0 ? "R" : "L";
      const offset = new THREE.Vector3(-channel(id+"hx"), channel(id+"hy"), channel(id+"hz"))
        .applyQuaternion(spine);
      const pole = new THREE.Vector3(.72*s, -1, -.84).applyQuaternion(spine)
        .applyAxisAngle(offset.clone().normalize(), channel(id+"e") * rad);
      return { offset, pole };
    },
  };
}
