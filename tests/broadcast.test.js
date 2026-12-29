import { test } from "node:test";
import assert from "node:assert/strict";
import { lineReview } from "../src/render/lineReview.js";
import { replayClock } from "../src/render/replayTime.js";
import { landingView, replayCuts, matchReplayWindow } from "../src/render/replayDirector.js";
import { createPointArchive } from "../src/ui/result/pointArchive.js";
import { findHighlight } from "../src/ui/result/highlights.js";

function point(x, y, winner = "you") {
  return { ground: { frames: [{ x: 3, y: 7 }] }, winner, duration: 1.45, flightEnd: 1, poses: [],
    list: [{ start: 0, type: "clear", hitter: "you", frames: [[0, 4, 2, 0, 0, 0, 1], [1, y, 0, 0, 0, 0, x]] }] };
}

test("鹰眼按首次落地、40 mm 线宽和原判显示，越过一条边时沿越界线判读", () => {
  assert.equal(lineReview(point(-2.59, 4)).painted, true);
  assert.equal(lineReview(point(0, -6.66)).painted, true);
  assert.equal(lineReview(point(-2.549, 5)).painted, false);
  assert.equal(lineReview(point(2.47, 5)).near, true);
  assert.equal(lineReview(point(2.46, 5)).near, false);
  const corner = point(2.591, -6.73, "cpu");
  assert.equal(lineReview(corner).edge, "底线");
  assert.equal(lineReview(corner).detail, "外沿以外 30 mm");
  assert.equal(landingView(corner).position[0], 7.2);
  assert.equal(lineReview(point(2.6, 4)), null);
  assert.equal(lineReview(point(2.58, 4, "cpu")), null);
  const net = point(2.59, 0);
  net.list[0].netFault = true;
  assert.equal(lineReview(net), null);
  assert.equal(lineReview({ ...corner, ground: null }), null);
});

test("变速慢放可重现、单调前进，触拍减速，原定时间内到达落地帧", () => {
  const clock = replayClock({ start: 3, end: 5, speed: 0.5 }, [4]);
  assert.equal(clock(0).pos, 3);
  assert.ok(clock(2).speed < clock(0).speed * 0.6);
  for (let i = 1; i <= 480; i++) {
    const d = clock(i/120).pos - clock((i-1)/120).pos;
    assert.ok(d > 0 && d <= 1/120);
  }
  assert.equal(clock(4).pos, 5);
  assert.equal(clock(6).pos, 5);
  const early = clock(1);
  clock(3.91);
  assert.deepEqual(clock(1), early);
  const normal = replayClock({ start: 3, end: 5, speed: 1 }, [3.5,4.1]);
  assert.equal(normal(0.5).pos, 3.5);
});

test("救球和扑杀机位、集锦去重、长回合四拍与归档淘汰", () => {
  const save = point(1,4);
  save.list[0].diving = true;
  assert.equal(replayCuts(save)[0].angle, "save");
  const kill = point(1,4);
  kill.list[0].type = "netKill";
  assert.equal(replayCuts(kill)[0].angle, "net");
  const archive = createPointArchive();
  for (const p of [kill,save,save,save,point(2.58,-5)]) archive.add(p);
  assert.equal(archive.reel().length, 5);
  assert.deepEqual(archive.reel(3).map(p => p.moment.label), ["网前扑杀","极限救球","压线得分"]);
  const tiny = createPointArchive(100);
  for (const p of [kill,save,point(1,4)]) tiny.add(p);
  assert.equal(tiny.reel().length, 1);
  const rally = point(1,4);
  rally.list = [0,1,2,2.4,2.8,3.2,5].map(start => ({ ...rally.list[0], start }));
  rally.duration = 6;
  const moment = findHighlight(rally);
  assert.equal(moment.label, "多拍相持");
  assert.equal(moment.through, 5);
  assert.ok(matchReplayWindow(rally, moment).start < 2);
  assert.equal(matchReplayWindow(rally, moment).end, 5);
});
