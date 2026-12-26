import { SFX, sfxHit } from "../../audio/sound.js";
import { chooseCpuShot, playerWeakRates } from "./decision.js";
import { rookieAim } from "./rookie.js";
import { aiErrorNow, diffLevel, rookieMatch } from "./difficulty.js";
import { AI_KINDS } from "./profile.js";
import { classifyContact, contextOf, evaluateContact, isInterceptContact } from "../contact.js";
import { launchComputed } from "../launch.js";
import { clamp, rand } from "../math.js";
import { aiReachEllipse, effReachOf, jumpHeightOf, reachTolOf } from "../movement.js";
import { computeShot, netModelOf } from "../shots.js";
import { aiTactic, ball, cpu, gameState, netDuel, player } from "../state.js";
import { addFloat } from "../../render/effects.js";
import { updateHud } from "../../ui/battle/hud.js";
import { after34, lesson } from "../../ui/battle/lessons.js";

/* 意图状态机（拉吊突击）：先拉开、再突击，优劣势靠站位转换。
   拉开=高远/吊球四角深浅交替把玩家拉散；玩家被拉到边线/底线/网前、
   还在恢复或重心没回来 → 突击打空当；网前控网 → 逼挑再抓；
   玩家站正手侧 → 针对反手。不到位球很少，AI 不等送球。 */
