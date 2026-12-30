import { pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";
import { measureTrajectory, trajectoryPoint } from "../src/game/physics/trajectory.js";
import { createPointArchive, relatedDrill } from "../src/ui/result/pointArchive.js";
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
      assert.equal(await p.textContent("#levelName"), "标准");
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
          return [strength, aiReact, aiError, noise, aiSpeed === playerSpeed];
        });
        assert.deepEqual(ai, [level, react, error, noise, true]);
        const presets = await p.evaluate(() => [0, 1].map(() => {
          document.getElementById("speed28").click();
          const { playerSpeed, aiSpeed } = __gameTest.getParams();
          return [playerSpeed, aiSpeed];
        }));
        assert.deepEqual(presets, [[4.85, 4.85], [5.45, 5.45]]);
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
      await p.tap('[data-tab="visuals"]');
      for (const selector of ["#landingBtn", "#trailBtn", "#shuttleBtn", "#speedBtn"]) {
        await p.tap(selector);
        assert.equal(await p.getAttribute(selector, "aria-pressed"), "false");
        await p.tap(selector);
        assert.equal(await p.getAttribute(selector, "aria-pressed"), "true");
      }
      await p.tap('[data-tab="match"]');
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
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "j" }));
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
          const recap = document.querySelector("#point37");
          if (!recap.open || !recap.classList.contains("match-recap")) throw Error("缺少赛点回放");
          document.querySelector("#close37").click();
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
      assert.equal(await p.locator("#point37 .active[data-angle]").getAttribute("data-angle"), "follow");
      const screen = await p.locator("#point37 canvas").boundingBox();
      assert.ok(screen.width >= 350 && screen.height >= 630);
      await p.locator("#point37 input").fill("0");
      assert.equal(await p.locator("#toggle37").textContent(), "播放");
      for (const angle of ["side", "top", "chart", "rear", "follow"]) {
        if (angle === "chart") await p.tap("#more37");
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
    if (url === server.resolvedUrls.local[0]) {
      // Inspect the actual Three.js racket, independent of the swing timer.
      const pose = await p.evaluate(async () => {
        const { gameState: g, player, ball } = await import("/src/game/state.js");
        const { animateStar3 } = await import("/src/render/character.js");
        const { view3 } = await import("/src/render/state.js");
        const { resetPositions } = await import("/src/game/match.js");
        const m = view3.starYou;
        resetPositions();
        Object.assign(g, { state: "rally", paused: true, pendingHit: null, timeNow: 10 });
        player.y = 5.6;
        const pos = { x: 0.35, y: 5.3, z: 2.45 };
        Object.assign(ball, pos);
        function draw() {
          animateStar3(m, player, true, 1 / 60);
          m.root.updateMatrixWorld(true);
          return m.racket.children[1].getWorldPosition(new THREE.Vector3());
        }
        function prepare(type, t) {
          g.shot = { hitter: "cpu", type, t: t - 0.33, dur: 1, pred: { ...pos, t } };
          const start = draw();
          g.shot.t = t - 0.02;
          return { drift: start.distanceTo(draw()), turn: Math.abs(m.shorts.rotation.y) };
        }
        const flat = prepare("flatClear", 0.75), high = prepare("clear", 1.6);
        // Inspect the rendered shaft rather than an internal "ready" flag.
        const shaft = (left, held, air, decision, distance = .3) => {
          Object.assign(player, { charging:held, charge:held ? .3 : 0,
            jumpT:air ? .24 : -1, jumpLock:air ? {amp:.42,dur:.54} : null });
          Object.assign(ball, { ...pos, y:player.y-distance, z:pos.z+(air ? .4 : 0) });
          g.shot.t = 1.6-left;
          g.pendingHit = decision === null ? null : { forShot:g.shot, until:11, decided:decision };
          draw();
          return new THREE.Vector3(0,1,0).applyQuaternion(m.racket.quaternion).y;
        };
        const held = [false,true].flatMap(air => [
          shaft(.19,true,air,null), shaft(.038,true,air,null), shaft(.013,true,air,true),
          shaft(.038,false,air,null), shaft(.038,false,air,false), shaft(.039,false,air,true,2),
        ]);
        const drop = shaft(.039,false,true,true);
        shaft(.2,false,false,null);
        Object.assign(ball,pos);
        g.shot = null;
        const contacts = [];
        for (const hand of ["正手", "反手"]) {
          const target = hand === "正手" ? pos : { ...pos, x: -0.48, z: 2.05 };
          Object.assign(player, { stroke30: hand, swing: 1, impact37: target, strikeTime30: 10 });
          g.timeNow = 10;
          const error = draw().distanceTo(new THREE.Vector3(target.x, target.z, target.y));
          g.timeNow += 0.14;
          contacts.push({ error, x: draw().x });
        }
        const { motion38 } = await import("/src/render/studio38.js");
        const toggle = document.getElementById("motion38"), poseButton = document.getElementById("pose38");
        toggle.click();
        draw();
        const classic = !m.studio && poseButton.disabled;
        toggle.click();
        resetPositions();
        player.y = 5.6;
        poseButton.click();
        const low = prepare("clear", 1.6);
        poseButton.click();
        const side = prepare("clear", 1.6);
        poseButton.click();
        g.shot = null;
        const trials = [];
        for (const hz of [30, 60, 120, 144]) {
          m.gait = null;
          Object.assign(player, { x: -2.4, vx: 5.4, vy: 0 });
          let slip = 0, supports = 0, gap = 1, peakHeel = 0;
          const prev = [];
          for (let i = 0; i < Math.floor(.87 * hz); i++) {
            g.timeNow = 20 + i / hz;
            player.x = -2.4 + player.vx * i / hz;
            draw();
            const points = m.limbs.map((l, j) => {
              // Measure actual rendered sole transforms at the forefoot pivot.
              const toe = l.sole.localToWorld(new THREE.Vector3(0, -1, .121 / .16));
              const planted = m.gait.feet[j].contact;
              if (planted && prev[j]?.planted) {
                slip = Math.max(slip, Math.hypot(toe.x-prev[j].toe.x, toe.z-prev[j].toe.z));
                supports++;
              }
              prev[j] = { toe, planted };
              const heel = l.sole.localToWorld(new THREE.Vector3(0, 0, -.82));
              peakHeel = Math.max(peakHeel, heel.y - toe.y);
              return toe;
            });
            gap = Math.min(gap, points[0].x - points[1].x);
          }
          const before = m.limbs[0].sole.matrixWorld.clone();
          draw();
          trials.push({ hz, supports, slip, peakHeel, gap, stable: before.equals(m.limbs[0].sole.matrixWorld) });
        }
        const serves = [];
        for (const side of [0,-.95,.95]) for (const left372 of [false,true]) for (const type of ["serveShort","serveFlick"]) {
          resetPositions();
          Object.assign(player,{left372,x:side,y:2.5});
          Object.assign(g,{server:"you", state:"serveWait", shot:null, timeNow:30});
          const wait = draw();
          const point = new THREE.Vector3(side+.22,1.15,2.18);
          const hand = m.limbs.find(l=>l.side>0).hand.getWorldPosition(new THREE.Vector3());
          hand.x += Math.sign(hand.x-side)*.084;
          hand.y -= .11;
          Object.assign(g,{state:"rally",shot:{type,hitter:"you",dur:1,t:0}});
          Object.assign(player,{strikeTime30:30, swing:1, impact37:{x:side+.22,y:2.18,z:1.15}});
          const error = draw().distanceTo(point);
          const aim = new THREE.Vector3((left372 ? 1 : -1)*(-2*side-.22)/4.8,.24,1).normalize();
          const facing = new THREE.Vector3(0,0,1).applyQuaternion(m.racket.quaternion).dot(aim);
          g.timeNow += .105;
          serves.push({facing, hold:hand.distanceTo(point), wait:wait.distanceTo(point), error, height:draw().y});
        }
        resetPositions();
        Object.assign(player,{x:0,y:1.52,left372:false});
        Object.assign(g,{state:"rally",shot:{type:"net",hitter:"cpu",dur:1,
          pred:{x:.41,y:.56,z:1.19,t:.65}}});
        const net = [];
        for (const t of [.42,.65,.74,.81]) {
          g.timeNow = 31+t;
          g.shot.t = t;
          Object.assign(ball,{x:.41,y:.56+(t-.65),z:1.19-3.2*(t-.65)});
          const head = draw();
          net.push({height:head.y,reach:player.y-head.z,hit:player.swing});
        }
        // Drive the actual rig through preparation, contact, and landing.
        const jumps = [];
        for (const left372 of [false,true]) for (const kind of ["hop","smash"]) {
          resetPositions();
          const amp = kind==="hop" ? .45 : .55, dur = kind==="hop" ? .61 : .65;
          const point = {x:left372 ? -.38 : .38,y:4.52,z:2.45+amp};
          const feed = {hitter:"cpu",type:"clear",dur:1.7,pred:{...point,t:1.3}};
          const hit = {hitter:"you",type:"smash",dur:.54,pred:{x:0,y:-4,z:.7,t:.43}};
          Object.assign(player,{x:0,y:5,left372,stroke30:"正手",strikeTime30:40});
          m.gait = m.lastCoil = null;
          const trial = {kind,left372,maxHip:0,minFeet:1};
          let prev;
          for (let i=-70;i<=123;i++) {
            const t=i*.005, airborne=Math.abs(t)<dur/2;
            Object.assign(player,{
              jumpT:airborne ? t+dur/2 : -1,jumpLock:airborne ? {amp,dur,kind} : null,
              charging:i<-14,charge:i<-14 ? .3 : 0,
              landSquashT:t>dur/2 ? Math.max(0,.24+dur/2-t) : 0,
              swing:i<0 ? 0 : Math.max(0,1-t*3.4),impact37:i<0 ? null : point,
            });
            Object.assign(g,{state:"rally",shot:i<0 ? feed : hit,timeNow:40+t,
              pendingHit:i>=-14 && i<0 ? {forShot:feed,until:41,decided:true} : null});
            g.shot.t=(i<0 ? 1.3+t : t)/g.shot.dur;
            Object.assign(ball,{x:point.x,y:point.y+3*t,z:point.z-4*t});
            const center = draw();
            const [arm,free] = m.limbs;
            const hips = m.shorts.position;
            const axis = new THREE.Vector3(1,0,0).applyQuaternion(m.shorts.quaternion);
            if (i===-10) {
              const fore = arm.hand.position.clone().sub(arm.elbow.position).normalize();
              trial.lag = new THREE.Vector3(0,1,0).applyQuaternion(m.racket.quaternion).y;
              trial.fore = fore.toArray();
            }
            if (i===0) {
              const upper = arm.elbow.position.clone().sub(arm.joint.position);
              const fore = arm.hand.position.clone().sub(arm.elbow.position);
              trial.flex = upper.angleTo(fore)*180/Math.PI;
            }
            if (i===-23) trial.tuck = hips.y-arm.shoe.position.y;
            if (i===0) trial.error = center.distanceTo(new THREE.Vector3(point.x,point.z,point.y));
            if (i===6) {
              trial.rodY = new THREE.Vector3(0,1,0).applyQuaternion(m.racket.quaternion).y;
              trial.handHigh = arm.hand.position.y-m.head.position.y;
            }
            if (i===Math.round(dur*100)+2) trial.offset = arm.sole.position.y-free.sole.position.y;
            if (prev && i>0) trial.maxHip=Math.max(trial.maxHip,Math.abs(hips.y-prev.y));
            if (airborne) trial.minFeet=Math.min(trial.minFeet,
              free.shoe.position.clone().sub(arm.shoe.position).dot(axis));
            prev=hips.clone();
          }
          jumps.push(trial);
        }
        return { jumps, held, drop, serves, net, flat, high, contacts, trials, classic, low, side, mode: motion38.pose };
      });
      for (const j of pose.jumps) {
        assert.ok(j.error<.02 && j.minFeet>.16 && j.maxHip<.03 && j.offset>.04, JSON.stringify(j));
        assert.ok(j.lag<-.78 && j.fore[2]<-.75 && Math.abs(j.fore[1])<.42,JSON.stringify(j));
        assert.ok(j.flex>4 && j.flex<34,JSON.stringify(j));
        assert.ok(j.rodY<-.30 && j.handHigh>.12,JSON.stringify(j));
        const other = pose.jumps.find(k=>k.left372===j.left372 && k.kind==="hop");
        if (j.kind==="smash") assert.ok(j.tuck+.09<other.tuck,JSON.stringify(pose.jumps));
      }
      assert.ok(pose.held.every(y=>y>.7) && pose.drop<0, JSON.stringify([pose.held,pose.drop]));
      assert.ok(pose.serves.every(s=>s.facing>.99 && s.hold<.01 && s.wait>.05 && s.wait<.15 && s.error<.01), JSON.stringify(pose.serves));
      for (let i=0;i<pose.serves.length;i+=2)
        assert.ok(pose.serves[i+1].height > pose.serves[i].height+.10,JSON.stringify(pose.serves.slice(i,i+2)));
      assert.ok(pose.net[0].reach>.64 && pose.net[1].height>pose.net[2].height+.15 &&
        pose.net[2].height>pose.net[3].height+.12 && pose.net.every(s=>!s.hit),JSON.stringify(pose.net));
      assert.ok(pose.classic && pose.low.turn > pose.side.turn + .5 && pose.mode === "auto");
      for (const trial of pose.trials) {
        assert.ok(trial.stable && trial.gap > 0 && trial.peakHeel > .08, JSON.stringify(trial));
        assert.ok(trial.supports > trial.hz * .15 && trial.slip < .01, JSON.stringify(trial));
      }
      assert.ok(pose.flat.turn > 0.35 && pose.high.turn > pose.flat.turn + 0.25);
      assert.ok(pose.high.drift < 0.03 && pose.flat.drift < 0.03);
      assert.ok(pose.contacts.every(c => c.error < 0.02));
      assert.ok(pose.contacts[0].x < 0 && pose.contacts[1].x > 0);
    }
    snapshots.push(snapshot);
    await p.close();
  }
  for (const snapshot of snapshots.slice(1)) assert.deepEqual(snapshot, snapshots[0]);
});

