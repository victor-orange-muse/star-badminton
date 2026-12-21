import {
  AI_BAKED,
  AI_STRENGTHS,
  AI_STYLES,
  aiCurrentEntry,
  aiEntryToParams,
  aiExportBundle,
  aiImportBundle,
  aiParamsToEntry,
  applyAiProfile,
  profile,
} from "../game/ai/profile.js";
import {
  TRAIN_ARCH,
  TRAIN_NV,
  gaussOf,
  mulberry32,
  trainBenchmark,
  trainRally,
} from "../game/ai/training.js";
import { clamp, lerp } from "../game/math.js";
import { copyText, downloadTextFile } from "../platform/browser.js";

/* ---- 训练室状态机 + UI ---- */
var trainUI = { dur: 300, scope: "one", pool: "adaptive", autoApply: true };
const trainingState = {};
trainingState.T = null; // 当前训练任务
function trainEl(id) {
  return document.getElementById(id);
}
function trainStatus(msg, isErr) {
  var n = trainEl("trainStatus");
  if (n) {
    n.textContent = msg || "";
    n.classList.toggle("err", !!isErr);
  }
}
function aiProfileSourceNote() {
  var e = aiCurrentEntry(profile.aiStyleId, profile.aiStrengthId);
  if (!e) return "出厂先验（未训练）";
  var m = e.meta || {};
  var parts = [];
  if (m.shots) parts.push("已训 " + Math.round(m.shots / 1000) + "k 拍");
  if (m.heldout) parts.push("留出基准胜率 " + Math.round(m.heldout * 100) + "%");
  else if (m.bench) parts.push("基准胜率 " + Math.round(m.bench * 100) + "%");
  return parts.length ? parts.join(" · ") : "已导入权重";
}
function syncTrainUI() {
  var styleSeg = trainEl("styleSeg");
  if (!styleSeg) return;
  Array.prototype.forEach.call(styleSeg.children, function (b) {
    b.classList.toggle("on", b.dataset.style === profile.aiStyleId);
  });
  var strSeg = trainEl("strengthSeg");
  Array.prototype.forEach.call(strSeg.children, function (b) {
    b.classList.toggle("on", b.dataset.strength === profile.aiStrengthId);
  });
  var s = AI_STRENGTHS[profile.aiStrengthId];
  trainEl("aiProfileNote").innerHTML =
    "当前：<b>" +
    AI_STYLES[profile.aiStyleId].name +
    " · " +
    s.name +
    "</b>（反应约" +
    s.aiReact +
    "ms · 移速" +
    s.aiSpeed +
    "m/s · 失误" +
    s.aiError +
    "%）— " +
    aiProfileSourceNote();
  trainEl("tsTarget").textContent =
    trainingState.T && trainingState.T.running
      ? AI_STYLES[trainingState.T.style].name + "·" + AI_STRENGTHS[trainingState.T.strength].name
      : AI_STYLES[profile.aiStyleId].name + "·" + s.name;
}
function renderArchBars(bench) {
  var box = trainEl("archBars");
  if (!box) return;
  box.innerHTML = "";
  Object.keys(TRAIN_ARCH).forEach(function (arch) {
    var pct = bench && bench[arch] !== undefined ? bench[arch] : 0;
    var row = document.createElement("div");
    row.className = "arch-row";
    row.innerHTML =
      "<span>" +
      TRAIN_ARCH[arch].name +
      "</span><span class='bar'><i style='width:" +
      Math.round(pct * 100) +
      "%'></i></span><span class='pct'>" +
      (bench ? Math.round(pct * 100) + "%" : "--") +
      "</span>";
    box.appendChild(row);
  });
}
function fmtTrainTime(sec) {
  sec = Math.max(0, Math.round(sec));
  return sec >= 60 ? Math.floor(sec / 60) + "m" + (sec % 60) + "s" : sec + "s";
}
function updateTrainStats() {
  if (!trainingState.T) return;
  trainEl("tsState").textContent = trainingState.T.running
    ? trainingState.T.paused
      ? "已暂停"
      : "狂跑中"
    : "已停止";
  trainEl("tsShots").textContent = trainingState.T.rallies + " / " + trainingState.T.shots;
  var el = (performance.now() - trainingState.T.t0) / 1000 - trainingState.T.pausedTotal;
  trainEl("tsSpeed").textContent = el > 1 ? Math.round(trainingState.T.shots / el) + " 拍/s" : "-- 拍/s";
  trainEl("tsTime").textContent =
    fmtTrainTime(el) +
    (trainingState.T.perDur > 0 ? " / " + fmtTrainTime(Math.max(0, trainingState.T.perDur - el)) : " / ∞");
  trainEl("trainBarFill").style.width =
    trainingState.T.perDur > 0 ? clamp((el / trainingState.T.perDur) * 100, 0, 100) + "%" : "100%";
  trainEl("tsBench0").textContent = trainingState.T.bench0
    ? Math.round(trainingState.T.bench0 * 1000) / 10 + "%"
    : "--";
  trainEl("tsBenchBest").textContent = trainingState.T.bestBench
    ? Math.round(trainingState.T.bestBench * 1000) / 10 + "%"
    : "--";
  trainEl("tsRoll").textContent = trainingState.T.rollN
    ? Math.round((trainingState.T.rollWins / trainingState.T.rollN) * 1000) / 10 + "%"
    : "--";
  var top = Object.keys(trainingState.T.dist)
    .sort(function (a, b) {
      return trainingState.T.dist[b] - trainingState.T.dist[a];
    })
    .slice(0, 5);
  var tot =
    Object.keys(trainingState.T.dist).reduce(function (a, k) {
      return a + trainingState.T.dist[k];
    }, 0) || 1;
  var kindName = {
    smash: "杀球",
    flatClear: "平高",
    clear: "高远",
    dropFast: "软压",
    dropSlow: "慢吊",
    drive: "抽球",
    net: "小球",
    pushDeep: "推深",
    pushFar: "挡远网",
    lift: "挑球",
    netKill: "扑球",
  };
  trainEl("trainDist").textContent =
    tot > 1
      ? "训练中选球分布：" +
        top
          .map(function (k) {
            return kindName[k] + " " + Math.round((trainingState.T.dist[k] / tot) * 100) + "%";
          })
          .join(" · ")
      : "";
  syncTrainUI();
}
function trainInitCombo(style, strength, perDur) {
  var entry = aiCurrentEntry(style, strength);
  var got = aiEntryToParams(entry, style);
  trainingState.T.style = style;
  trainingState.T.strength = strength;
  trainingState.T.perDur = perDur;
  trainingState.T.params = got.params.slice();
  trainingState.T.prior = got.params.slice();
  trainingState.T.station = got.station.slice();
  trainingState.T.critic = new Array(TRAIN_NV).fill(0);
  trainingState.T.mirror = got.params.slice();
  trainingState.T.strengthDef = AI_STRENGTHS[strength];
  trainingState.T.archWeights = {};
  Object.keys(TRAIN_ARCH).forEach(function (a) {
    trainingState.T.archWeights[a] = 1;
  });
  trainingState.T.rallies = 0;
  trainingState.T.shots = 0;
  trainingState.T.wins = 0;
  trainingState.T.rollWins = 0;
  trainingState.T.rollN = 0;
  trainingState.T.dist = {};
  trainingState.T.t0 = performance.now();
  trainingState.T.pausedTotal = 0;
  trainingState.T.lastEval = 0;
  trainingState.T.evalCount = 0;
  var b = trainBenchmark(
    trainingState.T.params,
    trainingState.T.station,
    trainingState.T.strengthDef,
    40,
    12345,
  );
  trainingState.T.bench0 = b._avg;
  trainingState.T.bestBench = b._avg;
  trainingState.T.best = trainingState.T.params.slice();
  trainingState.T.bestStation = trainingState.T.station.slice();
  renderArchBars(b);
  trainStatus(
    "开始训 " +
      AI_STYLES[style].name +
      "·" +
      AI_STRENGTHS[strength].name +
      "，起点基准胜率 " +
      Math.round(b._avg * 1000) / 10 +
      "%",
  );
}
function trainSaveCombo() {
  var held = trainBenchmark(
    trainingState.T.best,
    trainingState.T.bestStation,
    trainingState.T.strengthDef,
    80,
    987654,
  );
  var prevMeta = (aiCurrentEntry(trainingState.T.style, trainingState.T.strength) || {}).meta || {};
  var meta = {
    style: trainingState.T.style,
    strength: trainingState.T.strength,
    rallies: (prevMeta.rallies || 0) + trainingState.T.totalRallies + trainingState.T.rallies,
    shots: (prevMeta.shots || 0) + trainingState.T.totalShots + trainingState.T.shots,
    bench: Math.round(trainingState.T.bestBench * 10000) / 10000,
    heldout: Math.round(held._avg * 10000) / 10000,
    perArch: {},
    trainedSeconds: Math.round((performance.now() - trainingState.T.t0) / 1000 - trainingState.T.pausedTotal),
  };
  Object.keys(TRAIN_ARCH).forEach(function (a) {
    meta.perArch[a] = Math.round(held[a] * 1000) / 1000;
  });
  var entry = aiParamsToEntry(trainingState.T.best, trainingState.T.bestStation, meta);
  profile.aiBundle.combos[trainingState.T.style + "@" + trainingState.T.strength] = entry;
  if (trainingState.T.strength === "standard") profile.aiBundle.styles[trainingState.T.style] = entry;
  renderArchBars(held);
  trainEl("weightsText").value = JSON.stringify(aiExportBundle(), null, 1);
  return held;
}
function trainFinishCombo() {
  var held = trainSaveCombo();
  trainingState.T.totalRallies += trainingState.T.rallies;
  trainingState.T.totalShots += trainingState.T.shots;
  if (trainUI.autoApply) applyAiProfile(trainingState.T.style, trainingState.T.strength);
  trainStatus(
    AI_STYLES[trainingState.T.style].name +
      "·" +
      AI_STRENGTHS[trainingState.T.strength].name +
      " 训完：留出基准胜率 " +
      Math.round(held._avg * 1000) / 10 +
      "%（起点 " +
      Math.round(trainingState.T.bench0 * 1000) / 10 +
      "%），权重已存入权重包，记得导出",
  );
  trainingState.T.qi++;
  if (trainingState.T.qi < trainingState.T.queue.length) {
    var nxt = trainingState.T.queue[trainingState.T.qi];
    trainInitCombo(nxt.style, nxt.strength, trainingState.T.perDurEach);
    setTimeout(trainChunk, 0);
  } else {
    trainingState.T.running = false;
    trainEl("trainStartBtn").disabled = false;
    trainEl("trainPauseBtn").disabled = true;
    trainEl("trainStopBtn").disabled = true;
    updateTrainStats();
  }
}
function trainChunk() {
  if (!trainingState.T || !trainingState.T.running || trainingState.T.paused) return;
  var sliceStart = performance.now();
  var el = (sliceStart - trainingState.T.t0) / 1000 - trainingState.T.pausedTotal;
  var frac = trainingState.T.perDur > 0 ? clamp(el / trainingState.T.perDur, 0, 1) : clamp(el / 1800, 0, 1);
  var temp = lerp(0.5, 0.15, frac),
    lrA = lerp(0.022, 0.006, frac),
    lrV = lerp(0.03, 0.01, frac);
  var archs = Object.keys(TRAIN_ARCH);
  while (performance.now() - sliceStart < 40) {
    var weights = archs.map(function (a) {
      var w = trainingState.T.archWeights[a];
      if (trainUI.pool === "selfplay") w = a === "mirror" ? 3.2 : w;
      else if (trainUI.pool === "pro")
        w *= ["pro", "defender", "mirror", "balanced"].indexOf(a) >= 0 ? 2.2 : 0.45;
      return w;
    });
    var tot = weights.reduce(function (a, b) {
        return a + b;
      }, 0),
      r = trainingState.T.rng() * tot,
      arch = archs[0];
    for (var i = 0; i < archs.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        arch = archs[i];
        break;
      }
    }
    var res = trainRally(trainingState.T.rng, arch, trainingState.T, temp, lrA, lrV);
    trainingState.T.rallies++;
    trainingState.T.shots += res.shots;
    if (res.win) trainingState.T.wins++;
    trainingState.T.rollN++;
    if (res.win) trainingState.T.rollWins++;
    if (trainingState.T.rollN >= 600) {
      trainingState.T.rollWins = Math.round(trainingState.T.rollWins / 2);
      trainingState.T.rollN = Math.round(trainingState.T.rollN / 2);
    }
    if (trainingState.T.rallies - trainingState.T.lastEval >= 4000) {
      trainingState.T.lastEval = trainingState.T.rallies;
      trainingState.T.evalCount++;
      var b = trainBenchmark(
        trainingState.T.params,
        trainingState.T.station,
        trainingState.T.strengthDef,
        40,
        12345,
      );
      archs.forEach(function (a) {
        trainingState.T.archWeights[a] = 0.55 + 1.5 * (1 - b[a]);
      });
      if (b._avg > trainingState.T.bestBench) {
        trainingState.T.bestBench = b._avg;
        trainingState.T.best = trainingState.T.params.slice();
        trainingState.T.bestStation = trainingState.T.station.slice();
        trainingState.T.mirror = trainingState.T.params.slice();
        renderArchBars(b);
        if (trainUI.autoApply) {
          var entry = aiParamsToEntry(trainingState.T.best, trainingState.T.bestStation, {
            style: trainingState.T.style,
            strength: trainingState.T.strength,
            shots: trainingState.T.totalShots + trainingState.T.shots,
            bench: Math.round(trainingState.T.bestBench * 10000) / 10000,
          });
          profile.aiBundle.combos[trainingState.T.style + "@" + trainingState.T.strength] = entry;
          if (trainingState.T.strength === "standard") profile.aiBundle.styles[trainingState.T.style] = entry;
          if (
            profile.aiStyleId === trainingState.T.style &&
            profile.aiStrengthId === trainingState.T.strength
          )
            applyAiProfile(profile.aiStyleId, profile.aiStrengthId);
        }
      }
      if (trainingState.T.evalCount % 6 === 0) {
        // 站位爬山
        for (var h = 0; h < 3; h++) {
          var cand = [
            clamp(trainingState.T.bestStation[0] + gaussOf(trainingState.T.rng) * 0.1, -0.4, 0.4),
            clamp(trainingState.T.bestStation[1] + gaussOf(trainingState.T.rng) * 0.1, -0.4, 0.4),
            clamp(trainingState.T.bestStation[2] + gaussOf(trainingState.T.rng) * 0.18, 0.4, 1.8),
          ];
          var hb = trainBenchmark(trainingState.T.best, cand, trainingState.T.strengthDef, 25, 12345);
          if (hb._avg > trainingState.T.bestBench + 0.004) {
            trainingState.T.bestStation = cand;
            trainingState.T.station = cand.slice();
            trainingState.T.bestBench = hb._avg;
          }
        }
      }
    }
  }
  if (sliceStart - (trainingState.T.lastStatsAt || 0) > 400) {
    trainingState.T.lastStatsAt = sliceStart;
    updateTrainStats();
  }
  el = (performance.now() - trainingState.T.t0) / 1000 - trainingState.T.pausedTotal;
  if (trainingState.T.perDur > 0 && el >= trainingState.T.perDur) {
    trainFinishCombo();
    return;
  }
  setTimeout(trainChunk, 2); // 训练时画面已暂停渲染，只让一点给输入和统计
}
function startTraining() {
  if (trainingState.T && trainingState.T.running) return;
  var queue =
    trainUI.scope === "all"
      ? Object.keys(AI_STYLES).map(function (s) {
          return { style: s, strength: profile.aiStrengthId };
        })
      : [{ style: profile.aiStyleId, strength: profile.aiStrengthId }];
  var perDur = trainUI.dur === 0 ? 0 : trainUI.dur / queue.length;
  trainingState.T = {
    running: true,
    paused: false,
    queue: queue,
    qi: 0,
    perDurEach: perDur,
    rng: mulberry32(20261219),
    totalRallies: 0,
    totalShots: 0,
    pauseStart: 0,
  };
  trainEl("trainStartBtn").disabled = true;
  trainEl("trainPauseBtn").disabled = false;
  trainEl("trainStopBtn").disabled = false;
  trainEl("trainPauseBtn").textContent = "暂停";
  trainInitCombo(queue[0].style, queue[0].strength, perDur);
  updateTrainStats();
  setTimeout(trainChunk, 0);
}

