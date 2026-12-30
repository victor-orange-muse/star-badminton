import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { directReplay, matchReplayWindow, replayAngle } from "../src/render/replayDirector.js";

function rally(times) {
  const list = times.slice(0, -1).map((start, i) => ({
    start,
    hitter: i % 2 ? "you" : "cpu",
    frames: [[start, 4, 2, 0, 4, -4, 0, 0, 0], [times[i + 1], -4, 1, 0, 4, -4, 0, 0, 0]],
  }));
  return { list, duration: times.at(-1) };
}

test("长回合避开击球切镜，局中接杀不闪回全场，也不带入末拍落线", () => {
  const clip = rally([0, 2, 2.24, 4, 5.5, 6.3, 7.9, 8.16, 10, 12]);
  clip.list[1].smash = clip.list[6].smash = true;
  clip.list.at(-1).frames[1][1] = -6.69;
  clip.list.at(-1).frames[1][2] = 0;
  const full = directReplay(clip);
  for (const cut of full.slice(1)) {
    assert.ok(clip.list.every(s => Math.abs(s.start - cut.at) >= 0.31));
    assert.notEqual(cut.angle, "reverse");
    if (cut.angle !== "line") assert.ok(cut.end - cut.at >= 1.14);
  }
  assert.equal(replayAngle(full, 2.3), "court");
  assert.equal(replayAngle(full, 12), "line");
  const window = matchReplayWindow(clip, { focus: 6, through: 7 });
  const highlight = directReplay(clip, clip.list[6], window);
  assert.deepEqual(highlight, [{ angle: "court", at: window.start, end: 10, recap: true }]);
  assert.equal(replayAngle(directReplay(clip, clip.list[7]), 8.4), "court");
  assert.deepEqual(directReplay(clip, null, window, true).map(c => c.angle), ["rear"]);
});

