import { ensureAudio } from "../audio/sound.js";
import { refreshInfo } from "./monitor.js";
import { SCENARIOS, launchScenario } from "./scenarios.js";
import { paramString, runStats, runStatsChunked } from "./stats.js";
import { DEFAULTS, SLIDERS, motionConfig } from "../game/config/defaults.js";
import { gameState, trail } from "../game/state.js";
import { copyText } from "../platform/browser.js";
import { el } from "../ui/components/elements.js";
import { syncCamUI } from "../ui/settings/camera.js";

function refreshProfileControls() {
  if (typeof sliderEls !== "undefined" && sliderEls.aiSpeed) {
    ["aiSpeed", "aiReact", "aiError"].forEach(function (k) {
      if (sliderEls[k]) {
        sliderEls[k].input.value = motionConfig.params[k];
        sliderEls[k].out.textContent = sliderEls[k].cfg.fmt(motionConfig.params[k]);
      }
    });
    if (typeof refreshParamText === "function") refreshParamText();
  }
}
var devPanel = document.getElementById("devPanel"),
  devBtn = document.getElementById("devBtn");

var scenarioRow = document.getElementById("scenarioRow");

var pauseBtn = document.getElementById("pauseBtn");

var trailBtn = document.getElementById("trailBtn");

/* 滑杆 */
var slidersBox = document.getElementById("sliders"),
  paramText = document.getElementById("paramText"),
  sliderEls = {};

function refreshParamText() {
  paramText.value = "星星对打调参：" + paramString();
}

function initPanel() {
  devBtn.addEventListener("click", function () {
    var open = devPanel.hidden;
    devPanel.hidden = !open;
    devBtn.setAttribute("aria-expanded", String(open));
    devBtn.textContent = open ? "收起测试模式" : "测试模式";
    devBtn.classList.toggle("on", open);
    if (open) {
      refreshInfo();
      devPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });
  SCENARIOS.forEach(function (sc) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "scen-btn";
    b.textContent = sc.label;
    b.dataset.scenario = sc.id;
    b.addEventListener("click", function () {
      ensureAudio();
      launchScenario(sc.id);
    });
    scenarioRow.appendChild(b);
  });
  pauseBtn.addEventListener("click", function () {
    gameState.paused = !gameState.paused;
    pauseBtn.textContent = gameState.paused ? "继续" : "暂停";
    pauseBtn.classList.toggle("on", gameState.paused);
  });
  document.getElementById("stepBtn").addEventListener("click", function () {
    gameState.paused = true;
    pauseBtn.textContent = "继续";
    pauseBtn.classList.add("on");
    gameState.stepOnce = true;
  });
  document.querySelectorAll(".speed-btn").forEach(function (b) {
    b.addEventListener("click", function () {
      gameState.timeScale = parseFloat(b.dataset.speed);
      document.querySelectorAll(".speed-btn").forEach(function (x) {
        x.classList.toggle("on", x === b);
      });
    });
  });
  trailBtn.addEventListener("click", function () {
    gameState.trailOn = !gameState.trailOn;
    trailBtn.classList.toggle("on", gameState.trailOn);
    if (!gameState.trailOn) trail.length = 0;
  });
  document.getElementById("statsBtn").addEventListener("click", function () {
    runStatsChunked();
  });
  document.getElementById("copyReportBtn").addEventListener("click", function () {
    if (!gameState.statsCache) runStats();
    el.reportText.value = gameState.statsCache;
    el.reportText.select();
    copyText(gameState.statsCache, document.getElementById("reportStatus"), "报告已复制，可发回分析");
  });
  SLIDERS.forEach(function (cfg) {
    var row = document.createElement("div");
    row.className = "slider-row";
    var label = document.createElement("label");
    label.textContent = cfg.label;
    label.htmlFor = "slider-" + cfg.key;
    var inputEl = document.createElement("input");
    inputEl.type = "range";
    inputEl.id = "slider-" + cfg.key;
    inputEl.min = cfg.min;
    inputEl.max = cfg.max;
    inputEl.step = cfg.step;
    inputEl.value = motionConfig.params[cfg.key];
    var out = document.createElement("output");
    out.textContent = cfg.fmt(motionConfig.params[cfg.key]);
    inputEl.addEventListener("input", function () {
      motionConfig.params[cfg.key] = parseFloat(inputEl.value);
      out.textContent = cfg.fmt(motionConfig.params[cfg.key]);
      if (cfg.key === "playerSpeed" || cfg.key === "aiSpeed") {
        motionConfig.params.playerSpeed = motionConfig.params.aiSpeed = motionConfig.params[cfg.key];
        ["playerSpeed", "aiSpeed"].forEach(function (k) {
          if (sliderEls[k]) {
            sliderEls[k].input.value = motionConfig.params[k];
            sliderEls[k].out.textContent = sliderEls[k].cfg.fmt(motionConfig.params[k]);
          }
        });
      }
      refreshParamText();
    }); // 常速滑杆双向同步：调快调慢都对等
    row.appendChild(label);
    row.appendChild(inputEl);
    row.appendChild(out);
    slidersBox.appendChild(row);
    sliderEls[cfg.key] = { input: inputEl, out: out, cfg: cfg };
  });
  refreshParamText();
  document.getElementById("copyBtn").addEventListener("click", function () {
    paramText.select();
    copyText(paramText.value, document.getElementById("copyStatus"), "已复制，发回来就能固化为默认手感");
  });
  document.getElementById("resetParamsBtn").addEventListener("click", function () {
    motionConfig.params = Object.assign({}, DEFAULTS);
    SLIDERS.forEach(function (cfg) {
      sliderEls[cfg.key].input.value = motionConfig.params[cfg.key];
      sliderEls[cfg.key].out.textContent = cfg.fmt(motionConfig.params[cfg.key]);
    });
    refreshParamText();
    syncCamUI();
    document.getElementById("copyStatus").textContent = "已恢复默认参数";
  });
}
export { initPanel, refreshParamText, refreshProfileControls };
