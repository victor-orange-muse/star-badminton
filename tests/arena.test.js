import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";

test("球馆随主题切换，计分牌刷新，慢放独立控制看台", { timeout: 45000 }, async (t) => {
  const executablePath =
    process.env.EDGE_PATH ||
    [
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ].find(existsSync);
  const browser = await chromium.launch({
    executablePath,
    args: ["--enable-unsafe-swiftshader", "--mute-audio"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, offline: true });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => (window.__installMotionAudit = (a) => (window.audit = a)));
  await page.goto(new URL("../index.html", import.meta.url).href);
  await page.click("#startBtn");
  const result = await page.evaluate(() => {
    const { view3, draw } = window.audit;
    const { arena, scene3, scoreTex, renderer3 } = view3;
    const { crowdMesh, standMesh, signs, chair, floor, mat, matInner } = arena;
    const attached = [floor, mat, matInner, chair, crowdMesh, standMesh, ...signs].every(
      (node) => scene3.getObjectById(node.id) === node,
    );
    const themes = ["A", "B", "C", "A"].map((theme) => {
      document.querySelector('[data-theme="' + theme + '"]').click();
      return [matInner.material.color.getHex(), ...[crowdMesh, standMesh, ...signs].map((n) => n.visible)];
    });
    const g = window.__gameTest;
    const version = scoreTex.version;
    g.forceServe(4, 6, "cpu");
    draw();
    const updated = scoreTex.version > version && scoreTex.image === view3.scoreCanvas;
    g.serve("flick");
    g.step(5);

    // The replay clone shares materials with the match, but has independent visibility.
    const render = renderer3.render;
    let visible;
    renderer3.render = function (scene, camera) {
      const materials = new Set();
      scene.traverseVisible((node) => materials.add(node.material));
      visible = [crowdMesh, standMesh].map((node) => materials.has(node.material));
      return render.call(this, scene, camera);
    };
    try {
      document.querySelector("#lastReplay").click();
      const angles = ["rear", "side", "top", "follow"].map((angle) => {
        visible = null;
        document.querySelector('#point37 [data-angle="' + angle + '"]').click();
        return visible;
      });
      document.querySelector("#close37").click();
      return { attached, themes, updated, angles, restored: crowdMesh.visible && standMesh.visible };
    } finally {
      renderer3.render = render;
    }
  });
  assert.deepEqual(errors, []);
  assert.ok(result.attached && result.updated && result.restored);
  const [a, b, c, restored] = result.themes;
  assert.deepEqual(a, restored);
  assert.equal(new Set([a[0], b[0], c[0]]).size, 3);
  for (const row of [a, b, c]) assert.ok(row.slice(1).every((visible) => visible === (row !== c)));
  assert.deepEqual(result.angles, [[true, true], [false, false], [false, false], [false, false]]);
});
