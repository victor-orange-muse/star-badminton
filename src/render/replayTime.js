// Allocate the existing recap's slow-motion budget around real contacts.
// Integrate once in match time, then invert by wall time, independent of FPS.
export function replayClock({ start, end, speed }, contacts) {
  const span = end - start, duration = span / speed;
  if (!(span > 0 && speed > 0)) return () => ({ pos: end, speed: 1 });
  const count = Math.max(1, Math.ceil(span * 120));
  const dt = span / count;
  const times = new Float64Array(count + 1);
  const peaks = contacts.filter(t => start <= t && t <= end);
  for (let i = 1; i <= count; i++) {
    const t = start + (i - 0.5) * dt;
    let weight = 1;
    for (const hit of peaks) weight = Math.max(weight, 1 + 2.6 * Math.exp(-(((t - hit) / 0.155) ** 2)));
    times[i] = times[i-1] + weight;
  }
  const extra = (duration - span) / times[count];
  for (let i = 1; i <= count; i++) times[i] = i * dt + times[i] * extra;
  return seconds => {
    if (seconds >= duration) return { pos: end, speed };
    let lo = 0, hi = count;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= seconds) lo = mid;
      else hi = mid;
    }
    const rate = dt / (times[hi] - times[lo]);
    return { pos: start + lo * dt + (seconds - times[lo]) * rate, speed: rate };
  };
}

// Discard browser stalls instead of fast-forwarding. Land on the exact contact
// or ground frame before advancing. Do not turn missed time into a second jump.
export function advanceReplay({ pos, elapsed, delta, clock, rate, boundary, end }) {
  const dt = Math.min(0.1, Math.max(0, delta));
  const frame = clock ? clock(elapsed + dt) : { pos: Math.min(end, pos + dt * rate), speed: rate };
  if (boundary > pos && boundary < frame.pos && boundary < end) {
    const fraction = (boundary - pos) / (frame.pos - pos);
    return { pos: boundary, speed: frame.speed, elapsed: elapsed + dt * fraction };
  }
  return { pos: Math.max(pos, frame.pos), speed: frame.speed, elapsed: elapsed + dt };
}
