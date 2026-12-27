import { COURT } from "../game/config/defaults.js";
import { clamp, lerp, sstep } from "../game/math.js";

export const classicSettings = { sensitivity: 100, deadZone: 5, showAim: true, legacyTraining: false };

// Slot order is U/J, I/K, O/L. Vertical ranges are measured from the net.
// They express the player's intent. Reach, pressure and scatter are applied later.
const strokes = {
  back: [
    ["平高", "flatClear", 4.15, 6.4, 6.85],
    ["高远", "clear", 4.65, 6.55, 6.85],
    ["快吊", "drop", 0.9, 1.99, 3.8],
    ["慢吊", "drop", 0.38, 1.04, 2.65],
    ["点杀", "smash", 3.65, 4.95, 6.65],
    ["重杀", "smash", 3.95, 5.65, 6.75],
  ],
  net: [
    ["推球", "push", 3.7, 6.25, 6.8],
    ["挑球", "lift", 4.25, 6.4, 6.85],
    ["挡网", "push", 0.85, 2.05, 3.6],
    ["放网", "net", 0.24, 0.65, 1.95],
    ["点扑", "netKill", 0.8, 2.4, 4.3],
    ["重扑", "netKill", 1.1, 3.1, 5.3],
  ],
  guard: [
    ["挑深", "lift", 4.35, 6.4, 6.85],
    ["高挑", "lift", 3.75, 5.8, 6.6],
    ["挡网", "push", 1.05, 2.55, 4.05],
    ["卸力", "push", 0.55, 1.5, 2.85],
    ["反抽", "drive", 3.5, 5.15, 6.45],
    ["抽深", "drive", 4.3, 6.05, 6.82],
  ],
};
const serves = [
  ["发长", "serveFlick", 4.8, 6.2, 6.56],
  ["发短", "serveShort", 2.09, 2.3, 3.55],
];

export function classicLabels(zone) {
  return strokes[zone].map(([name]) => name);
}

const travelAtDefault = 52;
const edgeGap = 4;
export const classicEdgeRoom = travelAtDefault + classicSettings.deadZone + edgeGap;
const fullTravel = settings => travelAtDefault * 100 / settings.sensitivity;
const usableTravel = (room, settings) => Math.max(14, room - settings.deadZone - edgeGap);

export function stickAxis(distance, room, settings = classicSettings) {
  const travel = Math.min(fullTravel(settings), usableTravel(room, settings));
  if (Math.abs(distance) <= settings.deadZone) return 0;
  return Math.sign(distance) * Math.min(1, (Math.abs(distance) - settings.deadZone) / travel);
}

// Both directions share the shorter runway. Keep normal sensitivity for
// small adjustments, then bring the sideline within reach near the edge.
export function lateralAim(dx, room, settings = classicSettings) {
  const travel = fullTravel(settings);
  const available = Math.min(travel, usableTravel(room, settings));
  const moved = clamp(Math.abs(dx) - settings.deadZone, 0, available);
  const precision = Math.min(22, available * 0.78);
  const extra = (1 - available / travel) * sstep(precision, available, moved);
  return Math.sign(dx) * (moved / travel + extra);
}

export function aimPointer(h, e) {
  const dx = e.clientX - h.startX, dy = h.startY - e.clientY;
  h.u = h.legacyAim
    ? stickAxis(dx, dx < 0 ? h.startX : innerWidth - h.startX)
    : lateralAim(dx, Math.min(h.startX, innerWidth - h.startX));
  h.v = stickAxis(dy, dy > 0 ? h.startY : innerHeight - h.startY);
  if (h.legacyAim || h.serveSide || h.v <= 0) return;
  // A clear starts just 15 cm from the baseline. Give small upward
  // corrections more travel without clipping full extension or scatter.
  const [, type, , base] = strokes[h.zone][h.fixed];
  if (type === "clear") h.v **= 3;
  else if (base >= 6) h.v **= 2;
}

// A single tap should reach a useful lane regardless of keyboard repeat rate.
// Long clears and defensive drives already travel close to the baseline.
export function aimClassicKey(h, direction) {
  if (direction === "left" || direction === "right") {
    h.u = direction === "left" ? -0.68 : 0.68;
  } else {
    const stroke = h.serveSide ? serves[h.index] : strokes[h.zone][h.fixed];
    h.v = direction === "down" ? -0.45 : stroke[3] >= 6 ? 0.15 : 0.45;
  }
}

// Each key press nudges the aim. Holding continues the motion until the arrow
// is released, at which point that coordinate stays put until the stroke.
export function aimKeyboard(h, x, y, now) {
  const dt = (now - (h.lastAim ?? now)) / 1000;
  const travel = dt * 2.6 * classicSettings.sensitivity / 100;
  const next = (value, previous, direction) =>
    clamp(value + (previous || 0) * travel + (direction && previous !== direction ? direction * 0.095 : 0), -1, 1);
  h.u = next(h.u, h.dx, x);
  h.v = next(h.v, h.dy, y);
  h.dx = x;
  h.dy = y;
  h.lastAim = now;
}

export function classicTarget(h) {
  const { zone, fixed, u, v, serveSide } = h;
  const [name, type, shallow, base, deep] = serveSide ? serves[h.index] : strokes[zone][fixed];
  const depth = v > 0 ? lerp(base, deep, v) : lerp(base, shallow, -v);
  // Flip the service box, not the stick. Moving right always increases court X.
  const x = serveSide ? serveSide * 1.28 + u * 1.14 : (COURT.singlesHalf + 0.1) * u;
  return { name, type, x, depth, offset: depth - base };
}

export function classicPlan(h) {
  const { name, type, x, depth, offset } = classicTarget(h);
  // Keep the old shallow/normal/deep switches neutral. Precision is applied
  // once, after contact costs, without switching a chosen stroke to another one.
  return {
    ctx: h.ctx, name, type, x, deep: 0,
    classic: { depth, offset, vertical: h.v, slot: h.fixed, zone: h.zone },
    block: h.zone === "guard" && h.fixed === 2,
    far: (h.zone === "net" && h.fixed === 2) || (h.zone === "guard" && h.fixed === 3),
    fast: h.zone === "back" && h.fixed === 2,
    wind29: h.fixed === 5 && h.zone !== "guard" ? 1 : 0,
  };
}
