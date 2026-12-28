import { ensureAudio, tone } from "../audio/sound.js";
import { COURT } from "../game/config/defaults.js";
import { playerHit } from "../game/actions.js";
import { contextOf, forecast33 } from "../game/contact.js";
import { launchServe } from "../game/match.js";
import { clamp, lerp } from "../game/math.js";
import { jumpHeightOf, release361, resetStep36, step361 } from "../game/movement.js";
import { isPush36 } from "../game/physics/solver.js";
import { LONG_PRESS, ball, gameState, input, player } from "../game/state.js";
import { arrows26, axis26, shotInput } from "./axis.js";
import { classicSettings, classicLabels, aimPointer, aimKeyboard, aimClassicKey, classicTarget, classicPlan } from "./classic.js";
import { initDynamicPad, aimDynamicKeys, refreshDynamic } from "./dynamicPad.js";
import { tactics, lanes, slideLane, slideDepth, modernPlan } from "./modern.js";
import { proj } from "../render/camera.js";
import { fill29 } from "../render/effects.js";
import { view3 } from "../render/state.js";
import { guide34 } from "../ui/battle/lessons.js";
import { feedback26, marker26 } from "../ui/components/elements.js";

const laneTarget = document.getElementById("laneTarget");
const data26 = [],
  pad26 = document.querySelector("#pad3"),
  split26 = document.querySelector("#sixpad");
