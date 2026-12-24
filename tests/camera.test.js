import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";

// Run the real simulation and camera at a fixed timestep independent of GPU speed.
// The optical test deliberately uses the actual projection matrix including clipping.
function sampleViews({ fps, modes, scenarios }) {
  const g = window.__gameTest;
  const a = window.audit;
  const { player, ball, view3 } = a;
  const v = new THREE.Vector3();
  const { standMesh, crowdMesh, chair, signs } = view3.arena;
  const environment = [standMesh, crowdMesh, chair, ...signs];
  const ray = new THREE.Raycaster();
  const direction = new THREE.Vector3();
  view3.scene3.updateMatrixWorld(true);
  const samples = [];
  const traces = new Map();
  const random = Math.random;
  try {
    for (const mode of modes)
      for (const id of scenarios) {
        // Replay identical AI decisions for each lens, including recovery steps.
        let seed = 20261224;
        Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
        g.start();
        g.camPreset(mode);
        a.updateCamera3();
        g.scenario(id);
        const shot = a.gameState.shot;
        const trace = [];
        const stats = {
          mode,
          id,
          frames: 0,
          out: 0,
          front: 0,
          miss: 0,
          lastT: 0,
          unmarked: 0,
          beforePass: 0,
          maxY: -Infinity,
          minY: Infinity,
          maxTurn: 0,
          croppedFeet: 0,
          passed: 0,
          crossedVisible: 0,
          behind: 0,
          missingCue: 0,
          wrongSide: 0,
        };
        const prev = new THREE.Quaternion(),
          foot = new THREE.Vector3();
        for (let i = 0; i < fps * 3 && shot === a.gameState.shot && shot.t < 0.999; i++) {
          const dt = Math.min(1 / fps, (0.999 - shot.t) * shot.dur);
          if (dt < 1e-6) break;
          g.step(dt);
          if (shot !== a.gameState.shot || a.gameState.state !== "rally") break;
          a.updateCamera3(dt);
          const cam = view3.camera3;
          v.set(ball.x, ball.z, ball.y).project(cam);
          const extent = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z));
          if (!Number.isFinite(extent)) throw Error("Invalid projection " + mode + " " + id);
          const out = extent > 1;
          // Projection alone misses a stand or a board between the camera and the shuttle.
          if (!out && fps === 60 && i % 5 === 0) {
            direction.set(ball.x, ball.z, ball.y).sub(cam.position);
            ray.near = cam.near;
            ray.far = direction.length() - 0.01;
            ray.set(cam.position, direction.normalize());
            const hit = ray.intersectObjects(environment, true)[0];
            if (hit) throw Error(`Arena blocks shuttle: ${mode} ${id} frame ${i} ${hit.object.geometry.type}`);
          }
          stats.frames++;
          if (out) stats.out++;
          if (ball.y > player.y) {
            stats.passed++;
            if (!out) stats.crossedVisible++;
          }
          if (
            (mode === "side" || mode === "shoulder") &&
            foot.set(player.x, 0, player.y).project(cam).y < -0.9
          )
            stats.croppedFeet++;
          if (out && !view3.shuttleCue) stats.unmarked++;
          stats.lastT = shot.t;
          if (ball.y <= player.y) {
            if (out) stats.beforePass++;
            if (view3.shuttleCue?.behind) throw Error("Early behind cue");
          } else if (mode === "first") {
            const cue = view3.shuttleCue;
            if (!cue?.behind) stats.missingCue++;
            else if (cue.dx !== (Math.abs(ball.x - player.x) < 0.18 ? 0 : Math.sign(ball.x - player.x)))
              stats.wrongSide++;
          }
          if (stats.frames > 1)
            stats.maxTurn = Math.max(stats.maxTurn, (prev.angleTo(cam.quaternion) * 180) / Math.PI);
          prev.copy(cam.quaternion);
          stats.maxY = Math.max(stats.maxY, v.y);
          stats.minY = Math.min(stats.minY, v.y);
          const contact = a.evaluateContact(player, true);
          const reachable =
            contact.dxy <= a.playerReachFor(contact, shot.type) &&
            ball.y > -0.05 &&
            ball.z >= 0.05 &&
            ball.z <= a.effReachOf(player) + a.reachTolOf(player, shot.type);
          trace.push([ball.x, ball.y, ball.z, player.x, player.y, a.cpu.x, a.cpu.y, reachable]);
          if (!reachable) continue;
          if (ball.y <= player.y) {
            stats.front++;
            if (out) stats.miss++;
          } else {
            stats.behind++;
          }
        }
        if (!traces.has(id)) traces.set(id, trace);
        const baseline = traces.get(id);
        const index = trace.findIndex((pt, i) => JSON.stringify(pt) !== JSON.stringify(baseline[i]));
        if (index !== -1 || baseline.length !== trace.length)
          throw Error(
            "Simulation changed with camera " +
              mode +
              " " +
              id +
              " frame " +
              index +
              " " +
              JSON.stringify([trace[index], baseline[index]]),
          );
        samples.push(stats);
      }
  } finally {
    Math.random = random;
  }
  return samples;
}