function initTrainingPanel() {
  (function initTrainPanel() {
    var styleSeg = trainEl("styleSeg"),
      strSeg = trainEl("strengthSeg");
    if (!styleSeg) return;
    Object.keys(AI_STYLES).forEach(function (id) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = AI_STYLES[id].name;
      b.dataset.style = id;
      b.addEventListener("click", function () {
        applyAiProfile(id, profile.aiStrengthId);
        trainStatus("已切换流派：" + AI_STYLES[id].name);
      });
      styleSeg.appendChild(b);
    });
    Object.keys(AI_STRENGTHS).forEach(function (id) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = AI_STRENGTHS[id].name;
      b.dataset.strength = id;
      b.addEventListener("click", function () {
        applyAiProfile(profile.aiStyleId, id);
        trainStatus(
          "已切换强度：" + AI_STRENGTHS[id].name + "（反应约" + AI_STRENGTHS[id].aiReact + "ms，人类水平）",
        );
      });
      strSeg.appendChild(b);
    });
    function segWire(id, attr, fn) {
      var box = trainEl(id);
      Array.prototype.forEach.call(box.children, function (b) {
        b.addEventListener("click", function () {
          Array.prototype.forEach.call(box.children, function (x) {
            x.classList.toggle("on", x === b);
          });
          fn(b.dataset[attr]);
        });
      });
    }
    segWire("durSeg", "dur", function (v) {
      trainUI.dur = +v;
    });
    segWire("scopeSeg", "scope", function (v) {
      trainUI.scope = v;
    });
    segWire("poolSeg", "pool", function (v) {
      trainUI.pool = v;
    });
    var trainBtn = trainEl("trainBtn"),
      panel = trainEl("trainPanel");
    trainBtn.addEventListener("click", function () {
      var open = panel.hidden;
      panel.hidden = !open;
      trainBtn.setAttribute("aria-expanded", String(open));
      trainBtn.textContent = open ? "收起训练室" : "AI 训练室";
      trainBtn.classList.toggle("on", open);
      if (open) {
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
        if (!trainingState.T) {
          // 首次打开先测当前权重基准，给个起点参照
          var got = aiEntryToParams(
            aiCurrentEntry(profile.aiStyleId, profile.aiStrengthId),
            profile.aiStyleId,
          );
          var b = trainBenchmark(got.params, got.station, AI_STRENGTHS[profile.aiStrengthId], 40, 12345);
          renderArchBars(b);
          trainEl("tsBench0").textContent = Math.round(b._avg * 1000) / 10 + "%";
          trainEl("tsBenchBest").textContent = Math.round(b._avg * 1000) / 10 + "%";
        }
      }
    });
    trainEl("trainStartBtn").addEventListener("click", startTraining);
    trainEl("trainPauseBtn").addEventListener("click", function () {
      if (!trainingState.T || !trainingState.T.running) return;
      trainingState.T.paused = !trainingState.T.paused;
      if (trainingState.T.paused) trainingState.T.pauseStart = performance.now();
      else {
        trainingState.T.pausedTotal += (performance.now() - trainingState.T.pauseStart) / 1000;
        setTimeout(trainChunk, 0);
      }
      trainEl("trainPauseBtn").textContent = trainingState.T.paused ? "继续" : "暂停";
      updateTrainStats();
    });
    trainEl("trainStopBtn").addEventListener("click", function () {
      if (!trainingState.T || !trainingState.T.running) return;
      trainingState.T.queue = trainingState.T.queue.slice(0, trainingState.T.qi + 1); // 停在当前组合，保存最佳
      trainFinishCombo();
    });
    trainEl("trainApplyBtn").addEventListener("click", function () {
      trainUI.autoApply = !trainUI.autoApply;
      trainEl("trainApplyBtn").classList.toggle("on", trainUI.autoApply);
    });
    trainEl("exportWeightsBtn").addEventListener("click", function () {
      var text = JSON.stringify(aiExportBundle(), null, 1);
      trainEl("weightsText").value = text;
      downloadTextFile("ai_weights.json", text, "application/json;charset=utf-8");
      trainStatus("权重包已下载（五流派×强度都在里面）");
    });
    trainEl("copyWeightsBtn").addEventListener("click", function () {
      var text = JSON.stringify(aiExportBundle(), null, 1);
      trainEl("weightsText").value = text;
      trainEl("weightsText").select();
      copyText(text, trainEl("trainStatus"), "权重包已复制");
    });
    trainEl("importWeightsBtn").addEventListener("click", function () {
      try {
        var err = aiImportBundle(JSON.parse(trainEl("weightsText").value));
        trainStatus(
          err ||
            "导入成功，当前 " +
              AI_STYLES[profile.aiStyleId].name +
              "·" +
              AI_STRENGTHS[profile.aiStrengthId].name,
          !!err,
        );
      } catch (e) {
        trainStatus("导入失败：不是有效的 JSON（" + e.message + "）", true);
      }
    });
    trainEl("importFile").addEventListener("change", function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;
      file.text().then(function (text) {
        trainEl("weightsText").value = text;
        try {
          var err = aiImportBundle(JSON.parse(text));
          trainStatus(
            err ||
              "文件导入成功，当前 " +
                AI_STYLES[profile.aiStyleId].name +
                "·" +
                AI_STRENGTHS[profile.aiStrengthId].name,
            !!err,
          );
        } catch (e) {
          trainStatus("导入失败：不是有效的 JSON（" + e.message + "）", true);
        }
      });
    });
    trainEl("factoryWeightsBtn").addEventListener("click", function () {
      profile.aiBundle = JSON.parse(
        JSON.stringify({ styles: AI_BAKED.styles || {}, combos: AI_BAKED.combos || {} }),
      );
      applyAiProfile(profile.aiStyleId, profile.aiStrengthId);
      trainEl("weightsText").value = JSON.stringify(aiExportBundle(), null, 1);
      trainStatus("已恢复出厂烘焙权重");
    });
    trainEl("downloadPyBtn").addEventListener("click", function () {
      var src = document.getElementById("pyTrainerSource");
      if (!src) {
        trainEl("pyStatus").textContent = "训练器源码缺失";
        return;
      }
      downloadTextFile(
        "train_star_badminton_ai.py",
        src.textContent.replace(/^\n/, ""),
        "text/x-python;charset=utf-8",
      );
      trainEl("pyStatus").textContent = "已下载：python train_star_badminton_ai.py --minutes 30 --workers 8";
    });
    profile.aiBundle = JSON.parse(
      JSON.stringify({ styles: AI_BAKED.styles || {}, combos: AI_BAKED.combos || {} }),
    );
    renderArchBars(null);
    applyAiProfile(profile.aiStyleId, profile.aiStrengthId);
  })();
}
export { aiProfileSourceNote, initTrainingPanel, startTraining, syncTrainUI, trainUI, trainingState };