// Screen order to Z / X / C short-long pairs.
const slots355 = [0, 2, 4, 1, 3, 5];
const labels26 = {
  back: ["平高", "高远", "快吊", "慢吊", "点杀", "重杀"],
  net: ["推球", "挑球", "挡网", "放网", "点扑", "重扑"],
};
function updateStepButton(a) {
  const label =
    a.jumpT >= 0
      ? a.jumpKind === "hop"
        ? a.jumpLock?.drive373 > 0.12
          ? (a.jumpLock.auto376 ? "起跳突击" : "助跑跳")
          : "方向跳"
        : "原地跳"
      : a.dash36 > 0
        ? a.step36 + "加速"
        : a.arm36 > 0
          ? "准备启动"
          : a.cool36 > 0
            ? "回稳"
            : "提速";
  if (stepBtn36.dataset.state !== label) {
    stepBtn36.dataset.state = label;
    stepBtn36.textContent = label;
    const hint = document.createElement("small");
    hint.textContent = a.dash36 > 0 ? (shotInput.classic ? "再按起跳" : "配合杀球突击") : "原地跳";
    stepBtn36.appendChild(hint);
    stepBtn36.classList.toggle("go361", a.dash36 > 0 || a.jumpT >= 0);
  }
  const rest = Math.round((100 * a.cool36) / 0.89);
  if (a.display36 !== rest) {
    a.display36 = rest;
    stepBtn36.style.setProperty("--rest", rest + "%");
  }
}
function clear26() {
  if (shotInput.held26) {
    shotInput.held26.btn.classList.remove("down", "winding29", "ready29", "long36");
    shotInput.held26.btn.style.removeProperty("--press36");
    shotInput.held26.btn.style.removeProperty("--power29");
  }
  if (shotInput.held26?.modern) {
    laneTarget.hidden = true;
    shotInput.held26.btn.lastElementChild.textContent = shotInput.held26.idleLabel;
  }
  if (shotInput.held26?.classic) {
    marker26.classList.remove("classic-aim");
    marker26.dataset.tip = "";
  }
  shotInput.held26 = null;
  marker26.hidden = true;
  player.charging = false;
  player.charge = 0;
}
function report26(p, s) {
  if (p.classic && gameState.scenario && s.fault !== "net") {
    const side = x => Math.abs(x) < 0.005 ? "中" : (x < 0 ? "左" : "右") + Math.abs(x).toFixed(2);
    const point = (x, depth) => side(x) + " · 深" + depth.toFixed(2) + "m";
    feedback26.textContent = p.name + "　目标 " + point(p.x, p.classic.depth) +
      "\n" + (s.fault === "out" ? "出界" : "界内") + "　预计 " + point(s.actualX, s.actualDepth);
    return;
  }
  feedback26.textContent =
    (s.stroke30 || "") +
    " · " +
    p.name +
    " · " +
    (s.fault === "net"
      ? "下网（" + s.netWhy + "）"
      : s.fault === "out"
        ? "出界"
        : s.actualDepth.toFixed(2) + " m 深") +
    "\n" +
    Math.round(s.speedKmh) +
    " km/h · " +
    s.dur.toFixed(2) +
    " s" +
    (s.cost26 ? "\n" + s.cost26 : "");
}
function holdProgress(h) {
  return Math.max(gameState.timeNow - h.at, (performance.now() - h.ms) / 1000) / LONG_PRESS;
}
function slot26(h) {
  return h.fixed != null
    ? h.fixed
    : h.index * 2 +
        Number(holdProgress(h) >= 1);
}
function name37(h, n) {
  if (
    h.ctx === "back" &&
    n === 2 &&
    !guard35() &&
    h.deep <= 0 &&
    jumpHeightOf(player) > 0.095 &&
    ball.z >= 2.12
  )
    return "劈吊";
  if (h.ctx === "back" && !guard35() && h.deep > 0) {
    if (n === 2) return "软压";
    if (n === 4 && pushIncoming37()) return "反抽";
  }
  return names35(h.ctx)[n];
}
function previewLane(h) {
  // Project the chosen third onto the opponent's singles court in the active camera.
  const width = (2 * COURT.singlesHalf) / 3;
  const x = (h.side - 0.5) * width;
  const progress = holdProgress(h);
  const held = progress >= 1;
  const names = classicLabels(h.zone);
  const stroke = names[h.index * 2 + Number(held)];
  const front = h.index === 1 || (h.index === 2 && h.zone === "net");
  const rear = h.index === 0 || (h.index === 2 && h.zone === "guard");
  const center = (rear ? 5.9 : front ? (held ? 0.95 : 1.95) : 4.1) + h.deep * (front ? 0.58 : 1.05);
  const radius = front ? 0.68 : rear ? 0.86 : 1.4;
  const near = Math.max(0, center - radius), far = Math.min(COURT.halfLen, center + radius);
  const corners = [[x, near], [x, far], [x + width, far], [x + width, near]];
  const polygon = corners.map(([u, v]) => {
    const pt = proj(u, -v, 0);
    return (100 * pt.x) / view3.W + "% " + (100 * pt.y) / view3.H + "%";
  });
  laneTarget.style.clipPath = "polygon(" + polygon.join(",") + ")";
  laneTarget.hidden = false;
  h.btn.style.setProperty("--press36", Math.min(100, progress * 100) + "%");
  h.btn.classList.toggle("long36", held);
  const label = stroke + ["↓浅", "", "↑深"][h.deep + 1];
  if (h.previewText !== label || h.displaySide !== h.side) {
    h.previewText = label;
    h.displaySide = h.side;
    h.btn.lastElementChild.textContent = label;
    feedback26.textContent = label + " · " + lanes[h.side + 1] + "　松手出拍";
  }
}

