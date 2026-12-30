import { lineReview } from "./lineReview.js";
import { COURT } from "../game/config/defaults.js";

// Replay frames store [time, court depth, height, speed, player depths..., x, player x...].
export function landingView(clip) {
  const f = clip.list.at(-1).frames.at(-1);
  const side = COURT.singlesHalf - Math.abs(f[6]);
  const back = COURT.halfLen - Math.abs(f[1]);
  const x = Math.sign(f[6]) || 1, z = Math.sign(f[1]) || 1;
  return {
    close: f[2] < 0.12 && Math.abs(Math.min(side, back)) <= 0.35,
    // Look along the nearest painted line, slightly outside it so the cork
    // and the stripe stay distinguishable. Keep the lens beyond the court.
    position: back < side
      ? [7.2 * x, 1.1, z * (COURT.halfLen + 0.65)]
      : [x * (COURT.singlesHalf + 0.62), 1.05, z * 10.4],
  };
}

function actionAngle(shot) {
  const hit = shot.frames[0], end = shot.frames.at(-1);
  if (shot.netFault || shot.type === "netKill") return "net";
  if (shot.diving || (shot.z < 0.48 && shot.stretch > 0.7)) return "save";
  if (shot.smash) return "court";
  if (Math.abs(end[1]) < 1.65 ||
      (Math.abs(hit[1]) < 1.85 && hit[2] < 1.8 && Math.abs(end[1]) < 3)) return "net";
  if (shot.hitter === "you" && Math.abs(hit[6]) > 1.2) return hit[6] < 0 ? "right" : "left";
  return "follow";
}

// Keep the attack and its immediate block together, even when the highlight
// was tagged on the defender's contact. Use a low angle for a diving reply.
function exchangeStart(list, index) {
  const focus = list[index];
  let key = index;
  const previous = list[key - 1];
  if ((previous?.smash || previous?.type === "netKill") && !focus.netFault &&
      !focus.smash && focus.type !== "netKill" && focus.start - previous.start < 0.55) key--;
  return key;
}

function exchangeAngle(list, key) {
  const hit = list[key], reply = list[key + 1];
  if ((hit.smash || hit.type === "netKill") && reply && reply.start - hit.start < 0.55 &&
      !reply.netFault && (reply.diving || reply.z < 0.55)) return "save";
  return actionAngle(hit);
}

// Move the cut into open flight. Never cut through the wind-up, contact or
// first part of a response, even if several exchanges are very close together.
function leadIn(list, index, latest = Infinity) {
  let at = Math.min(list[index].start - 0.65, latest);
  for (let i = index - 1; i >= 0 && list[i].start >= at - 0.32; i--) {
    if (list[i].start < at + 0.32) at = list[i].start - 0.34;
  }
  return Math.max(0, at);
}

export function replayCuts(clip, focus = clip.list.at(-1), window = null) {
  const { list } = clip;
  const last = list.at(-1);
  const flightEnd = clip.flightEnd ?? clip.duration;
  const start = window?.start ?? 0, end = window?.end ?? clip.duration;
  const speed = window?.speed ?? 1;
  const hold = Math.max(0.65, 1.15 * speed);
  const key = exchangeStart(list, Math.max(0, list.indexOf(focus)));
  const angle = exchangeAngle(list, key);

  // Build a continuous wide opening, then hold the key exchange through the
  // reply. A short recap starts on the action lens rather than a flash of rear.
  const at = leadIn(list, key, end - hold);
  const cuts = [];
  if (at - start >= hold && end - at >= hold) cuts.push({ at: start, angle: "rear" });
  const action = { at: cuts.length ? at : start, angle };
  if (window?.alternate) action.alternate = true;
  cuts.push(action);

  // When watching a full rally from the start, show earlier attacks too.
  // Leave a full wide shot between separate attacks.
  if (cuts.length > 1) {
    const main = cuts.pop();
    for (let i = 0; i < key; i++) {
      if (!list[i].smash) continue;
      const hit = leadIn(list, i);
      const out = list[i + 2]?.start;
      if (hit - cuts.at(-1).at < hold || !out || main.at - out < hold) continue;
      if (out - list[i + 1].start < 0.85) continue;
      const back = out - 0.4;
      if (back - hit < hold) continue;
      cuts.push({ at: hit, angle: exchangeAngle(list, i) }, { at: back, angle: "rear" });
    }
    cuts.push(main);
  }

  // Give an extended rally back to the main camera only after the reply.
  for (let i = key + 2; i < list.length; i++) {
    const back = list[i].start - 0.4;
    if (back > end - hold) break;
    if (list[i].start - list[i - 1].start >= 0.85 && back - cuts.at(-1).at >= hold) {
      cuts.push({ at: back, angle: "rear" });
      break;
    }
  }

  // Only show the line when the selected passage actually includes landing.
  const line = flightEnd - 0.32;
  if (end >= flightEnd && !last.netFault && flightEnd - last.start >= 0.72 &&
      line - cuts.at(-1).at >= hold && end - line >= 0.3 && landingView(clip).close)
    cuts.push({ at: line, angle: "line" });
  return cuts;
}

