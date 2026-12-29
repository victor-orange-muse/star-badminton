import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { awards } from "../src/ui/lobby/ceremony.js";
import { field, finishRound, newTour, placement, validTour } from "../src/game/tour.js";

test("八人签表逐轮晋级，败者止步，冠军不会重复结算", () => {
  for (let wins = 0; wins <= 3; wins++) {
    const t = newTour("standard", 2, () => 0.4);
    assert.equal(new Set(t.draw).size, 8);
    assert.equal(t.draw[0], 0);
    const opponents = new Set();
    for (let round = 0; round <= Math.min(wins, 2); round++) {
      const players = field(t);
      assert.equal(players[0], 0);
      assert.equal(players.length, 8 / 2 ** round);
      opponents.add(players[1]);
      finishRound(t, ...(round < wins ? [7, 6] : [3, 7]), () => 0.75);
      assert.ok(validTour(JSON.parse(JSON.stringify(t))));
      assert.equal(field(t, round + 1)[1], players[3]);
    }
    assert.equal(opponents.size, Math.min(wins + 1, 3));
    assert.equal(placement(t), ["八强", "四强", "亚军", "冠军"][wins]);
    assert.equal(field(t).length, 1);
    const { champion, silver, semis, winningScore, losingScore } = awards(t);
    assert.equal(champion, field(t)[0]);
    assert.deepEqual(new Set([champion, silver, ...semis]), new Set(field(t, 1)));
    assert.equal(silver === 0, wins === 2);
    assert.equal(semis.includes(0), wins === 1);
    assert.equal(winningScore, 7);
    assert.ok(losingScore < winningScore);
    assert.equal(field(t)[0] === 0, wins === 3);
    finishRound(t, 7, 0);
    assert.equal(t.titles, wins === 3 ? 3 : 2);
    assert.deepEqual(t.rounds.map(scores => scores.length), [4, 2, 1]);
  }
});

test("拒绝损坏的签表、未决比分和残缺的续赛记录", () => {
  const t = newTour("rookie");
  finishRound(t, 6, 6);
  assert.equal(t.rounds.length, 0);
  for (const bad of [{level:"missing"}, {draw:Array(8).fill(0)}, {rounds:[[[7,7]]]}, {checkpoint:{points:[{}]}}])
    assert.equal(validTour({ ...t, ...bad }), false);
});