test("按最后一次实际击球推荐同类训练，内存不足时不会串分", () => {
  const cpu = (type) => ({ type, hitter: "cpu", frames: [] });
  const own = (type) => ({ type, hitter: "you", frames: [] });
  assert.equal(relatedDrill([cpu("serveShort")]), "serve-short");
  assert.equal(relatedDrill([cpu("serveFlick")]), "deep-clear");
  assert.equal(relatedDrill([cpu("clear"), own("drop")]), "deep-clear");
  assert.equal(relatedDrill([cpu("drop")]), "net-shot");
  assert.equal(relatedDrill([cpu("net")]), "net-shot");
  assert.equal(relatedDrill([cpu("smash")]), "defense-block");
  assert.equal(relatedDrill([cpu("lift"), own("smash")]), "short-high");
  assert.equal(relatedDrill([own("serveShort")]), null);
  const archive = createPointArchive(80);
  const clip = (type) => ({ poses: [{ values: new Float32Array(10) }], list: [cpu(type)] });
  const best = clip("smash"), recent = clip("clear");
  archive.add(best, best);
  archive.add(null, best);
  archive.add(clip("serveShort"), best);
  archive.add(recent, best);
  assert.equal(archive.get(0).clip, best);
  assert.equal(archive.get(1).clip, null);
  assert.equal(archive.get(2).clip, null);
  assert.equal(archive.get(2).drill, "serve-short");
  assert.equal(archive.get(3).clip, recent);
  archive.reset();
  assert.equal(archive.get(0), undefined);
});

