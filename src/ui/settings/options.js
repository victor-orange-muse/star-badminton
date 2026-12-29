import { readPreference, savePreference } from "./preferences.js";
import { syncMaster, ensureAudio, soundSettings, tone } from "../../audio/sound.js";
import { TUNING, motionConfig } from "../../game/config/defaults.js";
import { gameState } from "../../game/state.js";
import { view3 } from "../../render/state.js";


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
  motionConfig.MOVE_SPEED =
    motionConfig.params.aiSpeed =
    motionConfig.params.playerSpeed =
      motionConfig.fast28 ? 5.45 : 4.85;
  const turn = document.getElementById("turn28"),
    speed = document.getElementById("speed28");
  turn.setAttribute("aria-pressed", String(motionConfig.quick28));
  speed.setAttribute("aria-pressed", String(motionConfig.fast28));
  turn.textContent = "急停与转向 · " + (motionConfig.quick28 ? "快" : "原版");
  speed.textContent = "跑速 · " + motionConfig.MOVE_SPEED.toFixed(2) + " m/s";
}

function initOptions() {
  function toggle(button, label, state, key, apply) {
    function sync() {
      const enabled = state[key];
      button.textContent = label;
      button.setAttribute("aria-pressed", String(enabled));
      button.classList.toggle("on", enabled);
      apply?.(enabled);
    }
    const fallback = state[key];
    let preference;
    function load(name, defaultValue = fallback) {
      preference = name;
      state[key] = readPreference(preference, defaultValue);
      sync();
    }
    load(key);
    button.addEventListener("click", () => {
      state[key] = !state[key];
      sync();
      savePreference(preference, state[key]);
    });
    return load;
  }
  const loadAssist = toggle(footBtn, "辅助跑位", gameState, "footworkAssist");
  const assists = {
    easy: "自动追球、冲刺和回位。想换站位时，推摇杆接管。",
    balanced: "自动跟近球、补回位。远角和快球要提前推杆抢位，朝来球推满可以冲刺。",
    manual: "自己跑位和回中。靠近来球时轻调方向，松杆停稳。",
  };
  function selectAssist(level) {
    gameState.dynamicAssist = Object.hasOwn(assists, level) ? level : "balanced";
    for (const button of document.querySelectorAll("#dynamicOptions [data-assist]"))
      button.setAttribute("aria-pressed", String(button.dataset.assist === gameState.dynamicAssist));
    document.getElementById("assistGuide").textContent = assists[gameState.dynamicAssist];
    gameState.dynamicHint = "";
  }
  let saved;
  try { saved = localStorage.getItem("star.options.dynamicAssist"); } catch {}
  selectAssist(saved);
  for (const button of document.querySelectorAll("#dynamicOptions [data-assist]")) {
    button.onclick = () => {
      selectAssist(button.dataset.assist);
      savePreference("dynamicAssist", gameState.dynamicAssist);
    };
  }
  const change = document.getElementById("switch26");
  change.addEventListener("schemechange", () => {
    footBtn.disabled = change.dataset.schemeName === "dynamic";
    document.getElementById("dynamicOptions").hidden = !footBtn.disabled;
    if (footBtn.disabled) {
      footBtn.textContent = "自动跑位与回中";
      footBtn.setAttribute("aria-pressed", "true");
    } else if (change.dataset.schemeName === "modern") loadAssist("modernAssist", true);
    else loadAssist("footworkAssist");
  });
  toggle(shadowBtn, "场地阴影", view3, "shadowOn", (enabled) => {
    if (view3.keyLight3) view3.keyLight3.castShadow = enabled;
  });
  toggle(soundBtn, "比赛音效", soundSettings, "soundOn", (enabled) => {
    syncMaster();
    const button = document.getElementById("lobbySound");
    button.setAttribute("aria-pressed", String(enabled));
    button.title = enabled ? "关闭音效" : "开启音效";
  });
  soundBtn.addEventListener("click", () => {
    if (soundSettings.soundOn) {
      ensureAudio();
      tone(880, 0.1, "sine", 0.1);
    }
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
