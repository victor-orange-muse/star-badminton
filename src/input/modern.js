export const tactics = ["后场", "网前", "进攻"];
export const lanes = ["左路", "中路", "右路"];

// CSS pixels. The two thresholds keep small thumb tremors from flipping lanes.
export function slideLane(dx, previous) {
  if (Math.abs(dx) >= 15) return Math.sign(dx);
  return previous * dx > 7 ? previous : 0;
}

// More travel than lane selection so a sideways swipe can drift slightly.
export function slideDepth(dy, previous = 0) {
  if (Math.abs(dy) >= 20) return Math.sign(dy);
  return previous * dy > 10 ? previous : 0;
}

export function modernPlan(index, side, held = false, depthStep = 0) {
  // Leave a margin inside the singles sidelines. The shot solver still adds scatter.
  return { modern: true, held, depthStep, x: side * 1.85, deep: 0, name: tactics[index] };
}

// Relative depth requests are added once to the final contact-specific target.
// Leave room at the baseline. A smash changes net clearance instead.
export function modernAim(plan, type, defense) {
  const step = plan.depthStep;
  const offset = { clear: [-0.95, 0.12], flatClear: [-0.9, 0.14], lift: [-0.85, 0.14],
    drop: [-0.24, 0.45], net: [-0.18, 0.36], drive: [-0.67, 0.44],
    push: plan.block ? [-0.46, 0.65] : [-0.85, 0.14], netKill: [-0.55, 0.68] };
  return {
    offset: step ? (offset[type]?.[step > 0 ? 1 : 0] ?? 0) : 0,
    vertical: step * 0.65,
    ceiling: step > 0 ? 6.50 : 6.34,
    zone: defense ? "guard" : null,
    slot: plan.held ? { lift: 1, push: 3, drive: 5 }[type] : null,
  };
}

// An omitted hold choice preserves automatic technique selection for Dynamic.
export function modernIntent(key, depth, contact, incoming, ctx, held) {
  const defense = incoming.type === "smash";
  const near = depth <= 1.55 || (depth < 2.85 && ctx === "net");
  const high = contact.z >= 1.9 && contact.rel >= -0.12 && contact.score >= 0.5;
  const fastDrop = near ? held === false : !held && high;
  const push = contact.z >= 1.55 && contact.rel >= 0 && contact.score >= 0.52;
  return {
    ctx: near ? "net" : "back",
    zMode: !held && !defense && (near ? push : high) ? "short" : "long",
    dropVariant: key === "x" && fastDrop ? "fast" : "slow",
  };
}

export function modernStroke(key, incoming, resolved, held) {
  const { cls } = resolved;
  if (incoming.type === "smash") {
    // Use the same three defensive strokes as the dedicated defense keys.
    const type = { z: "lift", x: "push", c: "drive" }[key];
    const names = held ? { z: "高挑", x: "卸力", c: "抽深" } : { z: "挑深", x: "挡网", c: "反抽" };
    return { cls, type, block: key === "x", reason: names[key], power: 0 };
  }
  const { type } = resolved;
  // Dynamic shares this resolver and supplies no hold choice.
  const heavy = held !== false && type === "smash" && cls.canHeavy && !cls.canPoint;
  const names = {
    flatClear: "平高", clear: "高远", lift: "挑球", net: resolved.crossNet ? "勾对角" : "放网",
    push: resolved.block || resolved.farBlock ? "挡网" : "推球", drive: "平抽",
    netKill: held == null ? "扑球" : held ? "重扑" : "点扑",
    drop: resolved.dropVariant === "fast" ? "快吊" : "慢吊", smash: heavy ? "重杀" : "点杀",
  };
  return { ...resolved, reason: names[type], power: heavy || (type === "netKill" && held !== false) ? 1 : 0 };
}
