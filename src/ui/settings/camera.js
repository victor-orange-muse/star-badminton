import { refreshParamText } from "../../dev/panel.js";
import { CAM_PRESETS, CAM_RANGES, motionConfig } from "../../game/config/defaults.js";
import { clamp } from "../../game/math.js";
import { copyText } from "../../platform/browser.js";
import { aimPitch, camPitchDeg, camString } from "../../render/camera.js";

/* ============ 视角调节面板（常驻球场下方，可折叠） ============ */
var CAM_SLIDERS = [
  {
    key: "camHeight",
    label: "机位高度",
    min: CAM_RANGES.camHeight[0],
    max: CAM_RANGES.camHeight[1],
    step: 0.1,
    fmt: function () {
      return motionConfig.params.camHeight.toFixed(1) + "m";
    },
  },
  {
    key: "camPitchOff",
    label: "俯仰角度",
    min: CAM_RANGES.camPitchOff[0],
    max: CAM_RANGES.camPitchOff[1],
    step: 0.5,
    fmt: function () {
      return camPitchDeg().toFixed(1) + "°";
    },
  },
  {
    key: "camDist",
    label: "机位距离/缩放",
    min: CAM_RANGES.camDist[0],
    max: CAM_RANGES.camDist[1],
    step: 0.1,
    fmt: function () {
      return motionConfig.params.camDist.toFixed(1) + "m";
    },
  },
  {
    key: "camWidth",
    label: "画面宽度",
    min: CAM_RANGES.camWidth[0],
    max: CAM_RANGES.camWidth[1],
    step: 0.01,
    fmt: function () {
      return "×" + motionConfig.params.camWidth.toFixed(2);
    },
  },
  {
    key: "camX",
    label: "左右偏移",
    min: CAM_RANGES.camX[0],
    max: CAM_RANGES.camX[1],
    step: 0.05,
    fmt: function () {
      return motionConfig.params.camX.toFixed(2) + "m";
    },
  },
  {
    key: "camYaw",
    label: "左右环绕",
    min: CAM_RANGES.camYaw[0],
    max: CAM_RANGES.camYaw[1],
    step: 1,
    fmt: function () {
      return (motionConfig.params.camYaw || 0).toFixed(0) + "°";
    },
  },
  {
    key: "camFov",
    label: "视野广角/长焦",
    min: CAM_RANGES.camFov[0],
    max: CAM_RANGES.camFov[1],
    step: 0.01,
    fmt: function () {
      return "×" + (motionConfig.params.camFov || 1).toFixed(2);
    },
  },
];
var camSliderEls = {},
  camTextEl = document.getElementById("camText"),
  camStatusEl = document.getElementById("camStatus"),
  camSummaryEl = document.getElementById("camSummary");