test("逐分慢放、同类训练与返回战报保留所选分，重开清空旧记录", { timeout: 45000 }, async (t) => {
  const browser = await chromium.launch({ executablePath, args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 844, height: 390 }, offline: true, hasTouch: true, isMobile: true });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(5000);
  await p.addInitScript(() => {
    window.__installMotionAudit = (a) => (window.audit = a);
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => f.name === "frame" ? (window.advance = f, 0) : raf(f);
  });
  await p.goto(new URL("../index.html", import.meta.url).href);
  await p.tap("#startBtn");
  await p.evaluate(() => {
    const g = __gameTest;
    g.start();
    let time = 100;
    window.advance(time);
    for (let i = 0; i < 13; i++) {
      g.forceServe(Math.floor((i + 1) / 2), Math.floor(i / 2), "cpu");
      g.serve(i === 0 ? "flick" : "short");
      if (i % 2 === 0 && i !== 12) audit.gameState.shot.fault = "out";
      window.advance(time += 50);
      g.step(2.1);
    }
    g.step(2);
  });
  const points = p.locator("#pointStrip button");
  assert.equal(await points.count(), 13);
  assert.equal(await p.textContent("#close37"), "跳过");
  await p.tap("#close37");
  const snapshot = () => p.evaluate(() => {
    const s = window.audit.gameState;
    return [s.state, s.scoreYou, s.scoreCpu, s.bestRally, s.lastVerdict,
      document.querySelector("#pointStrip [aria-pressed=true]").textContent,
      document.querySelector("#overOverlay").innerText];
  });
  for (const [width, height] of [[568, 320], [390, 844], [844, 390]]) {
    await p.setViewportSize({ width, height });
    assert.equal(await p.locator("#overOverlay").evaluate((e) => e.scrollWidth <= e.clientWidth), true);
  }
  await points.first().tap();
  const before = await snapshot();
  assert.deepEqual(before.slice(0, 3), ["over", 6, 7]);
  assert.equal(before[5], "1");
  await p.tap("#lastReplay");
  assert.equal(await p.getAttribute("#point37", "aria-label"), "第 1 分慢放");
  assert.match(await p.textContent("#jumpShot"), /高远/);
  await p.tap("#practice37");
  assert.equal(await p.evaluate(() => audit.gameState.scenario), "deep-clear");
  assert.equal(await p.locator("#point37").isVisible(), false);
  await p.evaluate(() => __gameTest.step(5.4));
  await p.tap("#courtHome");
  assert.deepEqual(await snapshot(), before);
  await points.last().tap();
  const end = await snapshot();
  assert.equal(end[5], "13");
  await p.tap("#practicePoint");
  assert.equal(await p.evaluate(() => audit.gameState.scenario), "serve-short");
  await p.tap("#courtHome");
  assert.deepEqual(await snapshot(), end);
  await p.tap("#lastReplay");
  assert.equal(await p.getAttribute("#point37", "aria-label"), "第 13 分慢放");
  assert.match(await p.textContent("#jumpShot"), /短球/);
  await p.tap("#close37");
  await p.tap("#againBtn");
  await p.evaluate(() => {
    __gameTest.forceServe(0, 6, "cpu");
    __gameTest.serve("short");
    __gameTest.step(3);
  });
  assert.equal(await points.count(), 1);
  await p.keyboard.press("Escape");
  await p.tap("#lastReplay");
  assert.match(await p.textContent("#jumpShot"), /短球/);
  await p.tap("#practice37");
  await p.tap("#battlePause");
  await p.tap("#restartBtn");
  assert.equal(await p.textContent("#courtHome"), "大厅");
  assert.equal(await p.evaluate(() => audit.gameState.state), "serveWait");
  assert.deepEqual(errors, []);
});

