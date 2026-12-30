import bank from "./audio/arena.mp3?inline";
import { soundSettings, venue } from "./audio/sound.js";
import { motionCapture } from "./dev/motionState.js";
import { initMotionViewer } from "./dev/motionViewer.js";
import { refreshInfo } from "./dev/monitor.js";
import { initPanel, refreshProfileControls } from "./dev/panel.js";
import { initPhysicsPanel } from "./dev/physicsPanel.js";
import { initTestApi } from "./dev/testApi.js";
import { initTrainingPanel, syncTrainUI, trainingState } from "./dev/trainingPanel.js";
import { onProfileChanged } from "./game/ai/profile.js";
import { lerp } from "./game/math.js";
import { prewarmTrajectories } from "./game/physics/trajectory.js";
import { ball, gameState, player, cpu } from "./game/state.js";
import { update } from "./game/update.js";
import { initControls } from "./input/controls.js";
import { initShotPad, refresh26, setShotScheme } from "./input/shotPad.js";
import { frameBudget } from "./render/frameBudget.js";
import { frameClock } from "./platform/clock.ts";
import { draw, resize } from "./render/scene.js";
import { frameTiming, view3 } from "./render/state.js";
import { initDrills } from "./ui/battle/drills.js";
import { updateChargeBar, updateHud } from "./ui/battle/hud.js";
import { initLessons } from "./ui/battle/lessons.js";
import { replay37 } from "./ui/battle/replay.js";
import { initReview } from "./ui/battle/review.js";
import { initTheme } from "./ui/settings/theme.js";
import { initLive } from "./ui/battle/live.js";
import { initFeedback } from "./ui/battle/feedback.js";
import { initDifficulty, syncDifficulty } from "./ui/lobby/difficulty.js";
import { createMatchReport } from "./game/report.js";
import { initStart } from "./ui/lobby/start.js";
import { initResult } from "./ui/result/result.js";
import { initCamera } from "./ui/settings/camera.js";
import { initScheme } from "./ui/settings/preferences.js";
import { initOptions } from "./ui/settings/options.js";

import { motion38 } from "./render/studio38.js";
import { initRoom, lanFrame } from "./lan/room.ts";

const adapt = frameBudget();
const touchScreen = matchMedia("(pointer: coarse)");
let infoTimer = 0;
function frame(ts) {
  var rawDt = Math.min(0.1, (ts - frameClock.lastTs) / 1000 || 0.016); // 掉帧也按真实时间推进（子步模拟），不慢动作跳变
  frameClock.lastTs = ts;
  /* 训练狂跑时暂停游戏画面渲染（每0.5s刷一帧）：CPU 全给训练，速度差一个量级。
   训练结束/暂停后自动恢复，游戏状态不推进不丢分。 */
  if (
    typeof trainingState.T !== "undefined" &&
    trainingState.T &&
    trainingState.T.running &&
    !trainingState.T.paused
  ) {
    if (ts - (frame._trainDrawAt || 0) > 500) {
      frame._trainDrawAt = ts;
      draw();
    }
    requestAnimationFrame(frame);
    return;
  }
  if (replay37.showing()) {
    if (venue?.active) venue.quiet();
    requestAnimationFrame(frame);
    return;
  }
  if (rawDt > 0) gameState.fps = lerp(gameState.fps, 1 / Math.max(rawDt, 0.001), 0.06);
  var dt = rawDt * gameState.timeScale;
  if (gameState.paused && !gameState.stepOnce) dt = 0;
  if (gameState.stepOnce) {
    dt = 1 / 30;
    gameState.stepOnce = false;
  }
  var _t0 = performance.now();
  const lan = lanFrame(rawDt);
  if (!lan && dt > 0) {
    var sub = Math.min(6, Math.max(1, Math.ceil(dt / (1 / 60))));
    for (var si = 0; si < sub; si++) update(dt / sub);
  }
  var _t1 = performance.now();
  frameTiming._hudTimer = (frameTiming._hudTimer || 0) + rawDt;
  if (!lan && frameTiming._hudTimer >= 0.08) {
    frameTiming._hudTimer = 0;
    updateHud();
  } // HUD 12.5fps 足够，省 DOM
  updateChargeBar();
  var _t2 = performance.now();
  draw();
  if (motionCapture.enabled) motionCapture.capture(gameState, view3, player, cpu, ball);
  if (!lan) replay37.capture();
  var _t3 = performance.now();
  frameTiming.updateMs = lerp(frameTiming.updateMs, _t1 - _t0, 0.08);
  frameTiming.hudMs = lerp(frameTiming.hudMs, _t2 - _t1, 0.08);
  frameTiming.drawMs = lerp(frameTiming.drawMs, _t3 - _t2, 0.08);
  frameTiming.maxMs = Math.max(frameTiming.maxMs * 0.995, _t3 - _t0);
  frameTiming.frames++;
  if (_t3 - _t0 > 25) frameTiming.longFrames++;
  infoTimer -= rawDt;
  if (infoTimer <= 0) {
    infoTimer = 0.16;
    refreshInfo();
  }
  if (touchScreen.matches) {
    // Keep the UI at native CSS resolution. Only the court and FX buffers
    // change size, and a resolution increase waits until play stops.
    const active = !document.hidden && !gameState.paused && gameState.state !== "menu";
    const next = adapt(active ? rawDt : 0, view3.adaptiveDpr, gameState.state !== "rally");
    if (next !== view3.adaptiveDpr) {
      view3.adaptiveDpr = next;
      resize();
    }
  } else {
    frameTiming._dprTimer = (frameTiming._dprTimer || 0) + rawDt;
    if (frameTiming._dprTimer > 2 && frameTiming.frames > 90) {
      frameTiming._dprTimer = 0;
      const delta = gameState.fps < 42 ? -0.25 : gameState.fps > 57 ? 0.25 : 0;
      const next = Math.max(1, Math.min(1.5, view3.adaptiveDpr + delta));
      if (next !== view3.adaptiveDpr) {
        view3.adaptiveDpr = next;
        resize();
      }
    }
  }
  frameTiming.dpr = view3.adaptiveDpr;
  frameTiming.shadow = view3.shadowOn;
  requestAnimationFrame(frame);
}

window.addEventListener("resize", resize);

soundSettings.bank = bank;
const { report } = createMatchReport();
initResult(report);
initControls();
initOptions();
initStart(report);
initRoom();
initFeedback();
initLive(report);
initPanel();
initCamera();
onProfileChanged(() => {
  refreshProfileControls();
  syncDifficulty();
  syncTrainUI();
});
initTrainingPanel();
initDifficulty();
initMotionViewer(motionCapture, motion38);
initTestApi();
initShotPad();
initScheme(setShotScheme);
initDrills();
initLessons();
initReview();
initPhysicsPanel();
refresh26();
resize();
initTheme();
prewarmTrajectories(); // 菜单空闲分片预制常用轨迹表，开打查表插值
ball.visible = true;
ball.x = 0.45;
ball.y = -1.1;
ball.z = 2.3;
updateHud();
requestAnimationFrame(frame);
