import { aiCandidateKinds, aiScoreWithParams } from "./decision.js";
import { travelTime } from "./defense.js";
import { AI_FEATURES, AI_KINDS, AI_KIND_ORDER, aiStylePriorParams } from "./profile.js";
import { motionConfig } from "../config/defaults.js";
import { SHOT_DEFS } from "../config/shotTypes.js";
import { clamp, dist2, lerp, sstep } from "../math.js";

/* ============ AI 训练室：完整回合模拟 + actor-critic 强化学习 ============
   与下载的 Python 训练器同一套模拟/特征/权重格式，浏览器里直接狂跑，
   电脑上用 Python 多核跑得更快，权重包互通。
   模拟器：站位/跑位/回位/跟进、对手接触质量与回球选择、失误、优劣势转换；
   对手池十种打法 + 镜像快照自对弈，输给谁多自动多练谁；
   学习：softmax 策略 + 线性价值函数 TD(lambda) 资格迹，锚点正则防跑偏，
   基准评测（固定种子）只留最佳权重，站位三参数小步爬山。 */
function mulberry32(seed) {
  var a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gaussOf(rng) {
  var u = 0,
    v = 0;
  while (!u) u = rng();
  while (!v) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function weakProfile(front, mid, back, left, center, right) {
  var base = [front, mid, back],
    lane = [left, center, right],
    out = [];
  for (var r = 0; r < 3; r++)
    for (var c = 0; c < 3; c++) out.push(clamp(base[r] * lane[c] * 0.16, 0.03, 0.6));
  return out;
}
var TRAIN_ARCH = {
  balanced: {
    name: "拉吊均衡",
    speed: 7.0,
    react: 0.28,
    skill: 0.62,
    baseY: 3.55,
    err: 1.0,
    bias: {},
    weak: weakProfile(1, 1, 1, 1.25, 0.8, 0.95),
  },
  attacker: {
    name: "突击杀手",
    speed: 7.2,
    react: 0.3,
    skill: 0.6,
    baseY: 3.85,
    err: 1.1,
    bias: { smash: 1.2, dropFast: 0.8, flatClear: 0.6, net: -0.6 },
    weak: weakProfile(1.7, 1.1, 0.8, 1.1, 0.9, 0.9),
  },
  netter: {
    name: "控网抢攻",
    speed: 6.8,
    react: 0.24,
    skill: 0.66,
    baseY: 3.05,
    err: 0.95,
    bias: { net: 1.1, pushDeep: 0.7, pushFar: 0.7, netKill: 0.8, clear: -0.5 },
    weak: weakProfile(0.7, 1.0, 1.6, 1.0, 0.85, 1.0),
  },
  defender: {
    name: "防守反击",
    speed: 7.4,
    react: 0.24,
    skill: 0.7,
    baseY: 3.7,
    err: 0.65,
    bias: { lift: 0.9, clear: 0.8, drive: 0.5, smash: -0.4 },
    weak: weakProfile(1.0, 0.9, 0.85, 1.15, 0.75, 0.9),
  },
  backhand: {
    name: "反手弱",
    speed: 6.9,
    react: 0.3,
    skill: 0.55,
    baseY: 3.55,
    err: 1.05,
    bias: { clear: 0.5, dropSlow: 0.4 },
    weak: weakProfile(1.1, 1.1, 1.15, 2.0, 0.8, 0.7),
    backhandPen: 0.3,
  },
  deep: {
    name: "退深等杀",
    speed: 6.7,
    react: 0.32,
    skill: 0.58,
    baseY: 4.6,
    err: 1.0,
    bias: { lift: 0.8, clear: 0.6, smash: 0.7, net: -0.8 },
    weak: weakProfile(1.9, 1.2, 0.65, 1.0, 0.9, 0.9),
  },
  front: {
    name: "贴网压迫",
    speed: 6.9,
    react: 0.25,
    skill: 0.63,
    baseY: 2.7,
    err: 1.0,
    bias: { pushDeep: 0.9, netKill: 0.9, net: 0.6, lift: -0.6 },
    weak: weakProfile(0.65, 1.0, 1.8, 1.0, 0.9, 1.0),
  },
  novice: {
    name: "新手乱打",
    speed: 6.2,
    react: 0.42,
    skill: 0.38,
    baseY: 3.55,
    err: 1.9,
    bias: {},
    weak: weakProfile(1.5, 1.4, 1.4, 1.5, 1.2, 1.3),
    randomReply: 0.45,
  },
  pro: {
    name: "高手",
    speed: 7.5,
    react: 0.22,
    skill: 0.78,
    baseY: 3.55,
    err: 0.5,
    bias: { flatClear: 0.5, dropFast: 0.5, net: 0.4, pushFar: 0.4 },
    weak: weakProfile(0.8, 0.8, 0.8, 1.05, 0.65, 0.8),
  },
  mirror: {
    name: "镜像自对弈",
    speed: 7.0,
    react: 0.28,
    skill: 0.64,
    baseY: 3.55,
    err: 0.9,
    bias: {},
    weak: weakProfile(1, 1, 1, 1.2, 0.8, 0.95),
  },
};
var TRAIN_EASE = {
  smash: 0.1,
  netKill: 0.12,
  drive: 0.3,
  flatClear: 0.3,
  push: 0.4,
  drop: 0.45,
  net: 0.38,
  clear: 0.35,
  lift: 0.35,
  serveShort: 0.58,
  serveFlick: 0.35,
};
function sigmoidOf(x) {
  return 1 / (1 + Math.exp(-clamp(x, -30, 30)));
}
function trainSeedCounts(rng) {
  // 整局选球历史种子：配额/重复特征在训练里与实战同口径
  var mix = {
    smash: 0.2,
    flatClear: 0.06,
    clear: 0.1,
    dropFast: 0.13,
    dropSlow: 0.13,
    drive: 0.07,
    net: 0.09,
    pushDeep: 0.05,
    pushFar: 0.09,
    lift: 0.03,
    netKill: 0.05,
  };
  var total = 12 + Math.floor(rng() * 20),
    tc = {};
  Object.keys(mix).forEach(function (k) {
    tc[k] = Math.max(0, Math.round(total * mix[k] * (0.5 + rng())));
  });
  return tc;
}
function trainSampleInitial(rng, arch) {
  var A = TRAIN_ARCH[arch],
    ctx = rng() < 0.3 ? "net" : "back";
  var cpuDepth = ctx === "net" ? 0.8 + rng() * 1.5 : 2.6 + rng() * 3.4;
  var cpuX = clamp(gaussOf(rng) * 1.05, -2.4, 2.4);
  var px = clamp(gaussOf(rng), -2.4, 2.4),
    py = clamp(A.baseY + gaussOf(rng) * 0.85, 1.2, 6.2);
  var pool =
    ctx === "net"
      ? ["net", "drop", "push", "serveShort", "lift"]
      : ["clear", "lift", "drop", "net", "push", "flatClear", "drive", "smash", "serveShort"];
  var incoming = pool[Math.floor(rng() * pool.length)];
  var ease = TRAIN_EASE[incoming] || 0.45;
  if (incoming === "clear" || incoming === "lift") ease = cpuDepth < 4.7 ? 0.82 : cpuDepth < 6.0 ? 0.36 : 0.2;
  var contact = clamp(0.57 + gaussOf(rng) * 0.2, 0.08, 0.97);
  var opp = clamp(0.6 * contact + 0.4 * ease + gaussOf(rng) * 0.06, 0.03, 0.97);
  var z = ctx === "net" ? 0.7 + rng() * 1.2 : clamp(2.05 + gaussOf(rng) * 0.45, 0.8, 2.9);
  var rel = clamp(0.25 + gaussOf(rng) * 0.35, -0.8, 0.9);
  return {
    ctx: ctx,
    cpuX: cpuX,
    cpuY: -cpuDepth,
    playerX: px,
    playerY: py,
    playerVx: gaussOf(rng) * 1.2,
    playerVy: gaussOf(rng) * 1.2,
    opp: opp,
    pressure: clamp(1 - ease + gaussOf(rng) * 0.08, 0.05, 0.95),
    control: clamp(0.68 + gaussOf(rng) * 0.18, 0.1, 0.98),
    z: z,
    rel: rel,
    hand: cpuX > 0.7 && rng() < 0.5 ? "反手" : "正手",
    incomingType: incoming,
    incomingDepth: cpuDepth,
    canFlat: ctx === "back" && rel >= -0.08 && z >= 1.95 && opp >= 0.5,
    canNetKill: ctx === "net" && z >= 1.66 && rel >= -0.08,
    intercept: rng() < 0.18,
    incomingHigh: rng() < 0.1,
    netStreak: ctx === "net" ? Math.floor(rng() * 5) : 0,
    history: [],
    typeCounts: trainSeedCounts(rng),
    intent: ["拉开", "突击", "逼挑", "针对反手", "抓不到位"][Math.floor(rng() * 5)],
    intentSteps: 1 + Math.floor(rng() * 3),
    playerWeak: A.weak,
    scoreDiff: Math.floor(rng() * 9) - 4,
    rallyLen: Math.floor(rng() * 11),
    prevLane: Math.floor(rng() * 3) - 1,
    prevLand: 0.6 + rng() * 5.7,
    prevFlight: 0.4 + rng() * 1.4,
    playerLaneBias: gaussOf(rng) * 0.4,
    aiLaneBias: gaussOf(rng) * 0.4,
  };
}
function trainPlayerReply(rng, arch, o, kind, meta, qP, mirrorParams, station) {
  var A = TRAIN_ARCH[arch],
    K = AI_KINDS[kind],
    pDepth = K.land,
    pctx = pDepth <= 2.45 ? "net" : "back";
  if (arch === "mirror" && mirrorParams) {
    var mo = {
      ctx: pctx,
      cpuX: meta.landX,
      cpuY: -pDepth,
      playerX: meta.followX,
      playerY: meta.followDepth,
      playerVx: 0,
      playerVy: 0,
      opp: clamp(0.25 + 0.65 * qP, 0.03, 0.97),
      pressure: clamp(1 - qP, 0.05, 0.95),
      control: clamp(0.35 + 0.55 * qP, 0.1, 0.98),
      z: pctx === "net" ? 1.5 : 2.1,
      rel: 0.25,
      hand: "正手",
      incomingType: K.type,
      incomingDepth: pDepth,
      canFlat: pctx === "back" && qP > 0.55,
      canNetKill: pctx === "net" && qP > 0.6,
      intercept: qP > 0.75,
      incomingHigh: false,
      netStreak: o.netStreak || 0,
      history: [],
      typeCounts: {},
      intent: "拉开",
      playerWeak: [0.13, 0.13, 0.13, 0.13, 0.13, 0.13, 0.13, 0.13, 0.13],
      scoreDiff: -(o.scoreDiff || 0),
      rallyLen: o.rallyLen || 0,
      prevLane: 0,
      prevLand: 3.55,
      prevFlight: 1.0,
      playerLaneBias: 0,
    };
    var best = null,
      bs = -1e18,
      kinds = aiCandidateKinds(mo);
    kinds.forEach(function (k) {
      for (var lane = -1; lane <= 1; lane++) {
        var got = aiScoreWithParams(mirrorParams, mo, k, lane, station);
        var s = got.score + gaussOf(rng) * 0.22;
        if (s > bs) {
          bs = s;
          best = { kind: k, lane: lane, meta: got.meta };
        }
      }
    });
    var weakM = rng() < clamp(0.42 - 0.48 * qP, 0.02, 0.6);
    return {
      kind: best.kind,
      landX: best.meta.landX,
      land: AI_KINDS[best.kind].land,
      flight: best.meta.flight,
      weak: weakM,
      punishable: weakM && (AI_KINDS[best.kind].type === "net" || AI_KINDS[best.kind].type === "drop"),
    };
  }
  var cands;
  if (pctx === "net") {
    cands = [
      ["net", 1],
      ["pushDeep", 1],
      ["pushFar", 0.8],
      ["lift", 1],
    ];
    if (qP > 0.68) cands.push(["netKill", 1.4]);
    if (qP < 0.35)
      cands = [
        ["lift", 1.8],
        ["pushDeep", 0.7],
        ["net", 0.35],
      ];
  } else {
    cands = [
      ["clear", 1],
      ["dropSlow", 0.9],
      ["dropFast", 0.8],
      ["drive", 0.6],
    ];
    if (qP > 0.55) cands.push(["smash", 1.1], ["flatClear", 0.8]);
    if (qP < 0.35)
      cands = [
        ["clear", 1.7],
        ["lift", 0.8],
        ["dropSlow", 0.5],
        ["drive", 0.7],
      ];
  }
  var rk;
  if (rng() < (A.randomReply || 0)) rk = cands[Math.floor(rng() * cands.length)][0];
  else {
    var tot = 0,
      ws = cands.map(function (c) {
        var w = c[1] * Math.exp((A.bias[c[0]] || 0) * 0.7);
        tot += w;
        return w;
      });
    var r = rng() * tot;
    rk = cands[cands.length - 1][0];
    for (var i = 0; i < cands.length; i++) {
      r -= ws[i];
      if (r <= 0) {
        rk = cands[i][0];
        break;
      }
    }
  }
  var away = meta.followX > 0.25 ? -1 : meta.followX < -0.25 ? 1 : rng() < 0.5 ? -1 : 1;
  var rlane = rng() < 0.62 ? away : Math.floor(rng() * 3) - 1;
  var press = clamp(sstep(0.42, 0.92, 0.25 + 0.65 * qP) * 0.85 + 0.14, 0, 1);
  var laneMag = AI_KINDS[rk].type === "net" ? lerp(0.95, 1.85, press) : lerp(1.62, 2.34, press);
  var weak = rng() < clamp(0.45 - 0.52 * qP, 0.02, 0.65) * A.err;
  return {
    kind: rk,
    landX: rlane === 0 ? 0 : rlane * laneMag,
    land: AI_KINDS[rk].land,
    flight: AI_KINDS[rk].flight * Math.pow(Math.max(0.4, pDepth + AI_KINDS[rk].land) / 11.0, 0.18),
    weak: weak,
    punishable: weak && ["net", "drop", "push"].indexOf(AI_KINDS[rk].type) >= 0,
  };
}
function trainTransition(rng, arch, o, kind, lane, meta0, station, mirrorParams, strength) {
  var A = TRAIN_ARCH[arch],
    K = AI_KINDS[kind],
    meta = Object.assign({}, meta0);
  if (K.attack > 0)
    meta.flight =
      kind === "smash" || kind === "netKill"
        ? meta.flight / (0.72 + 0.38 * o.opp)
        : meta.flight / (0.85 + 0.22 * o.opp);
  var faultP = clamp(
    meta.risk * 0.62 * strength.faultMul * (1.25 - 0.55 * o.opp) * (lane !== 0 ? 1.15 : 0.8),
    0.003,
    0.22,
  );
  if (K.type === "net") faultP += Math.max(0, 0.5 - o.control) * 0.1;
  if (rng() < faultP) return { reward: -1, next: null, win: false };
  var landX = meta.landX + gaussOf(rng) * (0.1 + 0.64 * meta.risk);
  var landDepth = clamp(K.land + gaussOf(rng) * 0.16, 0.25, 6.9);
  if ((Math.abs(landX) > 2.59 || landDepth > 6.7) && rng() < 0.82)
    return { reward: -1, next: null, win: false };
  /* 对手会适应：AI 长期不打深球就压网前等吊/放，长期打一边就提前偏站。
     没有这一层，训练会钻空子训成只吊不拉、只压一边，实战被真人一眼看穿。 */
  var tc0 = o.typeCounts || {},
    tot0 = 0;
  for (var tk0 in tc0) tot0 += tc0[tk0];
  var deepShare0 =
    tot0 >= 4
      ? ((tc0.clear || 0) + (tc0.flatClear || 0) + (tc0.lift || 0) + (tc0.pushDeep || 0)) / tot0
      : 0.25;
  var campFront = clamp(0.25 - deepShare0, 0, 0.25) * 3.2;
  var px = o.playerX + o.playerVx * 0.18 + (o.aiLaneBias || 0) * 0.55;
  var py = Math.max(0.9, o.playerY + o.playerVy * 0.18 - campFront);
  var dist = dist2(px, py, landX, landDepth + 0.3);
  var fastKind = kind === "smash" || kind === "netKill" || kind === "dropFast";
  var need =
    A.react * (fastKind ? 0.68 : 1) +
    travelTime(Math.max(0, dist - (fastKind ? 1.38 : 1.25)), A.speed, motionConfig.MOVE_ACCEL); // 对手启动加速度与实战同78（原型移速仍分档，那是对手类型不是腿模）
  var slack = meta.flight - need;
  var backhandPen = (A.backhandPen || 0.12) * clamp((-landX - 0.7) / 1.4, 0, 1);
  var qP = clamp(
    0.6 +
      0.8 * slack -
      0.34 * (1 - K.ease - (1 - o.opp) * 0.3 * K.attack) -
      backhandPen +
      (A.skill - 0.62) * 0.55 -
      Math.max(0, o.rallyLen - 16) * 0.006 +
      gaussOf(rng) * 0.09,
    0,
    1,
  );
  var pWin = slack < 0.05 ? sigmoidOf(-(slack + 0.1) * 6.0) * (0.34 + 0.34 * K.attack) : 0;
  if (rng() < pWin) return { reward: 1, next: null, win: true };
  if (slack < -0.48 && rng() < 0.8) return { reward: 1, next: null, win: true };
  var rep = trainPlayerReply(rng, arch, o, kind, meta, qP, mirrorParams, station);
  var RK = AI_KINDS[rep.kind];
  if (rng() < clamp((RK.risk + Math.max(0, 0.45 - qP) * 0.16) * A.err, 0.004, 0.35))
    return { reward: 1, next: null, win: true };
  var rlx = rep.landX + gaussOf(rng) * 0.12,
    rland = clamp(rep.land + gaussOf(rng) * 0.16, 0.25, 6.9);
  if ((Math.abs(rlx) > 2.59 || rland > 6.7) && rng() < 0.85) return { reward: 1, next: null, win: true };
  var cpuX = o.cpuX,
    cpuDepth = Math.abs(o.cpuY);
  var tFollow = Math.max(0, meta.flight - (SHOT_DEFS[K.type].recover || 0.35) * 0.55);
  var dFollow = dist2(cpuX, cpuDepth, meta.followX, meta.followDepth);
  var step = Math.min(dFollow, strength.cpuSpeed * tFollow * 0.92);
  if (dFollow > 0.01) {
    cpuX += ((meta.followX - cpuX) / dFollow) * step;
    cpuDepth += ((meta.followDepth - cpuDepth) / dFollow) * step;
  }
  var ix = rlx,
    idepth = clamp(rland - 0.28, 0.4, 6.55);
  var distC = dist2(cpuX, cpuDepth, ix, idepth);
  var fastRep = rep.kind === "smash" || rep.kind === "netKill" || rep.kind === "dropFast";
  var needC =
    strength.reactAi * (fastRep ? 0.58 : 1) +
    travelTime(Math.max(0, distC - (fastRep ? 1.56 : 1.42)), strength.cpuSpeed, motionConfig.MOVE_ACCEL); // 与实战同口径：同常速同启动，侧身椭圆判定平均够球约1.42m/架拍约1.56m
  var slackC = rep.flight - needC;
  var ease = TRAIN_EASE[RK.type] || 0.45;
  if (RK.type === "clear" || RK.type === "lift") ease = rland < 4.7 ? 0.82 : rland < 6.0 ? 0.36 : 0.2;
  if (rep.punishable) ease = 0.88;
  else if (rep.weak) ease = Math.min(0.85, ease + 0.28);
  var contactC = clamp(
    0.6 + 0.75 * slackC - 0.1 * Math.max(0, distC - 1.2) + gaussOf(rng) * 0.09,
    0.05,
    0.97,
  );
  if (kind === "smash") contactC = clamp(contactC - 0.09, 0.05, 0.97); // 重杀落地恢复/重心代价：被挡回来下一拍先吃亏，不能无脑连杀
  var oppNext = clamp(
    0.6 * contactC + 0.4 * ease + gaussOf(rng) * 0.05 - (kind === "smash" ? 0.05 : 0),
    0.03,
    0.97,
  );
  var pLose = slackC < 0.05 ? sigmoidOf(-(slackC + 0.08) * 6.0) * (0.34 + 0.34 * RK.attack) : 0;
  if (rng() < pLose) return { reward: -1, next: null, win: false };
  if (slackC < -0.48 && rng() < 0.8) return { reward: -1, next: null, win: false };
  var ctxNext = idepth <= 2.45 ? "net" : "back";
  var zNext =
    ctxNext === "net" ? 0.7 + rng() * 1.2 : clamp(1.55 + 0.75 * contactC + gaussOf(rng) * 0.18, 0.8, 2.9);
  if (rep.punishable) zNext = Math.max(zNext, 1.85);
  var relNext = clamp(0.28 + gaussOf(rng) * 0.3 + 0.25 * slackC, -0.8, 0.9);
  var hist = o.history.concat([kind]).slice(-8),
    tc = Object.assign({}, o.typeCounts);
  tc[kind] = (tc[kind] || 0) + 1;
  var pmove = clamp(rep.flight * 0.75, 0, 1);
  var npx = lerp(landX, clamp(rlx * 0.35, -1.15, 1.15), pmove * 0.7) + gaussOf(rng) * 0.12;
  var npy = Math.max(0.9, lerp(landDepth, RK.base, pmove * 0.7) - campFront * 0.6) + gaussOf(rng) * 0.12;
  var steps = (o.intentSteps || 1) - 1,
    intent = o.intent || "拉开";
  var stretched = Math.abs(npx) > 1.15 || npy > 5.3 || npy < 1.6 || qP < 0.35;
  if (steps <= 0 || (stretched && intent !== "突击")) {
    intent = stretched ? "突击" : npx > 0.55 ? "针对反手" : ctxNext === "net" ? "逼挑" : "拉开";
    steps = intent === "突击" ? 1 : intent === "拉开" ? 3 : 2;
  }
  var next = {
    ctx: ctxNext,
    cpuX: clamp(ix + gaussOf(rng) * 0.1, -2.6, 2.6),
    cpuY: -clamp(idepth, 0.4, 6.55),
    playerX: clamp(npx, -2.6, 2.6),
    playerY: clamp(npy, 0.6, 6.4),
    playerVx: gaussOf(rng),
    playerVy: gaussOf(rng),
    opp: oppNext,
    pressure: clamp(1 - ease + gaussOf(rng) * 0.07, 0.05, 0.95),
    control: clamp(
      0.45 + 0.45 * contactC - (ctxNext === "net" && zNext < 1.0 ? 0.18 : 0) + gaussOf(rng) * 0.07,
      0.08,
      0.98,
    ),
    z: zNext,
    rel: relNext,
    hand: ix > 0.8 && rng() < 0.45 ? "反手" : "正手",
    incomingType: RK.type,
    incomingDepth: rland,
    incomingVariant: RK.variant || null,
    incomingNetRoll: RK.type === "net" && rng() < 0.06,
    canFlat: ctxNext === "back" && relNext >= -0.08 && zNext >= 1.95 && oppNext >= 0.5,
    canNetKill: ctxNext === "net" && zNext >= 1.66 && relNext >= -0.08,
    intercept: rep.punishable || (slackC > 0.18 && zNext >= 1.85),
    incomingHigh: !!rep.punishable,
    netStreak: RK.type === "net" ? (o.netStreak || 0) + 1 : 0,
    history: hist,
    typeCounts: tc,
    intent: intent,
    intentSteps: steps,
    playerWeak: A.weak,
    scoreDiff: o.scoreDiff,
    rallyLen: o.rallyLen + 2,
    prevLane: lane,
    prevLand: K.land,
    prevFlight: meta.flight,
    playerLaneBias: o.playerLaneBias || 0,
    aiLaneBias: 0.82 * (o.aiLaneBias || 0) + 0.18 * lane,
  };
  return { reward: 0.1 * (oppNext - o.opp), next: next, win: null };
}
var TRAIN_NV = 9,
  TRAIN_NP = AI_FEATURES.length + AI_KIND_ORDER.length;
function trainValueFeats(o) {
  return [
    1,
    o.opp - 0.55,
    o.pressure - 0.4,
    o.control - 0.6,
    clamp(dist2(o.playerX, o.playerY, 0, 3.55) / 3.1, 0, 1) -
      clamp(dist2(o.cpuX, Math.abs(o.cpuY), 0, 3.55) / 3.1, 0, 1),
    clamp(o.scoreDiff || 0, -6, 6) / 6,
    (o.rallyLen || 0) / 24,
    o.ctx === "net" ? 1 : 0,
    o.z - 1.8,
  ];
}
function trainRally(rng, arch, T, temp, lrA, lrV) {
  var o = trainSampleInitial(rng, arch),
    eA = new Array(TRAIN_NP).fill(0),
    eV = new Array(TRAIN_NV).fill(0);
  var gamma = 0.98,
    lam = 0.8,
    shots = 0;
  for (var step = 0; step < 40; step++) {
    var kinds = aiCandidateKinds(o),
      scored = [];
    kinds.forEach(function (k) {
      for (var lane = -1; lane <= 1; lane++) {
        var got = aiScoreWithParams(T.params, o, k, lane, T.station);
        scored.push({ kind: k, lane: lane, score: got.score, f: got.f, meta: got.meta });
      }
    });
    var mx = Math.max.apply(
      null,
      scored.map(function (s) {
        return s.score;
      }),
    );
    var exps = scored.map(function (s) {
      return Math.exp((s.score - mx) / temp);
    });
    var Z = exps.reduce(function (a, b) {
      return a + b;
    }, 0);
    var probs = exps.map(function (e) {
      return e / Z;
    });
    var r = rng(),
      idx = 0,
      acc = 0;
    for (var i = 0; i < probs.length; i++) {
      acc += probs[i];
      if (r <= acc) {
        idx = i;
        break;
      }
    }
    var pick = scored[idx];
    T.dist[pick.kind] = (T.dist[pick.kind] || 0) + 1;
    var ef = new Array(AI_FEATURES.length).fill(0),
      eb = new Array(AI_KIND_ORDER.length).fill(0);
    scored.forEach(function (s, j) {
      for (var i2 = 0; i2 < AI_FEATURES.length; i2++) ef[i2] += probs[j] * s.f[i2];
      eb[AI_KIND_ORDER.indexOf(s.kind)] += probs[j];
    });
    var grad = [];
    for (var i3 = 0; i3 < AI_FEATURES.length; i3++) grad.push((pick.f[i3] - ef[i3]) / temp);
    AI_KIND_ORDER.forEach(function (k, j) {
      grad.push(((k === pick.kind ? 1 : 0) - eb[j]) / temp);
    });
    var vf = trainValueFeats(o),
      V = 0;
    for (var i4 = 0; i4 < TRAIN_NV; i4++) V += T.critic[i4] * vf[i4];
    var tr = trainTransition(
      rng,
      arch,
      o,
      pick.kind,
      pick.lane,
      pick.meta,
      T.station,
      T.mirror,
      T.strengthDef,
    );
    shots++;
    var delta;
    if (!tr.next) delta = clamp(tr.reward - V, -1.6, 1.6);
    else {
      var vfn = trainValueFeats(tr.next),
        Vn = 0;
      for (var i5 = 0; i5 < TRAIN_NV; i5++) Vn += T.critic[i5] * vfn[i5];
      delta = clamp(tr.reward + gamma * Vn - V, -1.6, 1.6);
    }
    for (var i6 = 0; i6 < TRAIN_NP; i6++) eA[i6] = gamma * lam * eA[i6] + grad[i6];
    for (var i7 = 0; i7 < TRAIN_NV; i7++) eV[i7] = gamma * lam * eV[i7] + vf[i7];
    for (var i8 = 0; i8 < TRAIN_NP; i8++) {
      var cap = i8 < AI_FEATURES.length ? 2.4 : 0.95;
      T.params[i8] = clamp(
        T.params[i8] + lrA * (delta * eA[i8] - 0.25 * (T.params[i8] - T.prior[i8])),
        -cap,
        cap,
      );
    }
    for (var i9 = 0; i9 < TRAIN_NV; i9++) T.critic[i9] = clamp(T.critic[i9] + lrV * delta * eV[i9], -3, 3);
    if (!tr.next) return { win: tr.win, shots: shots };
    o = tr.next;
  }
  return { win: rng() < 0.5, shots: shots };
}
function trainEvalRally(rng, arch, params, station, strengthDef) {
  var o = trainSampleInitial(rng, arch);
  for (var step = 0; step < 40; step++) {
    var kinds = aiCandidateKinds(o),
      best = null,
      bs = -1e18;
    kinds.forEach(function (k) {
      for (var lane = -1; lane <= 1; lane++) {
        var got = aiScoreWithParams(params, o, k, lane, station);
        if (got.score > bs) {
          bs = got.score;
          best = { kind: k, lane: lane, meta: got.meta };
        }
      }
    });
    var tr = trainTransition(
      rng,
      arch,
      o,
      best.kind,
      best.lane,
      best.meta,
      station,
      aiStylePriorParams("rallyAttack"),
      strengthDef,
    );
    if (!tr.next) return tr.win;
    o = tr.next;
  }
  return rng() < 0.5;
}
function trainBenchmark(params, station, strengthDef, ralliesPerArch, seed) {
  var res = {},
    sum = 0,
    archs = Object.keys(TRAIN_ARCH);
  archs.forEach(function (arch, ai) {
    var rng = mulberry32((seed || 12345) + ai * 10007),
      wins = 0;
    for (var i = 0; i < ralliesPerArch; i++)
      if (trainEvalRally(rng, arch, params, station, strengthDef)) wins++;
    res[arch] = wins / ralliesPerArch;
    sum += res[arch];
  });
  res._avg = sum / archs.length;
  return res;
}

export { TRAIN_ARCH, TRAIN_NV, gaussOf, mulberry32, trainBenchmark, trainRally };
