import { emitMatchEvent } from "./events.js";
import { SFX } from "../audio/sound.js";
import { attack35, memory32, pick32, planAiDefense } from "./ai/defense.js";
import { speedKmhOf } from "./config/defaults.js";
import { loadAfter34, predictedContactPoint } from "./contact.js";
import { clamp, sstep } from "./math.js";
import { measureTrajectory, trajectoryPoint } from "./physics/trajectory.js";
import { aiTactic, cpu, gameState, netDuel, player } from "./state.js";
import { shotInput } from "../input/axis.js";
import { data26 } from "../input/shotPad.js";
import { addFloat } from "../render/effects.js";
import { history26render, report35 } from "../ui/battle/drills.js";
import { replay37 } from "../ui/battle/replay.js";
import { remember33 } from "../ui/battle/review.js";

function launchComputed(hitter, c, fromX, fromY, fromZ, contact) {
  /* 重杀/跳杀硬直与重心代价在出手瞬间落到击球方身上（玩家/AI 同规则） */
  var hitterActor = hitter === "you" ? player : cpu;
  hitterActor.recoverSmash28 = c.type === "smash" || c.type === "netKill";
  if (c.stun) hitterActor.stunT = Math.max(hitterActor.stunT || 0, c.stun);
  if (c.balanceCost)
    hitterActor.balance = Math.max(
      0.38,
      (hitterActor.balance === undefined ? 1 : hitterActor.balance) - c.balanceCost,
    );
  var s = Object.assign({}, c, {
    hitter: hitter,
    fromX: fromX,
    fromY: fromY,
    fromZ: fromZ,
    t: 0,
    contactLabel: contact ? contact.label : "-",
    timing: contact ? contact.timing : "-",
  });
  s.path = null; // 下网由引擎统一过网检查截断(预定下网过网目标压到网下反解)
  s.rallyNo = gameState.rally; // 拍号在出手时锁定，发球前显示上一分拍号不串
  const pre30 = s.fault === "net";
  const tick26 = performance.now();
  measureTrajectory(s);
  const spent26 = performance.now() - tick26;
  s.netWhy =
    s.fault !== "net"
      ? ""
      : s.cost26?.includes("拍面过低")
        ? s.cost26
        : pre30
          ? s.cost26 === "击球点过低"
            ? "低点强攻"
            : s.rollFail
              ? "滚网"
              : "随机"
          : s.netZ === null
            ? "未到网"
            : fromZ < 0.42
              ? "贴地救球"
              : "撞网";
  s.stroke30 = contact?.handDetail || "";

  loadAfter34(hitterActor, contact);
  hitterActor.slice38 = s.slice38;
  hitterActor.stroke30 = s.stroke30;
  hitterActor.step372 = contact?.ext372;
  const foot373 = hitterActor.step372;
  hitterActor.plant373 = 0;
  hitterActor.brace374 = null;
  // Only committed, grounded reaches plant. Never stop a normal stroke or air jump.
  if (foot373 && hitterActor.jumpT < 0) {
    const load = foot373.diving
      ? 1
      : Math.max(foot373.turn, foot373.effort, foot373.pose * sstep(1.65, 0.76, fromZ));
    if (load > 0.37) {
      const hold = foot373.diving ? 0.37 : 0.055 + 0.097 * load + 0.035 * foot373.turn;
      hitterActor.brace374 = { hold, release: hold + (foot373.diving ? 0.19 : 0.105), load };
      hitterActor.vx = hitterActor.vy = 0;
      hitterActor.dash36 = hitterActor.arm36 = 0;
      hitterActor.bonus36 = 1;
    }
  }
  if (foot373?.pose > 0.18) {
    hitterActor.px373 = (fromX - hitterActor.x) / foot373.d;
    hitterActor.py373 = (fromY - hitterActor.y) / foot373.d;
    hitterActor.plant373 = hitterActor.brace374?.release ?? 0.09 * foot373.pose + 0.17 * foot373.turn;
  }
  hitterActor.impact37 = { pivot: { x: hitterActor.x, y: hitterActor.y }, x: fromX, y: fromY, z: fromZ };
  hitterActor.strikeZ30 = fromZ;
  hitterActor.strikeTime30 = gameState.timeNow;
  if (!gameState.scenario && s.type.indexOf("serve") === 0) {
    shotInput.start26 = gameState.timeNow;
    shotInput.strokes26 = 0;
  }
  if (!gameState.scenario) shotInput.strokes26++;
  if (typeof data26 !== "undefined")
    data26.push(
      (s.record32 = {
        label36: s.name,
        bet: s.bet32,
        stroke: s.stroke30,
        why: s.netWhy,
        rel: contact?.rel,
        dx: contact?.dx,
        fromY,
        side: s.hitter,
        type: s.type,
        variant: s.variant,
        charge: s.charge,
        stun: s.stun,
        recover: s.recover,
        fromZ,
        kmh: s.v0Visual,
        top: s.maxZ,
        net: s.netZ,
        depth: s.actualDepth,
        x: s.actualX,
        flight: s.dur,
        cost: s.cost26,
        calc: s.calc32,
        ms: spent26,
        fault: s.fault,
      }),
    );
  if (data26.length > 500) data26.shift();
  if (document.getElementById("history26").open) history26render();
  s.pred = predictedContactPoint(s); // 预计接触点定死，顶部提示用
  // 面板速度直接由轨迹合速度换算：初速/过网/到达与画面逐帧同源
  var netPt = trajectoryPoint(s, clamp(s.netT || 0.45, 0, 1));
  s.speedKmh = speedKmhOf(s.path[0].speed);
  if (!gameState.lan && s.type === "smash") {
    const panel = document.getElementById("compare27");
    panel.hidden = false;
    document.getElementById(hitter === "you" ? "me27" : "ai27").textContent =
      (hitter === "you" ? "我 " : "AI ") +
      Math.round(s.speedKmh) +
      " · 蓄力" +
      Math.round(100 * s.charge) +
      "% · " +
      fromZ.toFixed(2) +
      "m";
  }
  s.speedNet = speedKmhOf(netPt.speed);
  s.speedArrival = speedKmhOf(s.path[s.path.length - 1].speed);
  if (!gameState.lan && hitter === "you" && contact) remember33(s, contact);
  if (gameState.lastShot && gameState.lastShot !== s) gameState.prevShot = gameState.lastShot;
  if (gameState.lan) s.bet32 = 0;
  else if (hitter === "cpu") s.bet32 = pick32(s);
  else {
    s.coverSide = gameState.shot?.hitter === "cpu" ? gameState.shot.coverSide || 0 : 0;
    s.bet32 = gameState.shot?.hitter === "cpu" && gameState.shot.committed32 ? gameState.shot.bet32 : 0;
    if (s.type.indexOf("serve") !== 0 && fromY > 2.45) {
      memory32.push(s.type === "flatClear" ? Math.sign(s.toX) : 0);
      if (memory32.length > 6) memory32.shift();
    }
  }
  if (s.record32) s.record32.bet = s.bet32;
  gameState.shot = s;
  gameState.lastShot = s;
  gameState.lastContact = contact;
  gameState.lastVerdict = "";
  gameState.lastReason = s.reason || "";
  if (s.netRoll) {
    addFloat(s.fromX, s.fromY, 1.85, "滚网！", "#8dffb0", 26);
    SFX.net();
  } else if (s.rollFail) {
    addFloat(s.fromX, s.fromY, 1.85, "滚网挂住", "#ff8fa8", 22);
  }
  if (s.type === "net") {
    netDuel.streak++;
    netDuel.lastHitter = hitter;
  } else if (s.type.indexOf("serve") !== 0) {
    netDuel.streak = 0;
    netDuel.lastHitter = null;
  }
  if (gameState.lan) return s;
  if (hitter === "cpu") {
    aiTactic.shots++;
    if (s.type === "net" || s.type === "netKill") {
      aiTactic.mode = "控网抢攻";
      aiTactic.phase = s.type === "netKill" ? "扑球终结" : "放网逼挑";
    } else if (s.type === "push" && s.intercept) {
      aiTactic.mode = "控网抢攻";
      aiTactic.phase = "抓推球拦截";
    } else if (s.type === "smash") aiTactic.phase = s.intercept ? "抢点" : "杀球";
    else if (s.type === "drop") aiTactic.phase = aiTactic.mode === "控网抢攻" ? "吊网前控网" : "拉吊·吊网前";
    else if (s.type === "clear" || s.type === "flatClear")
      aiTactic.phase = s.type === "flatClear" ? "平高快压" : "拉吊·压底线";
    else if (s.type === "drive") aiTactic.phase = s.variant === "high" ? "高抽过渡" : "平抽压中场";
    else if (s.variant === "farBlock") {
      aiTactic.mode = "控网抢攻";
      aiTactic.phase = "挡远网逼推·跟进抓推";
    } else if (s.type === "lift" || s.type === "push") aiTactic.phase = "推球压后场";
  }
  cpu.tried = false;
  if (hitter === "you" && s.type.indexOf("serve") !== 0) {
    // AI 局内学习:记玩家常打哪边、从哪个区回球弱(勉强/回高),选球时往弱区打、站位往习惯线路偏
    aiTactic.playerShots++;
    aiTactic.playerLaneBias += ((s.toX > 0.4 ? 1 : s.toX < -0.4 ? -1 : 0) - aiTactic.playerLaneBias) * 0.12;
    var _zd = Math.abs(fromY),
      _zone = (_zd < 2 ? 0 : _zd < 4.4 ? 1 : 2) * 3 + (fromX < -0.85 ? 0 : fromX > 0.85 ? 2 : 1);
    aiTactic.playerZoneN[_zone] = (aiTactic.playerZoneN[_zone] || 0) + 1;
    if (s.quality === "weak" || s.punishable || s.netHigh)
      aiTactic.playerWeak[_zone] = (aiTactic.playerWeak[_zone] || 0) + 1;
  }
  attack35(s, hitterActor, hitter === "you" ? cpu : player, contact);
  if (hitter === "you") planAiDefense(s);
  report35(s, contact);
  replay37.begin(s, contact, !contact && !s.type.startsWith("serve"));
  if (!gameState.scenario) {
    emitMatchEvent("shot", { hitter, type: s.type, name: s.name, kmh: s.speedKmh });
  }
  return s;
}

export { launchComputed };
