import { COURT } from "../game/config/defaults.js";

// Replay frames store [time, court depth, height, speed, player depths..., x, player x...].
export function landingView(clip) {
  const f = clip.list.at(-1).frames.at(-1);
  const side = Math.abs(Math.abs(f[6]) - COURT.singlesHalf);
  const back = Math.abs(Math.abs(f[1]) - COURT.halfLen);
  const x = Math.sign(f[6]) || 1, z = Math.sign(f[1]) || 1;
  return {
    close: f[2] < 0.12 && Math.min(side, back) <= 0.35,
    // Look along the nearest painted line, slightly outside it so the cork
    // and the stripe stay distinguishable. Keep the lens beyond the court.
    position: back < side
      ? [7.2 * x, 1.1, z * (COURT.halfLen + 0.65)]
      : [x * (COURT.singlesHalf + 0.62), 1.05, z * 10.4],
  };
}

// Build the edit from recorded time, never playback speed or previous frames.
// A highlight may be a defended smash several strokes before the point ends.
export function replayCuts(clip, focus = clip.list.at(-1)) {
  const last = clip.list.at(-1);
  const flightEnd = clip.flightEnd ?? clip.duration;
  const previous = clip.list.at(-2);
  // A fast block is part of the attack. Don't start the replay looking at
  // the defender when the smash is still inside the lead-in.
  if (focus === last && !last.netFault && !last.smash && previous?.smash && last.start - previous.start < 0.55)
    focus = previous;
  const hit = focus.frames[0], end = focus.frames.at(-1);
  const nearNet = Math.abs(end[1]) < 1.65 ||
    (Math.abs(hit[1]) < 1.85 && hit[2] < 1.8 && Math.abs(end[1]) < 3);
  const corner = hit[6] < 0 ? "right" : "left";
  // Stay on the spectator side of the court. Reverse is a manual lens only.
  let angle = focus.hitter === "you" && Math.abs(hit[6]) > 1.2 ? corner : "follow";
  if (focus.netFault || (nearNet && !focus.smash)) angle = "net";
  else if (focus.smash) angle = "court";
  const start = Math.max(0, focus.start - 0.65);
  const cuts = start > 0.35 ? [{ at: 0, angle: "rear" }] : [];
  cuts.push({ at: cuts.length ? start : 0, angle });
  if (focus !== last && flightEnd - end[0] > 0.65) {
    const at = end[0] + 0.16;
    if (at - cuts.at(-1).at >= 0.4) cuts.push({ at, angle: "rear" });
  }
  // Do not interrupt a short smash, a net incident, or another contact.
  if (!last.netFault && last.frames.at(-1)[0] - last.start >= 0.62 && landingView(clip).close) {
    const at = flightEnd - 0.32;
    if (at - cuts.at(-1).at >= 0.4) cuts.push({ at, angle: "line" });
  }
  return cuts;
}

// Include the approach and the response, then stop before unrelated play.
export function matchReplayWindow(clip, moment) {
  const focus = moment ? clip.list[moment.focus] : clip.list.at(-1);
  const next = moment && clip.list[moment.through + 1];
  const start = Math.max(0, focus.start - (moment ? 0.65 : 1.25));
  const end = next ? next.start : clip.duration;
  const speed = Math.min(1, Math.max(0.25, (end - start) / 4.8));
  return { start, end, speed };
}

export function replayAngle(cuts, time) {
  let i = cuts.length - 1;
  while (i > 0 && time < cuts[i].at) i--;
  return cuts[i].angle;
}