function updateAiIntent() {
  var it = aiTactic.intent;
  var playerStretched =
    Math.abs(player.x) > 1.15 ||
    player.y > 5.3 ||
    player.y < 1.6 ||
    player.recover > 0.18 ||
    (player.balance !== undefined && player.balance < 0.62);
  if (it && it.stepsLeft > 0 && !(playerStretched && it.kind !== "突击")) {
    it.stepsLeft--;
    return it;
  } // 拉开途中机会出来立刻转突击，不把意图打完
  var kind;
  if (playerStretched) kind = "突击";
  else if (player.x > 0.55)
    kind = "针对反手"; // 玩家站正手侧，反手位空当大
  else if (contextOf(cpu) === "net" || aiTactic.mode === "控网抢攻") kind = "逼挑";
  else kind = "拉开";
  aiTactic.intent = { kind: kind, stepsLeft: kind === "突击" ? 1 : kind === "拉开" ? 3 : 2 };
  return aiTactic.intent;
}
function cpuHit() {
  cpu.tried = true;
  var incomingType = gameState.shot ? gameState.shot.type : null;
  var contact = evaluateContact(cpu, false);
  var reach = aiReachEllipse(gameState.shot, contact);
  var stretchMiss = false;
  if (
    stretchMiss ||
    contact.dxy > reach ||
    ball.z > effReachOf(cpu) + reachTolOf(cpu, incomingType) ||
    ball.z < 0.05 ||
    ball.y > 0.05
  ) {
    cpu.swing = 1;
    cpu.swingKind = "whiff"; // 全速重杀拉满伸拍也够不着：杀球要能杀死人
    addFloat(cpu.x, cpu.y, 2.0, "好球！", "#ffd23f", 25);
    SFX.whiff();
    return;
  }
  gameState.rally++;
  var ctxName = contextOf(cpu);
  var incomingDepth = gameState.shot.view35?.depth ?? Math.min(6.7, Math.abs(ball.y) + 0.85);
  const seen35 = { ...gameState.shot, actualDepth: incomingDepth };
  var intercept = isInterceptContact(seen35, cpu, contact);
  if (gameState.shot.review33) {
    gameState.shot.review33.catch33 = {
      dx: contact.dx,
      rel: contact.rel,
      load: contact.wing34.load,
      prep: contact.wing34.prep,
      x: ball.x,
      y: ball.y,
      z: ball.z,
      t: gameState.shot.t,
      hand: contact.handDetail,
      jump: jumpHeightOf(cpu) > 0.12,
    };
  }
  if (gameState.shot.record32)
    gameState.shot.record32.reply =
      (jumpHeightOf(cpu) > 0.12 ? "跳接" : contact.rel < -0.12 ? "身后接" : "站接") +
      " " +
      contact.z.toFixed(2) +
      " m";
  var cls = classifyContact(cpu, contact, seen35);
  if (Math.abs(ball.y) < 2.04 && contact.z < 1.78) ctxName = "net";
  if (cls.canNetKill && contact.z < 2.28) ctxName = "net"; // 中前场高点扑压不被2.45m站位分界挡住，与玩家同规则
  var _thinkT0 = performance.now();
  const rookie = rookieMatch();
  var intent = rookie ? { kind: "稳回中路" } : updateAiIntent();
  var choice = chooseCpuShot({
    ctx: ctxName,
    incomingType: incomingType,
    incomingDepth: incomingDepth,
    cpuX: cpu.x,
    cpuY: cpu.y,
    rel: contact.rel,
    z: contact.z,
    intercept: intercept,
    playerX: player.x,
    playerY: player.y,
    playerVx: player.vx,
    playerVy: player.vy,
    playerFront: player.y < 2.6,
    playerBack: player.y > 4.7,
    diff: diffLevel(),
    tactic: aiTactic.mode,
    netStreak: netDuel.streak,
    incomingHigh: !!(gameState.shot && (gameState.shot.netHigh || gameState.shot.punishable)),
    low: cls.low,
    overTopLate: cls.overTopLate,
    canSmash: cls.canSmash,
    lastType: aiTactic.lastType,
    canFlat: cls.canFlat,
    canNetKill: cls.canNetKill,
    intent: intent,
    opp: cls.sit.opp,
    pressure: cls.sit.pressure,
    control: cls.sit.control,
    incomingVariant: gameState.shot ? gameState.shot.variant || null : null,
    incomingNetRoll: !!(gameState.shot && gameState.shot.netRoll),
    hand: contact.hand,
    history: aiTactic.history,
    typeCounts: aiTactic.typeCounts,
    playerWeak: rookie ? null : playerWeakRates(),
    scoreDiff: gameState.scoreCpu - gameState.scoreYou,
    rallyLen: gameState.rally,
    prevLane: rookie ? aiTactic.lastLane : aiTactic.prevLane || 0,
    prevLand: aiTactic.prevLand !== undefined ? aiTactic.prevLand : 3.55,
    prevFlight: aiTactic.prevFlight !== undefined ? aiTactic.prevFlight : 1.0,
    playerLaneBias: aiTactic.playerLaneBias,
  });
  if (!rookie && contact.wing34.deep) {
    // Deeper return when the opponent crowds the net, short angle against a deep stance.
    const straight = Math.sign(ball.x) || 1,
      open = Math.abs(player.x - ball.x) < 0.86,
      ready = contact.wing34.prep;
    const lane = ready > 0.66 && open && Math.abs(ball.x) > 1 && Math.random() < 0.58 ? -straight : straight;
    const pos = player.y + 0.14 * player.vy,
      roll = Math.random();
    const kind =
      pos < 3.15
        ? "clear"
        : ready > 0.39 && roll < (pos > 4.3 ? 0.66 : 0.32)
          ? "dropSlow"
          : ready > 0.76 && roll > 0.76
            ? "flatClear"
            : "clear";
    choice = { ...choice, ...AI_KINDS[kind], kind, lane };
  }
  const feedPush34 =
    gameState.scenario === "combo34" &&
    lesson.course34 === 0 &&
    gameState.shot.type === "drop" &&
    gameState.shot.actualDepth < 3 &&
    contact.z > 0.4;
  const repeat37 =
    gameState.scenario === "strike35pair" &&
    gameState.rally === 2 &&
    contact.z > 1.06 &&
    Math.abs(cpu.y) < 2.5 &&
    gameState.shot.type === "drop";
  if (repeat37) choice = { ...choice, ...AI_KINDS.pushDeep, kind: "pushDeep", lane: -1 };
  if (feedPush34) choice = { ...choice, ...AI_KINDS.pushDeep, kind: "pushDeep", lane: 0 };
  var type = choice.type;
  if (
    type === "smash" &&
    incomingType === "flatClear" &&
    !intercept &&
    (contact.rel < 0.06 || Math.abs(contact.dx) > 0.64 || Math.hypot(cpu.vx, cpu.vy) > 4.1)
  )
    type = contact.z > 1.7 ? "clear" : "drive";
  // AI 同样受击球点上限约束：低手位不能杀、身后不能平高、网前低点不能扑
  var smashCap = null,
    capCharge = null;
  if (type === "smash" && (cls.low || cls.overTopLate))
    type =
      ctxName === "net" ? "push" : Math.random() < 0.55 ? "drive" : Math.random() < 0.6 ? "clear" : "drop"; // 后场低手位抽球过渡，推球只在网前
  else if (type === "smash" && cls.canPoint) {
    smashCap = "point";
    capCharge = 0.35;
  } else if (type === "smash" && !cls.canHeavy) {
    smashCap = "half";
    capCharge = 0.78;
  }
  if (type === "smash" && !cls.canSmash && !cls.canPoint) type = "drive";
  if (type === "smash" && cls.sit.opp < 0.34) type = "drive"; // 太被动不硬杀
  if (type === "flatClear" && !cls.canFlat && !(contact.wing34.deep && contact.wing34.prep > 0.76))
    type = "clear";
  if (type === "netKill" && !cls.canNetKill) type = contact.z >= 1.55 ? "push" : "net";
  /* 接杀被拉伸/低点：只做防守挡挑，不按策略表硬打进攻球送下网——
   职业接杀70%+是挡回/挑深重置。深度≥3.4m挑深、否则挡远网借力。 */
  var smashDefend =
    incomingType === "smash" &&
    (contact.dxy > 0.72 * aiReachEllipse(gameState.shot, contact) ||
      contact.z < 0.78 ||
      (contact.posturePower || 1) < 0.78); // 侧身接杀只挡挑过渡
  if (!rookie && smashDefend) type = Math.abs(cpu.y) >= 3.4 ? "lift" : "push";
  var aiBlock = false,
    aiFarBlock = false;
  if (type === "push" && choice.variant === "far" && Math.abs(ball.y) < 0.58 && contact.z < 1.52) {
    type = player.y < 3.4 ? "lift" : "net";
    choice = { ...choice, ...AI_KINDS[type], kind: type };
  }
  if (!rookie && contact.save35 && incomingType === "smash") {
    const f = contact.save35;
    // Counter into the open lane if set. A stretched racket can only block or lift.
    if (f.stress < 0.42 && contact.z > 0.36 && contact.rel > -0.32 && Math.abs(cpu.y) > 1.65) {
      type = player.y > 4.8 || contact.z < 0.64 || Math.random() < 0.4 ? "push" : "drive";
      choice = {
        ...choice,
        kind: type === "drive" ? "drive" : "pushFar",
        variant: "far",
        lane: player.x > 0.28 ? -1 : player.x < -0.28 ? 1 : ball.x > 0 ? 1 : -1,
      };
      aiBlock = type === "push";
      smashDefend = false;
    } else if (f.stress > 0.45 || smashDefend) {
      type = contact.z < 0.66 || Math.abs(cpu.y) > 4.2 ? "lift" : "push";
      aiBlock = type === "push";
      choice = {
        ...choice,
        kind: aiBlock ? "pushFar" : "lift",
        lane: f.stress > 0.68 ? 0 : Math.sign(ball.x),
      };
    }
  }
  var aiNetModel = netModelOf(contact, cls.sit, {
    contactDepth: clamp(Math.abs(cpu.y) - (contact.rel || 0), 0, 6.7),
  });
  if (type === "net" && cls.sit.pressure >= 0.72 && contact.z < 0.83) {
    type = "push";
    aiBlock = true;
  } // 快球到网前：挡远网借力，不贴网
  else if (type === "net" && aiNetModel.danger === 2 && Math.random() < 0.78) {
    type = contact.z >= 1.28 ? "push" : "lift";
    aiFarBlock = type === "push"; // 红区不硬搓：挡远网逼推或挑深脱离
  }
  if (type === "push" && (cls.sit.pressure >= 0.72 || smashDefend)) aiBlock = true;
  /* 推球变体由策略表选定(推深/挡远网),不再选完随机变体 */
  if (type === "push" && !aiBlock && ctxName === "net") aiFarBlock = choice.variant === "far";
  var bestLane = choice.lane; // 线路由候选打分一并选出

  // Only preparation after reacting counts. Running hard limits the available time.
  var charge =
    type === "smash"
      ? Math.min(
          clamp((gameState.shot.prep27 || 0) / 0.34, 0, 1),
          clamp(0.04 + 0.75 * cls.sit.opp * contact.score + rand(-0.1, 0.1), 0, 0.88),
        )
      : 0;
  /* AI 失误看局面（爽快口径：小程序不硬核拟真，AI 不到位/送分再减少，
   多拍靠拉吊拉开找机会）：主动失误形态=攻线出界（lineRisk），
   真受迫才偶尔把击球点打成勉强。 */
  var aiLineRisk = 0;
  var aiErrFactor =
    cls.sit.opp >= 0.72 ? 0.05 : cls.sit.opp >= 0.54 ? 0.15 : cls.sit.opp >= 0.36 ? 0.35 : 0.6;
  if (!rookie && Math.random() * 100 < aiErrorNow() * 0.32 * aiErrFactor && contact.quality !== "weak") {
    if (cls.sit.opp >= 0.62)
      aiLineRisk = 0.8; // 主动/均势偏上：瞄线打偏，不回短
    else contact = Object.assign({}, contact, { quality: "weak", score: Math.min(contact.score, 0.36) });
  }
  if (contact.ext372?.effort > 0.48 && ["smash", "netKill", "drive", "flatClear"].includes(type)) {
    type = contact.z < 1.38 ? "lift" : "clear";
    charge = 0;
    aiBlock = false;
    aiFarBlock = false;
  }
  cpu.swing = 1;
  cpu.swingKind = type;
  aiTactic.lastLane = bestLane;
  aiTactic.lastType = type;
  aiTactic.lastThinkMs = performance.now() - _thinkT0;
  aiTactic.history.push(choice.kind || type);
  if (aiTactic.history.length > 8) aiTactic.history.shift();
  aiTactic.typeCounts[choice.kind || type] = (aiTactic.typeCounts[choice.kind || type] || 0) + 1;
  aiTactic.prevLane = choice.lane;
  aiTactic.prevLand = AI_KINDS[choice.kind] ? AI_KINDS[choice.kind].land : 3.55;
  aiTactic.prevFlight = choice.flight || 1.0; // 历史按变体记:软压和慢吊是两种球,连打惩罚分开算
  var aiReason =
    (intercept && type === "smash"
      ? "抢点"
      : intercept && type === "netKill"
        ? "抓回高扑球"
        : aiTactic.mode +
          "·" +
          (type === "clear"
            ? "压底线"
            : type === "flatClear"
              ? "平高快压"
              : type === "drop"
                ? "吊网前调动"
                : type === "net"
                  ? "放网逼挑"
                  : type === "push"
                    ? "网前推球抓挑"
                    : type === "drive"
                      ? "抽球过渡"
                      : type === "lift"
                        ? "挑压底线"
                        : type === "smash"
                          ? "杀球"
                          : "抢攻")) +
    "·意图" +
    intent.kind;
  var crossNetAi =
    (type === "net" || aiFarBlock) && bestLane !== 0 && Math.sign(bestLane) !== Math.sign(ball.x || bestLane);
  /* AI 双吊：玩家站中场/退深等杀→软压压中场限制；玩家退到底站稳→慢吊逼大步上网；
   接深挑高球时软压是正解（硬杀掉力），概率再抬。 */
  var aiDropVariant = type === "drop" ? choice.variant || "slow" : null; // 软压/慢吊由策略表按局面选,不再随机
  var c = computeShot("cpu", type, contact, bestLane, charge, {
    plan: repeat37 ? { x: -1.92, deep: 0 } : feedPush34 ? { x: 0.12, deep: 0 } : null,
    intercept: intercept,
    rookieAim: rookie ? rookieAim(contact, cls.sit, bestLane) : null,
    reason: rookie ? "新手·稳健过渡" : aiBlock ? "挡远网借力" : aiFarBlock ? "挡远网逼推·跟进抓推" : aiReason,
    tactic: aiTactic.mode,
    capCharge: capCharge,
    smashCap: smashCap,
    crossNet: crossNetAi,
    netStreak: netDuel.streak,
    hand: contact.hand,
    dropVariant: aiDropVariant,
    situation: cls.sit,
    block: aiBlock,
    farBlock: aiFarBlock,
    netModel: aiNetModel,
    oppBaseDepth: player.y,
    contactDepth: clamp(Math.abs(cpu.y) - (contact.rel || 0), 0, 6.7),
    incomingType: incomingType,
    lineRisk: aiLineRisk,
  });
  cpu.recover = cpu.recoverTotal = c.recover;
  if (type === "smash" && c.smashClass === "heavy") gameState.shake = Math.max(gameState.shake, 4);
  const rec34 = gameState.shot.review33;
  var s = launchComputed("cpu", c, ball.x, ball.y, ball.z, contact);
  if (rec34) rec34.return34 = { type: s.name, depth: s.actualDepth, x: s.actualX, fault: s.fault };
  after34(s, rec34);
  sfxHit(type, contact.quality, c.smashClass);
  if (c.netHigh || c.punishable) addFloat(cpu.x, cpu.y, 1.65, "机会！扑它", "#8dffb0", 22); // 只报机会，不报球种名
  updateHud();
}

export { cpuHit };
