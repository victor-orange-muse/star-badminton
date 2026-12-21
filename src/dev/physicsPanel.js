import { launchScenario } from "./scenarios.js";
import { playback } from "../game/ai/defense.js";
import { COURT, TUNING } from "../game/config/defaults.js";
import { SHOT_DEFS } from "../game/config/shotTypes.js";
import { lerp } from "../game/math.js";
import { reachOf } from "../game/movement.js";
import { measureTrajectory, trajectoryPoint } from "../game/physics/trajectory.js";
import { cpu, gameState, input } from "../game/state.js";
import { arrows26 } from "../input/axis.js";
import { clear26, data26 } from "../input/shotPad.js";
import { frameClock } from "../platform/clock.js";
import { box35 } from "../ui/battle/drills.js";
import { dlg34 } from "../ui/battle/lessons.js";
import { reviewDlg33 } from "../ui/battle/review.js";
import { feedback26 } from "../ui/components/elements.js";

const modal32 = document.querySelector("#physics32"),
  slider32 = document.querySelector("#z32"),
  betBtn32 = document.querySelector("#bet32");
let resume32 = false;
const names32 = { auto: "自动", 0: "守中", "-1": "押左", 1: "押右" };

function draw32() {
  const z = Number(slider32.value);
  document.querySelector("#height32").textContent = z.toFixed(2) + " m";
  const colors = ["#ffbd55", "#4fe7dc", "#c0a4ff"];
  const types = ["当前平高", "高远", "V31 平高"];
  const series = [4.05, 7, 3.43].map((peak, i) => {
    const s = measureTrajectory({
      fromX: 0,
      fromY: 5,
      fromZ: z,
      toX: 2.1,
      toY: -6.35,
      apexTarget: peak,
      quality: "good",
      type: i === 1 ? "clear" : "flatClear",
      legacy32: i === 2,
    });
    return s;
  });
  function at(s, y) {
    const i = s.path.findIndex((pt) => pt.y <= -y);
    if (i <= 0) return s.path[i === 0 ? 0 : s.path.length - 1];
    const a = s.path[i - 1],
      b = s.path[i];
    return trajectoryPoint(s, lerp(a.t, b.t, (-y - a.y) / (b.y - a.y)) / s.dur);
  }
  function graph(isV) {
    const bottom = isV ? 128 : 210,
      mx = isV
        ? Math.max(250, Math.ceil(Math.max(...series.map((s) => s.path[0].speed * 3.6)) / 50) * 50)
        : 8;
    const X = (d) => 48 + (d + 5) * 58,
      Y = (v) => bottom - (v / mx) * (bottom - 13);
    let svg =
      '<svg role="img" aria-label="' +
      (isV ? "速度衰减曲线" : "球路侧视图") +
      '" viewBox="0 0 738 ' +
      (bottom + 29) +
      '">';
    const line = (x, y, x2, y2, c, dash = "") =>
      '<path d="M' +
      x +
      " " +
      y +
      " L" +
      x2 +
      " " +
      y2 +
      '" stroke="' +
      c +
      '" stroke-dasharray="' +
      dash +
      '"/>';
    const label = (x, y, t, c = "#98aaca") =>
      '<text x="' +
      x +
      '" y="' +
      y +
      '" fill="' +
      c +
      '" font-size="13" text-anchor="middle">' +
      t +
      "</text>";
    for (let v = 0; v <= mx; v += isV ? 50 : 2)
      svg += line(48, Y(v), 706, Y(v), "#233354") + label(22, Y(v) + 4, v);
    for (const [d, t] of [
      [-5, "出拍"],
      [0, "球网"],
      [3.55, "中场 3.55 m"],
      [4.9, "4.9 m"],
      [6.35, "落点"],
    ])
      svg += line(X(d), 13, X(d), bottom, "#415472", "4 5") + label(X(d), bottom + 20, t);
    if (!isV) {
      const stand = reachOf(cpu),
        jump = stand + TUNING.jumpAmp;
      svg +=
        '<rect x="' +
        X(0) +
        '" y="' +
        Y(COURT.netH) +
        '" width="4" height="' +
        (bottom - Y(COURT.netH)) +
        '" fill="#feffff"/>';
      for (const [h, n] of [
        [stand, "站立"],
        [jump, "跳截"],
      ])
        svg += line(X(0), Y(h), X(6.35), Y(h), "#ff97aa", "4 4");
    }
    for (const i of [2, 1, 0]) {
      const s = series[i];
      const pts = s.path
        .map((p) => X(-p.y).toFixed(1) + "," + Y(isV ? p.speed * 3.6 : p.z).toFixed(1))
        .join(" ");
      svg +=
        '<polyline points="' +
        pts +
        '" stroke="' +
        colors[i] +
        '" fill="none" stroke-width="2.8" stroke-linejoin="round" ' +
        (i === 2 ? 'stroke-dasharray="6 5"' : "") +
        "/>";
      if (!isV)
        svg += '<circle cx="' + X(-s.apexY) + '" cy="' + Y(s.maxZ) + '" r="4.5" fill="' + colors[i] + '"/>';
    }
    return svg + "</svg>";
  }
  document.querySelector("#graphs32").innerHTML =
    graph(false) +
    "<p>圆点为弧顶。粉色虚线为 AI 站立 " +
    reachOf(cpu).toFixed(2) +
    " m 和方向跳 " +
    (reachOf(cpu) + TUNING.jumpAmp).toFixed(2) +
    ' m 的最高击球点，未计伸拍容差。</p><div class="scroll32"><table><tr><th>球路</th><th>初速</th><th>过网速</th><th>弧顶</th><th>中场高</th><th>到中场</th><th>落地</th></tr>' +
    series
      .map(
        (s, i) =>
          '<tr style="color:' +
          colors[i] +
          '"><td>' +
          types[i] +
          "</td>" +
          [
            Math.round(s.path[0].speed * 3.6),
            Math.round(at(s, 0).speed * 3.6),
            s.maxZ.toFixed(2),
            at(s, 3.55).z.toFixed(2),
            s.path.find((p) => p.y <= -3.55).t.toFixed(2) + "s",
            s.dur.toFixed(2) + "s",
          ]
            .map((x) => "<td>" + x + "</td>")
            .join("") +
          "</tr>",
      )
      .join("") +
    "</table></div>";
  document.querySelector("#speed32").innerHTML = graph(true);
}
function performance32() {
  const rows = data26.slice(-30),
    times = rows.map((s) => s.ms).sort((a, b) => a - b),
    n = rows.length;
  const report = document.querySelector("#perf32");
  report.innerHTML = n
    ? "<p>轨迹计算中位数 " +
      times[Math.ceil(n * 0.5) - 1].toFixed(2) +
      " ms　峰值 " +
      times.at(-1).toFixed(2) +
      " ms　" +
      ["烘焙", "缓存", "实时"].map((k) => k + " " + rows.filter((r) => r.calc === k).length).join("　") +
      '</p><div class="scroll32"><table><tr><th>击球</th><th>初速</th><th>弧顶 m</th><th>AI 预判</th><th>AI 接球</th><th>轨迹 / ms</th></tr>' +
      rows
        .reverse()
        .map(
          (r) =>
            "<tr><td>" +
            (r.side === "cpu" ? "AI " : "我 ") +
            SHOT_DEFS[r.type].name +
            "</td><td>" +
            Math.round(r.kmh) +
            "</td><td>" +
            r.top.toFixed(2) +
            "</td><td>" +
            (r.side === "cpu" ? "—" : names32[r.bet || 0]) +
            "</td><td>" +
            (r.reply || r.why || "—") +
            "</td><td>" +
            (r.calc || "—") +
            " " +
            r.ms.toFixed(2) +
            "</td></tr>",
        )
        .join("") +
      "</table></div>"
    : "<p>还没有击球记录，试打几拍再来看。</p>";
}

