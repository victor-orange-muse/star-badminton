import { findHighlight, supportingMoment } from "./highlights.js";

// Choose a related drill from observed strokes. A practice feed is never the recorded shot.
export const drills = {
  "deep-clear": { label: "后场高远", hint: "退到底线附近，长按拉球回高远" },
  "net-shot": { label: "网前小球", hint: "提前上网，长按吊球轻放网前" },
  "short-high": { label: "高点击杀", hint: "抢到球下方，按住杀球蓄力，松手击球" },
  "serve-short": { label: "接短发", hint: "提前上网，试着把短发球挡回去" },
  "defense-block": { label: "接杀防守", hint: "看准来球，轻点挡网化解杀球" },
};

export function relatedDrill(shots) {
  const final = shots.at(-1);
  if (final?.hitter === "you" && final.type === "smash") return "short-high";
  const incoming = final?.hitter === "cpu" ? final : shots.at(-2);
  if (incoming?.hitter !== "cpu") return null;
  switch (incoming?.type) {
    case "serveShort": return "serve-short";
    case "smash": return "defense-block";
    case "clear": case "flatClear": case "serveFlick": case "lift": return "deep-clear";
    case "drop": case "net": return "net-shot";
    default: return null;
  }
}

// Cap retained motion history on phones. Always keep the last point and highlight.
// Eviction leaves a slot so a report index can never silently replay a different point.
export function createPointArchive(budget = 24 * 1024 * 1024) {
  const points = [];
  let bytes = 0, featured = null;
  return {
    reset() {
      points.length = 0;
      bytes = 0;
      featured = null;
    },
    featured() {
      return featured;
    },
    reel(limit = 5) {
      // Pick one passage per retained point. Real exchanges outrank a run of
      // unreturned serves, even if several exchanges have the same label.
      const candidates = points.filter(p => p.clip && p.pick)
        .sort((a,b) => b.pick.score - a.pick.score || Number(b === featured) - Number(a === featured) || b.index - a.index);
      const selected = [];
      while (selected.length < limit && candidates.length) {
        const best = candidates[0];
        const i = candidates.findIndex(p => !!p.moment === !!best.moment &&
          p.pick.score >= best.pick.score - 24 && !selected.some(s => s.pick.label === p.pick.label));
        selected.push(candidates.splice(Math.max(0, i), 1)[0]);
      }
      return selected.sort((a,b) => a.index - b.index)
        .map(({ index, clip, pick }) => ({ stage: "第 " + (index + 1) + " 分", index, clip, moment: pick }));
    },
    get(index) {
      return points[index];
    },
    add(clip, highlight) {
      const size = clip
        ? clip.poses.reduce((sum, pose) => sum + pose.values.byteLength, 0) +
          clip.list.reduce((sum, shot) => sum + shot.frames.length * 128, 0)
        : 0;
      const moment = clip && findHighlight(clip);
      const pick = moment ?? (clip && supportingMoment(clip));
      const point = { clip, size, drill: clip && relatedDrill(clip.list), index: points.length, moment, pick };
      points.push(point);
      if (moment && (!featured || moment.score > featured.moment.score)) featured = point;
      bytes += size;
      if (bytes <= budget) return;
      const evict = points.filter(p => p.clip)
        .sort((a,b) => (a.pick?.score ?? 0) - (b.pick?.score ?? 0));
      for (const point of evict) {
        if (bytes <= budget) break;
        if (!point.clip || point.clip === clip || point.clip === highlight || point === featured) continue;
        bytes -= point.size;
        point.clip = null;
      }
    },
  };
}
