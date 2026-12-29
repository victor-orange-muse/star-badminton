import { COURT } from "../../game/config/defaults.js";

// Rank actual exchanges, not predicted shots. A return proves the preceding
// shot was playable. The final hit counts only if its hitter won the point.
export function findHighlight({ list, winner }) {
  if (!winner || !list.length) return null;
  const last = list.length - 1;
  const valid = list[last].hitter === winner ? last : last - 1;
  let pick = null;
  function offer(score, label, focus, through = focus) {
    // Extra exchanges break close ties, but cannot outweigh a difficult save.
    score += Math.min(8, valid) + (through === last ? 4 : 0);
    if (!pick || score > pick.score) pick = { score, label, focus, through };
  }
  for (let i = 0; i <= valid; i++) {
    const s = list[i];
    if (!s.hitter || s.type.startsWith("serve")) continue;
    const previous = list[i - 1];
    const reply = i < valid ? list[i + 1] : null;
    const speedBonus = Math.min(10, (s.speed || 0) / 40);
    if (s.type === "netKill" && reply) {
      offer(reply.diving || reply.z < 0.55 ? 94 : 77, "扑杀救险", i, i + 1);
    }
    if (s.smash && reply) {
      const counter = reply.type === "drive" || reply.smash || i + 1 === last;
      const save = reply.diving || reply.z < 0.55;
      offer((save ? 90 : counter ? 79 : 65) + speedBonus,
        save ? "极限接杀" : counter ? "接杀反击" : "攻防转换", i, i + 1);
    }
    if (s.smash && i + 1 === last && !reply) offer(50 + speedBonus, "杀球施压", i);
    if (s.diving || (s.z < 0.48 && s.stretch > 0.7)) {
      offer(86, "极限救球", i, reply ? i + 1 : i);
    }
    if (s.type === "net" && previous?.type === "net") {
      offer(s.crossNet || s.netRoll ? 76 : 61, "网前斗球", i - 1, i);
    }
    if (i !== last) continue;
    const frame = s.frames.at(-1);
    const margin = Math.min(COURT.singlesHalf - Math.abs(frame[6]), COURT.halfLen - Math.abs(frame[1]));
    if (margin >= 0 && margin <= 0.12) offer(62, margin <= 0.04 + 1e-8 ? "压线得分" : "近线得分", i);
    if (s.smash) offer((s.jumping ? 64 : 51) + speedBonus, s.jumping ? "跳杀得分" : "杀球得分", i);
    if (s.type === "netKill") offer(72 + speedBonus, "网前扑杀", i);
    if (s.type === "net" || s.type === "drop") {
      offer(s.netRoll || s.crossNet ? 63 : 40, s.netRoll ? "滚网得分" : s.crossNet ? "勾对角" : "轻放得分", i);
    }
  }
  if (valid >= 5) {
    // Prefer a sustained four-shot exchange. Slightly favour the finish on ties.
    let through = valid, interval = Infinity;
    for (let i = 4; i <= valid; i++) {
      const span = list[i].start - list[i - 3].start;
      if (span <= interval) { through = i; interval = span; }
    }
    offer(48 + Math.min(17, (valid - 5) * 2), "多拍相持", through - 1, through);
  }
  return pick;
}