test("大厅设置、三六键、战绩与暂停菜单在离线重启后保持一致", { timeout: 55000 }, async (t) => {
  const browser = await chromium.launch({ executablePath, args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 844, height: 390 }, offline: true, isMobile: true, hasTouch: true });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  // Cold WebGL startup may exceed the interaction timeout during parallel browser tests.
  await p.goto(new URL("../index.html?legacyControls=1", import.meta.url).href, { timeout: 15000 });
  for (const [width, height] of [[320, 568], [390, 844], [568, 320], [844, 390]]) {
    await p.setViewportSize({ width, height });
    assert.equal(await p.locator("#menuOverlay").evaluate((m) =>
      m.scrollWidth <= m.clientWidth && m.scrollHeight <= m.clientHeight &&
      m.querySelector("#startBtn").getBoundingClientRect().bottom < m.querySelector("nav").getBoundingClientRect().top
    ), true);
  }
  assert.equal(await p.locator(".mode-dock button:disabled").count(), 0);
  assert.equal(await p.locator("#openLan").isEnabled(), true);
  await p.tap("#openSettings");
  await p.tap('[data-scheme="6"]');
  await p.tap("#footBtn");
  await p.tap('[data-tab="visuals"]');
  for (const id of ["shadowBtn", "soundBtn", "speedBtn"]) await p.tap("#" + id);
  await p.tap("#resumeBattle");
  await p.reload();
  assert.equal(await p.textContent("#schemeName"), "六键");
  assert.equal(await p.getAttribute("#lobbySound", "aria-pressed"), "false");
  await p.tap("#openScheme");
  assert.equal(await p.getAttribute("#footBtn", "aria-pressed"), "true");
  await p.tap('[data-tab="visuals"]');
  assert.equal(await p.getAttribute("#shadowBtn", "aria-pressed"), "false");
  await p.keyboard.press("Escape");
  await p.tap("#openPractice");
  await p.tap('[data-practice="defense-block"]');
  assert.equal(await p.locator("#speedPanel").isVisible(), false);
  assert.equal(await p.locator("#sixpad").isVisible(), true);
  await p.tap("#battlePause");
  await p.tap("#pauseHome");
  await p.tap("#openRecords");
  assert.equal(await p.locator("#recordList li").count(), 0);
  await p.tap("#dismissLobbyDialog");
  await p.tap("#startBtn");
  await p.tap("#battlePause");
  assert.equal(await p.locator("#battleMenu").evaluate((m) => m.scrollHeight <= m.clientHeight), true);
  await p.tap('[data-tab="controls"]');
  await p.tap('[data-scheme="3"]');
  await p.tap("#resumeBattle");
  assert.equal(await p.locator("#pad3 button:first-child").isVisible(), true);
  await p.evaluate(() => {
    const g = __gameTest;
    g.forceServe(0, 6, "cpu");
    g.serve("short");
    g.step(3);
  });
  await p.tap("#close37");
  await p.tap("#resultHome");
  await p.reload();
  await p.tap("#openRecords");
  assert.equal(await p.locator("#recordList li").count(), 1);
  assert.match(await p.textContent("#recordList"), /负0 ∶ 7标准/);
  assert.equal(await p.textContent("#schemeName"), "三键");
  assert.deepEqual(errors, []);
});

test("现代三区滑动有回中死区，战术选择取决于触球条件", async () => {
  const { slideLane, modernIntent, modernStroke } = await import("../src/input/modern.js");
  assert.equal(slideLane(14, 0), 0);
  assert.equal(slideLane(-15, 0), -1);
  assert.equal(slideLane(-9, -1), -1);
  assert.equal(slideLane(-7, -1), 0);
  assert.equal(slideLane(20, -1), 1);
  const high = { z: 2.2, rel: 0.2, score: 0.8 };
  const low = { ...high, z: 1.2 };
  const incoming = { type: "clear" };
  assert.equal(modernIntent("z", 4, high, incoming, "net").zMode, "short");
  assert.equal(modernIntent("z", 4, low, incoming, "back").zMode, "long");
  assert.equal(modernIntent("x", 4, high, incoming, "net").dropVariant, "fast");
  assert.equal(modernIntent("x", 1, low, incoming, "back").dropVariant, "slow");
  const attack = (type, canHeavy) => modernStroke("c", incoming, { type, cls: { canHeavy } });
  assert.equal(attack("smash", true).power, 1);
  assert.equal(attack("smash", false).power, 0);
  assert.equal(attack("drive", false).reason, "平抽");
  assert.equal(attack("netKill", false).reason, "扑球");
});

test("现代长短按独立于深浅，回中抗抖，动感依旧自动选球", async () => {
  const { slideDepth, modernIntent, modernStroke } = await import("../src/input/modern.js");
  assert.deepEqual([slideDepth(15), slideDepth(20), slideDepth(13, 1),
    slideDepth(9, 1), slideDepth(-21, 1)], [0, 1, 1, 0, -1]);
  const high = { z: 2.3, rel: 0.2, score: 0.8 };
  const incoming = { type: "clear" };
  const stroke = (key, held, depth = 4) => modernIntent(key, depth, high, incoming, "back", held);
  assert.equal(stroke("z", true).zMode, "long");
  assert.equal(stroke("x", false, 1).dropVariant, "fast");
  assert.equal(stroke("x", true, 1).dropVariant, "slow");
  assert.equal(stroke("x", undefined, 1).dropVariant, "slow");
  const power = held => modernStroke("c", incoming, { type: "smash", cls: { canHeavy: true } }, held).power;
  assert.deepEqual([power(false), power(true), power(undefined)], [0, 1, 1]);
});

