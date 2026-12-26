// Run against a built, offline index.html. The optional second argument is a baseline report.
import { chromium } from "playwright";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const levels = ["rookie", "amateur", "standard", "expert", "pro"];
const scenarios = ["long", "short", "wide", "smash", "rally", "varied", "power", "flat"];
const count = Number(process.env.TRIALS || 100);
assert.ok(Number.isSafeInteger(count) && count > 0);
if (process.env.LEVEL) assert.ok(levels.includes(process.env.LEVEL));
const browser = await chromium.launch({
  executablePath: process.env.EDGE_PATH || [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ].find(existsSync),
  args: ["--enable-unsafe-swiftshader", "--mute-audio"],
});

function simulate({ level, scenario, count }) {
  // Hit sounds are throttled on wall time and consume the shared random stream.
  const clock = performance.now;
  performance.now = () => 0;
  const g = window.__gameTest;
  const { cpu, player, gameState: state, ball, input, launchComputed, tryPlayerHit } = window.audit;
  g.trainer.applyProfile("rallyAttack", level);
  const summary = {
    trials: count, speed: g.speeds().aiNow, playerSpeed: g.speeds().player,
    attempts: 0, contacts: 0, legal: 0, misses: 0, faults: 0, smashes: 0, clears: 0, lifts: 0,
    reads: 0, lateralError: 0, firstSpeed: 0, midHigh: 0, middle: 0, lines: 0,
    switches: 0, pairs: 0, six: 0, shots: 0, topSpeed: 0, net: 0, out: 0,
  };
  const rows = [];
  for (let n = 0; n < count; n++) {
    let seed = (0x5eed1234 + Math.imul(n, 2654435761)) >>> 0;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    Math.random = random;
    g.start();
    const row = [];
    const multi = scenario === "rally" || scenario === "wide";
    if (["smash", "power", "flat"].includes(scenario)) {
      // Equal starting positions and measured stroke input. The game solves flight and contact.
      cpu.x = 0;
      cpu.y = -3.55;
      player.x = 0;
      player.y = 4.7;
      state.state = "rally";
      const side = n % 2 ? 1 : -1;
      const range = Math.floor(n / 2) / Math.ceil(count / 2);
      const x = side * (scenario === "power" ? 1.2 + 1.22 * range : 0.12 + 1.92 * range);
      if (scenario === "flat") {
        cpu.x = -side * 1.2;
        const aim = side * (1.5 + 0.85 * range);
        launchComputed("you", { type: "flatClear", name: "平高球", toX: aim, toY: -6.1,
          targetX: aim, targetDepth: 6.1, actualX: aim, actualDepth: 6.1, peak: 4.05,
          apexTarget: 4.05, paceVh: 44, quality: "good", charge: 0, recover: 0.38, fault: null },
          0, 4.5, 2.4, null);
      } else
      launchComputed("you", { type: "smash", name: "杀球", toX: x, toY: -4.6,
        targetX: x, targetDepth: 4.6, actualX: x, actualDepth: 4.6,
        paceVh: scenario === "power" ? 98 : 70, netTarget: 1.72, quality: "good",
        smashClass: scenario === "power" ? "heavy" : "half", charge: scenario === "power" ? 1 : 0.55,
        recover: 0.3, fault: null }, 0, 4.5, 2.58, null);
    } else {
      // Fix only the serve placement draws. Restore the seeded stream before AI observation.
      if (scenario !== "varied") {
        let draws = 0;
        Math.random = () => ++draws <= 2 ? 0.5 : random();
      }
      g.serve(scenario === "short" ? "short" : "flick");
      Math.random = random;
    }
    if (["long", "short", "wide", "rally"].includes(scenario)) {
      const long = scenario !== "short";
      if (Math.abs(state.shot.targetDepth - (long ? 6.22 : 2.28)) > 1e-6 ||
          Math.abs(state.shot.actualX + (long ? 1.2 : 0.875)) > 0.01) throw Error("Unexpected serve " + [state.shot.targetDepth,state.shot.actualX,state.shot.actualDepth,state.shot.targetX]);
    }
    summary.firstSpeed += state.shot.speedKmh / count;
    let last, previousX, pending = false, replies = 0, sampled = false;
    for (let frame = 0; frame < 3600; frame++) {
      if (state.state !== "rally") break;
      const shot = state.shot;
      if (shot !== last) {
        last = shot;
        const x = shot.actualX, depth = shot.actualDepth;
        if (![x, depth, shot.dur, shot.speedKmh].every(Number.isFinite)) throw Error("Invalid trajectory");
        row.push([shot.hitter, shot.type, x, depth, shot.speedKmh, shot.fault, cpu.x, cpu.y, shot.fromZ]);
        if (shot.hitter === "you") {
          if (shot.fault) break;
          summary.attempts++;
          pending = true;
          input.dragTarget = multi ? { x: 0, y: 3.55 } : null;
        } else {
          pending = false;
          summary.contacts++;
          replies++;
          if (shot.type === "smash") summary.smashes++;
          if (shot.type === "clear") summary.clears++;
          if (shot.type === "lift") summary.lifts++;
          if (shot.fault) {
            summary.faults++;
            summary[shot.fault]++;
            break;
          }
          summary.legal++;
          if (replies === 3) summary.six++;
          if (Math.abs(x) <= 1) {
            summary.middle++;
            if (["clear", "lift"].includes(shot.type)) summary.midHigh++;
          }
          if (Math.abs(x) >= 2.29 || depth >= 6.4) summary.lines++;
          if (previousX !== undefined) {
            summary.pairs++;
            if (x * previousX < 0 && Math.abs(x - previousX) >= 2.5) summary.switches++;
          }
          previousX = x;
          if (!multi || replies >= 6) break;
          input.dragTarget = { x, y: Math.min(6.4, Math.max(0.68, depth + 0.15)) };
        }
      }
      if (shot.hitter === "cpu" && ball.y > 0.08 && ball.z <= 2.45 && shot.t > 0.28 &&
          (Math.hypot(player.x - ball.x, player.y - ball.y) < 0.86 || ball.z < 0.94)) {
        const x = scenario === "wide" ? ((n + replies) % 2 ? 2.1 : -2.1) : 0;
        const type = ball.z > 1.55 && ball.y > 2 ? "clear" : "lift";
        tryPlayerHit("z", 0, { plan: { name: type, type, x, deep: 0, ctx: type === "lift" ? "net" : "back" } });
      }
      if (!sampled && shot.hitter === "you" && shot.t * shot.dur >= 0.55 && cpu.intercept) {
        sampled = true;
        const actual = shot.path.find(p => p.t >= cpu.intercept.at) || shot.path.at(-1);
        summary.lateralError += Math.abs(cpu.targetX - actual.x);
        summary.reads++;
      }
      g.step(1 / 60);
      if (cpu.jumpT < 0) summary.topSpeed = Math.max(summary.topSpeed, Math.hypot(cpu.vx, cpu.vy));
    }
    if (pending) summary.misses++;
    summary.shots += row.length;
    if (row.length === 0 || row.length > 12) throw Error("Unexpected rally length");
    rows.push(row);
  }
  summary.firstSpeed = +summary.firstSpeed.toFixed(1);
  summary.lateralError = summary.reads ? +(summary.lateralError / summary.reads).toFixed(3) : null;
  summary.topSpeed = +summary.topSpeed.toFixed(3);
  performance.now = clock;
  return { summary, rows };
}

