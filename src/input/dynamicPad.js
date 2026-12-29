import { flickIntent } from "./thumb.js";
import { ensureAudio } from "../audio/sound.js";
import { preparationWindow } from "../game/dynamic.js";
import { playerHit } from "../game/actions.js";
import { gameState, input } from "../game/state.js";
import { launchServe } from "../game/match.js";
import { feedback26 } from "../ui/components/elements.js";
import { axis26, shotInput } from "./axis.js";

const button = document.getElementById("dynamicHit");
const guide = document.getElementById("joyGuide");
const names = { auto: "智能选球", left: "打左路", right: "打右路", deep: "打后场", short: "放网前" };

function direction(dx, dy) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 16) return "auto";
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy > 0 ? "deep" : "short";
}

export function refreshDynamic() {
  const serving = gameState.state === "serveWait" && gameState.server === "you";
  const waiting = gameState.state === "rally" && gameState.shot?.hitter === "you";
  const held = shotInput.held26;
  const ready = (gameState.state === "rally" || gameState.state === "serveWait") && gameState.pendingHit?.plan?.dynamic;
  const approaching = gameState.state === "rally" && gameState.shot?.hitter === "cpu" &&
    (1 - gameState.shot.t) * gameState.shot.dur > preparationWindow + 0.34;
  const title = serving ? "发球" : ready && !held ? "已准备" : "击球";
  const move = gameState.state === "rally" ? gameState.dynamicHint : "";
  const hint = serving ? (held?.direction === "deep" ? "长发球" : held?.token === " " ? "W 发长" : "上滑发长") :
    held ? names[held.direction] : move === "摇杆抢位" ? move : ready ? "等待触球" :
      waiting || approaching || move === "手动抢位" ? move || "跑位中" : "智能选球";
  const state = held ? "held" : ready ? "ready" : waiting || approaching ? "recover" : "idle";
  const needMove = move === "摇杆抢位" && !gameState.paused;
  if (guide.hidden === needMove) guide.hidden = !needMove;
  if (needMove) {
    const rotation = "rotate(" + gameState.dynamicBearing + "deg)";
    if (guide.style.transform !== rotation) guide.style.transform = rotation;
  }
  if (button.classList.contains("need-move") !== needMove) button.classList.toggle("need-move", needMove);
  if (button.dataset.state !== state) button.dataset.state = state;
  if (button.firstElementChild.textContent !== title) button.firstElementChild.textContent = title;
  if (button.lastElementChild.textContent !== hint) button.lastElementChild.textContent = hint;
}

export function initDynamicPad(clear) {
  function begin(token, e) {
    if (!shotInput.dynamic || shotInput.held26 || gameState.paused ||
        (gameState.state !== "serveWait" && !(gameState.state === "rally" && gameState.shot?.hitter === "cpu"))) return;
    ensureAudio();
    const serve = gameState.state === "serveWait" && gameState.server === "you";
    shotInput.held26 = {
      token, btn: button, serve, source: gameState.shot,
      startX: e?.clientX, startY: e?.clientY, direction: "auto",
      threshold: e ? Math.min(19, Math.max(12, button.getBoundingClientRect().width * 0.115)) : 16,
    };
    if (gameState.pendingHit?.plan?.dynamic) feedback26.textContent = "";
    gameState.pendingHit = null;
    if (!e) aimDynamicKeys();
    else refreshDynamic();
  }

  function finish(token) {
    const h = shotInput.held26;
    if (!shotInput.dynamic || !h || h.token !== token) return;
    clear();
    if (gameState.paused || (h.source && h.source !== gameState.shot)) return;
    if (h.serve) {
      if (gameState.state === "serveWait" && gameState.server === "you")
        launchServe(h.direction === "deep" ? "flick" : "short");
    } else if (gameState.shot?.hitter === "cpu" || (gameState.state === "serveWait" && gameState.server === "cpu")) {
      const plan = { dynamic: true, modern: true, direction: h.direction, deep: 0 };
      // Reuse the single-shot input buffer. The tactical key is resolved at contact.
      playerHit("z", 0, { plan });
      if (gameState.pendingHit) feedback26.textContent = names[h.direction] + " · 已准备";
    }
    refreshDynamic();
  }

  button.oncontextmenu = e => e.preventDefault();
  button.onpointerdown = e => {
    if (e.button !== 0) return;
    e.preventDefault();
    button.setPointerCapture(e.pointerId);
    begin(e.pointerId, e);
  };
  function updateGesture(e) {
    const h = shotInput.held26;
    if (h?.token !== e.pointerId || h.btn !== button) return;
    h.direction = flickIntent(e.clientX - h.startX, h.startY - e.clientY, h.direction, h.threshold);
    refreshDynamic();
  }
  button.onpointermove = updateGesture;
  button.onpointerup = e => {
    updateGesture(e);
    finish(e.pointerId);
  };
  button.onlostpointercapture = button.onpointercancel = e => {
    if (shotInput.held26?.token === e.pointerId) {
      clear();
      refreshDynamic();
    }
  };
  window.addEventListener("keydown", e => {
    if (!shotInput.dynamic || gameState.paused || e.ctrlKey || e.metaKey || e.altKey ||
        document.querySelector("dialog[open]") || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === " " && !e.repeat) begin(" ");
  });
  window.addEventListener("keyup", e => {
    if (e.key === " ") finish(" ");
  });
}

export function aimDynamicKeys() {
  const h = shotInput.held26;
  if (h?.token === " ") {
    h.direction = direction(axis26(0) * 32, (axis26(1) || (h.serve && input.keys.up ? 1 : 0)) * 32);
    refreshDynamic();
  }
}