test("现代模式实战选边、接杀三键、低点进攻和分开保存辅助跑位", { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ executablePath, args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 844, height: 390 }, offline: true, isMobile: true, hasTouch: true });
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  await p.goto(new URL("../index.html?legacyControls=1", import.meta.url).href);
  assert.equal(await p.textContent("#schemeName"), "现代");
  await p.tap("#openScheme");
  assert.equal(await p.locator(".schemes button:disabled").count(), 0);
  assert.equal(await p.locator('[data-scheme="classic"] b').textContent(), "经典");
  assert.equal(await p.getAttribute("#footBtn", "aria-pressed"), "true");
  await p.tap('[data-scheme="3"]');
  assert.equal(await p.getAttribute("#footBtn", "aria-pressed"), "false");
  await p.tap('[data-scheme="modern"]');
  await p.tap("#resumeBattle");
  await p.reload();
  await p.tap("#startBtn");
  await p.tap("#switch26");
  assert.equal(await p.locator("#sixpad").isVisible(), true);
  await p.tap("#switch26");
  assert.equal(await p.getAttribute("#switch26", "data-scheme-name"), "modern");
  await p.tap("#pad3 button:first-child");
  await p.waitForFunction(() => document.querySelector("#pad3").innerText.includes("后场"));
  const results = await p.evaluate(() => {
    const g = __gameTest;
    const key = (type, key) => window.dispatchEvent(new KeyboardEvent(type, { key }));
    const pointer = (i, type, dx = 0, dy = 0) => document.querySelector("#pad3").children[i]
      .dispatchEvent(new PointerEvent("pointer" + type, { pointerId: 1, clientX: 600 + dx, clientY: 270 - dy }));
    const target = document.getElementById("laneTarget");
    function start(id) {
      g.scenario(id);
      g.setPaused(false);
    }
    function outcome() {
      for (let i = 0; i < 260 && g.getState().shot?.hitter === "cpu"; i++) g.step(0.008);
      const { shot } = g.getState();
      const x = shot?.actualX;
      const lane = Math.abs(x) <= 2.59 / 3 ? 0 : Math.sign(x);
      return [shot?.hitter, shot?.type, lane];
    }
    const defense = [];
    for (let i = 0; i < 3; i++) {
      start("defense-block");
      pointer(i, "down");
      pointer(i, "move", -24);
      const dx = [-10, 3, 22][i];
      pointer(i, "move", dx);
      const hint = document.getElementById("feedback").textContent;
      const visible = !target.hidden && !!target.style.clipPath;
      pointer(i, "up", dx);
      defense.push([hint, visible && target.hidden, ...outcome()]);
    }
    start("net-shot");
    pointer(2, "down");
    pointer(2, "cancel");
    const cancel = target.hidden && !g.getState().pendingHit;
    pointer(2, "down");
    pointer(2, "up", 20);
    const low = outcome();
    start("flat-clear");
    key("keydown", "k");
    key("keydown", "ArrowRight");
    const before = g.getState().player.x;
    g.step(0.22);
    const still = g.getState().player.x;
    key("keydown", "a");
    g.step(0.06);
    const left = g.getState().player.x;
    key("keyup", "a");
    key("keyup", "k");
    key("keyup", "ArrowRight");
    const opposite = outcome();
    g.setPaused(true);
    const original = Math.random;
    const shots = [];
    // Release at the same instant for every stroke. Only the hold and aim vary.
    function probe(i, hold, depth, keyboard = false) {
      let seed = 777;
      Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      start("flat-clear");
      const delay = hold ? 0.21 : 0.03;
      g.step(g.getState().shot.dur * 0.52 - delay);
      if (keyboard) {
        key("keydown", "j");
        const dir = depth > 0 ? "ArrowUp" : "ArrowDown";
        key("keydown", dir);
        key("keyup", dir);
        g.step(delay);
        key("keyup", "j");
      } else {
        pointer(i, "down");
        g.step(delay);
        pointer(i, "up", 0, depth * 26);
      }
      const [, type] = outcome();
      const { actualDepth, speedKmh } = g.getState().shot;
      return { type, actualDepth, speedKmh };
    }
    for (const i of [0, 1, 2]) for (const held of [false, true])
      shots.push([-1, 0, 1].map(depth => probe(i, held, depth)));
    const keyboard = [-1, 1].map(depth => probe(0, true, depth, true));
    Math.random = original;
    g.setPaused(true);
    return { defense, cancel, low, before, still, left, opposite, shots, keyboard };
  });
  const { shots, keyboard } = results;
  assert.deepEqual(shots.map(row => row[1].type), ["flatClear", "clear", "drop", "drop", "smash", "smash"]);
  for (const [short, neutral, deep] of shots)
    assert.ok(short.actualDepth < neutral.actualDepth && neutral.actualDepth < deep.actualDepth,
      JSON.stringify([short, neutral, deep]));
  assert.ok(shots[2][1].actualDepth > shots[3][1].actualDepth);
  assert.ok(shots[4][1].speedKmh < shots[5][1].speedKmh);
  assert.deepEqual(keyboard, [shots[1][0], shots[1][2]]);
  assert.deepEqual(results.defense, [
    ["挑深 · 左路　松手出拍", true, "you", "lift", -1],
    ["挡网 · 中路　松手出拍", true, "you", "push", 0],
    ["反抽 · 右路　松手出拍", true, "you", "drive", 1],
  ]);
  assert.ok(results.cancel);
  assert.deepEqual(results.low, ["you", "netKill", 1]);
  assert.equal(results.before, results.still);
  assert.ok(results.left < results.still);
  assert.deepEqual(results.opposite, ["you", "drop", 1]);
  assert.deepEqual(errors, []);
});

test("动感模式按对手的移动和站位选空当，拖动可指定方向", async () => {
  const { chooseDynamic } = await import("../src/game/dynamic.js");
  const player = { x: -0.2, y: 4.7 };
  const high = { score: 0.81, rel: 0.3, z: 2.45, hand: "正手" };
  const pick = (y, vx, direction, contact = high) =>
    chooseDynamic(contact, player, { x: 0.28, y, vx }, { type: "clear" }, direction);
  assert.equal(pick(-5.4, 3).key, "x");
  assert.equal(pick(-1.5, 3).key, "z");
  assert.equal(pick(-3.2, 3).key, "c");
  assert.ok(pick(-3.2, 3).x < 0);
  assert.ok(pick(-3.2, 3, "right").x > 0);
  assert.equal(pick(-3.2, 3, "deep").key, "z");
  assert.equal(pick(-3.2, 3, "short").key, "x");
  assert.equal(pick(-3.2, 3, "auto", { ...high, z: 0.64 }).key, "z");
});