function previewClassic(h) {
  if (typeof h.token === "string") aimKeyboard(h, axis26(0), axis26(1), performance.now());
  const { name, x, depth } = classicTarget(h);
  const edge = Math.abs(x) > COURT.singlesHalf - 0.15 || depth > COURT.halfLen - 0.12;
  const side = h.serveSide
    ? "发球区" + (Math.abs(h.u) < 0.005 ? "中间" : h.u < 0 ? "偏左" : "偏右")
    : Math.abs(x) < 0.005 ? "中路" : (x < 0 ? "左 " : "右 ") + Math.abs(x).toFixed(2) + " m";
  const wording = name + " · " + side + " · 深 " + depth.toFixed(2) + " m";
  if (h.previewText !== wording) {
    feedback26.textContent = wording;
    h.previewText = wording;
    marker26.classList.toggle("risk33", edge);
    marker26.classList.add("classic-aim");
    marker26.dataset.tip = Math.abs(x) > COURT.singlesHalf ? "超出边线" :
      depth > COURT.halfLen ? "超出底线" : depth > COURT.halfLen - 0.12 ? "底线附近" : edge ? "边线附近" : "";
  }
  marker26.hidden = !classicSettings.showAim;
  if (!marker26.hidden) {
    const pt = proj(x, -depth, 0);
    marker26.style.left = (100 * pt.x) / view3.W + "%";
    marker26.style.top = (100 * pt.y) / view3.H + "%";
  }
}

