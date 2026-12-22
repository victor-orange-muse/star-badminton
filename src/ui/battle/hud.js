import { chargeCap, pressElapsed } from "../../game/actions.js";
import { speedKmhOf } from "../../game/config/defaults.js";
import { KEYMAP } from "../../game/config/shotTypes.js";
import { contextOf } from "../../game/contact.js";
import { clamp } from "../../game/math.js";
import { trajectoryPoint } from "../../game/physics/trajectory.js";
import { LONG_PRESS, gameState, player, shotKeyHeld, shotPress } from "../../game/state.js";
import { el } from "../components/elements.js";

/* ============ UI 提示 ============ */
function showBanner(text, color) {
  el.banner.textContent = text;
  el.banner.style.color = color || "#ffd23f";
  if (el.banner.animate) {
    // WAAPI 重启动画，不强制重排（旧 void offsetWidth 会卡帧）
    if (el.banner._anim) el.banner._anim.cancel();
    el.banner._anim = el.banner.animate(
      [
        { opacity: 0, transform: "scale(.7)" },
        { opacity: 1, transform: "scale(1.08)", offset: 0.22 },
        { opacity: 1, transform: "scale(1)", offset: 0.4 },
        { opacity: 0, transform: "scale(1)" },
      ],
      { duration: 950, easing: "ease-out" },
    );
  } else {
    el.banner.classList.remove("show");
    el.banner.classList.add("show");
  }
}
const hudCache = {};
hudCache._spCache = {};
function spSet(id, txt) {
  if (hudCache._spCache[id] === txt) return;
  hudCache._spCache[id] = txt;
  var n = document.getElementById(id);
  if (n) n.textContent = txt;
}
var _hudCache = {};
function setTxt(node, txt) {
  if (!node) return;
  var k = node.id || txt;
  if (_hudCache[k] === txt) return;
  _hudCache[k] = txt;
  node.textContent = txt;
}
/* 播报只报击球质量分级，不报球种名：完美/好球/勉强。
   球种名只留在测试面板/统计里供调参，实战画面不念招式。 */
