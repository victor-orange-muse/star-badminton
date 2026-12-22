/* ============ DOM ============ */
var canvas = document.getElementById("game"); // WebGL 画布（Three.js）；浮字/粒子走 #fx 2D 叠加层
var el = {};
[
  "scoreYou",
  "scoreCpu",
  "chipRally",
  "matchGoal",
  "chipDuel",
  "banner",
  "serveTip",
  "menuOverlay",
  "overOverlay",
  "nameZ",
  "nameX",
  "nameC",
  "subZ",
  "subX",
  "subC",
  "nameAtk",
  "subAtk",
  "atkHint",
  "holdFillZ",
  "holdFillX",
  "chargeFill",
  "chargeCap",
  "infoGrid",
  "scenarioNote",
  "reportText",
].forEach(function (id) {
  el[id] = document.getElementById(id);
});
const feedback26 = document.querySelector("#feedback"),
  numbers26 = document.querySelector("#numbers"),
  marker26 = document.querySelector("#aim");

export { canvas, el, feedback26, marker26, numbers26 };
