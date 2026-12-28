import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { landingView, replayAngle, replayCuts } from "../src/render/replayDirector.js";

test("导播按击球、网前和压线事件选镜，快挡保留杀球全过程", () => {
  const stroke = (start, end, x, z) => ({
    hitter: "you", start, frames: [[start, 4, 2.4, 0, 0, 0, x], [end, z, 0, 0, 0, 0, x]],
  });
  const clip = (...list) => ({ list, duration: list.at(-1).frames.at(-1)[0] });
  const deep = stroke(1.8, 3.3, -1.6, -6.64);
  const plan = replayCuts(clip(deep));
  assert.deepEqual(replayCuts({ ...clip(deep), flightEnd: 3.3, duration: 4.1 }), plan);
  assert.deepEqual([3.3, 1.8, 0, 3.3].map(t => replayAngle(plan, t)), ["line", "right", "rear", "line"]);
  assert.equal(replayAngle(replayCuts(clip({ ...deep, hitter: "cpu" })), 1.8), "reverse");
  assert.equal(replayAngle(replayCuts(clip(stroke(0, 1, 0.2, -5))), 0), "left");
  assert.equal(replayAngle(replayCuts(clip(stroke(0, 1, 1, -0.5))), 0.6), "net");
  assert.equal(replayAngle(replayCuts(clip({ ...deep, netFault: true, smash: true })), 3.3), "net");
  assert.ok(landingView(clip(deep)).position[0] < -6);
  assert.ok(landingView(clip(stroke(0, 1, 2.55, 4))).position[2] > 9);
  const smash = { ...stroke(1, 1.21, 2.58, -4), smash: true };
  const block = stroke(1.21, 2.7, 0.6, 4);
  for (const cuts of [replayCuts(clip(smash)), replayCuts(clip(smash, block)), replayCuts(clip(smash, block), smash)]) {
    for (const t of [0.82, 1, 1.2]) assert.equal(replayAngle(cuts, t), "court");
  }
});

