import { clamp, sstep } from "../game/math.js";

// The rear master has a fixed position. Plan one smooth, baseline-anchored
// pull-back for the flight, using the actual projection rather than world height.
// The table contains only crop amounts. No flight or player data is changed.
const rate = 60;
export const baselineAnchor = 0.74;
export function clearCrop(y, ceiling) {
  const excess = y - ceiling;
  if (excess <= -0.14) return 0;
  return (excess < 0.14 ? (excess + 0.14) ** 2 / 0.56 : excess) / (y + baselineAnchor);
}

export function planClear(shot, ceiling, projectY) {
  const { path, dur } = shot;
  const length = Math.ceil(dur * rate) + 1;
  const need = new Float32Array(length);
  let peak = 0;
  for (const p of path) {
    const amount = clearCrop(projectY(p), ceiling);
    if (!amount) continue;
    const i = clamp(Math.round(p.t * rate), 0, length - 1);
    need[i] = Math.max(need[i], amount);
    peak = Math.max(peak, amount);
  }
  if (!peak) return null;
  const crop = new Float32Array(length);
  const lead = Math.round(rate * 0.32), release = Math.round(rate * 0.24);
  for (let i = 0; i < length; i++) {
    if (!need[i]) continue;
    // Adjacent envelopes overlap at the apex. Never start the next zoom
    // before contact, or hold the last one after the flight has ended.
    for (let j = Math.max(0, i - lead); j <= Math.min(length - 1, i + release); j++) {
      const span = j < i ? Math.min(lead, i) : Math.min(release, length - 1 - i);
      const weight = j === i ? 1 : 1 - sstep(0, span, Math.abs(i - j));
      crop[j] = Math.max(crop[j], weight * need[i]);
    }
  }
  // Smooth sample rounding without lag. A symmetric filter preserves the
  // apex time, and its radius shrinks to zero at either end of the shot.
  for (let i = 0; i < length; i++) {
    const r = Math.min(5, i, length - 1 - i);
    let sum = 0;
    for (let j = -r; j <= r; j++) sum += crop[i + j] * (r + 1 - Math.abs(j));
    need[i] = sum / ((r + 1) ** 2);
  }
  return need;
}

export function cropAt(plan, time) {
  if (!plan) return 0;
  const frame = clamp(time * rate, 0, plan.length - 1);
  const i = Math.floor(frame);
  return plan[i] + ((plan[i + 1] ?? plan[i]) - plan[i]) * (frame - i);
}

// A short point is already releasing when a long one settles on the line.
// Time comes from the simulation, so pause, refresh rate and repeated draws
// cannot make the lens creep. A skip goes straight to the master.
export function finishWeight(duration, remaining) {
  if (!(duration > 0 && remaining > 0 && remaining < duration)) return 0;
  const age = duration - remaining;
  const enter = Math.min(0.73, duration * 0.47);
  const leave = Math.min(0.63, duration * 0.40);
  return sstep(0.025, enter, age) * sstep(0, leave, remaining);
}
