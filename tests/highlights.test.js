import { test } from "node:test";
import assert from "node:assert/strict";
import { findHighlight } from "../src/ui/result/highlights.js";
import { createPointArchive } from "../src/ui/result/pointArchive.js";
import { matchReplayWindow } from "../src/render/replayDirector.js";

function clip(...types) {
  const list = types.map((type, i) => ({
    type, hitter: i % 2 ? "you" : "cpu", smash: type === "smash",
    speed: type === "smash" ? 330 : 70, z: 1.6, start: i,
    frames: [[i, 3, 1, 0, 0, 0, 0], [i + 1, -4, 0, 0, 0, 0, 1]],
  }));
  return { list, duration: list.length + 0.3, winner: list.at(-1).hitter, poses: [] };
}

test("回合中段接杀反击优先，保留来球和反击，尾部无关的失误不入选", () => {
  const rally = clip("serveFlick", "smash", "drive", "clear", "lift", "drop");
  rally.winner = "cpu";
  const moment = findHighlight(rally);
  assert.equal(moment.label, "接杀反击");
  const window = matchReplayWindow(rally, moment);
  assert.ok(window.start < 1 && window.start > 0);
  assert.equal(window.end, 3);
  rally.list[2].diving = true;
  assert.equal(findHighlight(rally).label, "极限接杀");
  assert.equal(findHighlight(clip("serveShort")), null);
  const out = clip("serveShort", "smash");
  out.winner = "cpu";
  assert.equal(findHighlight(out), null);
});

test("识别网前斗球、压线、跳杀和长回合，终结球保留落地", () => {
  const net = clip("serveShort", "net", "net");
  net.list[2].crossNet = true;
  assert.equal(findHighlight(net).label, "网前斗球");
  const deep = clip("serveFlick", "clear");
  deep.list[1].frames.at(-1)[1] = -6.69;
  assert.equal(findHighlight(deep).label, "压线得分");
  const jump = clip("serveShort", "lift", "smash");
  jump.list[2].jumping = true;
  assert.equal(findHighlight(jump).label, "跳杀得分");
  assert.equal(matchReplayWindow(jump, findHighlight(jump)).end, jump.duration);
  assert.equal(findHighlight(clip("serveShort", "lift", "clear", "clear", "clear", "drive")).label, "多拍相持");
});

test("归档淘汰普通回放时保留最佳攻防，重开清空，普通赛点不会覆盖精彩分", () => {
  const archive = createPointArchive(1024);
  const save = clip("serveFlick", "smash", "drive");
  archive.add(clip("serveShort"));
  archive.add(save);
  archive.add(clip("serveShort", "smash"));
  archive.add(clip("serveFlick"));
  assert.equal(archive.get(0).clip, null);
  assert.equal(archive.featured().index, 1);
  assert.equal(archive.featured().clip, save);
  assert.ok(archive.get(3).clip);
  archive.reset();
  assert.equal(archive.featured(), null);
});
