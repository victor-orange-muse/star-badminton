import { sstep } from "./math.js";
import { autoPosition, interceptRoute } from "./dynamic.js";

// One decision per incoming flight, with a fresh reach estimate after steering.
// Leave the final adjustment on long diagonals to the player.
const flights = new WeakMap();
const assistLevels = {
  easy: { pace: 1, reaction: 0, recover: 0.98 },
  balanced: { pace: 0.78, reaction: 0.064, recover: 0.72 },
  manual: { pace: 0, reaction: 0, recover: 0 },
};

export function dynamicStep(shot, actor, speed, level, x, y, drag, dt) {
  const config = assistLevels[level] || assistLevels.balanced;
  const incoming = shot.hitter === "cpu" && shot.fault !== "net";
  const age = shot.t * shot.dur;
  let state = flights.get(shot);
  if (!state || state.config !== config) {
    state = { config, manual: false, release: -1, dash: false, route: null, cushion: 0 };
    flights.set(shot, state);
  }
  const mag = Math.hypot(x, y);
  const steering = mag > 0.08 || drag;
  const wasManual = state.manual;
  state.manual = steering;
  if (!steering && wasManual) state.release = age;

  if (!state.route || steering !== wasManual) {
    const pace = steering || !config.pace ? 1 : config.pace;
    state.route = incoming
      ? interceptRoute(shot, actor, speed * pace, {
        replan: true,
        coverNet: level === "balanced" && !steering && state.release < 0,
      })
      : autoPosition(shot, actor, speed);
    const distance = Math.hypot(state.route.x - actor.x, state.route.y - actor.y);
    state.cushion = level !== "balanced" ? 0 : incoming
      ? 1.85 * sstep(2.35, 5.45, distance)
      : 0.5 * sstep(1.25, 3.7, distance);
  }
  const route = state.route;
  const dx = route.x - actor.x, dy = route.y - actor.y;
  const gap = Math.hypot(dx, dy);
  const remaining = incoming ? (route.t - shot.t) * shot.dur : Infinity;
  const tight = incoming && gap > speed * Math.max(0, remaining - 0.09);
  const steer = steering && !drag;
  const alignment = steer && gap > 0.001 ? (x * dx + y * dy) / (gap * mag) : 0;
  const result = { x, y, dash: false, auto: false, hint: "" };

  // A committed early run can spend the normal dash. A lateral correction,
  // retreat from the shuttle, or small stick adjustment never spends it.
  if (steering) {
    result.hint = "手动抢位";
    if (incoming && alignment > 0.64 && gap > 0.14) {
      const align = 0.2 * sstep(1.3, 0.4, gap) * sstep(0.64, 0.92, alignment);
      const ax = x * (1 - align) + dx / gap * mag * align;
      const ay = y * (1 - align) + dy / gap * mag * align;
      const scale = mag / Math.hypot(ax, ay);
      result.x = ax * scale;
      result.y = ay * scale;
      result.dash = level !== "manual" && mag > 0.85 && alignment > 0.84 && gap > 1.35 &&
        remaining > 0 && gap > speed * Math.max(0, remaining - 0.16);
    }
  } else if (config.pace) {
    const afterRelease = age - state.release;
    const urgent = incoming && remaining < 0.32;
    const resume = state.release < 0 ? 1 : sstep(urgent ? 0.025 : 0.10, urgent ? 0.08 : 0.21, afterRelease);
    const reaction = config.reaction * (shot.type === "smash" ? 0.55 : 1);
    const start = level === "easy" ? 1 : sstep(reaction, reaction + 0.075, age + dt);
    const approach = gap - state.cushion;
    const canMove = approach > (incoming ? 0.09 : 0.19) && start * resume > 0;
    const pace = incoming ? config.pace : config.recover;
    result.hint = incoming
      ? (level === "balanced" && gap > 0.95 && (state.cushion > 0.56 || tight) ? "摇杆抢位" : gap < 0.25 ? "已到位" : "辅助跟球")
      : "自动回位";
    if (canMove) {
      result.auto = true;
      result.x = dx / gap;
      result.y = dy / gap;
      // moveActor already brakes as the target gets close. Move the stopping
      // point instead of reducing speed twice on the last step.
      result.target = state.cushion ? {
        x: route.x - result.x * state.cushion,
        y: route.y - result.y * state.cushion,
      } : route;
      result.pace = pace * start * resume;
      result.dash = level === "easy" && tight && gap > 1.35;
    }
  } else result.hint = "摇杆跑位";

  if (result.hint === "摇杆抢位") result.bearing = Math.round(Math.atan2(dx, -dy) * 180 / Math.PI);
  result.dash = result.dash && !state.dash && actor.cool36 <= 0 && actor.jumpT < 0 && actor.stunT <= 0.05;
  if (result.dash) state.dash = true;
  return result;
}
