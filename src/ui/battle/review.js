import { launchScenario, scenarioShot } from "../../dev/scenarios.js";
import { COURT, motionConfig, speedKmhOf } from "../../game/config/defaults.js";
import { clamp, lerp } from "../../game/math.js";
import { isPush36 } from "../../game/physics/solver.js";
import { trajectoryPoint } from "../../game/physics/trajectory.js";
import { cpu, gameState, input, player } from "../../game/state.js";
import { arrows26 } from "../../input/axis.js";
import { clear26 } from "../../input/shotPad.js";
import { frameClock } from "../../platform/clock.js";
import { details34 } from "./lessons.js";
import { el, feedback26 } from "../components/elements.js";

const by33 = (id) => document.getElementById(id + "33"),
  reviewDlg33 = by33("review"),
  history33 = [];
let slot33 = 0,
  prior33 = false,
  raf33 = 0,
  feed33 = -1;
const feeds33 = ["正手", "头顶", "反手", "低点"];
function remember33(s, c) {
  const pts = [];
  for (let i = 0; i <= 96; i++) {
    const p = trajectoryPoint(s, i / 96);
    pts.push([p.x, p.y, p.z, p.speed * 3.6]);
  }
  const pass36 = isPush36(s)
    ? [1, 2, 3, 5]
        .map((d) => {
          const p = s.path.find((pt) => -pt.y >= d);
          return p ? d + " m 处 " + p.z.toFixed(2) + " m / " + Math.round(p.speed * 3.6) + " km/h" : "";
        })
        .filter(Boolean)
        .join("　")
    : "";
  const item = {
    pts,
    receive37: c.push37
      ? s.intercept && c.jumpH > 0.12
        ? "起跳截击"
        : c.rel < -0.33
          ? "身后过渡"
          : "常规接推"
      : "",
    pass36,
    peak36: s.maxZ,
    power355: s.power355,
    cost355: s.cost26,
    type355: s.type,
    receiver34: [cpu.x, cpu.y],
    wing34: c.wing34,
    tag: s.name,
    stroke: c.handDetail,
    dx: c.dx,
    rel: c.rel,
    z: c.z,
    flat: s.flat33,
    depth: s.actualDepth,
    x: s.actualX,
    net: s.netZ,
    kmh: speedKmhOf(s.path[0].speed),
    dur: s.dur,
    bet: s.bet32,
    fault: s.fault,
    calc: s.calc32,
  };
  history33.unshift(item);
  if (history33.length > 12) history33.pop();
  s.review33 = item;
}
function stop33() {
  cancelAnimationFrame(raf33);
  raf33 = 0;
  by33("play").textContent = "慢放";
}
function paint33() {
  const s = history33[slot33];
  if (!s) return;
  const t = +by33("time").value / 1000;
  const n = Math.min(95, Math.floor(t * 96)),
    p = s.pts[n].map((v, k) => lerp(v, s.pts[n + 1][k], t * 96 - n));
  const dot = by33("cursor");
  dot.setAttribute("cx", 343 - 44 * p[1]);
  dot.setAttribute("cy", 211 - 24 * p[2]);
  dot.setAttribute("fill", t > s.end ? "#b7c4df" : "#7bf4d5");
  by33("stamp").textContent = (s.dur * t).toFixed(2) + " s · " + Math.round(p[3]) + " km/h";
}
function show33() {
  stop33();
  const s = history33[slot33];
  by33("none").hidden = !!s;
  by33("details").hidden = !s;
  if (!s) return;
  by33("older").disabled = slot33 === history33.length - 1;
  by33("newer").disabled = !slot33;
  const c = s.catch33,
    flat = s.flat,
    end = c
      ? c.t
      : s.result
        ? 1
        : gameState.shot?.review33 === s
          ? clamp(gameState.shot.t, 0, 1)
          : s.until33 || 0;
  s.end = end;
  by33("title").textContent = (slot33 ? "前 " + slot33 + " 拍" : "最新") + " · " + s.tag + " · " + s.stroke;
  const m = (v) => v.toFixed(2) + " m";
  by33("metrics").innerHTML = [
    ["击球高度", m(s.z)],
    [s.fault === "net" ? "触网深度" : "无人接球落深", m(s.depth)],
    ["对手触球深度", c ? m(Math.abs(c.y)) : "—"],
    ["初速", Math.round(s.kmh) + " km/h"],
  ]
    .map(([a, b]) => "<div><small>" + a + "</small><b>" + b + "</b></div>")
    .join("");
  let reason =
    s.fault === "net"
      ? "球在网前被挡住"
      : s.fault === "out"
        ? "球路指向界外"
        : flat && s.depth < 5.55
          ? "这拍确实偏短"
          : flat
            ? "这拍能到后场"
            : s.tag;
  if (flat)
    reason +=
      " · " +
      (flat.aim < 0 ? "主动打浅" : flat.aim > 0 ? "主动打深" : "标准深度") +
      (flat.reason ? " · " + flat.reason : "");
  if (c)
    reason +=
      "。对方" +
      (c.jump ? "起跳" : "") +
      "在 " +
      m(c.z) +
      " 高处接球，距预计落点还差 " +
      m(Math.max(0, s.depth - Math.abs(c.y)));
  else reason += "。" + (s.result || (gameState.shot?.review33 === s ? "球还在飞行" : "练习已切换"));
  if (s.receive37) reason = s.receive37 + " · " + reason;
  if (s.pass36) reason += "　弧顶 " + s.peak36.toFixed(2) + " m · 全程 " + s.dur.toFixed(2) + " s";
  if (s.cost355 && !flat) {
    let diagnosis = s.cost355;
    if (s.fault === "out")
      diagnosis = (Math.abs(s.x) > COURT.singlesHalf ? "横向偏出" : "纵深偏长") + " · " + diagnosis;
    else if (!s.fault && ["lift", "clear"].includes(s.type355) && s.depth < 5.55)
      diagnosis = "落点偏短 · " + diagnosis;
    reason += "　" + diagnosis;
  }
  by33("notice").textContent = reason;
  details34(s);
  const X = (y) => 343 - 44 * y,
    Y = (z) => 211 - 24 * z;
  const path = s.pts.map((v) => X(v[1]).toFixed(1) + "," + Y(v[2]).toFixed(1));
  const line = (x, y, x2, y2, color, dash = "") =>
    '<path d="M' +
    x +
    " " +
    y +
    " L" +
    x2 +
    " " +
    y2 +
    '" stroke="' +
    color +
    '" stroke-dasharray="' +
    dash +
    '"/>';
  const label = (x, y, v, color = "#afc4de") =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="14" fill="' +
    color +
    '" text-anchor="middle">' +
    v +
    "</text>";
  let svg =
    '<svg viewBox="0 0 686 247" role="img" aria-label="上一拍侧视轨迹"><rect x="343" y="10" width="295" height="201" fill="#11243a"/>';
  for (let h = 0; h <= 8; h += 2) svg += line(46, Y(h), 638, Y(h), "#223951") + label(24, Y(h) + 5, h + " m");
  for (const [d, t] of [
    [-5, "己方"],
    [0, "球网"],
    [3.55, "中场"],
    [6.7, "底线"],
  ])
    svg += line(X(-d), 17, X(-d), 211, "#40556f", "3 4") + label(X(-d), 234, t);
  svg +=
    line(343, 211, 343, Y(COURT.netH), "#fff") +
    '<polyline points="' +
    path.join(" ") +
    '" fill="none" stroke="#bac7de" stroke-width="2" stroke-dasharray="5 6"/>';
  const a = path.slice(0, Math.floor(end * 96) + 1);
  if (c) a.push(X(c.y) + "," + Y(c.z));
  svg += '<polyline points="' + a.join(" ") + '" fill="none" stroke="#76f4cc" stroke-width="3"/>';
  if (c)
    svg +=
      line(X(c.y), Y(c.z), X(c.y), 211, "#ffbc65", "3 4") +
      '<rect width="10" height="10" x="-5" y="-5" fill="#ffbc65" transform="translate(' +
      X(c.y) +
      " " +
      Y(c.z) +
      ') rotate(45)"/>';
  svg += '<circle id="cursor33" r="5" stroke="#fff" stroke-width="1.5"/></svg>';
  by33("chart").innerHTML = svg;
  const info = [
    (s.dx < 0 ? "身体左侧 " : "身体右侧 ") + m(Math.abs(s.dx)),
    (s.rel < 0 ? "身后 " : "身前 ") + m(Math.abs(s.rel)),
    s.bet ? "AI 押" + (s.bet > 0 ? "右" : "左") : "AI 守中",
  ];
  if (flat) {
    if (Number.isFinite(s.preview)) info.push("松手预估 " + m(s.preview));
    info.push("触球目标 " + m(flat.depth), "落点偏差 " + m(Math.abs(s.depth - flat.depth)));
  }
  by33("desc").textContent = info.join("　");
  by33("time").value = Math.round(end * 1000);
  paint33();
}