function refresh26() {
  if (shotInput.dynamic) return refreshDynamic();
  const h = shotInput.held26,
    ctx = h ? h.ctx : ctx37(),
    srv = gameState.state === "serveWait" && gameState.server === "you";
  const guard = guard35();
  const zone = h?.zone || (guard ? "guard" : ctx);
  const tag = shotInput.classic ? "classic" + zone + srv :
    shotInput.modern ? "modern" + zone + srv : ctx + srv + shotInput.six26 + guard;
  if (pad26.dataset.tag !== tag) {
    pad26.dataset.tag = tag;
    for (const pad of [pad26, split26]) {
      Array.from(pad.children).forEach((button, i) => {
        button.disabled = srv && i % 3 === 2;
      });
    }
    const labels = srv ? ["发长", "发长", "发短", "发短", "点杀", "重杀"] :
      shotInput.classic || shotInput.modern ? classicLabels(zone) : names35(ctx);
    if (shotInput.classic) {
      document.querySelectorAll("#hot [data-strokes]").forEach((row, i) => {
        const keys = row.querySelector("kbd");
        if (keys) row.replaceChildren(keys, srv ? "发长／发短／—" : [labels[i], labels[i + 2], labels[i + 4]].join("／"));
      });
    }
    Array.from(pad26.children).forEach(
      (b, i) =>
        (b.innerHTML =
          "<small>" +
          (shotInput.modern ? "JKL" : "ZXC")[i] +
          "</small>" +
          (shotInput.modern && !srv ? tactics[i] : labels[i * 2]) +
          "<small>" +
          (srv ? ["后场", "网前", "发球后用"][i] : shotInput.modern ? labels[i * 2] + "/" + labels[i * 2 + 1] : "长按" + labels[i * 2 + 1]) +
          "</small>"),
    );
    Array.from(split26.children).forEach(
      (b, i) => (b.innerHTML = labels[slots355[i]] + "<small>" + "UIOJKL"[i] + "</small>"),
    );
  }
  if (!h) return;
  if (h.classic) return previewClassic(h);
  if (h.modern) return previewLane(h);
  const idx = slot26(h),
    d = h.deep;
  if (h.fixed == null && h.index < 2) {
    const f = clamp(holdProgress(h), 0, 1);
    h.btn.style.setProperty("--press36", 100 * f + "%");
    h.btn.classList.toggle("long36", idx % 2 === 1);
  }
  if (h.index === 2 && h.fixed == null) {
    const v = fill29(h);
    h.btn.classList.add("winding29");
    h.btn.style.setProperty("--power29", Math.round(v * 100) + "%");
    if (v >= 1 && !h.ready29) {
      h.ready29 = true;
      h.btn.classList.add("ready29");
      tone(790, 0.055, "sine", 0.09, 1110);
      tone(1190, 0.08, "sine", 0.06, 1350, 0.038);
    }
  }
  const base = guard
    ? [6.2, 6.3, 2.8, 0.8, 5.1, 4]
    : ctx === "net"
      ? [6, 6.3, 1.9, 0.6, 3, 3]
      : [6.31, 6.3, 1.99, 0.92, 3.6, 4];
  const forecast = !guard && ctx === "back" && idx === 0 ? forecast33(d) : null;
  const target =
    name37(h, idx) === "劈吊"
      ? d < 0
        ? 1.33
        : 1.56
      : name37(h, idx) === "反抽"
        ? 5.4
        : name37(h, idx) === "软压"
          ? 3.16
          : !guard && ctx === "back" && idx === 2
            ? 1.99 + (d < 0 ? -0.36 : 0)
            : !guard && ctx === "back" && idx === 3
              ? 0.92 + (d < 0 ? -0.22 : d > 0 ? 0.34 : 0)
              : forecast
                ? forecast.depth
                : clamp(base[idx] + (d > 0 ? 0.55 : d < 0 ? -0.8 : 0), 0.3, 6.6);
  marker26.classList.toggle("risk33", !!forecast && forecast.penalty > 0.45);
  marker26.dataset.tip = forecast ? "约 " + target.toFixed(1) + " m" : "";
  h.preview33 = forecast?.depth;
  const pt = proj(h.x, -target, 0);
  marker26.hidden = ctx === "back" && idx === 0 && !forecast;
  marker26.style.left = (100 * pt.x) / view3.W + "%";
  marker26.style.top = (100 * pt.y) / view3.H + "%";
  feedback26.textContent =
    name37(h, idx) +
    " · " +
    (h.side < 0 ? "左" : h.side > 0 ? "右" : guide34() !== null ? (h.x < 0 ? "左" : "右") : "直线") +
    " / " +
    (d > 0 ? "深" : d < 0 ? "浅" : "标准") +
    (h.index === 2 && h.fixed == null
      ? " " + Math.round(fill29(h) * 100) + (h.ready29 ? "% 松手！" : "%")
      : "");
  if (!guard && !forecast && ctx === "back" && idx === 0) feedback26.textContent += "\n先靠近来球";
  if (forecast)
    feedback26.textContent +=
      "\n" + forecast.hand + " · " + (forecast.reason || "预计 " + target.toFixed(1) + " m");
  if (
    !guard &&
    name37(h, idx) !== "反抽" &&
    h.index === 2 &&
    gameState.shot &&
    gameState.shot.hitter === "cpu" &&
    ball.y > 0 &&
    ball.z < (ctx === "net" ? 1.32 : 1.48)
  )
    feedback26.textContent = "击球点太低 · 强攻会下网";
}
function begin26(index, fixed, token, btn, e) {
  if (
    shotInput.held26 ||
    gameState.paused ||
    (gameState.state !== "rally" && gameState.state !== "serveWait")
  )
    return;
  ensureAudio();
  const serving = gameState.state === "serveWait" && gameState.server === "you";
  if (shotInput.classic && (fixed == null || (serving && index === 2))) return;
  if (serving && !shotInput.classic) {
    if (index < 2) launchServe(index === 0 ? "flick" : "short");
    return;
  }
  if (gameState.state === "rally" && (!gameState.shot || gameState.shot.hitter !== "cpu")) return;
  gameState.pendingHit = null;
  const ctx = ctx37();
  shotInput.held26 = {
    classic: shotInput.classic,
    legacyAim: !!gameState.scenario && classicSettings.legacyTraining,
    idleLabel: btn.lastElementChild?.textContent,
    zone: shotInput.classic || shotInput.modern ? (guard35() ? "guard" : ctx) : null,
    serveSide: serving ? gameState.serveInfo.recvSign : 0,
    u: 0, v: 0,
    modern: shotInput.modern && fixed == null,
    preMove361: [axis26(0), axis26(1)],
    index,
    fixed,
    token,
    ctx,
    at: gameState.timeNow,
    ms: performance.now(),
    btn,
    base: guide34() ?? clamp(gameState.shot ? gameState.shot.toX : player.x, -2.34, 2.34),
    startX: e?.clientX,
    startY: e?.clientY,
    source: gameState.shot,
  };
  if (!shotInput.modern && index === 2 && fixed == null) {
    player.charging = true;
    player.charge = 0;
  }
  btn.classList.add("down");
  // A running player may hit down the same side with a quick tap. Never turn
  // an approach or a retreat into a request to change the shot's depth.
  const held = shotInput.held26;
  if (!e && (held.classic || held.modern) && !arrows26.size) {
    const { left, right } = input.keys;
    const side = Number(!!right) - Number(!!left);
    if (held.modern) return aim26(side, 0);
    if (side) aimClassicKey(held, side < 0 ? "left" : "right");
  }
  if (shotInput.classic) return refresh26();
  if (e) aim26(0, 0);
  else {
    const k = input.keys;
    shotInput.held26.runKey = !(k.up || k.down || k.left || k.right) ? axis26(1) : 0;
    aimKeys33();
  }
}
// Only new keystrokes during a keyboard shot are routed to aim. Existing
// movement keys still drive footwork until released. Pointer aim and the
// optional independent arrow controls keep WASD available for movement.
export function aimWithMovementKey(direction) {
  const h = shotInput.held26;
  if (typeof h?.token !== "string" || arrows26.size || gameState.paused) return false;
  if (h.classic) {
    aimClassicKey(h, direction);
  } else if (h.modern) {
    if (direction === "up" || direction === "down") h.deep = direction === "up" ? 1 : -1;
    else h.side = direction === "left" ? -1 : 1;
  } else if (shotInput.dynamic) {
    h.direction = { up: "deep", down: "short", left: "left", right: "right" }[direction];
  } else {
    return false;
  }
  refresh26();
  return true;
}
function aimKeys33() {
  if (shotInput.dynamic) return aimDynamicKeys();
  if (typeof shotInput.held26?.token !== "string") return;
  if (shotInput.classic) return refresh26();
  const dy = axis26(1);
  if (shotInput.held26.runKey !== dy) shotInput.held26.runKey = 0;
  aim26(axis26(0), shotInput.held26.runKey ? 0 : dy);
}
function aim26(side, deep) {
  const h = shotInput.held26;
  if (!h) return;
  h.side = side;
  h.deep = deep;
  h.x = side ? side * 2.21 : h.base;
  refresh26();
}
function finish26(token) {
  const h = shotInput.held26;
  if (!h || h.token !== token) return;
  if (h.classic) {
    if (typeof token === "string") aimKeyboard(h, axis26(0), axis26(1), performance.now());
    clear26();
    if (gameState.paused || (h.source && h.source !== gameState.shot)) return;
    if (h.serveSide) {
      if (gameState.state === "serveWait" && gameState.server === "you")
        launchServe(h.index === 0 ? "flick" : "short", classicTarget(h));
      return;
    }
    const plan = classicPlan(h);
    feedback26.textContent = plan.name + " · 已锁定";
    playerHit("zxc"[h.index], plan.wind29, {
      ctx: h.ctx, plan, zMode: h.fixed === 0 ? "short" : "long",
      dropVariant: plan.fast ? "fast" : "slow",
    });
    return;
  }
  if (h.modern) {
    const plan = modernPlan(h.index, h.side, holdProgress(h) >= 1, h.deep);
    clear26();
    if (gameState.paused || (h.source && h.source !== gameState.shot)) return;
    feedback26.textContent = plan.name + " · " + lanes[h.side + 1];
    playerHit("zxc"[h.index], 0, { ctx: h.ctx, plan, zMode: h.ctx === "net" ? "long" : "short" });
    return;
  }
  const n = slot26(h),
    ctx = h.ctx,
    near = ctx === "net",
    name = name37(h, n);
  const type =
    name === "反抽"
      ? "drive"
      : guard35() && n % 2 === 0
        ? ["lift", "push", "drive"][n / 2]
        : (near
            ? ["push", "lift", "push", "net", "netKill", "netKill"]
            : ["flatClear", "clear", "drop", "drop", "smash", "smash"])[n];
  const plan = {
    preview33: h.preview33,
    ctx,
    type,
    x: h.x,
    deep: h.deep,
    name,
    block: guard35() && n === 2,
    far: !guard35() && near && n === 2,
    fast: !guard35() && !near && n === 2,
  };
  const ch = h.index === 2 ? (h.fixed != null ? (n === 5 ? 1 : 0) : n === 5 ? fill29(h) : 0) : 0;
  plan.wind29 = ch;
  clear26();
  if (h.source && h.source !== gameState.shot) return;
  feedback26.textContent = name + " · 已锁定 " + (plan.deep > 0 ? "深" : plan.deep < 0 ? "浅" : "标准");
  if (ch > 0.6) tone(305, 0.065, "sine", 0.07, 480);
  playerHit("zxc"[h.index], ch, {
    ctx,
    plan,
    zMode: n === 0 ? "short" : "long",
    dropVariant: plan.fast ? "fast" : "slow",
  });
}

