// Use sustained frame intervals, not the mean of instantaneous FPS. A lone
// asset upload or the first frame after a tab switch should not blur the court.
export function frameBudget() {
  let time = 0, frames = 0, slow = 0, healthy = 0, cooldown = 0;
  return (dt, ratio, canRestore) => {
    if (!(dt > 0) || dt > 0.15) {
      time = frames = slow = healthy = 0;
      return ratio;
    }
    cooldown = Math.max(0, cooldown - dt);
    time += dt;
    frames++;
    if (dt > 0.023) slow++;
    if (time < 0.8 || frames < 10) return ratio;
    const mean = time / frames, late = slow / frames;
    const busy = late > 0.36 || mean > 0.026;
    healthy = mean < 0.0178 && late < 0.05 ? healthy + time : 0;
    time = frames = slow = 0;
    if (cooldown > 0) return ratio;
    if (busy && ratio > 1) {
      cooldown = 1.2;
      return Math.max(1, ratio - 0.25);
    }
    if (canRestore && healthy > 5 && ratio < 1.5) {
      cooldown = 2;
      healthy = 0;
      return Math.min(1.5, ratio + 0.25);
    }
    return ratio;
  };
}