test("动感模式一键发接、自动步法、手动接管、回中与单拍输入隔离", { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ executablePath, args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 844, height: 390 }, offline: true, isMobile: true, hasTouch: true });
  p.setDefaultTimeout(7000);
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  await p.goto(new URL("../index.html", import.meta.url).href);
  await p.tap("#openScheme");
  await p.tap('[data-scheme="dynamic"]');
  assert.equal(await p.isDisabled("#footBtn"), true);
  await p.tap("#resumeBattle");
  await p.reload();
  assert.equal(await p.textContent("#schemeName"), "动感");
  await p.tap("#startBtn");
  assert.ok(await p.isVisible("#dynamicHit"));
  for (const id of ["pad3", "sixpad", "step36"]) assert.ok(!await p.isVisible("#" + id));
  await p.tap("#battlePause");
  await p.tap("#editKeys");
  assert.equal(await p.locator("#keyTargets button").count(), 2);
  await p.tap("#cancelKeys");
  await p.tap("#resumeBattle");
  await p.tap("#dynamicHit");
  assert.equal(await p.evaluate(() => __gameTest.getState().lastServe.type), "serveShort");
  const r = await p.evaluate(() => {
    const g = __gameTest;
    const key = (type, key = " ") => window.dispatchEvent(new KeyboardEvent("key" + type, { key }));
    const tap = () => { key("down"); key("up"); };
    const hit = document.getElementById("dynamicHit");
    const pointer = (type, x = 0, y = 0) => hit.dispatchEvent(new PointerEvent("pointer" + type, {
      pointerId: 1, clientX: 700 + x, clientY: 290 + y,
    }));
    const waitHit = () => {
      let jump = 0;
      for (let i = 0; i < 250 && g.getState().state === "rally" && g.getState().shot?.hitter === "cpu"; i++) {
        g.step(0.01);
        jump = Math.max(jump, g.playerState().jumpHeight);
      }
      const { shot, player } = g.getState();
      return { hitter: shot?.hitter, type: shot?.type, x: shot?.actualX, jump, player };
    };
    g.forceServe(0, 0, "you");
    pointer("down"); pointer("up", 0, -30);
    const serve = g.getState().shot.type;
    g.forceServe(0, 0, "cpu");
    g.serve("short");
    key("down");
    g.step(1.18);
    key("up");
    const held = g.getState();
    g.scenario("deep-clear");
    pointer("down"); pointer("cancel");
    const canceled = !g.getState().pendingHit;
    const start = g.getState().player;
    key("down", "a");
    g.step(0.18);
    key("up", "a");
    const manual = g.getState().player;
    g.step(0.86);
    const auto = g.getState().player;
    pointer("down"); pointer("move", -28); pointer("up", -28);
    const left = waitHit();
    g.step(0.28);
    const recovered = g.getState().player;
    g.scenario("heavy-smash");
    g.step(0.42);
    tap();
    const attack = waitHit();
    g.scenario("defense-block");
    g.step(0.13);
    pointer("down"); pointer("up", 24);
    const defense = waitHit();
    g.forceServe(0, 0, "cpu");
    g.serve("flick");
    const initial = g.getState().player;
    g.step(0.8);
    const moved = g.getState().player;
    g.step(1.68);
    const idle = g.getState();
    g.scenario("deep-clear");
    tap();
    document.getElementById("switch26").click();
    const cleared = !g.getState().pendingHit;
    g.setPaused(true);
    return { serve, held: held.scoreCpu, canceled, start, manual, auto, left, recovered, attack, defense,
      moved, initial, idle: idle.scoreCpu, cleared };
  });
  assert.equal(r.serve, "serveFlick");
  assert.equal(r.held, 1);
  assert.ok(r.canceled);
  assert.ok(r.manual.x < r.start.x - 0.4 && r.auto.x > r.manual.x + 0.4);
  assert.ok(r.left.hitter === "you" && r.left.x < -0.8);
  assert.ok(r.recovered.y < r.left.player.y - 0.3);
  assert.ok(r.attack.jump > 0.25 && r.attack.type === "smash");
  assert.ok(r.defense.hitter === "you" && r.defense.x > 0.8);
  assert.ok(r.moved.y > r.initial.y + 1);
  assert.equal(r.idle, 1);
  assert.ok(r.cleared);
  await p.tap("#switch26");
  assert.equal(await p.getAttribute("#switch26", "data-scheme-name"), "dynamic");
  assert.deepEqual(errors, []);
});

test("经典瞄准支持连续两轴输入、边缘触控和球路锁定", async () => {
  const { aimKeyboard, classicPlan, classicTarget, stickAxis } = await import("../src/input/classic.js");
  assert.equal(stickAxis(-4, 90), 0);
  assert.ok(stickAxis(45, 90) > stickAxis(33, 90));
  assert.ok(stickAxis(20, 90, { sensitivity: 140, deadZone: 5 }) > stickAxis(20, 90));
  assert.equal(stickAxis(27, 30), 1);
  const aim = { zone: "back", ctx: "back", fixed: 2, u: 0, v: 0 };
  aimKeyboard(aim, 1, -1, 0);
  const first = classicTarget(aim);
  aimKeyboard(aim, 0, 0, 155);
  const next = classicTarget(aim);
  assert.ok(next.x > first.x && next.depth < first.depth);
  aimKeyboard(aim, 0, 0, 300);
  assert.deepEqual(classicTarget(aim), next);
  for (const zone of ["back", "net", "guard"]) {
    for (let fixed = 0; fixed < 6; fixed++) {
      const shots = [-1, -0.5, 0, 0.5, 1].map(v => classicPlan({ ...aim, zone, fixed, v }));
      assert.equal(new Set(shots.map(s => s.name)).size, 1);
      assert.ok(shots.slice(1).every((s, i) => s.classic.depth > shots[i].classic.depth));
    }
  }
});

test("经典触屏选向左右对称，保留小幅精调与边线可达性", async () => {
  const { lateralAim } = await import("../src/input/classic.js");
  for (const room of [32, 37.5, 43, 53, 61, 100]) {
    for (const sensitivity of [60, 100, 160]) {
      const config = { sensitivity, deadZone: 5 };
      const samples = Array.from({ length: 81 }, (_, i) => lateralAim(i, room, config));
      assert.equal(samples[5], 0);
      assert.ok(samples[6] > 0);
      assert.ok(samples.every((v, i) => v <= 1 && (!i || v >= samples[i - 1])));
      assert.equal(lateralAim(room - 4, room, config), 1);
      assert.ok(samples.every((v, i) => v === -lateralAim(-i, room, config)));
    }
  }
  for (const room of [37.5, 43, 53, 61, 100]) assert.equal(lateralAim(27, room), 22 / 52);
});

