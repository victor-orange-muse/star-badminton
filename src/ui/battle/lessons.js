import { ensureAudio } from "../../audio/sound.js";
import { launchScenario, scenarioShot } from "../../dev/scenarios.js";
import { motionConfig } from "../../game/config/defaults.js";
import { cpu, gameState, input, player } from "../../game/state.js";
import { arrows26 } from "../../input/axis.js";
import { clear26 } from "../../input/shotPad.js";
import { frameClock } from "../../platform/clock.js";
import { show35 } from "./drills.js";
import { el, feedback26 } from "../components/elements.js";

const lesson = {};
lesson.course34 = 0;
lesson.exercise34 = 0;
lesson.prevPause34 = false;
const dlg34 = document.getElementById("tactics34"),
  tip34 = document.getElementById("tip34"),
  hub34 = document.getElementById("hub34");
const tallies34 = [
  { n: 0, bh: 0 },
  { n: 0, bh: 0 },
];
const cards34 = [
  ["直接压后场", "U  平高 → 右后", "看站稳的对手如何绕头顶。"],
  ["先调动再压", "K  左前慢吊　→　U  右后平高", "等陪练回推，再打第二拍。"],
  ["我的反手", "J  高远　/　K  慢吊", "原地接过顶球，再试提前后退。"],
];
function map34(i) {
  const route = (x1, y1, x2, y2, color, label) =>
    '<path d="M' +
    x1 +
    " " +
    y1 +
    " L" +
    x2 +
    " " +
    y2 +
    '" stroke="' +
    color +
    '" stroke-width="2" stroke-dasharray="5 3"/><circle cx="' +
    x2 +
    '" cy="' +
    y2 +
    '" r="8" fill="' +
    color +
    '"/><text font-size="11" font-weight="bold" fill="#10243a" x="' +
    x2 +
    '" y="' +
    (y2 + 4) +
    '" text-anchor="middle">' +
    label +
    "</text>";
  return (
    '<svg viewBox="0 0 176 116" aria-hidden="true"><rect x="48" y="8" width="80" height="100" fill="#15665e" stroke="#89c5be"/><path d="M48 42H128 M48 74H128 M88 8V42 M88 74V108" stroke="#79afa9"/><path d="M41 58H135" stroke="white" stroke-width="2"/><circle cx="88" cy="27" r="5" fill="#b292ff"/><circle cx="88" cy="94" r="5" fill="#ffc44d"/>' +
    (i === 1 ? route(88, 94, 58, 49, "#77f5d6", "1") : "") +
    (i === 2
      ? route(88, 27, 55, 103, "#ffcf69", "↓")
      : route(88, 94, 118, 14, "#ffcf69", i === 1 ? "2" : "1")) +
    "</svg>"
  );
}

