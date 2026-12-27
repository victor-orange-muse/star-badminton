export const tactics = ["后场", "网前", "进攻"];
export const lanes = ["左路", "中路", "右路"];

// CSS pixels. The two thresholds keep small thumb tremors from flipping lanes.
export function slideLane(dx, previous) {
  if (Math.abs(dx) >= 15) return Math.sign(dx);
  return previous * dx > 7 ? previous : 0;
}

export function modernPlan(index, side) {
  // Leave a margin inside the singles sidelines. The shot solver still adds scatter.
  return { modern: true, x: side * 1.85, deep: 0, name: tactics[index] };
}

// The lane survives buffering, the stroke depends on the actual point of contact.
export function modernIntent(key, depth, contact, incoming, ctx) {
  const defense = incoming.type === "smash";
  const near = depth <= 1.55 || (depth < 2.85 && ctx === "net");
  const high = contact.z >= 1.9 && contact.rel >= -0.12 && contact.score >= 0.5;
  const push = contact.z >= 1.55 && contact.rel >= 0 && contact.score >= 0.52;
  return {
    ctx: near ? "net" : "back",
    zMode: !defense && (near ? push : high) ? "short" : "long",
    dropVariant: key === "x" && !near && high ? "fast" : "slow",
  };
}

export function modernStroke(key, incoming, resolved) {
  const { cls } = resolved;
  if (incoming.type === "smash") {
    // Use the same three defensive strokes as the dedicated defense keys.
    const type = { z: "lift", x: "push", c: "drive" }[key];
    return { cls, type, block: key === "x", reason: { z: "挑深", x: "挡网", c: "反抽" }[key], power: 0 };
  }
  const { type } = resolved;
  const heavy = type === "smash" && cls.canHeavy && !cls.canPoint;
  const names = {
    flatClear: "平高", clear: "高远", lift: "挑球", net: resolved.crossNet ? "勾对角" : "放网",
    push: resolved.block ? "挡网" : "推球", drive: "平抽", netKill: "扑球",
    drop: resolved.dropVariant === "fast" ? "快吊" : "慢吊", smash: heavy ? "重杀" : "点杀",
  };
  return { ...resolved, reason: names[type], power: heavy || type === "netKill" ? 1 : 0 };
}