function camStatus(msg, isErr) {
  camStatusEl.textContent = msg || "";
  camStatusEl.classList.toggle("err", !!isErr);
}
function activeCamPreset() {
  var found = null;
  Object.keys(CAM_PRESETS).forEach(function (id) {
    var pr = CAM_PRESETS[id];
    if (
      Math.abs(motionConfig.params.camHeight - pr.camHeight) < 0.011 &&
      Math.abs(motionConfig.params.camDist - pr.camDist) < 0.011 &&
      Math.abs(motionConfig.params.camWidth - pr.camWidth) < 0.011 &&
      Math.abs(motionConfig.params.camX - pr.camX) < 0.011 &&
      Math.abs((motionConfig.params.camYaw || 0) - (pr.camYaw || 0)) < 0.6 &&
      Math.abs((motionConfig.params.camFov || 1) - (pr.camFov || 1)) < 0.011 &&
      Math.abs(camPitchDeg() - pr.pitch) < 0.06
    )
      found = id;
  });
  return found;
}
function syncCamUI() {
  CAM_SLIDERS.forEach(function (cfg) {
    var rec = camSliderEls[cfg.key];
    if (!rec) return;
    rec.input.value = motionConfig.params[cfg.key];
    rec.out.textContent = cfg.fmt();
  });
  var active = activeCamPreset();
  document.querySelectorAll("[data-cam-preset]").forEach(function (b) {
    b.classList.toggle("on", b.dataset.camPreset === active);
  });
  camSummaryEl.textContent =
    "高" +
    motionConfig.params.camHeight.toFixed(1) +
    "m · 俯仰" +
    camPitchDeg().toFixed(0) +
    "° · 距离" +
    motionConfig.params.camDist.toFixed(1) +
    "m · 宽×" +
    motionConfig.params.camWidth.toFixed(2) +
    (Math.abs(motionConfig.params.camYaw || 0) > 0.5
      ? " · 环绕" + (motionConfig.params.camYaw || 0).toFixed(0) + "°"
      : "") +
    (active ? " · " + CAM_PRESETS[active].label : " · 自定义");
  camTextEl.value = "星星对打视角：" + camString();
  if (typeof refreshParamText === "function" && document.getElementById("paramText")) refreshParamText();
}
function applyCamPreset(id) {
  var pr = CAM_PRESETS[id];
  if (!pr) return false;
  motionConfig.params.camHeight = pr.camHeight;
  motionConfig.params.camDist = pr.camDist;
  motionConfig.params.camWidth = pr.camWidth;
  motionConfig.params.camX = pr.camX;
  motionConfig.params.camYaw = pr.camYaw || 0;
  motionConfig.params.camFov = pr.camFov || 1;
  motionConfig.params.camPitchOff = clamp(
    pr.pitch - aimPitch(pr.camHeight, pr.camDist),
    CAM_RANGES.camPitchOff[0],
    CAM_RANGES.camPitchOff[1],
  );
  syncCamUI();
  camStatus(
    "已切到" +
      pr.label +
      "（高" +
      pr.camHeight.toFixed(1) +
      "m · 俯仰" +
      pr.pitch +
      "° · 距离" +
      pr.camDist.toFixed(1) +
      "m · 宽×" +
      pr.camWidth.toFixed(2) +
      (pr.camYaw ? " · 环绕" + pr.camYaw + "°" : "") +
      "），可继续拖滑杆微调",
  );
  return true;
}
function importCamText(text) {
  var fields = [
    ["camHeight", /(?:机位高度|camHeight|高度)\s*[=：: ]\s*(-?\d+(?:\.\d+)?)/],
    ["pitch", /(?:俯仰角度|camPitch|俯仰)\s*[=：: ]\s*(-?\d+(?:\.\d+)?)/],
    ["camDist", /(?:机位距离|camDist|距离)\s*[=：: ]\s*(-?\d+(?:\.\d+)?)/],
    ["camWidth", /(?:画面宽度|camWidth|宽度)\s*[=：: ]\s*(-?\d+(?:\.\d+)?)/],
    ["camX", /(?:左右偏移|横向偏移|camX|偏移)\s*[=：: ]\s*(-?\d+(?:\.\d+)?)/],
    ["camYaw", /(?:左右环绕|camYaw|环绕)\s*[=：: ]\s*(-?\d+(?:\.\d+)?)/],
    ["camFov", /(?:视野倍率|camFov|视野)\s*[=：: ]\s*(-?\d+(?:\.\d+)?)/],
  ];
  var got = {};
  fields.forEach(function (f) {
    var m = String(text || "").match(f[1]);
    if (m) got[f[0]] = parseFloat(m[1]);
  });
  if (!Object.keys(got).length) {
    camStatus("没识别到视角参数，请粘贴「复制视角参数」得到的整段文本", true);
    return false;
  }
  ["camHeight", "camDist", "camWidth", "camX", "camYaw", "camFov"].forEach(function (k) {
    if (got[k] !== undefined) motionConfig.params[k] = clamp(got[k], CAM_RANGES[k][0], CAM_RANGES[k][1]);
  });
  if (got.pitch !== undefined) {
    motionConfig.params.camPitchOff = clamp(
      clamp(got.pitch, -8, 75) - aimPitch(motionConfig.params.camHeight, motionConfig.params.camDist),
      CAM_RANGES.camPitchOff[0],
      CAM_RANGES.camPitchOff[1],
    );
  }
  syncCamUI();
  camStatus("已导入视角参数：" + camString());
  return true;
}
function setCamOpen(open) {
  var body = document.getElementById("camBody"),
    toggle = document.getElementById("camToggle"),
    chev = document.getElementById("camChev");
  if (!body || !toggle) return;
  body.hidden = !open;
  toggle.setAttribute("aria-expanded", String(!!open));
  if (chev) chev.textContent = open ? "收起 ▴" : "展开 ▾";
  document.body.classList.toggle("cam-open", !!open);
}

function initCamera() {
  (function initCamPanel() {
    var box = document.getElementById("camSliders");
    CAM_SLIDERS.forEach(function (cfg) {
      var row = document.createElement("div");
      row.className = "slider-row";
      var label = document.createElement("label");
      label.textContent = cfg.label;
      label.htmlFor = "camslider-" + cfg.key;
      var inputEl = document.createElement("input");
      inputEl.type = "range";
      inputEl.id = "camslider-" + cfg.key;
      inputEl.min = cfg.min;
      inputEl.max = cfg.max;
      inputEl.step = cfg.step;
      inputEl.value = motionConfig.params[cfg.key];
      inputEl.setAttribute("aria-label", cfg.label);
      var out = document.createElement("output");
      inputEl.addEventListener("input", function () {
        motionConfig.params[cfg.key] = clamp(parseFloat(inputEl.value), cfg.min, cfg.max);
        syncCamUI();
        camStatus("");
      });
      row.appendChild(label);
      row.appendChild(inputEl);
      row.appendChild(out);
      box.appendChild(row);
      camSliderEls[cfg.key] = { input: inputEl, out: out, cfg: cfg };
    });
    document.querySelectorAll("[data-cam-preset]").forEach(function (b) {
      b.addEventListener("click", function () {
        applyCamPreset(b.dataset.camPreset);
      });
    });
    var toggle = document.getElementById("camToggle");
    toggle.addEventListener("click", function () {
      setCamOpen(document.getElementById("camBody").hidden);
    });
    setCamOpen(false);
    document.getElementById("camCopyBtn").addEventListener("click", function () {
      camTextEl.select();
      copyText(camTextEl.value, camStatusEl, "已复制，发回来就能定为默认机位");
      camStatusEl.classList.remove("err");
    });
    document.getElementById("camImportBtn").addEventListener("click", function () {
      importCamText(camTextEl.value);
    });
    document.getElementById("camResetBtn").addEventListener("click", function () {
      applyCamPreset("standard");
      camStatus("已恢复默认视角（标准机位）");
    });
    syncCamUI();
  })();
}
export { activeCamPreset, applyCamPreset, importCamText, initCamera, setCamOpen, syncCamUI };