const stepBtn36 = document.querySelector("#step36");
let touchStep36 = null;
export function resetTouchStep() {
  touchStep36 = null;
}

function pushIncoming37() {
  return gameState.state === "rally" && gameState.shot?.hitter === "cpu" && isPush36(gameState.shot);
}
function ctx37() {
  if (
    (gameState.state === "serveWait" && gameState.server === "cpu") ||
    (gameState.shot?.hitter === "cpu" && gameState.shot.type === "serveShort")
  )
    return "net";
  return pushIncoming37() ? "back" : contextOf(player);
}
function guard35() {
  return gameState.state === "rally" && gameState.shot?.hitter === "cpu" && gameState.shot.type === "smash";
}
function names35(ctx) {
  const a = labels26[ctx];
  return guard35() ? ["挑深", a[1], "挡网", a[3], "反抽", a[5]] : a;
}

export function showServeControls() {
  const touch = matchMedia("(pointer: coarse)").matches;
  if (shotInput.classic) {
    feedback26.textContent = touch ? "拖动发球键瞄准 · 松手发球" : "U 长发 · I 短发 · 按住球键点 A / D 选边";
    return;
  }
  feedback26.textContent = shotInput.dynamic
    ? (touch ? "点按发短球 · 上滑发长球" : "空格短发 · 按住空格点 W 长发")
    : (touch ? "点击发长或发短开始" : shotInput.modern ? "J 长发 · K 短发" : "Z 发长球 · X 发短球");
}