function qualityGrade(q) {
  return q === "perfect" ? "完美" : q === "weak" ? "勉强" : "好球";
}
function qualityColor(q) {
  return q === "perfect" ? "#ffd23f" : q === "weak" ? "#ffb3c2" : "#7df9ff";
}
function updateSpeedPanel() {
  var s = gameState.state === "rally" && gameState.shot ? gameState.shot : gameState.lastShot;
  if (!s) {
    spSet("spNow", "0");
    spSet("spShot", "等待发球");
    spSet("spPrev", "");
    spSet("spInit", "--");
    spSet("spDur", "--");
    return;
  }
  var live = gameState.state === "rally" && gameState.shot === s;
  var nowSpeed =
    live && s.path ? speedKmhOf(trajectoryPoint(s, clamp(s.t, 0, 1)).speed) : s.speedArrival || 0; // 实时面板=画面合速度×3.6
  spSet("spNow", String(Math.round(nowSpeed)));
  spSet(
    "spShot",
    (s.hitter === "you" ? "你" : "AI") + " · " + qualityGrade(s.quality) + (live ? "" : " · 已落地"),
  );
  spSet("spPrev", (s.netHigh || s.punishable) && live && s.hitter === "cpu" ? "机会！扑它" : "");
  spSet("spInit", Math.round(s.speedKmh) + "");
  spSet("spDur", s.dur.toFixed(2) + "s");
  var bar = document.getElementById("spBar");
  if (bar) {
    var bw = Math.round(clamp((nowSpeed / Math.max(1, s.speedKmh)) * 100, 0, 100));
    if (_hudCache._bar !== bw) {
      _hudCache._bar = bw;
      bar.style.width = bw + "%";
    }
  }
}
function updateHud() {
  updateSpeedPanel();
  setTxt(el.matchGoal, gameState.scenario ? "练习模式" : "抢 7 分");
  setTxt(el.scoreYou, String(gameState.scoreYou));
  setTxt(el.scoreCpu, String(gameState.scoreCpu));
  setTxt(el.chipRally, gameState.rally + " 拍");
  /* 斗网危险牌：只看击球质量。来球放网质量高=贴网难接，你危险；
   你放的质量低=回高/下网风险。黄=小心，红=建议挑球脱离。 */
  if (el.chipDuel) {
    var duelTxt = "",
      duelCls = "chip";
    var duelShot = gameState.shot || gameState.lastShot;
    if (
      (gameState.state === "rally" || gameState.state === "pointEnd") &&
      duelShot &&
      duelShot.netRoll &&
      duelShot.fault !== "net"
    ) {
      duelTxt = duelShot.hitter === "cpu" ? "滚网！贴网根，挑球脱离" : "滚网！对方很难搓起来";
      duelCls += duelShot.hitter === "cpu" ? " duel-red" : " duel-green";
    } else if (
      (gameState.state === "rally" || gameState.state === "pointEnd") &&
      duelShot &&
      duelShot.variant === "farBlock" &&
      duelShot.fault !== "net"
    ) {
      duelTxt = duelShot.hitter === "cpu" ? "挡远网 · 平快落点靠后，推/挑脱离" : "挡远网 · 跟进网前抓推";
      duelCls += duelShot.hitter === "cpu" ? " duel-yellow" : " duel-green";
    } else if (
      (gameState.state === "rally" || gameState.state === "pointEnd") &&
      duelShot &&
      duelShot.type === "net" &&
      duelShot.netQuality !== null &&
      duelShot.netQuality !== undefined
    ) {
      var danger =
        duelShot.netDanger !== null && duelShot.netDanger !== undefined
          ? duelShot.netDanger
          : duelShot.netQuality >= 0.7
            ? 0
            : duelShot.netQuality >= 0.5
              ? 1
              : 2;
      if (duelShot.hitter === "cpu") {
        if (danger === 0 && duelShot.netQuality >= 0.78) {
          duelTxt = "斗网红 · 对方放得太贴，挑深脱离";
          duelCls += " duel-red";
        } else if (danger === 0) {
          duelTxt = "斗网黄 · 贴网，挡远网/挑球脱离";
          duelCls += " duel-yellow";
        } else if (danger === 2) {
          duelTxt = "斗网绿 · 对方质量危险，抢网/挡远";
          duelCls += " duel-green";
        } else {
          duelTxt = "斗网黄 · 看接触高，低点别硬搓";
          duelCls += " duel-yellow";
        }
      } else {
        if (danger === 2) {
          duelTxt = "斗网红 · 这拍质量危险";
          duelCls += " duel-red";
        } else if (danger === 1) {
          duelTxt = "斗网黄 · 质量一般";
          duelCls += " duel-yellow";
        } else {
          duelTxt = "斗网绿 · 放得贴";
          duelCls += " duel-green";
        }
      }
    }
    el.chipDuel.hidden = !duelTxt;
    if (duelTxt) {
      setTxt(el.chipDuel, duelTxt);
      if (el.chipDuel.className !== duelCls) el.chipDuel.className = duelCls;
    }
  }
  var serveMode = gameState.state === "serveWait" && gameState.server === "you";
  var ctxHud = contextOf(player),
    kmHud = KEYMAP[ctxHud];
  var pendZ = !serveMode && gameState.pendingHit && gameState.pendingHit.key === "z",
    pendX = !serveMode && gameState.pendingHit && gameState.pendingHit.key === "x";
  var fastZ = pendZ && gameState.pendingHit.atk && gameState.pendingHit.decided,
    ctrlZ = pendZ && !gameState.pendingHit.atk && gameState.pendingHit.decided; // atk=快球版，decided=已点按/长按定版
  var fastX = pendX && gameState.pendingHit.atk && gameState.pendingHit.decided,
    ctrlX = pendX && !gameState.pendingHit.atk && gameState.pendingHit.decided;
  var kmZ = pendZ ? KEYMAP[gameState.pendingHit.ctx] : kmHud,
    kmX = pendX ? KEYMAP[gameState.pendingHit.ctx] : kmHud;
  var zNameHud = ctrlZ ? kmZ.ctrlLabels[0] : kmZ.labels[0];
  var zSub = ctrlZ ? kmZ.ctrlSubs[0] : fastZ ? kmZ.fastSubs[0] : kmHud.subs[0];

  if (pendZ && shotKeyHeld.z && !gameState.pendingHit.decided)
    zSub = "松开=" + kmZ.labels[0] + "快球 / 按住满格=" + kmZ.ctrlLabels[0];
  setTxt(el.nameZ, serveMode ? "远球" : zNameHud);
  setTxt(el.nameX, serveMode ? "近球" : ctrlX ? kmX.ctrlLabels[1] : kmX.labels[1]);
  setTxt(el.nameC, serveMode ? "发球" : kmHud.labels[2]);
  el.nameZ.style.fontSize = el.nameZ.textContent.length > 3 ? "16px" : "";
  setTxt(el.subZ, serveMode ? "点按 Z 发远球" : zSub);
  var xSub = ctrlX ? kmX.ctrlSubs[1] : fastX ? kmX.fastSubs[1] : kmHud.subs[1];
  if (pendX && shotKeyHeld.x && !gameState.pendingHit.decided)
    xSub = "松开=" + kmX.labels[1] + "快球 / 按住满格=" + kmX.ctrlLabels[1];
  setTxt(el.subX, serveMode ? "点按 X 发近球" : xSub);
  setTxt(el.subC, serveMode ? "点按 Z 或 X" : kmHud.subs[2]);
  var btnZEl = document.getElementById("btnZ"),
    btnXEl = document.getElementById("btnX");
  if (btnZEl) {
    btnZEl.classList.toggle("atk-on", !!fastZ);
    btnZEl.classList.toggle("ctrl-on", !!ctrlZ);
  }
  if (btnXEl) {
    btnXEl.classList.toggle("atk-on", !!fastX);
    btnXEl.classList.toggle("ctrl-on", !!ctrlX);
  }
  if (el.atkHint) {
    var lockedFast = fastZ ? kmZ.labels[0] : fastX ? kmX.labels[1] : null;
    var lockedCtrl = ctrlZ ? kmZ.ctrlLabels[0] : ctrlX ? kmX.ctrlLabels[1] : null;
    el.atkHint.classList.toggle("on", !!lockedFast);
    el.atkHint.classList.toggle("ctrl-on", !!lockedCtrl);
    setTxt(
      el.nameAtk,
      serveMode
        ? "发球：Z 远球 · X 近球"
        : lockedFast
          ? "快球已锁定：" + lockedFast
          : lockedCtrl
            ? "控节奏已锁定：" + lockedCtrl
            : "点按快球 · 长按控节奏",
    );
    setTxt(
      el.subAtk,
      serveMode
        ? "发球点按即可"
        : lockedFast || lockedCtrl
          ? "等球到位自动出拍 · 再按同键重新选"
          : ctxHud === "back"
            ? "点按 Z 平高 X 软压 C 点杀 · 长按 Z 高远 X 慢吊"
            : "点按 Z 推球 X 挡远网 · 长按 Z 挑球 X 细腻小球",
    );
  }
}
function updateChargeBar() {
  // 每帧只动这一条，其余 HUD 节流；白线=当前击球点能蓄到的上限
  var w = player.charging ? Math.round(clamp(player.charge, 0, 1) * 100) : 0;
  if (_hudCache._charge !== w) {
    _hudCache._charge = w;
    el.chargeFill.style.width = w + "%";
  }
  var capW = player.charging ? Math.round(chargeCap() * 100) : -1;
  if (_hudCache._chargeCap !== capW) {
    _hudCache._chargeCap = capW;
    el.chargeCap.style.display = capW >= 0 && capW < 100 ? "block" : "none";
    el.chargeCap.style.left = capW + "%";
  }
  ["z", "x"].forEach(function (key) {
    // 长按进度条：满格=控节奏锁定，松手前看得见还差多少（松手=快球）
    var fill = key === "z" ? el.holdFillZ : el.holdFillX;
    if (!fill) return;
    var hw =
      shotKeyHeld[key] &&
      shotPress[key] &&
      gameState.pendingHit &&
      gameState.pendingHit.key === key &&
      !gameState.pendingHit.decided
        ? Math.round(clamp(pressElapsed(key) / LONG_PRESS, 0, 1) * 100)
        : 0;
    var cacheKey = "_hold_" + key;
    if (_hudCache[cacheKey] !== hw) {
      _hudCache[cacheKey] = hw;
      fill.style.width = hw + "%";
    }
  });
}

export { hudCache, qualityColor, qualityGrade, showBanner, updateChargeBar, updateHud };
