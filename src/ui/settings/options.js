import { ensureAudio, soundSettings, tone } from "../../audio/sound.js";
import { syncAiSpeed } from "../../game/ai/profile.js";
import { TUNING, motionConfig } from "../../game/config/defaults.js";
import { playerJumpInput } from "../../game/movement.js";
import { gameState } from "../../game/state.js";
import { view3 } from "../../render/state.js";

var hopBtn = document.getElementById("hopBtn");

var footBtn = document.getElementById("footBtn");

var soundBtn = document.getElementById("soundBtn");

var shadowBtn = document.getElementById("shadowBtn");

// Read movement independently of stroke timing, including at takeoff.
function tune28() {
  motionConfig.MOVE_ACCEL =
    motionConfig.PLAYER_ACCEL =
    motionConfig.AI_ACCEL =
    TUNING.hopAccel =
      motionConfig.quick28 ? 82 : 44;
  motionConfig.MOVE_BRAKE = motionConfig.quick28 ? 132 : 68;
  motionConfig.MOVE_SPEED = motionConfig.params.playerSpeed = motionConfig.fast28 ? 5.45 : 4.85;
  syncAiSpeed();
  const turn = document.getElementById("turn28"),
    speed = document.getElementById("speed28");
  turn.setAttribute("aria-pressed", String(motionConfig.quick28));
  speed.setAttribute("aria-pressed", String(motionConfig.fast28));
  turn.textContent = "急停与转向 · " + (motionConfig.quick28 ? "快" : "原版");
  speed.textContent = "跑速 · " + motionConfig.MOVE_SPEED.toFixed(2) + " m/s";
}

function initOptions() {
  if (hopBtn)
    hopBtn.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      ensureAudio();
      if (gameState.state !== "menu" && gameState.state !== "over") playerJumpInput();
    });
  footBtn.addEventListener("click", function () {
    gameState.footworkAssist = !gameState.footworkAssist;
    footBtn.textContent = "辅助跑位：" + (gameState.footworkAssist ? "开" : "关（手动）");
    footBtn.classList.toggle("on", gameState.footworkAssist);
  });
  soundBtn.addEventListener("click", function () {
    soundSettings.soundOn = !soundSettings.soundOn;
    soundBtn.textContent = "音效：" + (soundSettings.soundOn ? "开" : "关");
    if (soundSettings.soundOn) {
      ensureAudio();
      tone(880, 0.1, "sine", 0.1);
    }
  });
  if (shadowBtn)
    shadowBtn.addEventListener("click", function () {
      view3.shadowOn = !view3.shadowOn;
      if (view3.keyLight3) view3.keyLight3.castShadow = view3.shadowOn; // 关阴影省一遍深度渲染，真机卡顿时用
      shadowBtn.textContent = "阴影：" + (view3.shadowOn ? "开" : "关");
      shadowBtn.classList.toggle("on", view3.shadowOn);
    });
  document.getElementById("turn28").onclick = () => {
    motionConfig.quick28 = !motionConfig.quick28;
    tune28();
  };
  document.getElementById("speed28").onclick = () => {
    motionConfig.fast28 = !motionConfig.fast28;
    tune28();
  };
  tune28();
}
export { footBtn, initOptions };
