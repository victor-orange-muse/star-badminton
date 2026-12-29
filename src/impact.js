// Presentation only. Use the resolved stroke rather than the button the player pressed.
// Speed is relative to the stroke: a fast net kill and a slow smash can share a speed.
const profiles = {
  //                label       km/h  weight  ms   kick
  heavy:      ["重杀",           350,  1.00,  28,  1.00],
  half:       ["半杀",           275,  0.79,  19,  0.46],
  point:      ["点杀",           235,  0.70,  15,  0.28],
  passive:    ["被动杀球",       200,  0.52,  11,  0.08],
  netKill:    ["扑杀",           145,  0.69,  16,  0.21],
  drive:      ["平抽",           195,  0.56,  11,  0.00],
  flatClear:  ["平高",           205,  0.62,  14,  0.00],
  clear:      ["高远",           190,  0.65,  16,  0.00],
  lift:       ["挑球",           125,  0.45,  10,  0.00],
  push:       ["推球",           110,  0.42,   9,  0.00],
  block:      ["挡网",            65,  0.31,   7,  0.00],
  cut:        ["切吊",           136,  0.39,   8,  0.00],
  drop:       ["吊球",            95,  0.30,   7,  0.00],
  net:        ["放网",            30,  0.20,   5,  0.00],
  serveShort: ["短发",            32,  0.23,   6,  0.00],
  serveFlick: ["长发",           110,  0.43,   9,  0.00],
};

function stroke({ type, smashClass, variant, slice38 }) {
  if (type === "smash") return smashClass || "point";
  if (variant === "block" || variant === "farBlock") return "block";
  if (type === "drop" && (slice38 || variant === "chopDrop")) return "cut";
  return type;
}

export function impactOf(shot) {
  const kind = stroke(shot);
  const [label, reference, weight, ms, recoil] = profiles[kind] || profiles.push;
  const speed = Number.isFinite(shot.speedKmh) ? shot.speedKmh : reference;
  const ratio = Math.max(0.45, Math.min(1.28, speed / reference));
  const clean = shot.quality === "perfect", weak = shot.quality === "weak";
  const far = shot.hitter === "cpu";
  const strength = (0.62 + 0.38 * ratio) * (weak ? 0.64 : clean ? 1.12 : 1);
  const energy = Math.min(1, weight * strength);
  return {
    kind, label, energy, clean, weak, far,
    duration: 0.065 + 0.074 * energy,
    kick: recoil * Math.min(1, strength) * (far ? 0.34 : 1),
    ms: far ? 0 : Math.min(32, Math.max(4, Math.round(ms * strength))),
    amplitude: Math.round(52 + 193 * energy),
  };
}

// One short impulse with a damped return, sampled in simulation time.
export function recoilAt(age, kick) {
  if (!kick || age < 0 || age >= 0.132) return 0;
  const t = age / 0.132;
  return kick * Math.sin(2 * Math.PI * t) * (1 - t) ** 2;
}
