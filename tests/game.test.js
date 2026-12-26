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

const executablePath =
  process.env.EDGE_PATH ||
  [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ].find(existsSync);

test("每拍初速在飞行中保持，出界保留落点颜色和原判分，球体增强仅用于第三人称飞行", async (t) => {
  const browser = await chromium.launch({ executablePath, args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  await p.addInitScript(() => (window.__installMotionAudit = (a) => (window.audit = a)));
  await p.goto(new URL("../index.html", import.meta.url).href);
  await p.tap("#startBtn");
  const { points, assist } = await p.evaluate(() => {
    const g = window.__gameTest;
    const { gameState: s, view3: v, updateCamera3, draw } = window.audit;
    g.start();
    g.setPaused(true);
    g.camPreset("match");
    updateCamera3();
    // Compare the FX layer at exactly the same instant, without advancing physics.
    function checkAssist() {
      s.shuttleAssist = false;
      draw();
      const off = v.fxCtx.canvas.toDataURL();
      const scale = v.shuttle3.scale.x;
      s.shuttleAssist = true;
      draw();
      return [off !== v.fxCtx.canvas.toDataURL(), scale === v.shuttle3.scale.x];
    }
    const assist = [checkAssist()];
    const points = ["you", "cpu"].map((side) => {
      g.forceServe(0, 0, side);
      g.step(0.01);
      const ready = g.speedPanel();
      g.serve("flick");
      g.step(0.03);
      const shot = s.shot;
      const initial = Math.round(shot.path[0].speed * 3.6);
      const readings = [g.speedPanel()];
      g.step(0.32);
      readings.push(g.speedPanel());
      // Inject each verdict into the same flight to isolate the colour rule.
      const colours = [null, "net", "out"].map((fault) => {
        shot.fault = fault;
        draw();
        return [v.landRing.material.color.getHex(), v.landBeam.material.color.getHex()];
      });
      shot.t = 0.999;
      g.step(0.05);
      readings.push(g.speedPanel());
      return {
        side, ready, initial, readings, colours,
        score: [s.scoreYou, s.scoreCpu],
        banner: document.getElementById("banner").style.color,
        verdict: s.lastVerdict,
      };
    });
    g.start();
    g.scenario("deep-clear");
    g.step(0.055);
    s.trailOn = false;
    for (const mode of ["match", "first"]) {
      g.camPreset(mode);
      updateCamera3();
      assist.push(checkAssist());
    }
    return { points, assist };
  });
  for (const point of points) {
    const own = point.side === "you";
    const colour = own ? 0x37e0ff : 0xffd23f;
    assert.equal(point.ready, "初速 待发 -- km/h");
    const reading = "初速 " + (own ? "我方" : "AI") + " " + point.initial + " km/h";
    assert.deepEqual(point.readings, [reading, reading, reading]);
    assert.deepEqual(point.colours, [[colour, colour], [0xff3860, 0xff3860], [colour, colour]]);
    assert.match(point.verdict, /出界/);
    assert.equal(point.banner, "rgb(234, 246, 255)");
    assert.deepEqual(point.score, own ? [0, 1] : [1, 0]);
  }
  assert.deepEqual(assist, [[false, true], [true, true], [false, true]]);
});

test("离线单文件与 Vite 开发版行为一致", { timeout: 60000 }, async (t) => {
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
    if (url !== versions[2]) {
      p.setDefaultTimeout(4500);
      assert.equal(await p.locator("#menuOverlay .lobby-art").isVisible(), true);
      assert.equal(await p.textContent("#levelName"), "职业");
      for (const [level, react, error, noise] of [
        ["rookie", 420, 22, 0.34],
        ["amateur", 350, 16, 0.26],
        ["expert", 260, 6, 0.1],
        ["pro", 225, 3.5, 0.06],
        ["standard", 300, 10, 0.16],
      ]) {
        await p.tap("#openDifficulty");
        await p.tap('[data-level="' + level + '"]');
        const ai = await p.evaluate(() => {
          const { strength, noise } = __gameTest.trainer.profile();
          const { aiReact, aiError, aiSpeed, playerSpeed } = __gameTest.getParams();
          return [strength, aiReact, aiError, noise, aiSpeed / playerSpeed];
        });
        const scale = level === "rookie" ? 0.75 : 1;
        assert.deepEqual(ai, [level, react, error, noise, scale]);
        const presets = await p.evaluate(() => [0, 1].map(() => {
          document.getElementById("speed28").click();
          const { playerSpeed, aiSpeed } = __gameTest.getParams();
          return [playerSpeed, aiSpeed];
        }));
        assert.deepEqual(presets, [[4.85, 4.85 * scale], [5.45, 5.45 * scale]]);
      }
      await p.reload();
      await p.waitForFunction(() => window.__gameTest?.frameTiming().frames >= 2);
      assert.equal(await p.textContent("#levelName"), "标准");
      assert.equal(await p.evaluate(() => __gameTest.trainer.profile().strength), "standard");
      await p.setViewportSize({ width: 568, height: 320 });
      assert.ok(
        await p.locator("#startBtn").evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
      );
      await p.tap("#openDifficulty");
      assert.equal(await p.getAttribute('[data-level="standard"]', "aria-pressed"), "true");
      await p.keyboard.press("Escape");
      await p.setViewportSize({ width: 390, height: 844 });
      await p.tap("#openHelp");
      await p.keyboard.press("Escape");
      await p.tap("#lobbySound");
      assert.equal(await p.getAttribute("#lobbySound", "aria-pressed"), "false");
      for (const id of ["deep-clear", "net-shot", "short-high", "serve-short"]) {
        await p.tap("#openPractice");
        await p.tap('[data-practice="' + id + '"]');
        assert.equal(await p.evaluate(() => __gameTest.getState().scenario), id);
        await p.tap("#courtHome");
      }
      await p.tap("#startBtn");
      assert.equal(await p.evaluate(() => __gameTest.getParams().aiReact), 300);
      assert.equal(await p.textContent("#pauseDifficulty"), "AI · 标准");
      // Check the real camera projection after the renderer has applied each preview.
      assert.equal(await p.evaluate(() => __gameTest.getCam().preset), "match");
      await p.tap("#openView");
      assert.equal(await p.evaluate(() => __gameTest.getState().paused), true);
      const presets = await p
        .locator("[data-cam-preset]")
        .evaluateAll((items) => items.map((item) => item.dataset.camPreset).filter((id) => id !== "custom"));
      for (const id of presets) {
        await p.tap('[data-cam-preset="' + id + '"]');
        const camera = await p.evaluate(async () => {
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return __gameTest.getCam();
        });
        assert.equal(camera.preset, id);
        if (["match", "overhead", "classic"].includes(id))
          assert.ok(camera.cornersIn, id + " clips the court in portrait");
        assert.ok(Number.isFinite(camera.netPct));
        const rig = await p.evaluate(() => __gameTest.three());
        assert.equal(rig.handsVisible, id === "first");
        assert.equal(rig.playerVisible, id !== "first");
        if (id === "shoulder" || id === "first") {
          const moved = await p.evaluate(async () => {
            const { x, y } = __gameTest.getState().player;
            __gameTest.setPlayer(x + 0.5, y);
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const position = __gameTest.three().cam.x;
            __gameTest.setPlayer(x, y);
            return position;
          });
          assert.ok(moved > rig.cam.x + 0.35);
        }
      }
      await p.keyboard.press("Escape");
      assert.equal(await p.evaluate(() => __gameTest.getCam().preset), "match");
      assert.equal(await p.evaluate(() => __gameTest.getState().paused), false);
      const apex = await p.evaluate(async () => {
        const g = __gameTest;
        g.scenario("deep-clear");
        g.step(g.getState().shot.dur * 0.45);
        g.setPaused(true);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const { x, y, z } = g.getState().ball;
        const screenY = g.proj(x, y, z).y;
        g.setPaused(false);
        g.start();
        return { z, screenY };
      });
      assert.ok(apex.z > 5 && apex.screenY > 0, JSON.stringify(apex));
      await p.keyboard.press("v");
      assert.equal(await p.evaluate(() => __gameTest.getCam().preset), "low");
      await p.tap("#openView");
      await p.tap('[data-cam-preset="corner"]');
      await p.locator("#camslider-camHeight").fill("6.3");
      await p.tap("#applyView");
      await p.reload();
      await p.waitForFunction(() => window.__gameTest?.frameTiming().frames >= 2);
      assert.equal(await p.evaluate(() => __gameTest.getCam().height), 6.3);
      assert.equal(await p.evaluate(() => __gameTest.getCam().camYaw), 24);
      await p.tap("#startBtn");
      await p.setViewportSize({ width: 667, height: 375 });
      await p.waitForFunction(() => document.querySelector("#game").clientWidth === 667);
      assert.equal(await p.locator("#game").evaluate((canvas) => canvas.clientHeight), 375);
      await p.tap("#openView");
      await p.tap("#camResetBtn");
      await p.tap("#applyView");
      assert.equal(await p.evaluate(() => __gameTest.getCam().preset), "match");
      await p.tap("#battlePause");
      await p.tap("#camToggle");
      await p.tap('[data-cam-preset="custom"]');
      assert.equal(await p.evaluate(() => __gameTest.getCam().height), 6.3);
      await p.tap("#cancelView");
      assert.equal(await p.evaluate(() => __gameTest.getCam().preset), "match");
      for (const selector of ["#pad3", "#sixpad"]) {
        const keys = p.locator(selector + " button");
        assert.equal(await keys.nth(2).isDisabled(), true);
        assert.equal(
          await keys.evaluateAll((buttons) =>
            buttons.every((button) => {
              const r = button.getBoundingClientRect();
              return (
                r.y + r.height / 2 > innerHeight / 2 &&
                r.bottom <= innerHeight &&
                button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
              );
            }),
          ),
          true,
        );
        await p.tap("#switch26");
      }
      await p.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        document.dispatchEvent(new Event("visibilitychange"));
        delete document.hidden;
      });
      for (const selector of ["#landingBtn", "#trailBtn", "#shuttleBtn"]) {
        await p.tap(selector);
        assert.equal(await p.getAttribute(selector, "aria-pressed"), "false");
        await p.tap(selector);
        assert.equal(await p.getAttribute(selector, "aria-pressed"), "true");
      }
      await p.tap("#editKeys");
      await p.locator("#keyFade").fill("65");
      await p.locator("#keySize").fill("90");
      await p.tap("#saveKeys");
      const keyStyle = () =>
        p
          .locator("#pad3 button")
          .first()
          .evaluate((el) => [el.style.opacity, el.style.scale]);
      assert.deepEqual(await keyStyle(), ["0.65", "0.9"]);
      await p.tap("#editKeys");
      await p.tap("#resetKeys");
      await p.tap("#cancelKeys");
      assert.deepEqual(await keyStyle(), ["0.65", "0.9"]);
      assert.equal(await p.evaluate(() => __gameTest.getState().paused), true);
      await p.keyboard.press("Escape");
      await p.waitForFunction(() => !__gameTest.getState().paused);
      await p.tap("#battlePause");
      await p.tap("#resumeBattle");
      assert.equal(await p.evaluate(() => __gameTest.getState().paused), false);
      await p.tap("#pad3 button:nth-child(2)");
      assert.doesNotMatch(await p.textContent("#feedback"), /点击发长/);
      assert.equal(await p.evaluate(() => __gameTest.getState().state), "rally");
      await p.tap("#battlePause");
      await p.tap("#restartBtn");
      await p.setViewportSize({ width: 390, height: 844 });
      await p.tap("#courtHome");
      await p.tap("#cancelLeave");
      assert.equal(await p.evaluate(() => __gameTest.getState().state), "serveWait");
      await p.tap("#courtHome");
      await p.tap("#confirmLeave");
      assert.equal(await p.evaluate(() => __gameTest.getState().state), "menu");
      await p.reload();
      await p.waitForFunction(() => window.__gameTest?.frameTiming().frames >= 2);
    }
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
    if (url !== versions[2]) {
      await p.setViewportSize({ width: 360, height: 640 });
      const goals = await p.evaluate(() => {
        const g = __gameTest;
        g.setPaused(true);
        return [
          [6, 5, "you"],
          [4, 6, "cpu"],
          [6, 6, "cpu"],
          [0, 0, "you"],
        ].map((args) => {
          g.forceServe(...args);
          return [
            document.querySelector("#matchGoal").textContent,
            document.querySelector(".hud").dataset.server,
          ];
        });
      });
      assert.deepEqual(goals, [
        ["我方赛点", "you"],
        ["AI 赛点", "cpu"],
        ["双赛点", "cpu"],
        ["抢 7 分", "you"],
      ]);
      await p.evaluate(() => {
        __gameTest.scenario("defense-block");
        __gameTest.setPaused(true);
        __gameTest.step(0.1);
      });
      await p.waitForSelector("#speedPanel.smash");
      assert.equal(await p.evaluate(() => __gameTest.speedPanel()), "初速 AI 317 km/h");
      const results = await p.evaluate(() => {
        const g = window.__gameTest;
        const rows = [];
        for (let round = 0; round < 2; round++) {
          g.start();
          g.setPaused(true);
          g.scenario("deep-clear");
          g.step(3);
          g.forceServe(0, 0, "cpu");
          for (let i = 0; i < 7; i++) {
            g.serve("short");
            g.step(2.2);
          }
          g.step(2);
          const panel = document.querySelector("#overOverlay");
          const points = panel.querySelectorAll("#pointStrip button");
          points[0].click();
          rows.push([
            panel.hidden,
            points.length,
            panel.querySelector("#awayScore").textContent,
            panel.querySelector("#statLines > div:nth-child(2) b:last-child").textContent,
            panel.querySelector("#overText").textContent.startsWith("第 1 分"),
            panel.scrollWidth <= panel.clientWidth,
          ]);
          if (!round) document.querySelector("#againBtn").click();
        }
        return rows;
      });
      for (const result of results) assert.deepEqual(result, [false, 7, "7", "7", true, true]);
      assert.equal(await p.textContent("#resultDifficulty"), "标准");
      await p.locator("#lastReplay").tap({ timeout: 3000 });
      assert.equal(await p.locator("#point37").isVisible(), true);
      assert.equal(await p.locator("#point37 .active[data-angle]").getAttribute("data-angle"), "auto");
      const screen = await p.locator("#point37 canvas").boundingBox();
      assert.ok(screen.width >= 350 && screen.height >= 630);
      await p.locator("#point37 input").fill("0");
      assert.equal(await p.locator("#toggle37").textContent(), "播放");
      for (const angle of ["side", "top", "chart", "rear", "follow"]) {
        await p.tap("#more37");
        await p.tap('[data-angle="' + angle + '"]');
        assert.equal(
          await p.locator("#point37 canvas").getAttribute("height"),
          angle === "chart" ? "540" : "810",
        );
      }
      await p.locator("#close37").tap({ timeout: 3000 });
      await p.tap("#resultHome");
      assert.equal(await p.locator("#menuOverlay").isVisible(), true);
      await p.keyboard.press("Space");
      assert.equal(await p.evaluate(() => __gameTest.getState().state), "serveWait");
      assert.equal(await p.locator("#overOverlay").isVisible(), false);
      await p.setViewportSize({ width: 667, height: 375 });
      await p.waitForFunction(() => document.querySelector("#pad3 button").style.opacity === "0.65");
      const touch = await p.context().newCDPSession(p);
      const sendTouch = (type, x) =>
        touch.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: x ? [{ x, y: 190, id: 1 }] : [],
        });
      await sendTouch("touchStart", 200);
      await sendTouch("touchMove", 230);
      await p.waitForFunction(
        () =>
          document.querySelector("#joyNub").style.transform.startsWith("translate(") &&
          !document.querySelector("#joyNub").style.transform.startsWith("translate(0px"),
      );
      await sendTouch("touchEnd");
      assert.equal(await p.locator("#joy").evaluate((el) => el.style.transform), "");
      await touch.detach();
      assert.deepEqual(errors, []);
    }
    snapshots.push(snapshot);
    await p.close();
  }
  for (const snapshot of snapshots.slice(1)) assert.deepEqual(snapshot, snapshots[0]);
});
