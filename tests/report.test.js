import { test } from "node:test";
import assert from "node:assert/strict";
import { createMatchReport } from "../src/game/report.js";
import { emitMatchEvent } from "../src/game/events.js";

test("双方击球、最长回合、失误归属、重开与取消监听", () => {
  const { report, dispose } = createMatchReport();
  emitMatchEvent("match:start");
  emitMatchEvent("shot", { hitter: "you", type: "serveShort", kmh: 49.8 });
  emitMatchEvent("shot", { hitter: "cpu", type: "smash", kmh: 361.7 });
  emitMatchEvent("point", { winner: "you", fault: "net", you: 1, cpu: 0 });
  emitMatchEvent("shot", { hitter: "you", type: "serveFlick", kmh: 160 });
  emitMatchEvent("point", { winner: "cpu", fault: "out", you: 1, cpu: 1 });
  assert.equal(report.longest, 2);
  assert.deepEqual(
    report.points.map((p) => p.strokes),
    [2, 1],
  );
  assert.deepEqual(report.cpu, { shots: 1, fastest: 362, smashes: 1, faults: 1 });
  assert.deepEqual(report.you, { shots: 2, fastest: 160, smashes: 0, faults: 1 });
  emitMatchEvent("match:start");
  assert.equal(report.points.length, 0);
  dispose();
  emitMatchEvent("shot", { hitter: "you", type: "smash", kmh: 400 });
  assert.equal(report.you.shots, 0);
});
