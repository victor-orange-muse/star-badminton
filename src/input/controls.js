import { stickVector } from "./thumb.js";
import { ensureAudio } from "../audio/sound.js";
import {
  clearAtkInput,
  playerHit,
  pressShotKey,
  releaseCharge,
  releaseShotKey,
  startCharge,
} from "../game/actions.js";
import { motionConfig } from "../game/config/defaults.js";
import { startMatch } from "../game/match.js";
import { clamp } from "../game/math.js";
import { release361, step361 } from "../game/movement.js";
import { gameState, input, player } from "../game/state.js";
import { view3 } from "../render/state.js";
import { canvas } from "../ui/components/elements.js";
import { aimWithMovementKey } from "./shotPad.js";

/* ============ 输入 ============ */
function pressKey(key) {
  ensureAudio();
  if (key === "c" && gameState.state === "rally")
    startCharge(); // C 点按点杀/按住蓄力，不参与长按定版
  else if (key === "z" || key === "x")
    pressShotKey(key); // 点按快球 / 长按控节奏
  else {
    gameState.pendingHit = null;
    if (player.charging) {
      player.charging = false;
      player.charge = 0;
    }
    playerHit(key, 0);
  }
}
function releaseKey(key) {
  if (key === "c") releaseCharge();
  else if (key === "z" || key === "x") releaseShotKey(key); // 松手=点按快球定版（长按已定版的不翻回）
}
function bindShotButton(id, key) {
  var btn = document.getElementById(id);
  btn.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    btn.classList.add("held");
    pressKey(key);
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach(function (ev) {
    btn.addEventListener(ev, function (e) {
      e.preventDefault();
      btn.classList.remove("held");
      releaseKey(key);
    });
  });
  btn.addEventListener("contextmenu", function (e) {
    e.preventDefault();
  });
}

var joy = document.getElementById("joy"),
  joyNub = document.getElementById("joyNub"),
  joyId = null;
let stick;
function joyMove(e) {
  if (!stick) return;
  const dx = (e.clientX - stick.x) / stick.radius;
  const dy = (e.clientY - stick.y) / stick.radius;
  const value = stickVector(dx, dy, stick.active, motionConfig.quick28);
  stick.active = !!(value.x || value.y);
  input.joyX = value.x;
  input.joyY = value.y;
  joyNub.style.transform = "translate(" + value.x * stick.travel + "px," + value.y * stick.travel + "px)";
}

// 画布拖动到点（四向跑位）
var dragId = null;
function canvasToCourt(clientX, clientY) {
  var r = canvas.getBoundingClientRect();
  var px = ((clientX - r.left) / r.width) * view3.W,
    py = ((clientY - r.top) / r.height) * view3.H;
  // Intersect the screen ray with the floor, including off-centre and rotated views.
  const camera = view3.camera3;
  if (!camera) return null;
  const direction = new THREE.Vector3((2 * px) / view3.W - 1, 1 - (2 * py) / view3.H, 0.5)
    .unproject(camera)
    .sub(camera.position);
  if (direction.y >= -1e-6) return null;
  const hit = direction.multiplyScalar(-camera.position.y / direction.y).add(camera.position);
  return { x: clamp(hit.x, -3, 3), y: clamp(hit.z, 0.3, 6.9) };
}

var KEY_DIRS = { a: "left", d: "right", w: "up", s: "down" };

function resetJoy() {
  joyId = null;
  stick = null;
  input.joyX = input.joyY = 0;
  joyNub.style.transform = "";
  joy.style.transform = "";
}

export function resetPointers() {
  resetJoy();
  dragId = null;
  input.dragTarget = null;
}

function initControls() {
  bindShotButton("btnZ", "z");
  bindShotButton("btnX", "x");
  bindShotButton("btnC", "c");
  const mobile = matchMedia("(orientation: landscape) and (pointer: coarse)");
  function startJoy(e) {
    if (joyId !== null || gameState.paused) return;
    const r = joy.getBoundingClientRect();
    const floating = mobile.matches && e.pointerType === "touch";
    const size = joy.offsetWidth;
    if (!size || !r.width) return;
    stick = {
      x: floating ? e.clientX : r.left + r.width / 2,
      y: floating ? e.clientY : r.top + r.height / 2,
      radius: r.width / 2, travel: size * 0.28, active: false,
    };
    if (floating) {
      const x = e.clientX - r.left - r.width / 2;
      const y = e.clientY - r.top - r.height / 2;
      const scale = r.width / size;
      joy.style.transform = "translate(" + x / scale + "px," + y / scale + "px)";
    }
    e.preventDefault();
    ensureAudio();
    joyId = e.pointerId;
    joy.setPointerCapture(joyId);
    joyMove(e);
  }
  joy.addEventListener("pointerdown", startJoy);
  window.addEventListener("resize", resetPointers);
  joy.addEventListener("pointermove", function (e) {
    if (e.pointerId === joyId) joyMove(e);
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (ev) {
    joy.addEventListener(ev, function (e) {
      if (e.pointerId === joyId) {
        resetJoy();
      }
    });
  });
  canvas.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    ensureAudio();
    if (mobile.matches && e.pointerType === "touch" && e.clientX < innerWidth / 2) {
      startJoy(e);
      return;
    }
    if (dragId !== null || joyId !== null || gameState.paused) return;
    dragId = e.pointerId;
    canvas.setPointerCapture(dragId);
    input.dragTarget = canvasToCourt(e.clientX, e.clientY);
  });
  canvas.addEventListener("pointermove", function (e) {
    if (e.pointerId === dragId) input.dragTarget = canvasToCourt(e.clientX, e.clientY);
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (ev) {
    canvas.addEventListener(ev, function (e) {
      if (e.pointerId === dragId) {
        dragId = null;
        input.dragTarget = null;
      }
    });
  });
  window.addEventListener("keydown", function (e) {
    if (
      /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      document.querySelector("dialog[open]")
    )
      return;
    if (e.key === "Shift") {
      if (!e.repeat) step361(player, "keyboard");
      return;
    }
    var k = e.key.toLowerCase();
    if (KEY_DIRS[k]) {
      e.preventDefault();
      // Once a key has selected a shot, OS key repeat must not turn it into a
      // running input, even if the player releases the shot button first.
      if (!e.repeat && !aimWithMovementKey(KEY_DIRS[k])) input.keys[KEY_DIRS[k]] = true;
      return;
    }
    if (k === " ") {
      e.preventDefault();
      if (!e.repeat && gameState.state === "menu") {
        // Opening a match with Space must not also serve in one-button mode.
        e.stopImmediatePropagation();
        ensureAudio();
        startMatch();
      }
      return;
    } // 空格只在菜单开打，击球交给当前模式
    if (e.repeat) return;
  });
  window.addEventListener("blur", function () {
    // 切后台/失焦清掉所有输入，防按键卡住角色自己跑
    input.keys = {};
    player.tap361=null;
    player.held361=false;
    resetPointers();
    if (player.charging) {
      player.charging = false;
      player.charge = 0;
    }
    gameState.pendingHit = null;
    clearAtkInput();
    player.vx = 0;
    player.vy = 0;
  });
  window.addEventListener("keyup", function (e) {
    if (e.key === "Shift") {
      release361(player, "keyboard");
      return;
    }
    var k = e.key.toLowerCase();
    if (k === " ") {
      e.preventDefault();
      return;
    }
    if (KEY_DIRS[k]) {
      input.keys[KEY_DIRS[k]] = false;
      return;
    }
  });
}
export { initControls, pressKey, releaseKey };
