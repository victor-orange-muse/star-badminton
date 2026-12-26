import { travelTime } from "./defense.js";
import { rookieChoice } from "./rookie.js";
import { aiSpeedNow, rookieMatch } from "./difficulty.js";
import { AI_FEATURES, AI_KINDS, AI_KIND_ORDER, AI_POLICY_W, profile } from "./profile.js";
import { motionConfig } from "../config/defaults.js";
import { SHOT_DEFS } from "../config/shotTypes.js";
import { clamp, dist2, lerp, randn, sstep } from "../math.js";
import { aiTactic } from "../state.js";

function aiCandidateKinds(o) {
  var list = [];
  var opp = o.opp !== undefined ? o.opp : 0.62;
  if (o.ctx === "net") {
    if (o.canNetKill) list.push("netKill");
    list.push("net", "pushDeep", "pushFar", "lift");
  } else {
    var lowBack = o.z < 1.3 || o.rel < -0.3;
    if (!lowBack && o.z >= 1.82 && o.rel >= -0.12 && o.hand !== "反手" && opp >= 0.42) list.push("smash");
    if (o.canFlat) list.push("flatClear");
    list.push("clear");
    if (opp >= 0.36 && !lowBack) list.push("dropFast"); // 软压要身位,被动不硬压
    if (opp >= 0.42 || (o.playerY !== undefined && o.playerY > 4.2) || lowBack) list.push("dropSlow");
    if (lowBack || o.incomingType === "smash" || o.hand === "反手" || opp < 0.45) list.push("drive");
  }
  return list;
}
function aiCandidateTypes(o) {
  return aiCandidateKinds(o).map(function (k) {
    return AI_KINDS[k].type;
  });
}
function playerWeakRates() {
  // 9区弱回球率(平滑),选球特征用
  var rates = [];
  for (var i = 0; i < 9; i++)
    rates.push(((aiTactic.playerWeak[i] || 0) + 0.8) / ((aiTactic.playerZoneN[i] || 0) + 6));
  return rates;
}
/* 候选特征（游戏选球与训练器共用同一份，训练出的权重直接生效）：
   返回 24 维特征 + 硬规则修正（配额/机会球等安全网，不参与学习）+ 落点元信息 */