const report = {};
try {
  for (const level of levels) {
    if (process.env.LEVEL && process.env.LEVEL !== level) continue;
    report[level] = {};
    const page = await browser.newPage({ offline: true });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(() => {
      window.AudioContext = window.webkitAudioContext = undefined;
      window.__installMotionAudit = a => window.audit = a;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = cb => cb.name === "frame" ? 0 : raf(cb);
    });
    await page.goto(pathToFileURL(resolve(process.argv[2] || "index.html")).href);
    for (const scenario of scenarios) {
      const { summary, rows } = await page.evaluate(simulate, { level, scenario, count });
      assert.equal(summary.attempts, summary.contacts + summary.misses);
      assert.equal(summary.contacts, summary.legal + summary.faults);
      assert.equal(summary.faults, summary.net + summary.out);
      assert.ok(summary.attempts >= count);
      const digest = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
      report[level][scenario] = { ...summary, digest };
      console.error(level, scenario, summary.attempts, summary.legal, summary.smashes, summary.midHigh, summary.faults, summary.six);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(JSON.stringify(report, null, 2));
  if (process.argv[3]) {
    const before = JSON.parse(readFileSync(process.argv[3], "utf8"));
    for (const level of levels.slice(1)) assert.deepEqual(report[level], before[level], level);
    const { rookie } = report;
    assert.equal(rookie.long.speed, before.rookie.long.speed * 0.75);
    for (const name of scenarios) {
      assert.equal(rookie[name].playerSpeed, before.rookie[name].playerSpeed);
      assert.equal(rookie[name].firstSpeed, before.rookie[name].firstSpeed);
    }
    if (count >= 100) {
      for (const name of ["long", "short", "varied"]) {
        assert.equal(rookie[name].smashes, 0);
        assert.ok(rookie[name].midHigh > count / 2);
        assert.ok(rookie[name].legal >= count * 0.8);
      }
      assert.ok(rookie.long.lateralError > before.rookie.long.lateralError);
      assert.ok(rookie.wide.switches / rookie.wide.pairs < 0.1);
      assert.ok(rookie.wide.lines / rookie.wide.legal < 0.15);
      assert.ok(rookie.flat.misses > before.rookie.flat.misses);
      assert.ok(rookie.power.legal > 0 && rookie.power.legal < before.rookie.power.legal);
      assert.ok(rookie.rally.six >= count * 0.7 && rookie.rally.faults > 0);
    }
  }
} finally {
  await browser.close();
}