test("离线巡回赛逐分续赛、晋级夺冠、淘汰与普通单打隔离", { timeout: 90000 }, async t => {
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
  p.setDefaultTimeout(6000);
  p.on("pageerror", e => errors.push(e.message));
  await p.addInitScript(() => {
    window.__installMotionAudit = a => window.audit = a;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = fn => fn.name === "frame" ? (window.advance = fn, 0) : raf(fn);
  });
  await p.goto(new URL("../index.html", import.meta.url).href);
  const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem("star.open.v1")));
  const play = () => p.tap("#tourPlay");
  const enter = async () => { await p.tap("#openTour"); await play(); };
  const finish = async win => {
    await p.evaluate(win => {
      const g = __gameTest;
      const s = audit.gameState;
      for (let i = 0; i < 7 && Math.max(s.scoreYou, s.scoreCpu) < 7; i++) {
        g.forceServe(s.scoreYou, s.scoreCpu, "cpu");
        g.serve("short");
        if (win) s.shot.fault = "out";
        g.step(2.1);
      }
      g.step(2);
    }, win);
    await p.tap("#close37");
  };
  await p.tap("#openTour");
  for (const [width, height] of [[667,320],[390,844],[1280,576],[844,390]]) {
    await p.setViewportSize({ width, height });
    assert.ok(await p.locator("#tour").evaluate(d => d.scrollHeight <= d.clientHeight && d.scrollWidth <= d.clientWidth));
  }
  assert.equal(await p.locator(".tour-match").count(), 7);
  await p.tap("#tourPlayers");
  assert.equal(await p.locator("#showRoster article").count(), 8);
  const featured = await p.textContent("#showRoster .upcoming h3");
  await p.keyboard.press("Escape");
  await play();
  assert.equal(await p.getAttribute("#tourShow", "data-mode"), "intro");
  assert.ok(await p.evaluate(() => audit.gameState.paused));
  assert.equal(await p.textContent("#showRival"), featured.split(" · ")[0]);
  await p.keyboard.press("Space");
  assert.deepEqual(await p.evaluate(() => [audit.gameState.paused, audit.gameState.state]), [false, "serveWait"]);
  const rival = await p.textContent("#courtOpponent");
  assert.notEqual(rival, "星云 AI");
  await p.evaluate(() => {
    const g = __gameTest;
    window.advance(100);
    g.forceServe(0, 0, "cpu");
    g.serve("short");
    g.step(1.6);
  });
  const before = await saved();
  assert.equal(before.checkpoint.points.length, 1);
  assert.equal(before.checkpoint.points[0].cpu, 1);
  await p.tap("#courtHome");
  await p.tap("#confirmLeave");
  await p.reload();
  await p.tap("#openDifficulty");
  await p.tap('[data-level="rookie"]');
  await enter();
  assert.equal(await p.isVisible("#tourShow"), false);
  await p.evaluate(() => window.advance(100));
  assert.equal(await p.textContent("#courtOpponent"), rival);
  assert.equal(await p.textContent("#resultDifficulty"), "标准");
  assert.deepEqual(await p.evaluate(() => [audit.gameState.scoreCpu, audit.gameState.server]), [1, "cpu"]);
  assert.deepEqual((await saved()).draw, before.draw);
  for (const [i, title] of ["晋级半决赛","晋级决赛","本届冠军"].entries()) {
    if (i) {
      await play();
      assert.ok(await p.isVisible("#tourShow"));
      assert.match(await p.textContent("#showHeading"), i === 1 ? /半决赛/ : /决赛/);
      if (i === 1) await p.tap("#skipShow");
      else await p.locator("#tourShow").waitFor({ state: "hidden" });
      assert.equal(await p.evaluate(() => audit.gameState.paused), false);
      await p.evaluate(() => {
        // A reproducible attacking return gives the semifinal and final distinct clips.
        let seed = 20261224;
        Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        const { gameState: s, ball, cpu, player } = audit;
        const g = __gameTest;
        window.advance(window.advanceAt = (window.advanceAt ?? 100) + 16);
        g.forceServe(0, 0, "cpu");
        g.serve("flick");
        const serve = s.shot;
        for (let frame = 0; frame < 480 && s.state === "rally"; frame++) {
          if (s.shot === serve && serve.t > 0.44 && ball.z < 2.54 && ball.y > 1.7) {
            player.y = ball.y + 0.41;
            player.x = ball.x - 0.38;
            g.hit("c", 1);
          }
          if (s.shot !== serve) cpu.tried = true;
          if (frame % 20 === 0) window.advance(window.advanceAt += 1000 / 60);
          else g.step(1 / 60);
        }
      });
    }
    await finish(true);
    assert.equal(await p.textContent("#overTitle"), title);
    if (!i) {
      assert.equal(await p.locator("#pointStrip button").count(), 8);
      await p.tap("#pointStrip button:first-child");
      assert.equal(await p.isDisabled("#lastReplay"), true);
      await p.tap("#pointStrip button:last-child");
      assert.equal(await p.isDisabled("#lastReplay"), false);
    }
    await p.tap("#againBtn");
    assert.equal((await saved()).rounds.length, i + 1);
    assert.equal(await p.textContent("#levelName"), "新手");
  }
  assert.equal(await p.textContent("#tourTitles"), "夺冠 1 次");
  assert.equal(await p.getAttribute("#tourShow", "data-mode"), "awards");
  assert.equal(await p.textContent("#showChampion"), "你夺冠了！");
  assert.match(await p.textContent("#showScore"), /7 ∶ 0/);
  await p.tap("#skipShow");
  await p.tap("#tourMedals");
  await p.keyboard.press("Enter");
  assert.equal((await saved()).titles, 1);
  await p.tap("#tourPlayers");
  const places = await p.locator("#showRoster h3").allTextContents();
  assert.equal(places[0], "你 · 冠军");
  assert.equal(places.filter(name => name.endsWith("四强")).length, 2);
  assert.equal(places.filter(name => name.endsWith("八强")).length, 4);
  await p.tap("#skipShow");
  assert.match(await p.textContent("#tourReel"), /2/);
  await p.tap("#tourReel");
  assert.match(await p.textContent("#point37 strong"), /半决赛/);
  await p.waitForFunction(() => document.querySelector("#point37 strong").textContent.startsWith("决赛"),
    null, { timeout: 12000 });
  await p.tap("#close37");
  assert.ok(await p.isVisible("#tour"));
  await play();
  await play();
  await p.tap("#skipShow");
  await finish(false);
  await p.tap("#againBtn");
  assert.match(await p.textContent("#showHint"), /八强/);
  await p.tap("#skipShow");
  assert.equal(await p.textContent("#tourStage"), "本届八强");
  const ended = await saved();
  assert.equal(ended.titles, 1);
  await p.tap("#tourClose");
  await p.tap("#startBtn");
  assert.equal(await p.textContent("#courtOpponent"), "星云 AI");
  assert.ok(await p.isEnabled("#restartBtn"));
  await finish(true);
  assert.equal(await p.textContent("#againBtn"), "再来一局");
  assert.deepEqual(await saved(), ended);
  await p.tap("#resultHome");
  await enter();
  await play();
  await p.tap("#skipShow");
  await p.tap("#courtHome");
  await p.tap("#confirmLeave");
  await p.tap("#openTour");
  await p.tap("#tourRetire");
  await p.tap("#tourKeep");
  assert.equal((await saved()).titles, 1);
  await p.tap("#tourRetire");
  await p.tap("#tourReset");
  assert.deepEqual(await saved(), { titles: 1 });
  assert.equal(await p.textContent("#tourPlay"), "报名参赛");
  assert.deepEqual(errors, []);
});