test("经典手机滑动在三种横屏下可选两侧，旧版只限训练，高远改幅不改变轻点与压线", { timeout: 70000 }, async (t) => {
  const browser = await chromium.launch({ executablePath, args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const p = await browser.newPage({ isMobile: true, hasTouch: true, offline: true, viewport: { width: 844, height: 390 } });
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  await p.goto(new URL("../index.html", import.meta.url).href);
  await p.tap("#lobbySound");
  await p.tap("#openScheme");
  await p.tap('[data-scheme="classic"]');
  assert.equal(await p.isVisible("#legacyTraining"), false);
  await p.tap("#resumeBattle");
  await p.tap("#startBtn");
  for (const [width, height] of [[667, 320], [844, 390], [1280, 576]]) {
    await p.setViewportSize({ width, height });
    await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const pairs = await p.evaluate(() => {
      const g = __gameTest;
      g.setPaused(false);
      g.scenario("flat-clear");
      const buttons = document.getElementById("sixpad").children;
      const results = [2, 3, 5].map(i => {
        const b = buttons[i], box = b.getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        const fire = (type, dx = 0) => b.dispatchEvent(new PointerEvent(type, {
          pointerId: 1, clientX: x + dx, clientY: y,
        }));
        fire("pointerdown");
        const targets = [-27, 27, -57, 57].map(dx => {
          fire("pointermove", dx);
          return document.getElementById("feedback").textContent.split(" · ")[1];
        });
        fire("pointercancel");
        return { targets, room: innerWidth - x };
      });
      g.setPaused(true);
      return results;
    });
    for (const { room, targets } of pairs) {
      assert.ok(room >= 60.9, width + "px viewport, available " + room);
      assert.deepEqual(targets, ["左 1.14 m", "右 1.14 m", "左 2.69 m", "右 2.69 m"]);
    }
  }
  const result = await p.evaluate(() => {
    const g = __gameTest;
    const oldRandom = Math.random;
    const toggle = document.getElementById("legacyTraining");
    const button = document.querySelector("#sixpad").children[3];
    const trial = (dy, i) => {
      let seed = 150150 + i;
      Math.random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
      g.start();
      g.setPaused(false);
      g.scenario("flat-clear");
      g.step(g.getState().shot.dur * 0.42);
      for (const type of ["pointerdown", "pointermove", "pointerup"]) {
        const move = type !== "pointerdown";
        button.dispatchEvent(new PointerEvent(type, { pointerId: 1,
          clientX: 600 + (move ? (i % 3 - 1) * 41 : 0), clientY: 220 - (move ? dy : 0) }));
      }
      for (let k = 0; k < 250 && g.getState().shot?.hitter === "cpu"; k++) g.step(.01);
      const s = g.getState().shot;
      if (s?.hitter !== "you" || s.type !== "clear") throw new Error("Expected a clear");
      return [s.actualDepth, s.fault];
    };
    const group = () => ({
      control: [-41, 0, 57].map(dy => trial(dy, 5)),
      shots: Array.from({ length: 30 }, (_, i) => trial(25, i)),
      feedback: document.getElementById("feedback").textContent,
    });
    const tuned = group();
    document.getElementById("battlePause").click();
    document.querySelector('[data-tab="controls"]').click();
    const visible = !!toggle.offsetWidth;
    toggle.click();
    document.getElementById("resumeBattle").click();
    const original = group();
    g.forceServe(0, 0, "cpu");
    g.serve("flick");
    const send = (type, dx) => button.dispatchEvent(new PointerEvent(type, {
      pointerId: 1, clientX: innerWidth - 38 + dx, clientY: 220,
    }));
    send("pointerdown", 0);
    send("pointermove", 27);
    const match = document.getElementById("feedback").textContent;
    send("pointercancel", 27);
    Math.random = oldRandom;
    g.setPaused(true);
    return { tuned, original, visible, match };
  });
  const count = batch => batch.shots.filter(([, fault]) => fault === "out").length;
  assert.ok(result.visible);
  assert.match(result.match, /右 1\.14 m/);
  assert.equal(count(result.original), 25);
  assert.ok(count(result.tuned) <= 5);
  assert.deepEqual(result.tuned.control, result.original.control);
  assert.ok(result.tuned.shots.every(([depth]) => depth > 6.35));
  assert.match(result.tuned.feedback, /目标.*\n.*预计/);
  assert.deepEqual(errors, []);
});

test("键盘选向：现代独立方向键，经典和动感保留 WASD 选向", { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ executablePath, args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 }, offline: true });
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  await p.goto(new URL("../index.html", import.meta.url).href);
  await p.click("#openScheme");
  await p.click('[data-scheme="classic"]');
  await p.click("#resumeBattle");
  await p.click("#startBtn");
  await p.keyboard.down("u");
  await p.keyboard.press("d");
  assert.match(await p.innerText("#feedback"), /发球区偏右/);
  assert.match(await p.innerText("#hot"), /发长／发短/);
  await p.keyboard.up("u");
  assert.equal(await p.evaluate(() => __gameTest.getState().shot?.type), "serveFlick");
  const results = await p.evaluate(() => {
    const g = __gameTest;
    const mode = m => document.querySelector('[data-scheme="' + m + '"]').click();
    const send = (key, down, repeat = false) =>
      window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { key, repeat }));
    const tap = key => { send(key, true); send(key, false); };
    const state = () => g.getState();
    const start = () => {
      g.scenario("flat-clear");
      g.step(state().shot.dur * 0.42);
    };
    const finish = () => {
      for (let i = 0; i < 260 && state().shot?.hitter === "cpu"; i++) g.step(0.008);
      const s = state().shot;
      return [s?.hitter, s?.type, Math.abs(s?.actualX) < 0.86 ? 0 : Math.sign(s?.actualX)];
    };
    const aim = (shot, side) => {
      start();
      const before = state().player;
      send(shot, true);
      if (side) tap(side);
      g.step(0.06);
      const after = state().player;
      send(shot, false);
      return [before.x === after.x && before.y === after.y, ...finish()];
    };
    const classic = [..."uiojkl"].map((k, i) => aim(k, i % 2 ? "d" : "a"));
    g.scenario("defense-block");
    send("o", true);
    const guard = document.getElementById("hot").textContent;
    send("o", false);
    start();
    send("i", true);
    const depth = () => Number(document.getElementById("feedback").textContent.split("深 ")[1].split(" ")[0]);
    const center = depth();
    tap("w");
    const deep = depth();
    tap("s");
    const short = depth();
    send("i", false);
    start();
    send("s", true);
    send("i", true);
    const runDepth = depth();
    send("s", false);
    send("i", false);
    // Keep running left while selecting the opposite lane, then let go.
    const cross = (direction) => {
      start();
      const x = state().player.x;
      send("a", true);
      send("k", true);
      const same = document.getElementById("feedback").textContent.includes("左");
      send(direction, true);
      g.step(0.065);
      const moving = state().player.x < x;
      send("a", false);
      send("k", false);
      send(direction, true, true);
      g.step(0.09);
      const noTurn = state().player.x <= x;
      send(direction, false);
      return [same, moving, noTurn, ...finish()];
    };
    const crossClassic = cross("d");
    mode("modern");
    const crossModern = cross("ArrowRight");
    const modern = [aim("j", "ArrowLeft"), aim("k", "ArrowRight"), aim("l", null)];
    const serve = (key, dir) => {
      g.forceServe(0, 0, "you");
      send(key, true);
      if (dir) tap(dir);
      send(key, false);
      return state().shot?.type;
    };
    const modernServe = [serve("j"), serve("k")];
    mode("dynamic");
    const dynamicServe = [serve(" "), serve(" ", "w")];
    const dynamic = aim(" ", "a");
    g.setPaused(true);
    return { classic, guard, modern, center, deep, short, runDepth, crossClassic, crossModern, modernServe, dynamicServe, dynamic };
  });
  assert.deepEqual(results.classic.map(r => r[2]), ["flatClear", "drop", "smash", "clear", "drop", "smash"]);
  assert.match(results.guard, /挑深／挡网／反抽/);
  assert.ok(results.classic.every(([still, hitter,, side], i) => still && hitter === "you" && side === (i % 2 ? 1 : -1)));
  assert.ok(results.short < results.center && results.center < results.deep);
  assert.equal(results.center, results.runDepth);
  for (const run of [results.crossClassic, results.crossModern])
    assert.deepEqual(run, [true, true, true, "you", "drop", 1]);
  assert.deepEqual(results.modern, [
    [true, "you", "flatClear", -1], [true, "you", "drop", 1], [true, "you", "smash", 0],
  ]);
  assert.deepEqual(results.modernServe, ["serveFlick", "serveShort"]);
  assert.deepEqual(results.dynamicServe, ["serveShort", "serveFlick"]);
  assert.equal(results.dynamic[1], "you");
  assert.equal(results.dynamic[3], -1);
  assert.deepEqual(errors, []);
});