export function setShotScheme(mode) {
  clear26();
  gameState.pendingHit = null;
  arrows26.clear();
  shotInput.modern = mode === "modern";
  shotInput.classic = mode === "classic";
  shotInput.six26 = mode === "6" || shotInput.classic;
  split26.classList.toggle("classic", shotInput.classic);
  stepBtn36.dataset.state = "";
  updateStepButton(player);
  shotInput.dynamic = mode === "dynamic";
  document.getElementById("dynamicHit").hidden = !shotInput.dynamic;
  document.getElementById("feet36").hidden = shotInput.dynamic;
  document.querySelector("#joy .joy-label").textContent = shotInput.dynamic ? "手动接管" : "移动";
  pad26.hidden = shotInput.six26 || shotInput.dynamic;
  split26.hidden = !shotInput.six26;
  pad26.classList.toggle("modern", shotInput.modern);
  pad26.dataset.tag = "";
  if (gameState.state === "serveWait" && gameState.server === "you") showServeControls();
  else if (gameState.state === "rally" || gameState.state === "serveWait") feedback26.textContent = "";
  refresh26();
}

function initShotPad() {
  initDynamicPad(clear26);
  for (const [pad, len] of [
    [pad26, 3],
    [split26, 6],
  ]) {
    for (let i = 0; i < len; i++) {
      const b = document.createElement("button");
      b.className = "six";
      pad.appendChild(b);
      b.oncontextmenu = (e) => e.preventDefault();
      b.onpointerdown = (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        begin26(len === 3 ? i : i % 3, len === 3 ? null : slots355[i], e.pointerId, b, e);
      };
      b.onpointermove = (e) => {
        const h = shotInput.held26;
        if (!h || h.token !== e.pointerId) return;
        const dx = e.clientX - h.startX,
          dy = h.startY - e.clientY;
        if (h.classic) {
          aimPointer(h, e);
          return previewClassic(h);
        }
        if (h.modern) return aim26(slideLane(dx, h.side), slideDepth(dy, h.deep));
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) {
          aim26(0, 0);
          return;
        }
        const t = clamp((Math.abs(dx) - 6) / 38, 0, 1);
        h.x = lerp(h.base, Math.sign(dx) * 2.34, t);
        h.side = t ? Math.sign(dx) : 0;
        h.deep = Math.abs(dy) > Math.max(18, Math.abs(dx) * 0.52) ? Math.sign(dy) : 0;
        refresh26();
      };
      b.onpointerup = (e) => {
        const h = shotInput.held26;
        if (h?.classic && h.token === e.pointerId) aimPointer(h, e);
        if (h?.modern && h.token === e.pointerId) {
          h.side = slideLane(e.clientX - h.startX, h.side);
          h.deep = slideDepth(h.startY - e.clientY, h.deep);
        }
        finish26(e.pointerId);
      };
      b.onlostpointercapture = b.onpointercancel = (e) => {
        if (shotInput.held26?.token === e.pointerId) {
          clear26();
          feedback26.textContent = "已取消";
        }
      };
    }
  }
  stepBtn36.onpointerdown = (e) => {
    e.preventDefault();
    if (e.button !== 0 || touchStep36 !== null) return;
    stepBtn36.setPointerCapture(e.pointerId);
    touchStep36 = e.pointerId;
    step361(player, "touch");
  };
  stepBtn36.onlostpointercapture =
    stepBtn36.onpointercancel =
    stepBtn36.onpointerup =
      (e) => {
        if (touchStep36 !== e.pointerId) return;
        touchStep36 = null;
        release361(player, "touch");
        if (e.type !== "pointerup") player.tap361 = null;
      };
  window.addEventListener("blur", () => {
    touchStep36 = null;
    resetStep36(player);
  });

  window.addEventListener("keydown", (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      if (!e.repeat) {
        arrows26.add(e.key);
        aimKeys33();
      }
      return;
    }
    if (e.repeat || shotInput.dynamic) return;
    const k = e.key.toLowerCase();
    // Z/X/C remain aliases for existing modern players.
    const i = shotInput.modern && "jkl".includes(k) ? "jkl".indexOf(k) : "zxc".indexOf(k);
    const j = "uiojkl".indexOf(k);

    if (i >= 0 && !shotInput.classic) begin26(i, null, k, pad26.children[i]);
    else if (j >= 0 && !shotInput.modern) begin26(j % 3, slots355[j], k, split26.children[j]);
  });
  window.addEventListener("keyup", (e) => {
    if (e.key.startsWith("Arrow")) {
      if (shotInput.held26?.preMove361)
        shotInput.held26.preMove361["ArrowUp" === e.key || "ArrowDown" === e.key ? 1 : 0] = 0;
      arrows26.delete(e.key);
      aimKeys33();
      return;
    }
    finish26(e.key.toLowerCase());
  });
  window.addEventListener("blur", () => {
    arrows26.clear();
    input.keys = {};
    clear26();
  });
}
export { clear26, data26, initShotPad, refresh26, report26, updateStepButton };