function initPhysicsPanel() {
  betBtn32.onclick = () => {
    const options = ["auto", "0", "-1", "1"];
    playback.practice32 = options[(options.indexOf(playback.practice32) + 1) % 4];
    betBtn32.textContent = "AI · " + names32[playback.practice32];
    if (gameState.scenario === "net-shot") {
      gameState.paused = false;
      clear26();
      launchScenario("net-shot", true);
      return;
    }
    gameState.paused = false;
    clear26();
    launchScenario("deep-clear", true);
    document
      .querySelectorAll("[data-drill]")
      .forEach((d) => d.classList.toggle("active", d.dataset.drill === "deep-clear"));
    feedback26.textContent = "训练 · " + names32[playback.practice32] + "\n后场高远 · U 平高 / K 慢吊";
  };
  document.querySelector("#open32").onclick = () => {
    resume32 = gameState.paused;
    gameState.paused = true;
    clear26();
    arrows26.clear();
    input.keys = {};
    input.joyX = input.joyY = 0;
    modal32.showModal();
    modal32.scrollTop = 0;
    draw32();
    performance32();
  };
  document.querySelector("#back32").onclick = () => modal32.close();
  modal32.onclose = () => {
    gameState.paused = resume32;
    frameClock.lastTs = performance.now();
  };
  window.addEventListener(
    "keydown",
    (e) => {
      if (modal32.open || reviewDlg33.open || dlg34.open || box35.open) e.stopImmediatePropagation();
    },
    true,
  );
  slider32.oninput = draw32;
  document.querySelector("#reset32").onclick = () => {
    slider32.value = "2.45";
    draw32();
  };
}
export { betBtn32, initPhysicsPanel, names32 };