test("经典手动六键、发球区、真实落点、手动起跳及偏好保存", { timeout: 70000 }, async (t) => {
  const browser = await chromium.launch({ executablePath, args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 844, height: 390 }, offline: true, isMobile: true, hasTouch: true });
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  p.setDefaultTimeout(8000);
  await p.goto(new URL("../index.html?legacyControls=1", import.meta.url).href);
  await p.tap("#openScheme");
  await p.tap('[data-scheme="classic"]');
  assert.equal(await p.isVisible("#footBtn"), false);
  await p.fill('[name="sensitivity"]', "145");
  await p.fill('[name="deadZone"]', "9");
  await p.tap("#showClassicAim");
  await p.tap("#resumeBattle");
  await p.reload();
  assert.equal(await p.textContent("#schemeName"), "经典");
  await p.tap("#openScheme");
  assert.equal(await p.inputValue('[name="sensitivity"]'), "145");
  assert.equal(await p.inputValue('[name="deadZone"]'), "9");
  assert.equal(await p.getAttribute("#showClassicAim", "aria-pressed"), "false");
  await p.tap("#resetClassic");
  assert.equal(await p.getAttribute("#showClassicAim", "aria-pressed"), "true");
  assert.equal(await p.inputValue('[name="sensitivity"]'), "100");
  assert.equal(await p.inputValue('[name="deadZone"]'), "5");
  await p.tap("#resumeBattle");
  await p.tap("#startBtn");
  assert.equal(await p.locator("#sixpad button:visible").count(), 6);
  await p.tap("#battlePause");
  await p.tap("#editKeys");
  assert.equal(await p.locator("#keyTargets button").count(), 8);
  await p.fill("#keyFade", "65");
  await p.tap("#saveKeys");
  await p.tap('[data-tab="controls"]');
  await p.tap('[data-scheme="6"]');
  assert.equal(await p.locator("#sixpad button").first().evaluate(b => b.style.opacity), "");
  await p.tap('[data-scheme="classic"]');
  assert.equal(await p.locator("#sixpad button").first().evaluate(b => b.style.opacity), "0.65");
  await p.tap("#resumeBattle");
  const result = await p.evaluate(() => {
    const g = __gameTest;
    const send = (type, key) => window.dispatchEvent(new KeyboardEvent("key" + type, { key }));
    const button = (i, type, dx = 0, dy = 0) => document.querySelector("#sixpad").children[i]
      .dispatchEvent(new PointerEvent("pointer" + type, { pointerId: 1, clientX: 600 + dx, clientY: 220 - dy }));
    const marker = document.getElementById("aim");
    const serves = [0, 1].map(n => {
      g.forceServe(n, 0, "you");
      button(n, "down");
      const start = marker.style.left;
      button(n, "move", -23, 14);
      const preview = !marker.hidden && marker.style.left !== start && g.getState().state === "serveWait";
      button(n, "up", -23, 14);
      const { shot, lastServe } = g.getState();
      return [preview && marker.hidden, shot.type, Math.sign(shot.actualX) === lastServe.recvSign, shot.actualDepth];
    });
    g.scenario("deep-clear");
    const start = g.getState().player;
    send("down", "ArrowRight");
    g.step(0.42);
    send("up", "ArrowRight");
    const stayed = g.getState().player;
    button(0, "down");
    button(0, "cancel");
    const canceled = marker.hidden && !g.getState().pendingHit;
    const play = (id, i, dx, dy) => {
      g.scenario(id);
      g.step(g.getState().shot.dur * 0.42);
      button(i, "down");
      button(i, "move", dx, dy);
      button(i, "up", dx, dy);
      for (let k = 0; k < 260 && g.getState().shot?.hitter === "cpu"; k++) g.step(0.008);
      const { shot } = g.getState();
      return [shot?.hitter, shot?.type, shot?.variant, shot?.actualX, shot?.actualDepth];
    };
    const back = Array.from({length: 6}, (_, i) => play("flat-clear", i, -30, 0));
    const front = Array.from({length: 6}, (_, i) => play("net-shot", i, 25, 0));
    const guard = Array.from({length: 6}, (_, i) => play("defense-block", i, 0, 0));
    const depths = [-42, 0, 42].map(dy => play("flat-clear", 1, 28, dy));
    const smashes = [-48, 48].map(dy => play("flat-clear", 5, 0, dy));
    g.scenario("heavy-smash");
    send("down", "a");
    send("down", "Shift");
    g.step(0.12);
    send("up", "Shift");
    const feet = g.playerState().jumpHeight;
    send("down", "Shift");
    g.step(0.12);
    const jump = g.playerState().jumpHeight;
    send("up", "Shift");
    send("up", "a");
    g.setPaused(true);
    return { serves, stayed, start, canceled, back, front, guard, depths, smashes, feet, jump };
  });
  assert.deepEqual(result.serves.map(s => s.slice(0, 3)), [[true, "serveFlick", true], [true, "serveShort", true]]);
  assert.ok(result.serves[0][3] > 4.6 && result.serves[1][3] < 3.6);
  assert.deepEqual(result.start, result.stayed);
  assert.ok(result.canceled);
  assert.deepEqual(result.back.map(s => s[1]), ["flatClear", "drop", "smash", "clear", "drop", "smash"]);
  assert.deepEqual(result.front.map(s => s[1]), ["push", "push", "netKill", "lift", "net", "netKill"]);
  assert.deepEqual(result.guard.map(s => s[1]), ["lift", "push", "drive", "lift", "push", "drive"]);
  assert.ok([...result.back, ...result.front, ...result.guard].every(s => s[0] === "you"));
  assert.ok(result.back.every(s => s[3] < 0) && result.front.every(s => s[3] > 0));
  assert.ok(result.depths.every(s => s[2] === "chopDrop" && s[3] > 0));
  assert.ok(result.depths[0][4] < result.depths[1][4] && result.depths[1][4] < result.depths[2][4]);
  assert.ok(result.smashes[0][4] < result.smashes[1][4]);
  assert.equal(result.feet, 0);
  assert.ok(result.jump > 0);
  assert.deepEqual(errors, []);
});