function focus34(id) {
  document.getElementById("strike35").classList.toggle("active", !!id?.startsWith("strike35"));
  if (id?.startsWith("strike35"))
    document.querySelectorAll("[data-drill]").forEach((b) => b.classList.remove("active"));
  const on = id === "combo34" || id === "escape34";
  hub34.classList.toggle("active", on);
  tip34.hidden = true;
  if (on || id === "backhand")
    document.querySelectorAll("[data-drill]").forEach((x) => x.classList.remove("active"));
}
function cue34(t) {
  tip34.hidden = false;
  tip34.textContent = t;
}
function feed34() {
  lesson.course34 = 0;
  const escape = gameState.scenario === "escape34";
  player.x = escape ? -0.96 : 0;
  player.y = escape ? 4.82 : lesson.exercise34 === 1 ? 5.4 : 5.91;
  cpu.x = escape ? 0.4 : 0;
  cpu.y = escape ? -5.2 : -4.6;
  el.serveTip.textContent = cards34[lesson.exercise34][0];
  cue34(escape ? "原地 J 解围 · 提前退可绕头顶" : lesson.exercise34 ? "第一拍　K 慢吊左前" : "U 平高压右后");
  feedback26.textContent = escape ? "试高远、慢吊或平高" : "陪练默认选边 · 可手动改线";
  scenarioShot(
    "clear",
    cpu.x,
    cpu.y,
    2.45,
    escape ? -2.05 : 0,
    escape ? 6.3 : 6.28,
    motionConfig.params.clearDur,
    7,
  );
}
function guide34() {
  if ((gameState.scenario === "strike35run" || gameState.scenario === "strike35set") && gameState.rally === 0)
    return 1.78;
  if (gameState.scenario !== "combo34") return null;
  if (lesson.course34 === 0) return lesson.exercise34 === 1 ? -2.42 : 2.48;
  return lesson.course34 === 1 && lesson.exercise34 === 1 ? 2.48 : null;
}
function after34(s, rec) {
  if (gameState.scenario !== "combo34" && gameState.scenario !== "escape34") return;
  lesson.course34++;
  if (!rec) return;
  const c = rec.catch33;
  if (
    lesson.course34 === 1 &&
    gameState.scenario === "combo34" &&
    lesson.exercise34 === 1 &&
    s.type === "push"
  ) {
    cue34("第二拍　U 平高压右后");
    return;
  }
  const compare =
    lesson.exercise34 !== 2 &&
    lesson.course34 === lesson.exercise34 + 1 &&
    rec.flat &&
    rec.x > 1 &&
    rec.depth > 5.1 &&
    !rec.fault;
  if (compare) {
    const t = tallies34[lesson.exercise34];
    t.n++;
    if (c.hand === "反手") t.bh++;
  }
  cue34(
    (lesson.exercise34 === 2 ? "你 · " + rec.stroke : "对方 · " + c.hand) +
      "　" +
      (s.fault ? "回球失误" : s.name + " " + s.actualDepth.toFixed(1) + " m"),
  );
}
function details34(s) {
  show35(s);
  const card = document.getElementById("chain34"),
    c = s.catch33,
    r = s.return34;
  card.hidden = !c && !s.wing34?.deep;
  if (card.hidden) return;
  const parts = [];
  if (s.wing34?.deep)
    parts.push(
      "我方反手 · " + (s.wing34.prep >= 0.66 ? "转肩到位" : s.wing34.prep < 0.44 ? "极限救球" : "被动过渡"),
    );
  if (c) {
    const dep = Math.abs(s.receiver34[1]),
      move = Math.hypot(c.x - s.receiver34[0], c.y - s.receiver34[1]);
    parts.push(
      "<strong>对手 · " +
        c.hand +
        "</strong>　出球时距网 " +
        dep.toFixed(2) +
        " m，起点到触球点 " +
        move.toFixed(2) +
        " m",
    );
    parts.push(
      (c.rel < 0 ? "身后 " : "身前 ") +
        Math.abs(c.rel).toFixed(2) +
        " m · " +
        (c.dx > 0 ? "非持拍侧 " : "持拍侧 ") +
        Math.abs(c.dx).toFixed(2) +
        " m" +
        (c.hand === "反手" ? " · " + (c.prep >= 0.66 ? "转肩到位" : "追球中") : ""),
    );
    if (r)
      parts.push(
        "回球　" +
          r.type +
          " · " +
          (r.x < -0.65 ? "左路" : r.x > 0.65 ? "右路" : "中路") +
          " · " +
          (r.fault === "net" ? "下网" : r.fault === "out" ? "出界" : "预计落深 " + r.depth.toFixed(2) + " m"),
      );
  }
  card.innerHTML = parts.join("<br>");
}

function initLessons() {
  document.getElementById("cards34").innerHTML = cards34
    .map(
      ([title, keys, txt], i) =>
        '<button data-task34="' +
        i +
        '">' +
        map34(i) +
        "<b>" +
        title +
        "</b><em>" +
        keys +
        "</em><small>" +
        txt +
        "</small><span>开始练习 ↗</span></button>",
    )
    .join("");
  hub34.onclick = () => {
    lesson.prevPause34 = gameState.paused;
    gameState.paused = true;
    clear26();
    arrows26.clear();
    input.keys = {};
    input.joyX = input.joyY = 0;
    const total = tallies34.map((s, i) => cards34[i][0] + " " + s.bh + " / " + s.n);
    document.getElementById("stats34").textContent = "逼出转背反手 · 本次打开游戏　" + total.join("　");
    dlg34.showModal();
    dlg34.scrollTop = 0;
  };
  document.getElementById("close34").onclick = () => dlg34.close();
  dlg34.onclose = () => {
    gameState.paused = lesson.prevPause34;
    frameClock.lastTs = performance.now();
  };
  document.querySelectorAll("[data-task34]").forEach(
    (btn) =>
      (btn.onclick = () => {
        lesson.exercise34 = Number(btn.dataset.task34);
        lesson.prevPause34 = false;
        dlg34.close();
        gameState.paused = false;
        ensureAudio();
        launchScenario(lesson.exercise34 === 2 ? "escape34" : "combo34", true);
      }),
  );
  document.getElementById("old34").onclick = () => {
    lesson.prevPause34 = false;
    dlg34.close();
    gameState.paused = false;
    launchScenario("backhand", true);
  };
}
export { after34, cue34, details34, dlg34, feed34, focus34, guide34, initLessons, lesson, tip34 };