// Exercise the real overlay as well as the direction calculation. Use a
// separate setup from the trajectory comparisons so test positions stay local.
function checkCueLifecycle() {
  const g = window.__gameTest;
  const { view3, ball, player, updateCamera3, draw } = window.audit;
  const cam = view3.camera3;
  g.start();
  g.camPreset("first");
  g.scenario("deep-clear");
  g.step(g.getState().shot.dur * 0.84);
  g.setPaused(true);
  const ctx = view3.fxCtx,
    fill = ctx.fillText;
  const labels = [];
  ctx.fillText = function (label, ...args) {
    if (["左后方", "正后方", "右后方"].includes(label)) labels.push(label);
    return fill.call(this, label, ...args);
  };
  try {
    for (const offset of [-0.55, 0, 0.55]) {
      g.setPlayer(ball.x - offset, player.y);
      draw();
    }
  } finally {
    ctx.fillText = fill;
  }
  g.camPreset("match");
  updateCamera3(0);
  const cleared = view3.shuttleCue === null;
  g.setCam({ camHeight: 6.2, camYaw: 7 });
  updateCamera3(0);
  const projection = cam.projectionMatrix.clone();
  const pose = cam.matrixWorld.clone();
  g.setPaused(false);
  g.scenario("deep-clear");
  g.step(g.getState().shot.dur * 0.38);
  updateCamera3(1 / 60);
  const fixed = projection.equals(cam.projectionMatrix) && pose.equals(cam.matrixWorld) && !view3.shuttleCue;
  g.camPreset("side");
  updateCamera3(1 / 60);
  const frozen = cam.projectionMatrix.clone(),
    where = cam.matrixWorld.clone();
  for (let i = 0; i < 10; i++) updateCamera3(0);
  const stable = frozen.equals(cam.projectionMatrix) && where.equals(cam.matrixWorld);
  g.camPreset("first");
  g.start();
  updateCamera3(0);
  return { labels, cleared, fixed, stable, reset: view3.shuttleCue === null };
}

function checkShuttleSize(modes) {
  const { view3, draw, ball } = window.audit;
  const g = window.__gameTest;
  // Measure the actual feather tips, including any scale inherited from a parent.
  function measure(shuttle) {
    const skirt = shuttle.children[2];
    const vertices = skirt.geometry.attributes.position;
    const tip = new THREE.Vector3();
    let radius = 0;
    for (let i = 0; i < vertices.count; i++) {
      tip.fromBufferAttribute(vertices, i);
      radius = Math.max(radius, Math.hypot(tip.x, tip.y));
    }
    return 2 * radius * skirt.getWorldScale(tip).x;
  }
  const render = view3.renderer3.render;
  view3.renderer3.render = () => {};
  try {
    for (const mode of [...modes, "custom"]) {
      g.start();
      if (mode === "custom") g.setCam({ camHeight: 6.2, camYaw: 7, camWidth: 1.1 });
      else g.camPreset(mode);
      for (const server of ["you", "cpu"]) {
        g.forceServe(0, 0, server);
        draw();
        const first = mode === "first" && server === "you";
        const shuttle = first ? view3.hands.children.at(-1) : view3.shuttle3;
        const diameter = measure(shuttle);
        const maxHeld = mode === "first" && server === "cpu" ? 0.095 : 0.063;
        if (!shuttle.visible || !(diameter >= 0.063 - 1e-6 && diameter <= maxHeld + 1e-6))
          throw Error("Invalid serve size " + [mode, server, diameter]);
        g.serve("short");
        for (const dt of [0.04, 0.12, 0.15]) {
          g.step(dt);
          draw();
          const flying = view3.shuttle3;
          const size = measure(flying);
          const valid = mode === "first"
            ? size >= 0.063 - 1e-6 && size <= 0.15 + 1e-6
            : Math.abs(size - 0.063) < 1e-6;
          if (!flying.visible || !valid) throw Error("Invalid flight size " + [mode, server, size]);
          if (!flying.position.equals(new THREE.Vector3(ball.x, ball.z, ball.y)))
            throw Error("Shuttle diverged from shot " + mode);
        }
      }
    }
  } finally {
    view3.renderer3.render = render;
  }
}

