import { refreshParamText } from "../../dev/panel.js";
import { CAM_PRESETS, CAM_RANGES, motionConfig } from "../../game/config/defaults.js";
import { clamp } from "../../game/math.js";
import { copyText } from "../../platform/browser.ts";
import { aimPitch, camPitchDeg, camString } from "../../render/camera.js";

import { view3 } from "../../render/state.js";

const get = (id) => document.getElementById(id);
const views = ["match", "low", "overhead", "side", "shoulder", "corner", "first", "classic"];
const storageKey = "star.match.camera.v1";
let custom,
  previous,
  editingCustom = false;
function snapshot() {
  return Object.fromEntries(CAM_SLIDERS.map(({ key }) => [key, motionConfig.params[key]]));
}
function valid(data) {
  return (
    data &&
    CAM_SLIDERS.every(
      ({ key, min, max }) => Number.isFinite(data[key]) && data[key] >= min && data[key] <= max,
    )
  );
}
function restore(data) {
  for (const { key } of CAM_SLIDERS) motionConfig.params[key] = data[key];
  syncCamUI();
}
function persist() {
  const active = activeCamPreset();
  if (!active) custom = snapshot();
  try {
    localStorage.setItem(storageKey, JSON.stringify({ active: active || "custom", custom }));
  } catch {
    // Local storage may be blocked. The current session retains the selection.
  }
}
function choose(id) {
  editingCustom = id === "custom";
  if (editingCustom) {
    if (custom) restore(custom);
    else if (view3.followMode) {
      applyCamPreset("match");
      editingCustom = true;
      syncCamUI();
    } else syncCamUI();
  } else applyCamPreset(id);
  camStatus("");
}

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
    label: "机位距离",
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
    label: "视野倍率",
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
  if (editingCustom) return null;
  var found = null;
  Object.keys(CAM_PRESETS).forEach(function (id) {
    var pr = CAM_PRESETS[id];
    if (
      Math.abs(motionConfig.params.camHeight - pr.camHeight) < 0.00001 &&
      Math.abs(motionConfig.params.camDist - pr.camDist) < 0.00001 &&
      Math.abs(motionConfig.params.camWidth - pr.camWidth) < 0.00001 &&
      Math.abs(motionConfig.params.camX - pr.camX) < 0.00001 &&
      Math.abs((motionConfig.params.camYaw || 0) - (pr.camYaw || 0)) < 0.00001 &&
      Math.abs((motionConfig.params.camFov || 1) - (pr.camFov || 1)) < 0.00001 &&
      Math.abs(camPitchDeg() - pr.pitch) < 0.00001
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

  view3.matchLens = active === "match";
  view3.frameClears = ["match", "low", "overhead", "corner"].includes(active);
  view3.followMode = CAM_PRESETS[active]?.follow ? active : null;
  get("camPanel").classList.toggle("tracking", !!view3.followMode);
  get("camHint").textContent =
    view3.followMode === "first" ? "从球员眼前看球，随跑位和来球调整视线。" : "镜头跟随你的跑位。";
  const name = active ? CAM_PRESETS[active].label : "自定义";
  const sameCustom = custom && CAM_SLIDERS.every(({ key }) => custom[key] === motionConfig.params[key]);
  for (const button of get("camPresets").children) {
    button.setAttribute("aria-pressed", String(button.dataset.camPreset === (active || "custom")));
  }

  camSummaryEl.textContent = name;
  get("openView").dataset.mode = active || "custom";
  get("openView").querySelector("span").textContent = name;
  get("camName").textContent = name;
  get("applyView").textContent = active || sameCustom ? "使用视角" : custom ? "更新自定义" : "保存为自定义";
  camTextEl.value = "星星对打视角：" + camString();
  if (typeof refreshParamText === "function" && document.getElementById("paramText")) refreshParamText();
}
function applyCamPreset(id) {
  var pr = CAM_PRESETS[id];
  if (!pr) return false;
  editingCustom = false;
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
  camStatus("");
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
  camStatus("参数已导入，点击保存即可使用");
  return true;
}
function setCamOpen(open) {
  if (open) {
    previous = { params: snapshot(), editingCustom };
    get("camTransfer").open = false;
    get("battleMenu").scrollTop = 0;
    camStatus("");
    syncCamUI();
  }
  get("camBody").hidden = !open;
  get("battleMenu").classList.toggle("viewing", open);
  get("camToggle").setAttribute("aria-expanded", String(open));
  if (open) {
    document.querySelector(".lensEditor").scrollTop = 0;
    get("applyView").focus({ preventScroll: true });
  }
}

function initCamera() {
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
  for (const id of [...views, "custom"]) {
    const button = document.createElement("button");
    button.dataset.camPreset = id;
    button.textContent = id === "custom" ? "自定义" : CAM_PRESETS[id].label;

    button.onclick = () => choose(id);
    get("camPresets").append(button);
  }
  get("camToggle").onclick = () => setCamOpen(true);
  get("camCopyBtn").onclick = () => {
    camTextEl.select();
    copyText(camTextEl.value, camStatusEl, "已复制视角参数");
  };
  get("camImportBtn").onclick = () => importCamText(camTextEl.value);
  get("camResetBtn").onclick = () => choose("match");
  get("cancelView").onclick = () => {
    editingCustom = previous.editingCustom;
    restore(previous.params);
    get("resumeBattle").click();
  };
  get("applyView").onclick = () => {
    persist();
    syncCamUI();
    get("resumeBattle").click();
  };
  let active = "match";
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (valid(saved?.custom)) custom = saved.custom;
    if (views.includes(saved?.active) || (custom && saved?.active === "custom")) active = saved.active;
  } catch {
    /* Ignore invalid or unavailable settings. */
  }
  choose(active);
  window.addEventListener("keydown", (event) => {
    if (
      event.code !== "KeyV" ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !get("menuOverlay").hidden ||
      !get("overOverlay").hidden ||
      document.querySelector("dialog[open]")
    )
      return;
    const ids = custom ? [...views, "custom"] : views;
    const current = activeCamPreset() || "custom";
    choose(ids[(ids.indexOf(current) + 1) % ids.length]);
    persist();
  });
}
export { activeCamPreset, applyCamPreset, importCamText, initCamera, setCamOpen, syncCamUI };
