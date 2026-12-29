import { clamp } from "../game/math.js";

// Radius-relative thresholds keep the same feel on a resized stick. The smaller
// release threshold prevents tiny tremors from repeatedly giving up control.
export function stickVector(x, y, active, quick) {
  const radius = Math.hypot(x, y);
  const engage = quick ? 0.125 : 0.2;
  const rest = engage * 0.64;
  if (radius < (active ? rest : engage)) return { x: 0, y: 0 };
  const fraction = clamp((radius - rest) / ((quick ? 0.78 : 0.96) - rest), 0, 1);
  const scale = (0.1 + 0.9 * fraction * (0.76 + 0.24 * fraction)) / radius;
  return { x: x * scale, y: y * scale };
}

// A diagonal drag keeps the current choice until the other axis clearly wins.
export function flickIntent(dx, dy, current, threshold) {
  const x = Math.abs(dx), y = Math.abs(dy);
  if (Math.max(x, y) < threshold * (current === "auto" ? 1 : 0.60)) return "auto";
  const horizontal = current === "left" || current === "right";
  const ratio = current === "auto" ? 1 : horizontal ? 0.78 : 1.28;
  if (x > y * ratio) return dx < 0 ? "left" : "right";
  return dy > 0 ? "deep" : "short";
}