// Keep the exact boundaries with the lens. A camera can then frame a complete
// shot once, without chasing the shuttle or depending on the last viewed frame.
export function directReplay(clip, focus, window, reducedMotion) {
  const cuts = reducedMotion ? [{ at: window?.start ?? 0, angle: "rear" }] : replayCuts(clip, focus, window);
  return cuts.map((cut, i) => {
    const end = cuts[i + 1]?.at ?? window?.end ?? clip.duration;
    const shot = { ...cut, end, recap: !!window };
    // Inspect only this shot's recorded arc. A later lift must never affect
    // an earlier angle, even when the viewer seeks backwards.
    if (cut.angle === "follow" && clip.list.some(s =>
      s.frames.some(f => f[0] >= cut.at && f[0] <= end && f[2] >= 4.8))) shot.high = true;
    return shot;
  });
}

// Include the approach and the response, then stop before unrelated play.
export function matchReplayWindow(clip, moment) {
  const focus = moment ? clip.list[moment.focus] : clip.list.at(-1);
  let through = moment?.through;
  if (through != null && clip.list[through + 1] && exchangeStart(clip.list, through + 1) === through)
    through++;
  const next = moment && clip.list[through + 1];
  const lead = moment?.label === "多拍相持" ? clip.list[Math.max(0, moment.focus - 2)]
    : moment ? clip.list[exchangeStart(clip.list, moment.focus)] : focus;
  const approach = Math.max(0, lead.start - (moment ? 0.65 : 1.25));
  // Include the serve on a short exchange. If a finish is only one response
  // away, show it instead of cutting on the wind-up of that response.
  const start = moment && clip.ground && approach < 0.58 ? 0 : approach;
  const finish = next && next === clip.list.at(-1) && clip.ground && clip.flightEnd > next.start &&
    clip.duration - next.start < 1.9 && clip.duration - start <= 6;
  const end = next && !finish ? Math.min(clip.duration, next.start) : clip.duration;
  const speed = Math.min(1, Math.max(0.25, (end - start) / 4.8));
  return { start, end, speed };
}

// Decide when the reel is built. Navigating back to a clip must reproduce
// its exact camera, with no playback counters or random cuts.
export function reelWindow(clip, moment, previous) {
  const key = exchangeStart(clip.list, moment?.focus ?? clip.list.length - 1);
  const angle = exchangeAngle(clip.list, key);
  const alternate = previous?.angle === angle && !previous.alternate;
  const window = matchReplayWindow(clip, moment);
  const contacts = [clip.list[key].start];
  const reply = clip.list[key + 1];
  if (reply && exchangeStart(clip.list, key + 1) === key) contacts.push(reply.start);
  const last = moment && clip.list[moment.through]?.start;
  if (last != null && !contacts.includes(last)) contacts.push(last);
  return { ...window, angle, alternate, contacts };
}

// The second look is part of the same highlight. It never consumes a slot
// in the archive and cannot reach into a later, unrelated point.
export function secondLook(clip, moment, window, reduced) {
  if (reduced || !moment || !clip.poses?.length) return null;
  const { list, flightEnd } = clip;
  let hit = list[moment.focus];
  if (window.end >= flightEnd && lineReview(clip)?.near) {
    const start = Math.max(window.start, flightEnd - 0.22);
    const end = Math.min(window.end, flightEnd + 0.21);
    if (end - start >= 0.24) return {
      start, end, speed: (end - start) / 1.92, contacts: [flightEnd],
      shot: { angle: "line", at: start, end, recap: true, name: "落线特写" },
    };
  }
  if (!hit || hit.type.startsWith("serve") || moment.score < 35) return null;
  const reply = list[moment.focus + 1];
  const rescue = reply && reply.start < window.end && (reply.diving || reply.z < 0.55);
  if (rescue && (hit.smash || hit.type === "netKill")) hit = reply;
  else if (moment.label === "多拍相持" || moment.label === "网前斗球") hit = list[moment.through];
  if (!hit?.hitter || hit.netFault || hit.start < window.start || hit.start >= window.end) return null;
  const save = hit.diving || hit.z < 0.55;
  const net = hit.type === "net" || hit.type === "netKill";
  const start = Math.max(window.start, hit.start - (hit.smash ? 0.33 : 0.25));
  const end = Math.min(window.end, hit.frames.at(-1)[0], hit.start + (save ? 0.24 : 0.17));
  if (end - start < 0.22 || hit.start - start < 0.09 || end - hit.start < 0.04) return null;
  const name = save ? "低位救球" : net ? "网前触拍" : hit.smash ? "杀球触拍" : "击球特写";
  return {
    start, end, speed: (end - start) / (save ? 2.12 : 1.92), contacts: [hit.start],
    shot: { angle: save ? "save" : net ? "net" : "court", at: start, end, recap: true, hit, name },
  };
}

export function replayShot(cuts, time) {
  let i = cuts.length - 1;
  while (i > 0 && time < cuts[i].at) i--;
  return cuts[i];
}

export function replayAngle(cuts, time) {
  return replayShot(cuts, time).angle;
}
