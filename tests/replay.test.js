import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";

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
    const sizes = [];
    for (const angle of ["follow", "side", "top", "rear"]) {
      $('[data-angle="' + angle + '"]').click();
      sizes.push(diameter());
      $("#assist37").click();
      sizes.push(diameter());
    }
    const fixed = camera.projectionMatrix.toArray();
    $("#nextFrame37").click();
    const stationary = camera.projectionMatrix.equals(new THREE.Matrix4().fromArray(fixed));
    return { before, after: live(), first, back, projected, sizes, stationary,
      contact: local.toArray(), smash: !!marker, step: next - atHit, paused: $("#toggle37").textContent };
  });
  assert.deepEqual(errors, []);
  assert.ok(result.smash && result.stationary);
  assert.deepEqual(result.before, result.after);
  assert.deepEqual(result.first, result.back);
  assert.equal(result.paused, "播放");
  assert.ok(Math.abs(result.step - 1 / 60) < 0.001);
  for (const diameter of result.sizes) assert.ok(Math.abs(diameter - 0.063) < 1e-6);
  const [x, y, z] = result.contact;
  assert.ok(Math.hypot(x, y) < 0.15 && Math.abs(z) < 0.03);
  for (const [x, y] of result.projected) assert.ok(Math.abs(x) < 1 && Math.abs(y) < 1);
});
