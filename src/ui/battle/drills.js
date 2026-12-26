import { ensureAudio } from "../../audio/sound.js";
import { betBtn32 } from "../../dev/physicsPanel.js";
import { launchScenario, scenarioShot } from "../../dev/scenarios.js";
import { playback } from "../../game/ai/defense.js";
import { SHOT_DEFS } from "../../game/config/shotTypes.js";
import { launchComputed } from "../../game/launch.js";
import { startMatch } from "../../game/match.js";
import { isPush36 } from "../../game/physics/solver.js";
import { computeShot } from "../../game/shots.js";
import { cpu, gameState, input, player } from "../../game/state.js";
import { arrows26 } from "../../input/axis.js";
import { clear26, data26 } from "../../input/shotPad.js";
import { frameClock } from "../../platform/clock.js";
import { cue34 } from "./lessons.js";
import { el, feedback26, numbers26 } from "../components/elements.js";

function history26render() {
  const fmt = (v) => (Number.isFinite(v) ? v.toFixed(2) : "—");
  document.querySelector("#table26").innerHTML =
    "<table><tr><th>击球</th><th>动作</th><th>初速 km/h</th><th>蓄力</th><th>击球高 m</th><th>弧顶 m</th><th>过网 m</th><th>深度 m</th><th>飞行 s</th><th>计算 ms</th></tr>" +
    data26
      .slice(-30)
      .reverse()
      .map(
        (s) =>
          "<tr><td>" +
          (s.side === "cpu" ? "AI " : "我 ") +
          (s.label36 || SHOT_DEFS[s.type].name) +
          "</td><td>" +
          (s.stroke || "—") +
          "</td><td>" +
          Math.round(s.kmh) +
          "</td><td>" +
          (s.type === "smash" ? Math.round(100 * s.charge) + "%" : "—") +
          "</td><td>" +
          fmt(s.fromZ) +
          "</td><td>" +
          fmt(s.top) +
          "</td><td>" +
          fmt(s.net) +
          "</td><td>" +
          (s.fault === "net" ? "下网·" + s.why : fmt(s.depth) + (s.fault === "out" ? " 出界" : "")) +
          "</td><td>" +
          fmt(s.flight) +
          "</td><td>" +
          fmt(s.ms) +
          "</td></tr>",
      )
      .join("") +
    "</table>";
}

const box35 = document.getElementById("box35");
let pause35 = false,
  previous35 = null;

