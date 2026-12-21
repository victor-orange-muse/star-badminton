import { pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";
import { measureTrajectory, trajectoryPoint } from "../src/game/physics/trajectory.js";
import { resolveNet } from "../src/game/physics/net.js";

test("高远球轨迹可脱离浏览器求解", () => {
  const shot = measureTrajectory({
    type: "clear",
    fromX: -0.6,
    fromY: -5.4,
    fromZ: 2.5,
    toX: 0.85,
    toY: 6.38,
    apexTarget: 6,
    durTarget: 1.85,
    quality: "good",
  });
  assert.ok(shot.netZ > 1.55 && Math.abs(shot.maxZ - 6) < 0.1);
  assert.ok(Math.abs(trajectoryPoint(shot, 1).y - 6.38) < 0.03);
});

test("低球触网后落回原半场", () => {
  const point = (y, t) => ({ x: 0, y, t, z: 1, vx: 0, vy: -10, vz: 0, hSpeed: 10 });
  const shot = { fromY: 1, toY: -1, path: [point(1, 0), point(-1, 0.2)] };
  const last = resolveNet(shot, { g: 9.81 }, 0, -1, shot.path.at(-1), 6.7);
  assert.equal(shot.fault, "net");
  assert.equal(last.z, 0);
  assert.ok(last.y >= 0);
});

test("离线单文件与 Vite 开发版行为一致", { timeout: 60000 }, async (t) => {
  const executablePath =
    process.env.EDGE_PATH ||
    [
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ].find(existsSync);
  const browser = await chromium.launch({ executablePath, args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const server = await createServer({ server: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
  t.after(() => server.close());
  await server.listen();
  const snapshots = [];
  const versions = [new URL("../index.html", import.meta.url).href, server.resolvedUrls.local[0]];
  if (process.env.BASELINE_HTML) versions.push(pathToFileURL(process.env.BASELINE_HTML).href);
  for (const url of versions) {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url);
    await p
      .waitForFunction(() => window.__gameTest?.frameTiming().frames >= 2, null, { timeout: 10000 })
      .catch((e) => {
        throw Error(errors.join(", ") || e.message);
      });
    const snapshot = await p.evaluate(() => {
      const g = window.__gameTest;
      const layout = [
        document.body.scrollHeight,
        document.querySelector("#game").clientHeight,
        document.querySelector("#pad3").innerText,
        g.rendererInfo().triangles,
      ];
      document.querySelector('[data-drill=""]').click();
      const serveState = g.getState().state;
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "z" }));
      const after = g.getState().state;
      g.setPaused(true);
      const cases = ["deep-clear", "flat-clear", "net-shot", "wing373", "dive373"].map((id) => {
        g.scenario(id);
        const { type, dur, maxZ, netZ, actualDepth } = g.getState().shot;
        return [type, dur, maxZ, netZ, actualDepth];
      });
      g.forceServe(4, 6, "cpu");
      g.serve("flick");
      g.step(5);
      const over = g.getState().state;
      document.querySelector("#againBtn").click();
      const { state, scoreCpu, scoreYou } = g.getState();
      return { layout, cases, flow: [serveState, after, over, state, scoreCpu, scoreYou] };
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(snapshot.flow, ["serveWait", "rally", "over", "serveWait", 0, 0]);
    assert.ok(snapshot.layout[1] > 0 && snapshot.layout[3] > 0 && snapshot.layout[0] < 2000);
    snapshots.push(snapshot);
    await p.close();
  }
  for (const snapshot of snapshots.slice(1)) assert.deepEqual(snapshot, snapshots[0]);
});
