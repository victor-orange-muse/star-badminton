import { emitMatchEvent } from "./events.js";
import { SFX, sfxHit } from "../audio/sound.js";
import { clearAtkInput } from "./actions.js";
import { memory32 } from "./ai/defense.js";
import { WIN_SCORE, speedKmhOf } from "./config/defaults.js";
import { SHOT_DEFS } from "./config/shotTypes.js";
import { launchComputed } from "./launch.js";
import { dist2, rand } from "./math.js";
import { resetStep36 } from "./movement.js";
import { aiTactic, ball, cpu, floats, gameState, input, netDuel, particles, player, trail } from "./state.js";
import { shotInput } from "../input/axis.js";
import { clear26, showServeControls } from "../input/shotPad.js";
import { burst } from "../render/effects.js";
import { showBanner, updateHud } from "../ui/battle/hud.js";
import { cue34, focus34, tip34 } from "../ui/battle/lessons.js";
import { replay37 } from "../ui/battle/replay.js";
import { by33 } from "../ui/battle/review.js";
import { el, feedback26, numbers26 } from "../ui/components/elements.js";
import { setCamOpen } from "../ui/settings/camera.js";

/* ============ 比赛流程 ============ */
function resetPositions() {
  gameState.ground = null;
  for (const a of [player, cpu])
    Object.assign(a, {
      jumpT: -1,
      jumpLock: null,
      balance: 1,
      hopCd: 0,
      hopBoostT: 0,
      landSquashT: 0,
      stunT: 0,
      lunge: 0,
    });
  if (gameState.shot?.review33) gameState.shot.review33.until33 = gameState.shot.t;
  player.brace374 = cpu.brace374 = null;
  player.step372 = cpu.step372 = null;
  player.impact37 = cpu.impact37 = null;
  player.plant373 = cpu.plant373 = 0;
  player.load34 = cpu.load34 = 0;
  player.stroke30 = cpu.stroke30 = "";
  clear26();
  player.x = 0;
  player.y = 3.55;
  player.vx = player.vy = 0;
  player.swing = 0;
  player.recover = 0;
  player.whiffCd = 0;
  player.charging = false;
  player.charge = 0;
  cpu.x = 0;
  cpu.y = -3.55;
  cpu.vx = cpu.vy = 0;
  cpu.swing = 0;
  cpu.recover = 0;
  cpu.targetX = 0;
  cpu.targetY = -3.55;
  cpu.tried = false;
  trail.length = 0;
}
function startMatch(checkpoint = null) {
  const lastPoint = checkpoint?.points?.at(-1);
  focus34(null);
  by33("focus").classList.remove("active");
  memory32.length = 0;
  document.getElementById("compare27").hidden = true;
  document.getElementById("me27").textContent = "我　—";
  document.getElementById("ai27").textContent = "AI　—";
  clear26();
  gameState.scoreYou = lastPoint?.you ?? 0;
  gameState.scoreCpu = lastPoint?.cpu ?? 0;
  gameState.rally = 0;
  gameState.revived = false;
  gameState.bonusStars = 0;
  gameState.server = lastPoint?.winner ?? "you";
  gameState.scenario = null;
  gameState.lastPointReason = "无";
  numbers26.textContent = "";
  // 重开必须清掉上一局的播放状态与面板残留：暂停/慢速后重开不卡住，球速面板不显示上一局
  gameState.paused = false;
  gameState.timeScale = 1;
  gameState.stepOnce = false;
  var pb = document.getElementById("pauseBtn");
  if (pb) {
    pb.textContent = "暂停";
    pb.classList.remove("on");
  }
  document.querySelectorAll(".speed-btn").forEach(function (b) {
    b.classList.toggle("on", parseFloat(b.dataset.speed) === 1);
  });
  gameState.shot = null;
  gameState.lastShot = null;
  gameState.prevShot = null;
  gameState.lastVerdict = "";
  gameState.lastReason = "";
  gameState.bestRally = checkpoint?.longest ?? 0;
  aiTactic.playerWeak = {};
  aiTactic.playerZoneN = {};
  aiTactic.playerLaneBias = 0;
  aiTactic.playerShots = 0;
  aiTactic.history = [];
  aiTactic.typeCounts = {}; // 新一局重新观察玩家习惯，选球配额也清零
  // The opening return has no previous lane, depth or tempo to vary.
  aiTactic.prevLane = aiTactic.prevLand = aiTactic.prevFlight = undefined;
  gameState.pendingHit = null;
  trail.length = 0;
  floats.length = 0;
  particles.length = 0;
  el.menuOverlay.hidden = true;
  el.overOverlay.hidden = true;
  if (typeof setCamOpen === "function") setCamOpen(false);
  document.querySelectorAll(".scen-btn.on").forEach(function (b) {
    if (b.dataset.scenario) b.classList.remove("on");
  });
  if (!gameState.lan) emitMatchEvent("match:start", { previousPoints: checkpoint?.points?.length ?? 0 });
  beginServe();
  updateHud();
}
/* 对角发球规则：发球方比分偶数站右发球区、奇数站左发球区；
   接发方站斜对角的发球区。坐标 x 向右、你半场 y>0。
   你面朝网(-y)，你的右手边是 +x；AI 面朝你(+y)，它的右手边是 -x。
   所以双方同为右区时 x 符号相反，正好构成对角线。 */