function feed35(id) {
  if (id === "strike35cut" || id === "strike35pair") {
    const pair = id === "strike35pair";
    player.x = pair ? 0 : 1.06;
    player.y = pair ? 3.25 : 3.97;
    cpu.x = -0.48;
    cpu.y = -1.29;
    const c = {
      score: 0.86,
      rel: 0.64,
      dx: 0,
      dxy: 0.64,
      z: 1.61,
      balance: 1,
      posturePower: 1,
      quality: "perfect",
      actorX: cpu.x,
      actorY: cpu.y,
      hand: "正手",
      handDetail: "正手",
    };
    const f = computeShot("cpu", "push", c, 1, 0, {
      plan: { x: pair ? 2.04 : 1.65, deep: 0 },
      situation: { opp: 0.74, pressure: 0.24, control: 0.81, streak: 0 },
    });
    cpu.recover = f.recover;
    const q = launchComputed("cpu", f, -0.48, -0.65, 1.61, c);
    q.bet32 = 0;
    q.wait355 = 1.1;
    q.start37 = pair ? "右后场 · S + D 后退" : "原地 Shift → 轻点 C";
    el.serveTip.textContent = pair ? "连续推两角" : "跳截推球";
    cue34(pair ? "准备 · 先右后，再防左后" : "准备 · 等提示起跳");
    return;
  }
  if (id === "strike35reach") {
    player.x = -1.23;
    player.y = 2.55;
    cpu.x = 0;
    cpu.y = -3.8;
    scenarioShot("smash", 0, -3.8, 3.2, 0.35, 4.9, 0.35, 0, {
      paceVh: 95,
      netTarget: 1.63,
      smashClass: "heavy",
    });
    gameState.shot.wait355 = 1.25;
    el.serveTip.textContent = "正手极限接杀";
    cue34("准备 · 可提前按 U 挑 / I 挡 / O 抽");
    return;
  }
  if (id === "strike35save") {
    player.x = 0.15;
    player.y = 3.48;
    cpu.x = 0;
    cpu.y = -5.1;
    scenarioShot("smash", 0, -5.1, 2.94, 0.35, 4.9, 0.35, 0, {
      paceVh: 78,
      netTarget: 1.64,
      smashClass: "heavy",
    });
    gameState.shot.wait355 = 1.25;
    el.serveTip.textContent = "接杀反击";
    cue34("准备 · 可提前按 Z 挑 / X 挡 / C 抽");
    return;
  }
  const run = id === "strike35run";
  player.x = 0.14;
  player.y = 3.98;
  cpu.x = run ? 2.46 : 1.03;
  cpu.y = run ? -1.86 : -2.66;
  if (run) Object.assign(cpu, { vx: 2.2, vy: 1.2, recover: 0.78, balance: 0.47, stunT: 0.19, load34: 0.87 });
  const s = scenarioShot("push", 2.46, -1.86, 1.48, -0.24, 5.23, 1, 3.47);
  s.bet32 = 0;
  s.cue35 = Math.max(
    0.04,
    (s.path.find((p) => p.z <= 3.04 && p.vz < 0 && p.y > 2)?.t || s.dur * 0.66) - 0.39,
  );
  el.serveTip.textContent = run ? "抓回位" : "破防守";
  cue34("等起跳提示 · 默认打右路");
}
function report35(s, c) {
  if (gameState.scenario === "strike35cut" || gameState.scenario === "strike35pair") {
    if (s.hitter === "you")
      cue34(
        (s.intercept && c?.jumpH > 0.1 ? "跳截 · " : c?.rel < -0.33 ? "身后 · " : "") +
          s.name +
          " · " +
          (s.fault === "net" ? "下网" : s.actualDepth.toFixed(1) + " m"),
      );
    else if (gameState.rally > 0)
      cue34(
        isPush36(s)
          ? s.toX < -0.5
            ? "推左后场 · A + S 回追"
            : s.toX > 0.5
              ? "推右后场 · D + S 回追"
              : "推中路 · S 回追"
          : "已变线 · " + s.name,
      );
  }
  if (c?.save35 && previous35) {
    previous35.save = c.save35;
    previous35.reply = s.name;
    if (s.review33) s.review33.save35 = c.save35;
    if (gameState.scenario?.startsWith("strike35") && s.hitter === "cpu")
      cue34(c.save35.label + " · " + s.name);
  }
  previous35 = s.attack35 || null;
  if (previous35 && gameState.scenario?.startsWith("strike35"))
    cue34(previous35.tag + " · " + (s.hitter === "you" ? "准备下一拍" : "准备接杀"));
}
function show35(r) {
  const e = document.getElementById("result35"),
    a = r.attack35,
    d = a?.save || r.save35;
  if (r.pass36) {
    e.hidden = false;
    e.textContent = r.pass36;
    return;
  }
  e.hidden = !a && !d && !r.power355;
  if (e.hidden) return;
  const ms = (t) => Math.round(1000 * t) + " ms";
  e.textContent =
    (a
      ? a.tag +
        "　对方准备 " +
        Math.round(a.ready * 100) +
        "%" +
        (a.rest > 0 ? "　落地剩余硬直 " + ms(a.brace) : "")
      : d
        ? "我方防守"
        : "") +
    (d
      ? "　" + d.label + " · 来球用时 " + ms(d.elapsed) + " · 估算余量 " + ms(d.margin)
      : a
        ? r.result
          ? "　未形成回球"
          : "　等待回球"
        : "");
  const f = r.power355;
  if (f)
    e.textContent +=
      (d || a ? "　" : "") +
      "触拍球速 " +
      f.kmh +
      " km/h · 发力空间 " +
      Math.round((1 - f.loss) * 100) +
      "% · 控球 " +
      Math.round((1 - f.wild) * 100) +
      "%";
}

function initDrills() {
  document.querySelectorAll("[data-drill]").forEach(
    (b) =>
      (b.onclick = () => {
        ensureAudio();
        gameState.paused = false;
        clear26();
        document.querySelectorAll("[data-drill]").forEach((d) => d.classList.toggle("active", b === d));
        if (b.dataset.drill) launchScenario(b.dataset.drill, true);
        else {
          playback.practice32 = "auto";
          betBtn32.textContent = "AI · 自动";
          startMatch();
        }
        feedback26.textContent = b.textContent + " · 按键选球";
        numbers26.textContent = "";
      }),
  );
  document.querySelector("#history26").ontoggle = history26render;
  document.getElementById("strike35").onclick = () => {
    pause35 = gameState.paused;
    gameState.paused = true;
    clear26();
    arrows26.clear();
    input.keys = {};
    input.joyX = input.joyY = 0;
    box35.showModal();
  };
  document.getElementById("back35").onclick = () => box35.close();
  box35.onclose = () => {
    gameState.paused = pause35;
    frameClock.lastTs = performance.now();
  };
  for (const [id, a, label] of [
    ["you372", player, "我方"],
    ["cpu372", cpu, "AI"],
  ]) {
    const btn = document.getElementById(id);
    btn.onclick = () => {
      a.left372 = !a.left372;
      btn.textContent = label + (a.left372 ? " · 左手" : " · 右手");
    };
  }
  box35.querySelectorAll("[data-s35]").forEach(
    (b) =>
      (b.onclick = () => {
        pause35 = gameState.paused = false;
        box35.close();
        ensureAudio();
        launchScenario(b.dataset.s35, true);
      }),
  );
}
export { box35, feed35, history26render, initDrills, report35, show35 };
