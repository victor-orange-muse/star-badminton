import { onMatchEvent } from "./events.js";

function side() {
  return { shots: 0, fastest: 0, smashes: 0, faults: 0 };
}

// A stroke includes the serve. Only completed points count toward the longest rally.
export function createMatchReport() {
  const report = {};
  let strokes, lastShot;
  function reset() {
    Object.assign(report, { you: side(), cpu: side(), points: [], longest: 0 });
    strokes = 0;
    lastShot = null;
  }
  reset();
  const subscriptions = [
    onMatchEvent("match:start", reset),
    onMatchEvent("shot", ({ hitter, type, name, kmh }) => {
      const player = report[hitter];
      strokes++;
      lastShot = name;
      player.shots++;
      player.fastest = Math.max(player.fastest, Math.round(kmh));
      if (type === "smash") player.smashes++;
    }),
    onMatchEvent("point", ({ winner, reason, fault, you, cpu }) => {
      if (fault) report[winner === "you" ? "cpu" : "you"].faults++;
      report.points.push({ winner, reason, you, cpu, strokes, lastShot });
      report.longest = Math.max(report.longest, strokes);
      strokes = 0;
      lastShot = null;
    }),
  ];
  return { report, dispose: () => subscriptions.forEach((unsubscribe) => unsubscribe()) };
}