test("比赛镜头追踪身前来球，并提示第一人称身后球", { timeout: 60000 }, async (t) => {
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
  const modes = ["match", "low", "overhead", "corner", "side", "shoulder", "first", "classic"];
  const scenarios = ["deep-clear", "net-shot", "defense-block"];
  const failures = [];
  for (const [width, height] of [
    [1280, 720],
    [844, 390],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: width === 844,
      hasTouch: width === 844,
    });
    await page.addInitScript(() => (window.__installMotionAudit = (a) => (window.audit = a)));
    await page.goto(new URL("../index.html", import.meta.url).href);
    await page.waitForFunction(
      () => window.audit?.view3.camera3 && window.__gameTest?.frameTiming().frames > 1,
    );
    await page.click("#startBtn");
    await page.waitForFunction((width) => window.audit.view3.W === width, width);

    for (const fps of [30, 60]) {
      const samples = await page.evaluate(sampleViews, { fps, modes, scenarios });
      if (process.env.CAMERA_REPORT) console.log(JSON.stringify({ width, fps, samples }));
      for (const sample of samples) {
        const { mode, id, frames, front, miss, behind, missingCue, wrongSide, out } = sample;
        if (
          !frames ||
          sample.lastT < 0.998 ||
          sample.maxTurn > 220 / fps ||
          ((mode === "side" || mode === "shoulder") &&
            (sample.minY < -0.81 || sample.maxY > (width === 844 ? 0.55 : 0.78))) ||
          !(front + behind) ||
          missingCue ||
          sample.croppedFeet ||
          (mode === "first" &&
            id === "deep-clear" &&
            (!sample.crossedVisible || !sample.passed || !behind)) ||
          wrongSide ||
          (mode === "first" ? miss || sample.beforePass || sample.unmarked : out > 0)
        ) {
          failures.push({ width, fps, ...sample });
        }
      }
    }
    await page.evaluate(checkShuttleSize, modes);
    assert.deepEqual(await page.evaluate(checkCueLifecycle), {
      labels: ["左后方", "正后方", "右后方"],
      cleared: true,
      fixed: true,
      stable: true,
      reset: true,
    });
    await page.close();
  }
  assert.equal(failures.length, 0, JSON.stringify(failures));
  // With reduced motion enabled the direction cue replaces lens/head motion.
  const still = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
  await still.addInitScript(() => (window.__installMotionAudit = (a) => (window.audit = a)));
  await still.goto(new URL("../index.html", import.meta.url).href);
  await still.waitForFunction(
    () => window.audit?.view3.camera3 && window.__gameTest?.frameTiming().frames > 1,
  );
  await still.click("#startBtn");
  const reduced = await still.evaluate(sampleViews, {
    fps: 60,
    modes: ["match", "first", "side", "shoulder"],
    scenarios,
  });
  for (const sample of reduced) {
    assert.equal(sample.unmarked + sample.missingCue + sample.wrongSide, 0, JSON.stringify(sample));
    assert.ok(sample.maxTurn < 0.01, JSON.stringify(sample));
  }
  await still.close();
});