function serveSideSign(who, score) {
  var right = score % 2 === 0;
  if (who === "you") return right ? 1 : -1;
  return right ? -1 : 1;
}
function beginServe() {
  gameState.ground = null;
  player.brace374 = cpu.brace374 = null;
  player.step372 = cpu.step372 = null;
  player.impact37 = cpu.impact37 = null;
  player.plant373 = cpu.plant373 = 0;
  replay37.reset();
  resetStep36(player);
  player.load34 = cpu.load34 = 0;
  gameState.pendingHit = null;
  clearAtkInput(); // 点按/长按不跨分：上一分的按下不带到这一分
  netDuel.streak = 0;
  netDuel.lastHitter = null;
  aiTactic.mode = Math.random() < 0.58 ? "拉吊" : "控网抢攻";
  aiTactic.phase = aiTactic.mode === "控网抢攻" ? "控网逼挑" : "拉开调动";
  aiTactic.shots = 0;
  aiTactic.intent = null;
  aiTactic.lastLane = 0;
  aiTactic.lastType = null; // history/typeCounts跨分保留：杀球/深球配额按整局算，不每分重置
  gameState.rally = 0;
  gameState.state = "serveWait";
  gameState.shot = null;
  ball.visible = true;
  trail.length = 0;
  var serverScore = gameState.server === "you" ? gameState.scoreYou : gameState.scoreCpu;
  var sign = serveSideSign(gameState.server, serverScore);
  var recvSign = -sign;
  gameState.serveInfo = {
    server: gameState.server,
    serverScore: serverScore,
    side: serverScore % 2 === 0 ? "right" : "left",
    sideLabel: serverScore % 2 === 0 ? "右发球区" : "左发球区",
    sign: sign,
    recvSign: recvSign,
    type: null,
  };
  // 站位锁定：发球方在发球区内靠短发球线，接发方在对角区
  var srv = gameState.server === "you" ? player : cpu,
    rcv = gameState.server === "you" ? cpu : player;
  srv.x = sign * 0.95;
  srv.y = (gameState.server === "you" ? 1 : -1) * 2.5;
  rcv.x = recvSign * 0.72;
  rcv.y = (gameState.server === "you" ? -1 : 1) * 3.06; // 接发后移，短发保留前场选球
  [player, cpu].forEach(function (a) {
    a.vx = a.vy = 0;
    a.swing = 0;
    a.recover = 0;
    a.whiffCd = 0;
    a.charging = false;
    a.charge = 0;
    a.turn = 0;
    a.balance = 1;
    a.jumpT = -1;
    a.jumpKind = null;
    a.jumpLock = null;
    a.stunT = 0;
    a.hopBoostT = 0;
    a.hopCd = 0;
    a.boost = 0;
  }); // 每分重心回稳
  cpu.targetX = cpu.x;
  cpu.targetY = cpu.y;
  cpu.tried = false;
  cpu.leaveIt = false;
  cpu.baseX = 0;
  input.dragTarget = null;
  ball.x = srv.x + (srv.left372 ? -0.22 : 0.22) * (gameState.server === "you" ? 1 : -1);
  ball.y = srv.y + (gameState.server === "you" ? -0.32 : 0.32);
  ball.z = 1.15;
  if (gameState.server === "you") {
    gameState.stateTimer = 999; // 等玩家选 Z/X，不自动发
    el.serveTip.textContent = "轮到你发球";
    showServeControls();
  } else {
    gameState.stateTimer = 1.0;
    feedback26.textContent = "";
    el.serveTip.textContent = "AI 发球 · 准备接！";
  }
  updateHud();
}
function launchServe(kind, aim) {
  if (gameState.state !== "serveWait") return;
  shotInput.start26 = gameState.timeNow;
  shotInput.strokes26 = 0;
  if (gameState.state !== "serveWait" || !gameState.serveInfo) return;
  if (!kind) kind = Math.random() < 0.78 ? "short" : "flick"; // AI 选择；玩家由 Z/X 传入
  var type = kind === "short" ? "serveShort" : "serveFlick";
  var def = SHOT_DEFS[type];
  gameState.serveInfo.type = type;
  gameState.lastServe = gameState.serveInfo;
  gameState.state = "rally";
  el.serveTip.textContent = "";
  if (gameState.server === "you") feedback26.textContent = "";
  var recvSign = gameState.serveInfo.recvSign;
  // 落点必在对角发球区内：x 与接发区同号、深度在短发球线与底线之间，深浅有变化
  var actualX = recvSign * (kind === "short" ? rand(0.45, 1.3) : rand(0.35, 2.05)); // 短球落发球区前部，高远发球压底线角
  var actualDepth = kind === "short" ? rand(2.12, 2.42) : rand(6.0, 6.42); // 短球刚过短发球线(1.98)，高远发球落底线0.3-0.7m内
  var targetX = recvSign * 0.95,
    targetDepth = kind === "short" ? 2.28 : 6.22;
  if (aim && gameState.server === "you") {
    // Keep the same diagonal service box and a small execution error.
    targetX = aim.x;
    targetDepth = aim.depth;
    actualX = targetX + rand(-0.09, 0.09);
    actualDepth = targetDepth + rand(-0.08, 0.08);
  }
  var sign = gameState.server === "you" ? -1 : 1;
  var c = {
    type: type,
    name: (gameState.server === "you" ? "你" : "AI") + "发球·" + (kind === "short" ? "网前短球" : "高远"),
    targetX: targetX,
    targetDepth: targetDepth,
    actualX: actualX,
    actualDepth: actualDepth,
    toX: actualX,
    toY: sign * actualDepth,
    sigmaX: def.sigmaX,
    sigmaY: def.sigmaY,
    deviation: dist2(actualX, actualDepth, targetX, targetDepth),
    speedKmh: speedKmhOf(def.pace),
    dur: def.dur,
    paceVh: def.pace,
    peak: def.peak,
    apexTarget: def.mode === "apex" ? def.peak : null,
    apexDepth: def.apexDepth,
    durTarget: def.dur,
    netTarget: def.netTarget,
    fault: null,
    quality: "good",
    contactScore: 0.75,
    smashClass: null,
    charge: 0,
    recover: def.recover,
    dirLane: recvSign,
    passive: false,
    color: def.color,
    tag: def.tag,
  };
  var srv = gameState.server === "you" ? player : cpu;
  srv.swing = 1;
  srv.swingKind = type;
  srv.recover = srv.recoverTotal = def.recover;
  const serve = launchComputed(
    gameState.server,
    c,
    gameState.lan ? ball.x : srv.x + 0.22,
    srv.y + (gameState.server === "you" ? -0.32 : 0.32),
    1.15,
    null,
  );
  sfxHit(serve);

  updateHud();
}
function endPoint(winner, reason) {
  if (gameState.lan && (gameState.state !== "rally" || !gameState.shot)) return;
  if (gameState.scenario === "wing373" || gameState.scenario === "dive373") tip34.hidden = true;
  if (gameState.shot?.review33) gameState.shot.review33.result = reason;
  if (gameState.scenario === "net-shot") tip34.hidden = true;
  if (
    gameState.shot?.attack35 &&
    gameState.shot.hitter === "you" &&
    gameState.scenario?.startsWith("strike35")
  )
    cue34(gameState.shot.attack35.tag + " · " + reason);
  if (gameState.scenario === "combo34" || gameState.scenario === "escape34") tip34.hidden = true;
  if (shotInput.held26) feedback26.textContent = "松手晚了 · 来球已结束";
  clear26();
  gameState.bestRally = Math.max(gameState.bestRally, gameState.rally);
  if (!gameState.scenario && shotInput.strokes26 && gameState.timeNow > shotInput.start26)
    numbers26.textContent =
      shotInput.strokes26 +
      " 拍 · " +
      (gameState.timeNow - shotInput.start26).toFixed(1) +
      " 秒 · " +
      (shotInput.strokes26 / (gameState.timeNow - shotInput.start26)).toFixed(2) +
      " 拍/秒";
  gameState.lastPointReason = reason;
  var hitter = gameState.shot ? gameState.shot.hitter : winner;
  var isOut = reason.indexOf("出界") >= 0,
    isNet = reason.indexOf("下网") >= 0;
  gameState.lastVerdict = (isOut ? "OUT 出界" : isNet ? "下网" : "IN 界内") + " · " + reason;
  if (gameState.shot?.record32 && gameState.shot.hitter === "you" && !gameState.shot.record32.reply)
    gameState.shot.record32.reply = reason;
  const bannerColor = isOut ? "#eaf6ff" : winner === "you" ? "#ffd23f" : "#ff7a96";
  if (gameState.scenario) {
    replay37.finish(winner);
    showBanner(reason, bannerColor);
    el.serveTip.textContent = "场景结果：" + reason + "（自动重来）";
    gameState.state = "pointEnd";
    gameState.stateTimer = 1.1;
    gameState.shot = null;
    updateHud();
    return;
  }
  if (winner === "you") {
    gameState.scoreYou++;
    gameState.server = "you";
  } else {
    gameState.scoreCpu++;
    gameState.server = "cpu";
  }
  if (!gameState.lan) replay37.finish(winner);
  // Presentation may request a different post-point hold. Training and
  // sessions without a presentation listener retain their original timing.
  gameState.pointHold = 0;
  if (!gameState.lan) emitMatchEvent("point", {
    winner, reason, fault: isOut ? "out" : isNet ? "net" : null,
    you: gameState.scoreYou, cpu: gameState.scoreCpu,
  });
  var verdict = isOut ? "OUT" : isNet ? "下网" : "IN";
  var banner = (winner === "you" ? "得分！" : "丢分") + " " + gameState.scoreYou + ":" + gameState.scoreCpu;
  if (!gameState.lan) showBanner(banner, bannerColor);
  if (winner === "you") {
    SFX.pointWin();
    burst(ball.x, ball.y, 0.3, "#ffd23f", 24, 260);
  } else SFX.pointLose();
  var nextSide =
    (gameState.server === "you" ? gameState.scoreYou : gameState.scoreCpu) % 2 === 0
      ? "右发球区"
      : "左发球区";
  el.serveTip.textContent = gameState.server === "you" ? "下一分你发球" : "下一分 AI 发球";
  updateHud();
  if (gameState.scoreYou >= WIN_SCORE || gameState.scoreCpu >= WIN_SCORE) {
    gameState.state = "over";
    gameState.stateTimer = gameState.pointHold || 1.25;
  } else {
    gameState.state = "pointEnd";
    gameState.stateTimer = gameState.pointHold || 1.05;
  }
  gameState.shot = null;
}

export { beginServe, endPoint, launchServe, resetPositions, startMatch };