function feedBall33() {
  const name = feeds33[feed33];
  player.x = [-0.86, -0.24, -0.22, -0.85][feed33];
  player.y = [6.15, 6.15, 4.82, 6.26][feed33];
  cpu.x = 0.25;
  cpu.y = -5.25;
  el.serveTip.textContent = "定点练习 · " + name;
  feedback26.textContent = "原地按 U 打平高 · 再点换球";
  scenarioShot("clear", 0.25, -5.25, 2.5, -1.0, feed33 === 3 ? 6.0 : 6.34, motionConfig.params.clearDur, 7);
}

function initReview() {
  by33("open").onclick = () => {
    prior33 = gameState.paused;
    gameState.paused = true;
    clear26();
    arrows26.clear();
    input.keys = {};
    input.joyX = input.joyY = 0;
    slot33 = 0;
    reviewDlg33.showModal();
    reviewDlg33.scrollTop = 0;
    show33();
  };
  by33("exit").onclick = () => reviewDlg33.close();
  reviewDlg33.onclose = () => {
    stop33();
    gameState.paused = prior33;
    frameClock.lastTs = performance.now();
  };
  by33("older").onclick = () => {
    if (slot33 + 1 < history33.length) {
      slot33++;
      show33();
    }
  };
  by33("newer").onclick = () => {
    if (slot33) {
      slot33--;
      show33();
    }
  };
  by33("time").oninput = () => {
    stop33();
    paint33();
  };
  by33("play").onclick = () => {
    if (raf33) {
      stop33();
      return;
    }
    const start = performance.now(),
      ms = history33[slot33].dur * 2400;
    by33("play").textContent = "暂停";
    function tick(now) {
      const t = clamp((now - start) / ms, 0, 1);
      by33("time").value = Math.round(t * 1000);
      paint33();
      if (t === 1) stop33();
      else raf33 = requestAnimationFrame(tick);
    }
    raf33 = requestAnimationFrame(tick);
  };
  by33("go").onclick = () => {
    prior33 = false;
    reviewDlg33.close();
    by33("focus").click();
  };
  by33("focus").onclick = () => {
    feed33 = (feed33 + 1) % feeds33.length;
    gameState.paused = false;
    launchScenario("stance33", true);
  };
}
export { by33, feedBall33, initReview, remember33, reviewDlg33, stop33 };