test("杀球回放保留击球人、真实比例和稳定的逐帧定位", { timeout: 45000 }, async (t) => {
  const browser = await chromium.launch({
    executablePath: process.env.EDGE_PATH || [
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ].find(existsSync),
    args: ["--enable-unsafe-swiftshader", "--mute-audio"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, offline: true });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.__installMotionAudit = (a) => (window.audit = a);
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      if (cb.name !== "frame") return raf(cb);
      window.advance = cb;
      return 0;
    };
    let seed = 20261224;
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  });
  await page.goto(new URL("../index.html", import.meta.url).href);
  await page.click("#startBtn");
  const result = await page.evaluate(() => {
    const { view3: view, ball, gameState } = window.audit;
    const game = window.__gameTest;
    const $ = (selector) => document.querySelector(selector);
    let scene, camera;
    view.renderer3.render = (s, c) => { scene = s; camera = c; };
    game.start();
    window.advance(100);
    game.scenario("short-high");
    const feed = gameState.shot;
    for (let i = 1; i < 480 && gameState.state === "rally"; i++) {
      if (gameState.shot === feed && feed.t > 0.44 && ball.z < 2.54 && ball.y > 1.7) game.hit("c", 1);
      window.advance(100 + i * 1000 / 60);
    }
    const live = () => [view.shuttle3.scale.x, view.starYou.racket.children[1].scale.x];
    const before = live();
    $("#lastReplay").click();
    const jump = $("#jumpShot");
    jump.selectedIndex = 1;
    jump.onchange();
    const marker = $("#contacts37 .smash");
    const time = () => Number($("#point37 input").value);
    const atHit = time();
    const autoLens = $("#onAir37").dataset.lens;
    const shuttle = scene.children.find((node) => node.visible && node.children.length === 3 &&
      node.children[0].geometry?.type === "SphereGeometry" && node.children[1].geometry?.type === "CylinderGeometry");
    const actor = scene.children[view.scene3.children.indexOf(view.starYou.root)];
    const orig = [], copy = [];
    view.starYou.root.traverse((n) => orig.push(n));
    actor.traverse((n) => copy.push(n));
    const strings = copy[orig.indexOf(view.starYou.racket.children[2])];
    const local = strings.worldToLocal(shuttle.position.clone());
    const diameter = () => 0.244 * shuttle.scale.x;
    const frame = () => [...camera.projectionMatrix.elements, ...shuttle.position.toArray()];
    const first = frame();
    $("#nextFrame37").click();
    const next = time();
    const projected = [actor.position, shuttle.position].map((p) => p.clone().project(camera).toArray());
    $("#prevFrame37").click();
    const back = frame();
    const sizes = [], positions = [], failures = [];
    const bar = $("#point37 input");
    const seek = (t) => {
      bar.value = t;
      bar.oninput();
    };
    seek(atHit); // Range inputs quantize to 1 ms, unlike the exact contact bookmark.
    for (const angle of ["court", "net", "line", "reverse", "left", "right", "follow", "side", "top", "rear"]) {
      $('[data-angle="' + angle + '"]').click();
      positions.push(camera.position.toArray().join(","));
      const initial = frame();
      // Seek across the feed, smash, fast defensive block and landing.
      for (let i = 0; i <= 60; i++) {
        seek(Number(bar.max) * i / 60);
        const { x, y, z } = shuttle.position.clone().project(camera);
        if (!(Math.abs(x) <= 0.96 && y > -0.74 && y < 0.81 && Math.abs(z) < 1))
          failures.push({ angle, i, x, y, z });
      }
      seek(atHit);
      if (JSON.stringify(frame()) !== JSON.stringify(initial)) failures.push({ angle, seek: atHit });
      sizes.push(diameter());
      $("#assist37").click();
      sizes.push(diameter());
    }
    const fixed = camera.projectionMatrix.toArray();
    $("#nextFrame37").click();
    const stationary = camera.projectionMatrix.equals(new THREE.Matrix4().fromArray(fixed));
    const flightEnd = Number(bar.max) - gameState.ground.track.duration;
    $('[data-angle="ground"]').click();
    const lead = flightEnd - time();
    seek(flightEnd + 0.12);
    const bounce = frame();
    seek(Number(bar.max));
    const rest = shuttle.position.clone().project(camera).toArray();
    seek(flightEnd + 0.12);
    const repeat = frame();
    const mark = [ball.x, ball.y, ball.z];
    window.audit.draw();
    const firstContact = view.shuttle3.position.toArray();
    const elapsed = gameState.timeNow - gameState.ground.start;
    game.step(0.12 - elapsed);
    window.audit.draw();
    const livePose = view.shuttle3.position.toArray();
    const sameMark = [ball.x, ball.y, ball.z].every((n, i) => n === mark[i]);
    return { autoLens, failures, positions, before, after: live(), first, back, projected, sizes, stationary,
      lead, bounce, repeat, rest, livePose, firstContact, sameMark, elapsed,
      contact: local.toArray(), smash: !!marker, step: next - atHit, paused: $("#toggle37").textContent };
  });
  for (const [width, height] of [[568, 320], [844, 390], [390, 844], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await page.click("#point37 [data-angle=auto]");
    await page.click("#more37");
    const hidden = await page.evaluate(() => {
      const controls = document.querySelectorAll("#angles button, #assist37, #close37, #toggle37, #jumpShot");
      return [...controls].filter((el) => {
        const b = el.getBoundingClientRect();
        return b.left < 0 || b.right > innerWidth || !el.contains(document.elementFromPoint(b.x + b.width/2, b.y + b.height/2));
      }).map(el => el.id || el.dataset.angle);
    });
    assert.deepEqual(hidden, [], width + "px");
    await page.click("#lenses37 [data-angle=right]");
    assert.equal(await page.getAttribute("#more37", "aria-expanded"), "false");
  }
  assert.equal(await page.evaluate(() => {
    document.querySelector("#point37").close();
    window.__gameTest.start();
    return window.audit.gameState.ground;
  }), null);
  assert.deepEqual(errors, []);
  assert.equal(result.autoLens, "court");
  assert.equal(new Set(result.positions).size, 10);
  assert.deepEqual(result.failures, []);
  assert.ok(result.smash && result.stationary);
  assert.deepEqual(result.before, result.after);
  assert.deepEqual(result.first, result.back);
  assert.ok(Math.abs(result.lead - 0.08) < 0.002);
  assert.deepEqual(result.bounce, result.repeat);
  assert.ok(result.rest.every(v => Math.abs(v) < 1));
  assert.ok(result.sameMark);
  assert.notDeepEqual(result.livePose, result.firstContact);
  const replayPose = result.bounce.slice(-3);
  assert.ok(result.livePose.every((v, i) => Math.abs(v - replayPose[i]) < 0.007),
    JSON.stringify({ live: result.livePose, replay: replayPose, elapsed: result.elapsed }));
  assert.equal(result.paused, "播放");
  assert.ok(Math.abs(result.step - 1 / 60) < 0.001);
  for (const diameter of result.sizes) assert.ok(Math.abs(diameter - 0.063) < 1e-6);
  const [x, y, z] = result.contact;
  assert.ok(Math.hypot(x, y) < 0.15 && Math.abs(z) < 0.03);
  for (const [x, y] of result.projected) assert.ok(Math.abs(x) < 1 && Math.abs(y) < 1);
});