function aiCandidateFeatures(o, kind, lane, station) {
  station = station || profile.aiStation;
  var K = AI_KINDS[kind],
    type = K.type,
    def = SHOT_DEFS[type];
  var px = o.playerX !== undefined ? o.playerX : 0;
  var py = o.playerY !== undefined ? o.playerY : o.playerFront ? 2.2 : o.playerBack ? 5.4 : 3.55;
  var pvx = o.playerVx || 0,
    pvy = o.playerVy || 0;
  var cpuX = o.cpuX || 0,
    cpuDepth = Math.abs(o.cpuY !== undefined ? o.cpuY : -3.8);
  var intent = o.intent !== undefined ? o.intent : aiTactic.intent;
  var intentKind = intent ? (typeof intent === "string" ? intent : intent.kind) : null;
  var opp = o.opp !== undefined ? o.opp : 0.62,
    pressure = o.pressure !== undefined ? o.pressure : 0.35,
    control = o.control !== undefined ? o.control : 0.7;
  var attackOpp =
    o.intercept ||
    o.incomingHigh ||
    (o.z >= 2.05 && cpuDepth <= 4.7 && o.rel > -0.05 && (o.incomingDepth || 9) < 5.2);
  var projX = px + pvx * 0.22,
    projY = py + pvy * 0.22;
  var pressEst = clamp(sstep(0.42, 0.92, opp) * 0.85 + 0.14, 0, 1);
  var cpuSideProx = sstep(0.18, 1.85, Math.abs(cpuX));
  if (lane !== 0 && Math.abs(cpuX) > 0.18 && Math.sign(lane) === Math.sign(cpuX))
    pressEst = clamp(pressEst + cpuSideProx * 0.62, 0, 1);
  else if (lane !== 0 && Math.abs(cpuX) > 0.55) pressEst = clamp(pressEst - cpuSideProx * 0.14, 0, 1);
  var laneMagEst = type === "net" ? lerp(0.95, 1.85, pressEst) : lerp(1.62, 2.34, pressEst);
  var landX = lane === 0 ? 0 : lane * laneMagEst;
  var flight =
    K.flight *
    Math.pow(Math.max(0.4, cpuDepth + K.land) / 11.0, 0.18) *
    (1 + (0.05 * Math.abs(landX - cpuX)) / 4.0);
  var dist = dist2(projX, projY, landX, K.land + 0.3);
  var need =
    0.4 +
    travelTime(
      Math.max(0, dist - motionConfig.params.hitRadius * 0.8),
      motionConfig.params.playerSpeed,
      motionConfig.PLAYER_ACCEL,
    );
  var slack = flight - need;
  var risk =
    K.risk +
    Math.max(0, laneMagEst - 2.05) * 0.1 +
    (1 - opp) * 0.07 * K.attack +
    (type === "net" && control < 0.45 ? 0.05 : 0) +
    (type === "net" ? (o.netStreak || 0) * 0.008 : 0);
  var followDepth = K.base + (K.land < 2.4 ? station[1] : station[0]);
  var followX = clamp(landX * 0.35 + station[2] * (o.playerLaneBias || 0) * 0.3, -1.15, 1.15);
  var recNeed =
    (def.recover || 0.35) +
    travelTime(dist2(cpuX, cpuDepth, followX, followDepth), aiSpeedNow(), motionConfig.AI_ACCEL);
  var recSlack = clamp(flight + 0.35 - recNeed, -0.6, 1.2);
  var oppFit = K.attack * (opp - 0.55) + (1 - K.attack) * (0.55 - opp) * 0.8;
  var fit = 0;
  if (intentKind === "拉开" || intentKind === "调动" || intentKind === "open") {
    if (type === "clear" || type === "drop") fit += 0.55;
    if (type === "smash" && !attackOpp) fit -= 0.4;
    if (lane !== 0 && Math.sign(lane) !== Math.sign(px || lane)) fit += 0.65;
    if ((py > 4.4 && K.land < 2.2) || (py < 2.9 && K.land > 5.0)) fit += 0.8;
  } else if (intentKind === "突击" || intentKind === "attack") {
    if (type === "smash" || type === "flatClear") fit += 0.85;
    if (type === "drop" || type === "push") fit += 0.45;
    if (type === "clear" || type === "lift") fit -= 0.65;
    if (lane !== 0 && Math.sign(lane) !== Math.sign(px || lane)) fit += 0.7;
    if (slack < 0.3) fit += 0.5;
  } else if (intentKind === "逼挑" || intentKind === "forceLift") {
    if (type === "net" || type === "drop") fit += 0.9;
    if (type === "push") fit += 0.45;
    if ((type === "smash" || type === "flatClear") && attackOpp) fit += 0.5;
  } else if (intentKind === "针对反手" || intentKind === "backhand") {
    if (landX < px - 0.75) fit += 1.05;
    if (type === "drop" || type === "net") fit += 0.3;
  } else if (intentKind === "抓不到位" || intentKind === "punish") {
    if ((type === "smash" || type === "flatClear" || type === "push" || type === "netKill") && slack < 0.3)
      fit += 0.85;
    if (lane !== 0 && Math.abs(landX - px) > 1.6) fit += 0.45;
  }
  if (o.incomingVariant === "farBlock") {
    if (type === "net") fit -= 1.35;
    else if (kind === "pushDeep") fit += 0.45;
    else if (type === "lift") fit += 0.55;
  }
  if (o.incomingNetRoll) {
    if (type === "net") fit -= 2.1;
    else if (type === "lift") fit += 1.15;
    else if (kind === "pushDeep") fit += 0.4;
  }
  var zone = (K.land < 2 ? 0 : K.land < 4.4 ? 1 : 2) * 3 + (landX < -0.85 ? 0 : landX > 0.85 ? 2 : 1);
  var weakRates = o.playerWeak || null;
  var weakRate = weakRates ? weakRates[zone] || 0.13 : 0.13;
  var backhand = clamp((-landX - 0.8) / 1.5, 0, 1) * (K.land > 3.5 ? 1 : 0.4);
  var contactDiff = clamp((1 - K.ease) * 0.7 + backhand * 0.5, 0, 1);
  var history = o.history || aiTactic.history || [];
  var typeCounts = o.typeCounts || aiTactic.typeCounts || {};
  var totalTyped = 0;
  for (var tk in typeCounts) totalTyped += typeCounts[tk];
  var lastKind = history.length ? history[history.length - 1] : null;
  var recentCount = 0;
  for (var hi = Math.max(0, history.length - 3); hi < history.length; hi++)
    if (history[hi] === kind || history[hi] === type) recentCount++;
  var share = totalTyped >= 4 ? (typeCounts[kind] || typeCounts[type] || 0) / totalTyped : 0;
  /* 下一拍预估：对手回球弱的概率 + 自己下一拍主动程度 + 跟进站位是否对路。
   这是选球从「这一拍难不难接」升级到「运营整回合」的关键三维。 */
  var pWeak = clamp(0.55 - 0.85 * slack - 0.35 * K.ease + 0.25 * contactDiff + weakRate * 0.5, 0.02, 0.92);
  var idealFollow = K.land < 1.2 ? 2.45 : K.land < 3.2 ? 2.75 : 3.55;
  var followAdv = clamp(1 - Math.abs(followDepth - idealFollow) / 2.2, 0, 1);
  var nextOppEst = clamp(
    0.42 + 0.38 * pWeak + 0.22 * recSlack + 0.18 * (followAdv - 0.5) - 0.2 * risk,
    0.03,
    0.97,
  );
  var prevLane = o.prevLane || 0,
    prevLand = o.prevLand !== undefined ? o.prevLand : 3.55,
    prevFlight = o.prevFlight !== undefined ? o.prevFlight : 1.0;
  var laneChange = prevLane === 0 || lane === 0 ? 0.15 : lane !== prevLane ? 1.0 : -0.45;
  var setupChange = clamp(
    0.65 * laneChange + 0.55 * Math.min(Math.abs(K.land - prevLand) / 5.0, 1) - 0.18,
    -0.6,
    1.0,
  );
  var tempoChange = clamp(Math.abs(flight - prevFlight) / 1.1, 0, 1) * (0.4 + 0.6 * opp);
  var crossCost =
    lane !== 0 && Math.abs(cpuX) > 0.5 && Math.sign(lane) !== Math.sign(cpuX)
      ? -Math.abs(landX - cpuX) / 5.0
      : 0;
  var sd = clamp(o.scoreDiff || 0, -6, 6) / 6;
  var scorePress = K.attack * -sd + (1 - K.attack) * sd * 0.6;
  var rallyFinish =
    K.attack * clamp(((o.rallyLen || 0) - 8) / 14, 0, 1) -
    (1 - K.attack) * clamp(((o.rallyLen || 0) - 14) / 20, 0, 0.5);
  var edgePress = lane !== 0 ? pressEst * (opp - 0.5) * 2 : -0.2 * (opp - 0.5);
  var controlFit =
    type === "net"
      ? (control - 0.55) * 1.6
      : type === "lift"
        ? (0.55 - control) * 1.1
        : kind === "dropSlow"
          ? (control - 0.5) * 0.8
          : 0;
  var f = [
    1,
    -clamp(slack, -0.45, 0.8),
    Math.min(dist, 3.5) / 3.5,
    Math.abs(landX - px) / 2.6,
    Math.min(Math.abs(K.land - py) / 4.5, 0.75),
    clamp(-(pvx * (landX - px) + pvy * (K.land - py)), 0, 4) / 4,
    -risk * 4,
    recSlack,
    oppFit,
    fit,
    -((lastKind === kind || lastKind === type ? 1 : 0) + 0.35 * recentCount),
    -Math.max(0, share - 0.3) * 3,
    weakRate,
    contactDiff,
    nextOppEst - 0.55,
    pWeak,
    followAdv - 0.5,
    setupChange,
    tempoChange,
    crossCost,
    scorePress,
    rallyFinish,
    edgePress,
    controlFit,
  ];
  var deepShare =
    totalTyped >= 4
      ? ((typeCounts.clear || 0) +
          (typeCounts.flatClear || 0) +
          (typeCounts.lift || 0) +
          (typeCounts.pushDeep || 0)) /
        totalTyped
      : 0.25;
  var hard =
    (lane === 0 ? 0.6 : 0) -
    (lane !== 0 && opp < 0.45 ? (0.45 - opp) * 0.8 : 0) + // 被动还压边线=送出界，先回中路/直线保命
    ((kind === "clear" || kind === "flatClear" || kind === "lift" || kind === "pushDeep") && deepShare < 0.24
      ? (2.2 * (0.24 - deepShare)) / 0.24
      : 0) - // 深球配额：长期不打后场对手就敢压网前，拉吊深度不能断
    (kind === "smash" && share > 0.2 ? (share - 0.2) * 8.0 : 0) - // 杀球配额：拉吊突击不是见球就杀，连杀被挡回下一拍先吃亏
    (kind === "netKill" && share > 0.08 ? (share - 0.08) * 4.0 : 0) -
    Math.max(0, share - (kind === "flatClear" ? 0.18 : 0.32)) * (kind === "flatClear" ? 3.5 : 2.2) +
    (kind === "smash" && attackOpp ? 0.45 : kind === "smash" && opp >= 0.6 && o.z >= 2.2 ? 0.3 : 0) +
    (kind === "netKill" && o.incomingHigh ? 0.3 : 0) +
    (kind === "drive" && pressure >= 0.62 ? 0.25 : 0) +
    (kind === "pushFar" && py > 4.6 ? -0.55 : 0) +
    (kind === "pushDeep" && py > 4.6 ? 0.22 : 0) +
    (type === "net" && py > 4.6 ? 0.18 : 0) +
    (kind === "dropSlow" && py < 2.9 ? -0.35 : 0);
  return {
    f: f,
    hard: hard,
    meta: {
      landX: landX,
      land: K.land,
      flight: flight,
      slack: slack,
      risk: risk,
      dist: dist,
      followDepth: followDepth,
      followX: followX,
      pWeak: pWeak,
      press: pressEst,
      zone: zone,
      share: share,
    },
  };
}
function aiScoreWithParams(params, o, kind, lane, station) {
  var got = aiCandidateFeatures(o, kind, lane, station),
    s = got.hard + params[AI_FEATURES.length + AI_KIND_ORDER.indexOf(kind)];
  for (var i = 0; i < AI_FEATURES.length; i++) s += params[i] * got.f[i];
  return { score: s, f: got.f, meta: got.meta };
}
function chooseCpuShot(o) {
  o = o || {};
  if (rookieMatch()) return rookieChoice(o);
  var intent = o.intent !== undefined ? o.intent : aiTactic.intent;
  var intentKind = intent ? (typeof intent === "string" ? intent : intent.kind) : null;
  var best = null,
    bestScore = -1e9,
    kinds = aiCandidateKinds(o);
  for (var ki = 0; ki < kinds.length; ki++) {
    var kind = kinds[ki],
      K = AI_KINDS[kind];
    for (var lane = -1; lane <= 1; lane++) {
      var got = aiCandidateFeatures(o, kind, lane, profile.aiStation);
      var score = got.hard + K.bias;
      for (var i = 0; i < AI_FEATURES.length; i++) score += AI_POLICY_W[AI_FEATURES[i]] * got.f[i];
      // Prefer a real opening to a full swing from deep behind the shuttle.
      if (o.cpuY !== undefined && o.playerY !== undefined) {
        const run = Math.hypot(o.playerVx || 0, o.playerVy || 0);
        const open = sstep(0.9, 4.6, run),
          deep = sstep(4.75, 6.04, Math.abs(o.cpuY));
        const early = sstep(2.4, 3.04, o.z || 0) * (1 - deep);
        if (kind === "smash") score += 0.68 * open + 0.64 * early - 0.92 * deep * (1 - 0.63 * open);
        if (kind === "dropSlow") score += 0.38 * deep * sstep(3.8, 5.6, o.playerY);
        if (kind === "flatClear") score += 0.52 * deep * (1 - sstep(2.9, 4.6, o.playerY));
      }
      if (kind === "pushDeep") {
        const cover =
          sstep(2.2, 4.1, o.playerY) * (1 - sstep(0.4, 1.55, Math.abs(got.meta.landX - o.playerX)));
        score += 0.45 * sstep(1.32, 1.76, o.z) - 1.28 * cover - 1.05 * sstep(1.28, 0.68, o.z);
      }
      if (o.ctx === "net") {
        const low = sstep(1.51, 0.79, o.z),
          crowd = sstep(4.38, 2.2, o.playerY),
          tight = o.incomingType === "net";
        if (kind === "lift") score += 0.06 + low * 0.85 + crowd * 0.38 + (tight ? 0.37 : 0);
        if (kind === "pushDeep")
          score -=
            2.3 * sstep(0.68, 1.28, (1.57 - o.z) / Math.max(0.05, Math.abs(o.cpuY) - o.rel)) +
            low * 0.59 +
            (tight ? 0.32 : 0);
        if (kind === "pushFar") score -= 0.24 + 0.53 * low + (tight ? 0.91 : 0);
        if (kind === "net") score += o.incomingType === "drop" ? 0.68 + 0.42 * (1 - crowd) : 0.26;
      }
      if (o.ctx === "back" && o.z > 1.8) {
        const defended = o.playerY > 2.8 && Math.hypot(o.playerVx || 0, o.playerVy || 0) < 2.65;
        const last = (o.history || []).slice(-4);
        const loop = last.filter((h) => h === kind).length;
        if (kind === "smash" && o.incomingType === "lift" && Math.abs(o.cpuY) > 5.1) {
          score -= 0.09 + 0.08 * Number(defended) + 0.13 * loop;
        }
        if (kind === "clear" && o.incomingType === "lift" && o.playerY < 4.25) score += 0.23;
        if (kind === "dropSlow" && defended) score += 0.02;
        if (kind === "flatClear" && o.playerY > 3.25) score -= 0.24;
        if (loop > 1 && kind !== "smash") score -= 0.29 * loop;

        if (kind === "dropSlow") score -= 0.15 + 0.36 * sstep(4, 2.6, o.playerY);
        if (kind === "clear") score += 0.69 + 0.36 * sstep(4.6, 2.7, o.playerY);
        if (kind === "flatClear") score += 0.28 + 0.34 * sstep(4, 2.6, o.playerY);
      }
      // Avoid repeatedly offering the same return to the same reply.
      const recent36 = (o.history || []).slice(-4);
      if (o.canNetKill && kind === "netKill" && o.incomingType === "drop") score += 0.62;
      if (kind === "dropFast" && o.incomingType === "lift" && recent36.includes("dropFast")) score -= 0.38;
      if (
        o.ctx === "back" &&
        o.incomingType === "lift" &&
        recent36.filter((x) => x === "dropFast" || x === "dropSlow").length >= 2
      ) {
        const moving = Math.hypot(o.playerVx || 0, o.playerVy || 0);
        if (kind === "smash") score += 0.29 + 0.21 * sstep(0.7, 3.4, moving);
        if (kind === "flatClear" && o.playerY < 3.35) score += 0.42;
      }

      if (recent36.length >= 2 && recent36[recent36.length - 2] === kind && recent36.at(-1) !== kind) {
        score -= 0.38 + (recent36[0] === kind ? 0.32 : 0);
      }
      score += randn() * profile.aiNoise; // 其余四档按强度加入探索噪声
      if (score > bestScore) {
        bestScore = score;
        best = {
          type: K.type,
          kind: kind,
          variant: K.variant || null,
          lane: lane,
          score: score,
          slack: got.meta.slack,
          flight: got.meta.flight,
          intent: intentKind,
        };
      }
    }
  }
  return (
    best || {
      type: "clear",
      kind: "clear",
      variant: null,
      lane: 0,
      score: 0,
      slack: 0,
      flight: 1,
      intent: intentKind,
    }
  );
}
function chooseCpuShotType(o) {
  var picked = chooseCpuShot(o).type;
  if (picked === "flatClear" && !o.canFlat) return o.ctx === "net" ? "push" : o.intercept ? "drop" : "clear";
  return picked;
}

export { aiCandidateKinds, aiScoreWithParams, chooseCpuShot, chooseCpuShotType, playerWeakRates };