test("导播逐帧检查网前、杀球、高远落线和接杀，双人构图稳定，返回导播能复原", { timeout: 60000 }, async t => {
  const browser = await chromium.launch({
    executablePath: process.env.EDGE_PATH || [
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ].find(existsSync),
    args: ["--enable-unsafe-swiftshader", "--mute-audio"],
  });
  t.after(() => browser.close());
  const p = await browser.newPage({
    viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, offline: true,
  });
  const errors = [];
  p.on("pageerror", error => errors.push(error.message));
  await p.addInitScript(() => {
    window.__installMotionAudit = a => window.audit = a;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = f => f.name === "frame" ? (window.advance = f, 0) : raf(f);
  });
  await p.goto(new URL("../index.html", import.meta.url).href);
  await p.tap("#startBtn");
  const result = await p.evaluate(() => {
    const { gameState: state, view3: view, ball } = audit;
    const game = __gameTest;
    const $ = selector => document.querySelector(selector);
    let seed = 20261224;
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    let scene, camera;
    view.renderer3.render = (s, c) => { scene = s; camera = c; };
    const failures = [], lenses = new Set();
    let checked = 0;
    for (const id of ["short-high", "net-shot", "deep-clear", "defense-block"]) {
      game.start();
      window.advance(100);
      game.scenario(id);
      const feed = state.shot;
      for (let i = 1; i < 480 && state.state === "rally"; i++) {
        if (id === "short-high" && state.shot === feed && feed.t > 0.44 && ball.z < 2.54 && ball.y > 1.7)
          game.hit("c", 1);
        window.advance(100 + i * 1000 / 60);
      }
      $("#lastReplay").click();
      const bar = $("#point37 input");
      const seek = time => { bar.value = time; bar.oninput(); };
      const auto = $('[data-angle="auto"]');
      auto.click();
      const shuttle = scene.children.find(n => n.visible && n.children.length === 3 &&
        n.children[0].geometry?.type === "SphereGeometry" && n.children[1].geometry?.type === "CylinderGeometry");
      const actors = [view.starYou, view.starCpu].map(m => scene.children[view.scene3.children.indexOf(m.root)]);
      const visible = (obj, h) => {
        const v = obj.position.clone();
        v.y += h;
        v.project(camera);
        return Math.abs(v.x) <= 0.96 && Math.abs(v.y) < 0.82 && Math.abs(v.z) < 1;
      };
      const matrix = () => [...camera.projectionMatrix.elements, ...camera.matrixWorld.elements].join(",");
      const frames = Math.ceil(Number(bar.max) * 60);
      const poses = [];
      let previous;
      for (let i = 0; i <= frames; i++) {
        seek(i / 60);
        const lens = $("#onAir37").dataset.lens;
        lenses.add(lens);
        poses.push(matrix());
        if (previous === lens && poses[i] !== poses[i - 1]) failures.push([id, lens, i, "镜头漂移"]);
        if (!visible(shuttle, 0)) failures.push([id, lens, i, "球出画"]);
        if (lens !== "line" && actors.some(a => !visible(a, 0) || !visible(a, 1.9)))
          failures.push([id, lens, i, "球员出画"]);
        previous = lens;
        checked++;
      }
      $('[data-angle="follow"]').click();
      seek(0.1);
      auto.click();
      for (let i = frames; i >= 0; i -= 4) {
        seek(i / 60);
        if (poses[i] !== matrix()) failures.push([id, i, "拖动后构图变化"]);
      }
      $("#point37").close();
    }
    return { failures: failures.slice(0, 10), checked, lenses: [...lenses].sort() };
  });
  assert.deepEqual(errors, []);
  assert.ok(result.checked > 300);
  assert.deepEqual(result.lenses, ["court", "follow", "line", "net"]);
  assert.deepEqual(result.failures, []);

  const live = await p.evaluate(() => {
    const a = audit, g = __gameTest, state = a.gameState, cam = a.view3.camera3;
    g.start();
    g.camPreset("match");
    g.setPaused(false);
    g.scenario("deep-clear");
    g.step(0.65);
    a.updateCamera3();
    const tip = document.querySelector("#serveTip");
    const apex = new THREE.Vector3(a.ball.x, a.ball.z, a.ball.y).project(cam);
    const gap = (1 - apex.y) * a.view3.H / 2 - tip.offsetTop - tip.offsetHeight;
    // Feed the same high arc without the training overlay to check match framing.
    g.scenario("deep-clear");
    state.scenario = null;
    tip.textContent = "";
    const projection = () => cam.projectionMatrix.elements.slice();
    let top = -1, delta = 0, prev;
    for (let i = 0; i < 480 && state.state === "rally" && state.shot.t < 0.99; i++) {
      g.step(1 / 120);
      a.updateCamera3(1 / 120);
      const y = new THREE.Vector3(a.ball.x, a.ball.z, a.ball.y).project(cam).y;
      const zoom = projection()[5];
      top = Math.max(top, y);
      if (prev) delta = Math.max(delta, Math.abs(zoom - prev));
      prev = zoom;
    }
    g.start();
    g.forceServe(5, 6, "you");
    a.draw();
    const base = projection();
    g.serve("flick");
    a.cpu.tried = true;
    const shot = state.shot, end = shot.path.at(-1);
    end.x = shot.toX = 2.58;
    end.y = shot.toY = -5;
    shot.fault = null;
    shot.t = 0.9999;
    g.step(1.05);
    a.draw();
    const held = projection();
    g.setPaused(true);
    for (let i = 0; i < 12; i++) a.updateCamera3(1 / 30);
    const paused = projection();
    g.setPaused(false);
    a.draw();
    document.querySelector("#skipBreak").click();
    g.step(0.05);
    a.draw();
    return { gap, top, delta, base, held, paused, after: projection() };
  });
  assert.ok(live.gap > 8);
  assert.ok(live.top > 0.6 && live.top <= 0.673);
  assert.ok(live.delta < 0.037);
  assert.ok(live.held[5] > live.base[5] * 1.15);
  assert.deepEqual(live.held, live.paused);
  assert.deepEqual(live.after, live.base);
  assert.deepEqual(errors, []);
});
