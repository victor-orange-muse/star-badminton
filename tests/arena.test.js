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
      return [matInner.material.color.getHex(), ...[crowdMesh, standMesh, chair, ...signs].map((n) => n.visible)];
    });
    const lines = scene3.getObjectByName("courtLines");
    const marks = Array.from({ length: lines.count }, (_, i) => {
      const m = new THREE.Matrix4();
      lines.getMatrixAt(i, m);
      return [m.elements[12], m.elements[14], ...[0, 4].map((j) =>
        Math.hypot(...m.elements.slice(j, j + 3)))].map((v) => +v.toFixed(3));
    });
    const bands = ["headband", "hem"].map((name) => {
      const pos = scene3.getObjectByName(name).geometry.attributes.position;
      return [pos.getX(0), pos.getY(0), pos.getY(16), pos.getY(49)].map((v) => +v.toFixed(4));
    });
    const g = window.__gameTest;
    const version = scoreTex.version;
    g.forceServe(4, 6, "cpu");
    draw();
    const updated = scoreTex.version > version && scoreTex.image === view3.scoreCanvas;
    const pixel = (y) => Array.from(view3.scoreCanvas.getContext("2d").getImageData(326, y, 1, 1).data);
    const cpuDot = pixel(166);
    g.forceServe(4, 6, "you");
    draw();
    const switched = pixel(54).join() === cpuDot.join() && pixel(166).join() !== cpuDot.join();
    const stableVersion = scoreTex.version;
    g.serve("flick");
    g.step(0.05);
    draw();
    const reused = stableVersion === scoreTex.version;
    const grain = matInner.material.bumpMap;
    const textured = grain?.isDataTexture && grain === matInner.material.roughnessMap &&
      grain.generateMipmaps && grain.image.width === 128;
    const shadows = [view3.starYou, view3.starCpu].every(actor => {
      const {sole, axis} = actor.blob.material.uniforms;
      return actor.limbs.every((limb, i) => {
        const pos = limb.sole.getWorldPosition(new THREE.Vector3());
        return pos.distanceTo(sole.value[i]) < 1e-5 && Math.abs(axis.value[i].length() - 1) < 1e-5;
      });
    });
    g.step(5);

    // The replay clone shares materials with the match, but has independent visibility.
    const render = renderer3.render;
    let visible, separate = false;
    const shadowLights = [];
    renderer3.render = function (scene, camera) {
      const materials = new Set();
      scene.traverseVisible((node) => materials.add(node.material));
      visible = [crowdMesh, standMesh].map((node) => materials.has(node.material));
      if (scene !== scene3) {
        const copy = scene.getObjectByName("courtContact");
        const live = view3.starYou.blob;
        separate = copy.geometry === live.geometry &&
          copy.material.uniforms.sole.value[0] !== live.material.uniforms.sole.value[0];
        shadowLights.push(scene.children.filter(o => o.isLight && o.castShadow).length);
      }
      return render.call(this, scene, camera);
    };
    try {
      document.querySelector("#lastReplay").click();
      const angles = ["rear", "side", "top", "follow"].map((angle) => {
        g.setShadow(angle !== "side");
        visible = null;
        document.querySelector('#point37 [data-angle="' + angle + '"]').click();
        return visible;
      });
      document.querySelector("#close37").click();
      return { textured, shadows, separate, shadowLights, attached, themes, updated, angles, marks, bands, switched, reused, restored: crowdMesh.visible && standMesh.visible };
    } finally {
      renderer3.render = render;
    }
  });
  assert.deepEqual(errors, []);
  assert.ok(result.attached && result.updated && result.restored);
  assert.ok(result.switched && result.reused);
  assert.ok(result.textured && result.shadows && result.separate);
  assert.ok(result.shadowLights.includes(0) && result.shadowLights.includes(1));
  assert.equal(Math.max(...result.shadowLights), 1);
  assert.deepEqual(result.bands, [[-3.05, 1.55, 1.524, 1.4865], [-3.05, 0.798, 0.772, 0.764]]);
  assert.equal(result.marks.length, 12);
  assert.ok(result.marks.every(([, , w, h]) => Math.min(w, h) === 0.04));
  assert.deepEqual(result.marks.filter(([, z]) => Math.abs(z) === 2), [
    [0, -2, 6.1, 0.04], [0, 2, 6.1, 0.04],
  ]);
  const [a, b, c, restored] = result.themes;
  assert.deepEqual(a, restored);
  assert.equal(new Set([a[0], b[0], c[0]]).size, 3);
  for (const row of [a, b, c]) assert.ok(row.slice(1).every((visible) => visible === (row !== c)));
  assert.deepEqual(result.angles, [[true, true], [false, false], [false, false], [true, true]]);
});
