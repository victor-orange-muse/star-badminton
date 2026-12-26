import { defend35 } from "./ai/defense.js";
import { COURT, TUNING, motionConfig } from "./config/defaults.js";
import { clamp, dist2, sstep } from "./math.js";
import {
  effReachOf,
  jumpHeightOf,
  postureOf,
  reachEllipse,
  reachMulOf,
  reachOf,
  reachTolOf,
  step372,
} from "./movement.js";
import { isPush36 } from "./physics/solver.js";
import { trajectoryPoint } from "./physics/trajectory.js";
import { ball, gameState, netDuel, player } from "./state.js";

// Depth is in metres from the net. Correlated symptoms must not stack.
function flatDepth33(c, aim = 0) {
  if (c.push37) {
    const low = sstep(1.99, 0.52, c.z),
      late = sstep(0.03, -1.25, c.rel),
      wide = sstep(0.91, 1.8, Math.abs(c.dx));
    const base = 6.31,
      delta = aim > 0 ? 0.11 : aim < 0 ? -0.52 : 0;
    const penalty =
      Math.max(
        0.36 * low + 0.51 * late + 0.55 * sstep(0.62, 0.12, c.z),
        0.98 * late + 0.37 * wide,
        0.69 * wide + 0.29 * low,
      ) + (c.wing34?.deep ? 0.14 : 0);
    return {
      base,
      delta,
      aim,
      depth: base + delta - penalty,
      penalty,
      reason: penalty > 0.26 ? (low > late ? "低点平高" : "身后平高") : "",
    };
  }
  if (c.wing34?.deep || c.handDetail === "极限头顶") return depth34(c, aim);
  const height = c.z - (c.jumpH || 0) * 0.35,
    reach = Math.abs(c.dx || 0);
  const costs = [
    [0.29 * sstep(1.95, 0.65, height) + 0.89 * sstep(0.72, 0.15, height), "击球点低"],
    [1.8 * sstep(0.03, -1.19, c.rel), "球已过身"],
    [1.49 * sstep(0.84, 1.63, reach), "横向伸拍"],
    [1.32 * sstep(0.74, 0.3, c.balance ?? 1), "重心未稳"],
    [0.49 * sstep(0.64, 0.2, c.score ?? 0.8), "发力不足"],
    [0, ""],
  ];
  const [penalty, why] = costs.reduce((p, n) => (n[0] > p[0] ? n : p));
  const base = 6.4 + 0.055 * sstep(0.65, 0.94, c.score ?? 0.8);
  const delta = aim > 0 ? 0.12 : aim < 0 ? -0.45 : 0;
  return { depth: base - penalty + delta, base, delta, penalty, reason: penalty > 0.14 ? why : "", aim };
}
// Predict the next reachable point for the current stance, without running the solver or RNG.
function forecast33(d) {
  if (!gameState.shot || gameState.shot.hitter !== "cpu") return null;
  const path = gameState.shot.path,
    now = gameState.shot.t * gameState.shot.dur;
  const stop = effReachOf(player) + reachTolOf(player, gameState.shot.type);
  const mark = player.y - 0.45,
    trigger = bufferTriggerRadius(gameState.shot, "z", "short", "back");
  let lo = 0,
    hi = path.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1,
      p = path[mid];
    if (p.t < now || p.y < mark || p.z > stop) lo = mid + 1;
    else hi = mid;
  }
  let pt = null;
  for (let i = lo; i < path.length; i++) {
    const p = path[i],
      rel = player.y - p.y,
      r = Math.hypot(player.x - p.x, rel);
    if (p.z < 0.05 || p.z > stop) continue;
    if ((rel <= 0.45 && r <= trigger) || rel <= 0.05 || p.y >= gameState.shot.toY - 0.02) {
      if (r <= reachEllipse(motionConfig.params.hitRadius, player.x - p.x, rel) + TUNING.lunge) {
        pt = p;
        break;
      }
    }
  }
  if (!pt) {
    const p = trajectoryPoint(gameState.shot, Math.max(gameState.shot.t, 1 - 0.022 / gameState.shot.dur));
    if (Math.hypot(p.x - player.x, p.y - player.y) > 1.48 || p.z < 0.05) return null;
    pt = p;
  }
  const c = evaluateContact(player, true, pt);
  return { ...flatDepth33(c, d), hand: c.handDetail };
}
function prepPose33(a, isPlayer) {
  if (
    !gameState.shot ||
    gameState.state !== "rally" ||
    (gameState.shot.hitter === "cpu") !== isPlayer ||
    a.swing > 0.08
  )
    return null;
  const left = (gameState.shot.pred?.t ?? 0) - gameState.shot.t * gameState.shot.dur;
  if (left > 0.24 || left < -0.1) return null;
  const p = left < 0.03 ? ball : gameState.shot.pred;
  if (!p || Math.hypot(p.x - a.x, p.y - a.y) > 1.5) return null;
  return {
    hand: handDetailOf(a, isPlayer, (p.y - a.y) * (isPlayer ? -1 : 1), p.z, p.x),
    mix: sstep(0.24, 0.035, left) * 0.68,
  };
}
// Court coordinates seen from the receiver. Left is the non-racket side.
function wing34(a, me, rel, z, cx) {
  const sign = me ? 1 : -1,
    racketSign = sign * (a.left372 ? -1 : 1),
    left = (a.x - cx) * racketSign,
    dep = Math.abs(a.y);
  const h = z - jumpHeightOf(a),
    shoulder = (a.height || 1.78) * 0.82;
  const rear = dep >= 2.55 && dep - rel > 2.68;
  const travel = Math.hypot(a.vx || 0, a.vy || 0);
  const retreat = clamp((sign * (a.vy || 0)) / 5.45, 0, 1);
  const sideRun = clamp((-racketSign * (a.vx || 0)) / 5.45, 0, 1);
  const behind = Math.max(0, -rel);
  const chase = clamp(
    0.54 * retreat + 0.24 * sideRun + 0.46 * (a.load34 || 0) + 0.38 * (1 - (a.balance ?? 1)),
    0,
    1,
  );
  let hand = "正手";
  if (left > 0.3) {
    // Measure height relative to the airborne shoulder. Running affects quality only.
    const scale = (a.height || 1.78) / 1.78;
    const rise = (h - shoulder) / scale,
      wide = left / scale,
      late = behind / scale;
    const high = rise >= 0.23,
      air = jumpHeightOf(a) > 0.075;
    const overhead = high || (air && rise > 0.07);
    const edge = -racketSign * cx > COURT.singlesHalf - 0.59;
    const passed = wide > 0.39 && late > 0.81 + 0.25 * sstep(0.09, 0.83, rise);
    const outside = edge && wide > 1.22 + 0.22 * sstep(0.08, 0.77, rise) && rel < 0.32 * scale;
    const stretched = wide > 1.05 && late > 0.58 && rise < 0.55;
    if (rear && !air && rise < 0.92 && (passed || outside || stretched)) hand = "反手";
    else if (overhead) hand = wide > 0.97 || late > 0.39 ? "极限头顶" : "头顶正手";
    else if (left > 0.38) hand = "反手挡接";
  }
  const span = Math.hypot(left, behind);
  const prep = clamp(
    0.43 * sstep(0.65, 2.12, h) +
      0.25 * (1 - sstep(0.86, 1.55, span)) +
      0.18 * clamp(a.balance ?? 1, 0, 1) +
      0.14 * (1 - clamp(travel / 6, 0, 1)) -
      0.12 * chase -
      0.16 * sstep(1.03, 1.42, behind),
    0,
    1,
  );
  // A standing player reaching far behind or out to the sideline must take it later.
  const scale38 = (a.height || 1.78) / 1.78;
  const reachCost =
    rear && jumpHeightOf(a) < 0.075
      ? Math.max(
          sstep(0.34, 0.68, left / scale38) * sstep(0.75, 1.12, behind / scale38),
          sstep(1.13, 1.44, left / scale38) *
            sstep(COURT.singlesHalf - 0.78, COURT.singlesHalf - 0.45, -racketSign * cx) *
            sstep(0.48, 0.08, rel),
          sstep(0.97, 1.24, left / scale38) * sstep(0.52, 0.8, behind / scale38),
        )
      : 0;
  return {
    hand,
    left,
    behind,
    prep,
    chase,
    ceiling38: reachCost > 0 ? reachOf(a) + 0.2 - 0.56 * reachCost : Infinity,
    load: a.load34 || 0,
    deep: hand === "反手",
  };
}
function handDetailOf(a, me, rel, z, cx) {
  return wing34(a, me, rel ?? 0, z ?? ball.z, cx ?? ball.x).hand;
}
// A stretched return leaves a short-lived preparation cost. No change to movement speed.
function loadAfter34(a, c) {
  if (!c) return;
  const front = sstep(2.9, 0.65, Math.abs(a.y));
  const wide = sstep(0.65, 2.22, Math.abs(a.x));
  const running = sstep(0.9, 5.4, c.speed || 0);
  const reach = sstep(0.44, 1.32, c.dxy);
  a.load34 = Math.max(
    a.load34 || 0,
    clamp(
      (front * 0.77 + wide * 0.42) * (0.44 + 0.27 * running + 0.29 * reach) +
        (c.handDetail === "极限头顶" ? 0.26 : c.handDetail === "反手" ? 0.19 : 0),
      0,
      1,
    ),
  );
}
function depth34(c, aim) {
  const b = c.wing34,
    prep = b.prep;
  const base = 6.32,
    delta = aim > 0 ? 0.12 : aim < 0 ? -0.45 : 0;
  const penalty = Math.max(
    2.32 * (1 - sstep(0.13, 0.87, prep)),
    0.38 * sstep(0.75, 1.45, b.behind),
    2.26 * sstep(1.75, 0.42, c.z),
  );
  return {
    depth: base + delta - penalty,
    base,
    delta,
    penalty,
    reason: penalty > 0.4 ? (b.deep ? "反手伸拍" : "头顶伸拍") : "",
    aim,
  };
}
function handOf(a, isPlayer, rel, z, contactX) {
  return handDetailOf(a, isPlayer, rel, z, contactX).startsWith("反手") ? "反手" : "正手";
}
/* 预计接触点：出手时沿轨迹定死（球在接球方半场降到目标高度处），
   顶部提示用它，不随实时ball.x跳变；球还在对方半场不亮反手。 */
function predictedContactPoint(s) {
  if (!s || !s.path) return null;
  var recvSign = s.hitter === "cpu" ? 1 : -1;
  var depth = Math.abs(s.toY || 3.5);
  var targetZ = depth > 4.5 ? 2.25 : depth > 2.5 ? 1.9 : 1.55;
  var best = null,
    bestScore = 1e9;
  for (var i = 0; i < s.path.length; i++) {
    var q = s.path[i];
    if (q.y * recvSign < 0.05) continue; // 只看接球方半场
    var score = Math.abs(q.z - targetZ) * 1.6 + Math.abs(Math.abs(q.y) - depth) * 0.12;
    if (score < bestScore) {
      bestScore = score;
      best = q;
    }
  }
  if (!best) best = s.path[s.path.length - 1];
  return { x: best.x, y: best.y, z: best.z, t: best.t };
}
function predictedHand(a, isPlayer) {
  if (!gameState.shot || !gameState.shot.pred) return null;
  var rel = (gameState.shot.pred.y - a.y) * (isPlayer ? -1 : 1);
  return handDetailOf(a, isPlayer, rel, gameState.shot.pred.z, gameState.shot.pred.x);
}
function contextOf(actor) {
  return Math.abs(actor.y) <= 2.45 ? "net" : "back";
}
function zoneLabel(x, y) {
  var d = Math.abs(y);
  var depth = d <= 2.75 ? "网前" : d <= 4.4 ? "中场" : "后场";
  var lane = x < -0.85 ? "左路" : x > 0.85 ? "右路" : "中路";
  return depth + "·" + lane;
}
/* 击球点评价：高度 / 身前头顶身后 / 平衡 / 迟到 —— 连续分数 0..1 */
function evaluateContact(actor, isPlayer, sample33) {
  const point33 = sample33 || ball;
  var dirToNet = isPlayer ? -1 : 1; // 朝网方向
  var rel = (point33.y - actor.y) * dirToNet; // >0 球在身前（靠网侧）
  var dxy = dist2(point33.x, point33.y, actor.x, actor.y);
  var speed = Math.sqrt(actor.vx * actor.vx + actor.vy * actor.vy);
  var back = Math.abs(actor.y) > 2.45;
  var idealZ = back ? reachOf(actor) + Math.min(jumpHeightOf(actor), 0.28) - 0.04 : 1.72; // 理想击球高只随腾空抬一截(封顶+0.28)：旧版按最高够球点算，空中在2.6m正常接触被判"够过头/晚"，质量与杀球上限系统性被扣——空中难打的代码原因之一
  var zScore = clamp(1 - Math.abs(point33.z - idealZ) / (back ? 1.85 : 1.3), 0, 1);
  if (point33.z < 1.0) zScore *= clamp(1 - ((actor.height || 1.78) - 1.78) * 1.1, 0.72, 1.15); // 高个低手位吃亏
  const wing = wing34(actor, isPlayer, rel, point33.z, point33.x);
  var handDetail = wing.hand;
  var hand = handDetail.startsWith("反手") ? handDetail : "正手";
  var dx = point33.x - actor.x;
  var posture = postureOf(dx, rel); // 侧身/身后程度+发力系数：判定扩大靠它，发力打折也靠它
  var relScore =
    rel >= 0.05 && rel <= 0.9
      ? 1
      : rel > 0.9
        ? clamp(1 - (rel - 0.9) / 1.1, 0.3, 1)
        : clamp(1 + rel / 1.35, 0.08, 1); // 身后扣分放缓：侧身过渡是职业常态，不是够不着
  var distScore = clamp(1 - dxy / (1.35 * reachMulOf(dx, rel)), 0, 1); // 距离按椭圆判定缩放：侧身边缘(约1.86m)与旧圆边缘(1.50m)同等勉强
  var balScore =
    clamp(1 - speed / 13, 0.35, 1) *
    (actor.recover > 0.12 ? 0.72 : 1) *
    ((actor.stunT || 0) > 0 ? 0.62 : 1) *
    (0.4 + 0.6 * clamp(actor.balance === undefined ? 1 : actor.balance, 0, 1)); // 重心：硬直中/没拉回来出手质量先掉一档
  var score = clamp(zScore * 0.32 + relScore * 0.27 + distScore * 0.19 + balScore * 0.22, 0, 1); // 重心权重0.14→0.22
  score = clamp(score - posture.sideAmt * 0.09 - posture.behindAmt * 0.12, 0, 1); // 侧身/身后质量先扣一档（发力另在 computeShot 按 posturePower 打折，不双重判死）
  // Only pay the reach and timing costs once. A well-positioned round-the-head
  // contact can use the full overhead stroke, including when the feet are lateral.
  const round30 = handDetail === "头顶正手";
  const sweet30 =
    round30 &&
    rel >= 0.03 &&
    rel <= 0.78 &&
    Math.abs(dx) <= 0.91 &&
    point33.z >= idealZ - 0.39 &&
    balScore >= 0.66;
  if (sweet30) {
    score = clamp(score + 0.055 + posture.sideAmt * 0.05, 0, 1);
    posture.power = Math.max(posture.power, 0.98);
  }
  if (wing.deep) {
    score = clamp(0.25 * score + 0.75 * wing.prep, 0, 1);
    posture.power = 0.65 + 0.32 * wing.prep;
    posture.label = wing.prep >= 0.72 ? "转肩到位" : "转身追球";
  }
  if (handDetail === "极限头顶") posture.power = Math.max(0.79, posture.power);
  let save35 = null;
  if (!sample33 && gameState.shot?.attack35 && gameState.shot.hitter !== (isPlayer ? "you" : "cpu")) {
    save35 = defend35(gameState.shot, actor, point33.x, point33.y, point33.z);
    score = clamp(score - 0.39 * save35.stress, 0, 1);
    posture.power *= 1 - 0.23 * save35.stress;
  }
  const ext372 =
    !sample33 && gameState.shot?.hitter === (isPlayer ? "cpu" : "you")
      ? step372(actor, isPlayer, dx, rel, point33.z, gameState.shot.type)
      : null;
  if (ext372 && ext372.effort > 0.02) {
    const e = ext372.effort;
    score *= 1 - 0.3 * e;
    posture.power *= 1 - 0.23 * e;
  }
  var quality = score >= 0.7 ? "perfect" : score >= 0.36 ? "good" : "weak"; // 爽快优先：弱接触门槛0.44→0.36，勉强够到的球也算好球，不到位惩罚触发频率先降一截
  var posLabel = posture.label !== "正位" ? posture.label : rel <= 0.18 ? "头顶" : "身前";
  var hLabel = point33.z >= 2.15 ? "高点" : point33.z >= 1.25 ? "中点" : "低点";
  var timing =
    point33.z > idealZ + 0.42 && rel > 0.5
      ? "早抢"
      : point33.z < idealZ - 0.75 || rel < -0.55
        ? "晚"
        : "完美时机"; // 身后侧身不直接算晚，拉满身后才晚
  if (quality === "perfect" && timing === "完美时机") timing = "完美";
  return {
    ext372,
    push37: !!(
      gameState.shot &&
      isPush36(gameState.shot) &&
      gameState.shot.hitter !== (isPlayer ? "you" : "cpu")
    ),
    save35,
    wing34: wing,
    sweet30: sweet30,
    score: score,
    quality: quality,
    dxy: dxy,
    rel: rel,
    dx: dx,
    posture: posture.label,
    posturePower: posture.power,
    sideAmt: posture.sideAmt,
    behindAmt: posture.behindAmt,
    z: point33.z,
    actorX: actor.x,
    actorY: actor.y,
    jumpH: jumpHeightOf(actor),
    jumpKind:
      jumpHeightOf(actor) > 0.05 ? (actor.jumpLock && actor.jumpLock.kind) || actor.jumpKind || "hop" : null,
    jumpAmp: (actor.jumpLock && actor.jumpLock.amp) || actor.jumpAmp || TUNING.jumpAmp,
    posLabel: posLabel,
    hLabel: hLabel,
    timing: timing,
    speed: speed,
    hand: hand,
    handDetail: handDetail,
    balance: actor.balance,
    label: hLabel + "·" + posLabel + "·" + handDetail,
  };
}

/* ============ 局面函数：不可能随时都是主动球 ============
   每一拍先算三个连续量（0..1），所有球种共用同一套约束，玩家/AI 同规则：
   opp 主动程度：击球点质量 + 来球好打程度（短/弱/回高=机会，深/快/贴网=受压）
   pressure 来球压力：接触瞬间真实球速（轨迹合速度）+ 球种 + 落点深度
   control 控球余量：贴网程度（离网越近、接触越低）+ 斗网拍数 + 来球压力
   平高/重杀/扑球要 opp 过线才触发；挡网落点随 pressure 变远（借力）；
   斗网 control 随拍数和贴网程度衰减，失误/回高/挑出界都从它来；极端耗尽才挑短。 */
function incomingSpeedKmh(incoming, opts) {
  opts = opts || {};
  if (opts.incomingSpeedKmh !== undefined && opts.incomingSpeedKmh !== null) return opts.incomingSpeedKmh;
  if (incoming && incoming.path && incoming.t !== undefined) {
    try {
      return trajectoryPoint(incoming, clamp(incoming.t, 0, 1)).speed * 3.6;
    } catch (e) {
      /* 落到估算 */
    }
  }
  if (!incoming) return 45;
  var ratio =
    {
      smash: 0.42,
      drive: 0.55,
      flatClear: 0.38,
      push: 0.45,
      netKill: 0.55,
      drop: 0.55,
      net: 0.65,
      clear: 0.3,
      lift: 0.32,
      serveShort: 0.55,
      serveFlick: 0.35,
    }[incoming.type] || 0.4;
  return (incoming.speedKmh || 90) * ratio; // 无轨迹的合成来球：按衰减比估接触速
}
function situationOf(actor, isPlayer, contact, incoming, opts) {
  opts = opts || {};
  var depth = Math.abs(actor.y || 3.55);
  var inType = incoming ? incoming.type : opts.incomingType || null;
  var inDepth =
    incoming && incoming.actualDepth !== undefined
      ? incoming.actualDepth
      : opts.incomingDepth !== undefined
        ? opts.incomingDepth
        : 4.2;
  var inKmh = incomingSpeedKmh(incoming, opts);
  var streak = opts.netStreak !== undefined ? opts.netStreak : netDuel.streak;
  /* 来球好打程度：回球不到位/回高是机会；深高远压底线、杀/抽快球、贴网小球是压力 */
  var ease = 0.55;
  if (!inType) ease = 0.6;
  else if (incoming && (incoming.punishable || incoming.netHigh))
    ease = 0.88; // 真回高/可扑才是机会，但不到位球已很少，机会主要靠拉开站位打出来
  else if (inType === "smash" || inType === "netKill") ease = 0.14;
  else if (inType === "drive") ease = 0.3;
  else if (inType === "flatClear") ease = 0.36;
  else if (inType === "net")
    ease =
      incoming && incoming.netRoll
        ? 0.16
        : incoming && incoming.netQuality !== undefined
          ? clamp(0.72 - incoming.netQuality * 0.55, 0.22, 0.72)
          : 0.38; // 斗网看来球质量：对方放得越贴越难受，滚网贴网根几乎只能挑/推，放松了就是机会
  else if (inType === "push" && incoming && incoming.variant === "farBlock")
    ease = 0.34; // 挡远网平快落点靠后：很难再搓回去，大概率只能推/挑
  else if (inType === "drop")
    ease = inDepth > 2.6 ? 0.34 : inDepth > 1.8 ? 0.44 : inDepth > 1.15 ? 0.62 : 0.48; // 软压压中场低点接只能挡/挑/抽；快吊落发球线后逼大步上网；慢吊贴网逼上网
  else if (inType === "push") ease = 0.4;
  else if (inType === "clear" || inType === "lift" || inType === "serveFlick")
    ease = inDepth < 4.7 ? 0.82 : inDepth < 5.5 ? 0.58 : inDepth < 6.0 ? 0.36 : 0.2; // 好挑/深高远把人拉到底线：退到底接、节奏被重置，不是机会，一个挑球就很难解决
  else if (incoming && incoming.quality === "weak") ease = 0.92;
  else if (inType === "serveShort") ease = 0.58;
  ease -= sstep(70, 200, inKmh) * 0.18; // 接触瞬间球越快越难主动（借力挡网另算）
  /* 拉开/回位决定优劣势转换：被拉到边线/底线/网前且还在移动、重心没
   拉回来，这一拍主动程度被压下去（只能拉吊过渡重置）；提前到位站稳、
   重心稳，则主动程度抬一档可以突击。机会是拉吊拉出来的，不是等
   对方回不到位送的。 */
  var stretch = clamp(dist2(actor.x || 0, depth, 0, 3.55) / 3.1, 0, 1); // 离 base 越远被拉得越开
  var actorSpeed = Math.sqrt((actor.vx || 0) * (actor.vx || 0) + (actor.vy || 0) * (actor.vy || 0));
  var unsettled =
    clamp(actorSpeed / 7.5, 0, 1) * 0.6 +
    clamp(0.78 - (actor.balance === undefined ? 1 : actor.balance), 0, 0.4) * 1.1 +
    ((actor.recover || 0) > 0.12 ? 0.25 : 0);
  var setBonus =
    actorSpeed < 1.2 && (actor.balance === undefined ? 1 : actor.balance) > 0.82 && stretch < 0.45 ? 0.05 : 0; // 站稳等球才有突击资格
  var opp = clamp(
    0.6 * contact.score +
      0.4 * clamp(ease, 0, 1) -
      stretch * unsettled * 0.16 -
      (1 - (contact.posturePower === undefined ? 1 : contact.posturePower)) * 0.18 +
      setBonus + // 侧身/身后主动程度打折：能过渡，不等于能突击
      (contact.timing === "晚"
        ? -0.05
        : contact.timing === "完美" || contact.timing === "完美时机"
          ? 0.03
          : 0),
    0,
    1,
  );
  /* 来球压力：球速为主、球种为辅；挡网/防守深度由它决定 */
  var typePressure =
    {
      smash: 0.95,
      netKill: 0.9,
      drive: 0.78,
      flatClear: 0.68,
      push: 0.58,
      drop: 0.35,
      net: 0.3,
      clear: 0.28,
      lift: 0.3,
      serveShort: 0.3,
      serveFlick: 0.3,
    }[inType] || 0.35;
  if (inType === "push" && incoming && incoming.variant === "farBlock") typePressure = 0.64; // 挡远网平快：压力接近抽球，逼推不逼搓
  if (inType === "net" && incoming && incoming.netRoll) typePressure = 0.55; // 滚网球速不快但贴网根低点，控球压力大
  if (inType === "drop" && inDepth > 2.6) typePressure = 0.6; // 软压中场低点压力接近抽球
  if (incoming && incoming.variant === "chopDrop") typePressure = 0.5; // 快吊平快贴网，压力介于慢吊与软压之间
  var pressure = clamp(0.55 * sstep(35, 210, inKmh) + 0.45 * typePressure, 0, 1);
  /* 控球余量：越贴网（站位深小）、接触越低、斗得越久，余量越小 */
  var tight = clamp(1 - (depth - 0.35) / 1.85, 0, 1); // 站位深0.35m=全贴网，2.2m外不贴
  var lowNet = clamp(1 - (contact.z - 0.55) / 1.15, 0, 1); // 接触0.55m以下最难控，1.7m以上不难
  var duelWear = clamp(streak * 0.025, 0, 0.1); // 斗网不按拍数扣控球：失误只看击球质量，拍数只留一点疲劳
  var control = clamp(
    1 -
      tight * 0.34 -
      lowNet * 0.3 -
      duelWear -
      pressure * 0.22 -
      0 -
      (1 - (contact.posturePower === undefined ? 1 : contact.posturePower)) * 0.15 +
      (contact.score - 0.55) * 0.35,
    0.03,
    1,
  ); // 侧身控球余量也打折
  var tier = opp >= 0.72 ? "主动" : opp >= 0.54 ? "均势" : opp >= 0.36 ? "受压" : "被动";
  return {
    opp: opp,
    pressure: pressure,
    control: control,
    tier: tier,
    stretch: stretch,
    unsettled: unsettled,
    incomingType: inType,
    incomingDepth: inDepth,
    incomingKmh: inKmh,
    tight: tight,
    lowNet: lowNet,
    streak: streak,
    depth: depth,
    incomingNetQuality: incoming && incoming.netQuality !== undefined ? incoming.netQuality : null,
    incomingNetHigh: !!(incoming && incoming.netHigh),
    incomingVariant: incoming ? incoming.variant || null : opts.incomingVariant || null,
    incomingNetRoll: !!(incoming && incoming.netRoll),
    label:
      tier +
      "·主动" +
      Math.round(opp * 100) +
      "%·压力" +
      Math.round(pressure * 100) +
      "%·控球" +
      Math.round(control * 100) +
      "%",
  };
}

/* 纯模型采样：给定球种/质量/击球点/蓄力，算目标区、实际落点、初速、飞行、失误。执行与统计共用。 */
/* 拦截判定：来球还没过顶/落到落点，在中前场身前高点抢击。
   威胁来自抢时间+抢高点+打空当，不是单纯初速。 */
function isInterceptContact(incoming, actor, contact) {
  if (!incoming) return false;
  var d = Math.abs(actor.y);
  // 拦截本质：球未过顶、未落到落点，在中前场身前高点抢时间抢高点
  if (
    isPush36(incoming) &&
    jumpHeightOf(actor) > 0.12 &&
    contact.z >= 2.15 &&
    d < 5.35 &&
    contact.rel > -0.32 &&
    contact.dxy < 1.39
  )
    return true;
  if ((incoming.type !== "flatClear" && d > 4.95) || contact.z < 1.62 || contact.rel < 0.08) return false;
  if (incoming.type === "flatClear") {
    /* 平高弧顶4.5m：中场球高约4.2m跳截够不着，拦截窗只剩后场下降段
   深4.55-5.45m、球高2.82-3.08m，腾空要接近最高点、横向要对准。 */
    var FI = TUNING.flatIntercept;
    if (
      d < FI.minDepth ||
      d > FI.maxDepth ||
      contact.z < FI.minZ ||
      contact.z > FI.maxZ ||
      contact.rel < 0.05
    )
      return false;
    if (contact.dxy > FI.maxDxy) return false;
    return jumpHeightOf(actor) >= FI.minJump; // 没起跳=没拦截：退到深约5.0m球高约2.96m预判起跳可截，base/中场球太高跳起也够不着
  }
  if (incoming.type === "drive") return d <= 4.6 && contact.z >= 1.7 && incoming.actualDepth > d + 0.2; // 抽球路线平，中场挡抽/抢截
  if (incoming.type === "net") return d <= 2.85 && contact.z >= 1.7; // 网前回高才扑；短球发球不扑死，等球下落再接
  if (incoming.type === "drop" && (incoming.punishable || incoming.quality === "weak"))
    return d <= 2.6 && contact.z >= 1.62 && incoming.actualDepth > d - 0.15; // 弱吊更高更慢过网：抢高点扑，不靠下网送分
  if (incoming.type === "drop" && (incoming.variant === "fastDrop" || incoming.variant === "chopDrop"))
    return d <= 3.4 && contact.z >= 2.05 && incoming.actualDepth > d + 0.1; // 软压/快吊弧线比杀球高：站中场预判能截，但球速快窗口窄
  if (
    incoming.type === "push" &&
    d <= 2.85 &&
    contact.z >= 1.7 &&
    contact.rel >= -0.05 &&
    incoming.actualDepth > d + 0.6
  )
    return true; // 抓推：挡远网后跟进网前，对面被逼推球时在网前高点截下来扑/压（推球弧线平、过网后先到网前）
  if (incoming.type === "drop" || incoming.type === "push")
    return contact.z >= 1.8 && incoming.actualDepth > d + 0.2; // 好吊贴网快落难抢；吊/网前推不到位被抢
  if (
    (incoming.type === "clear" || incoming.type === "lift" || incoming.type === "serveFlick") &&
    incoming.actualDepth < 5.45
  )
    return d >= 2.35 && contact.z >= 2.0; // 回球不到位才截得到；六米深高远截不了，只能退底线
  return false;
}
/* 击球点分类：高度×身前/头顶/身后×迟到 —— 决定球路上限（真实羽毛球逻辑） */
function classifyContact(actor, contact, incoming, opts) {
  opts = opts || {};
  var d = Math.abs(actor.y),
    rel = contact.rel,
    z = contact.z;
  var behind = rel < -0.25,
    overTopLate = rel < -0.78 || (rel < -0.45 && z < 1.55); // 侧身判定扩大后身后高点是过渡位不算迟到，真拉满/身后低点才迟到
  var posturePower = contact.posturePower === undefined ? 1 : contact.posturePower;
  var low = z < 1.3,
    midLow = z >= 1.3 && z < 1.85;
  var frontHigh = rel >= 0.1 && z >= 2.0 && contact.score >= 0.48;
  var behindHigh = rel < -0.22 && z >= 1.92;
  /* 平高门槛 = 击球点为主、局面只定质量（2026-12-19 Victor：平高触发
   不太敏感）。旧版 opp≥0.54 硬门槛：深高远/深挑 ease 只有0.20-0.36，
   接触分0.70时 opp≈0.50-0.56，点按Z 大半被局面压成高远——不是按键
   不灵，是门槛把正常回球都挡了。现玩家 opp 线降到0.40、击球点放宽
   (rel≥-0.22/z≥1.85/分≥0.32)，局面差打出来的是更高更慢的勉强平高
   (弧顶随出手高浮动、更慢、容易被截)，而不是不让打；真身后/低点/过顶迟到
   平高出手点下限1.85m：旧版1.68m就能打、弧顶还固定3.62m，低点硬拔高
   必然鼓成抛物线缓降送截——平高本质是高点平推，低点就该是高远/抽球。
   才改高远。AI 线0.50、同样放宽一档。中场(深>1.95m)高点点按Z 也算
   平高，不再被2.45m站位分界吞成推球。ctx 是按键瞬间锁定的站位区。 */
  var sit = opts.situation || situationOf(actor, !!opts.forPlayer, contact, incoming, opts);
  var flatDepthOk = opts.ctx === "back" ? d > 1.55 : d > 1.95;
  var flatPointOk = opts.forPlayer
    ? flatDepthOk &&
      rel >= -0.35 &&
      z >= 1.85 &&
      contact.score >= 0.32 &&
      posturePower >= 0.8 &&
      !overTopLate &&
      (contact.hand !== "反手" || contact.score >= 0.4) // 略身后/侧身高点也能平高，但发力弱一档（computeShot 抬弧降速）；拉满侧身只配高远过渡
    : d > 1.95 &&
      rel >= -0.22 &&
      z >= 1.95 &&
      contact.score >= 0.4 &&
      posturePower >= 0.8 &&
      !overTopLate &&
      (contact.hand !== "反手" || contact.score >= 0.52);
  var flatOppNeed = opts.forPlayer ? 0.4 : 0.5; // 平高线：玩家0.40/AI0.50，按钮实时显示这拍能不能点按出平高，不猜
  /* 空中全球种：起跳不绑定杀球。腾空高点身前接触本身就是抢出来的主动
   局面（对手必须按重杀威胁站位），平高/重杀/杀球门槛按空中局面算，
   点按Z平高、长按Z高远、长按X慢吊/点按X软压、C杀球在空中全部照常解析；身后/低点
   腾空不给加成，照样只能防守球。代价在落地硬直（按球种，computeShot）。 */
  var airborne = (contact.jumpH || 0) > 0.12;
  var airOpp = sit.opp + (airborne && z >= 2.0 && rel >= -0.12 && !overTopLate ? 0.12 : 0);
  var canFlat = flatPointOk && airOpp >= flatOppNeed;
  var flatBlocked = flatPointOk && !canFlat; // 击球点够、局面不够：浮字要说清是受压改高远，不是按键失灵
  var vertAir = contact.jumpKind === "smash" && (contact.jumpH || 0) >= 0.3; // 原地垂直腾空高点：到位挑球跳杀的主路径，门槛单独放宽一档
  var canHeavy =
    rel >= 0.03 &&
    z >= 2 &&
    contact.score >= 0.46 &&
    posturePower >= 0.83 &&
    z >= reachOf(actor) - 0.38 &&
    contact.score >= (vertAir ? 0.46 : 0.51) &&
    d <= (vertAir ? 6.35 : 5.95) &&
    !overTopLate &&
    contact.hand !== "反手" &&
    airOpp >= (vertAir ? 0.5 : 0.58); // 重杀要正位发力，侧身只配半杀/点杀 // 重杀要高点身前+主动局面；垂直跳起抢到高点本身就是机会，到位挑球不再被局面分压成半杀
  var canSmash =
    !low &&
    !overTopLate &&
    posturePower >= 0.72 &&
    z >= 1.72 &&
    rel >= -0.22 &&
    contact.hand !== "反手" &&
    airOpp >= 0.34; // 侧身拉满不硬杀，改抽球过渡 // 受压太狠改抽球过渡，不硬杀
  var canPoint = behindHigh && !overTopLate && contact.hand !== "反手"; // 身后高点只能点杀；反手不点杀（改抽/高远）
  /* 扑压门槛按几何算，不再被局面分卡死（旧版 z≥1.82 且 opp≥0.50，
   普通吊/放网回高一点也扑不了、只能推）：球在身前、站位进中前场、
   接触高过网带一截就能向下扑。离网越远需要的接触高越高——远处
   低点压不下去，那才是推/挡。回高球(punishable/netHigh)再放宽一档。
   局面只管边缘球：刚过门槛且很被动时先挡远，明显高点直接扑。 */

  const contactD36 = Math.max(0, d - rel),
    reach36 = sstep(0.52, 1.35, contact.dxy);
  const killZNeed =
    COURT.netH + 0.129 + 0.093 * contactD36 + 0.089 * reach36 + 0.048 * sstep(2, 5.4, contact.speed || 0);
  const canNetKill =
    d <= 3.05 && rel >= -0.06 && posturePower >= 0.84 && z >= killZNeed && contactD36 > 0.065;
  var intercept = isInterceptContact(incoming, actor, contact);
  return {
    depth: d,
    rel: rel,
    z: z,
    behind: behind,
    overTopLate: overTopLate,
    low: low,
    midLow: midLow,
    airborne: airborne,
    airOpp: airOpp,
    frontHigh: frontHigh,
    behindHigh: behindHigh,
    canFlat: canFlat,
    flatBlocked: flatBlocked,
    canHeavy: canHeavy,
    canSmash: canSmash,
    canPoint: canPoint,
    canNetKill: canNetKill,
    killZNeed: killZNeed,
    intercept: intercept,
    sit: sit,
    label: contact.label,
  };
}

/* 缓冲出拍半径：提前按键先存着，等球进触发圈才出拍——接短球不再在判定外圈
   (1.85m)就勉强出拍，平高 Z 缓冲也不在1.50m首触就消耗掉拦截窗口。
   判定半径本身不变（能不能接到仍按 hitRadius/接短发+0.35 算）。 */
function bufferTriggerRadius(incoming, key, zMode, ctx) {
  if (!incoming) return null;
  if (isPush36(incoming) && jumpHeightOf(player) > 0.09) return 1.29;
  if (
    ctx === "net" &&
    key === "z" &&
    zMode === "short" &&
    incoming.type !== "smash" &&
    incoming.type !== "serveShort"
  )
    return 1.21;
  if (incoming.type === "serveShort") return TUNING.serveShortTrigger;
  if (incoming.type === "flatClear" && key === "z" && zMode !== "long") return TUNING.flatTrigger;
  if ((key === "z" || key === "x") && (ctx ? ctx === "net" : Math.abs(player.y) <= 2.45)) return 1.05; // 网前推/挑/小球/勾对角都等球进圈：旧版网前X无触发圈、缓冲只有0.45s，提前点按勾对角还没等到球就过期
  if (key === "c" && (ctx ? ctx === "net" : Math.abs(player.y) <= 3.05)) return 1.05; // 网前/中前场 C 扑压：提前按先缓冲，等球进身前高点再扑，不在外圈先消耗成推球
  if (key === "z") return TUNING.flatTrigger; // 后场点按Z平高/长按Z高远都等球进身前窗口再出拍，接触点在身前窗口
  if (key === "x" && (ctx ? ctx === "back" : Math.abs(player.y) > 2.45)) return TUNING.flatTrigger; // 后场点按X软压/长按X慢吊与 Z 同缓冲：提前按等球进身前窗口出拍，旧版无触发圈缓冲0.45s就过期，软压按出来也等不到球
  if (key === "c") return TUNING.flatTrigger;
  return null;
}

export {
  bufferTriggerRadius,
  classifyContact,
  contextOf,
  evaluateContact,
  flatDepth33,
  forecast33,
  handDetailOf,
  isInterceptContact,
  loadAfter34,
  predictedContactPoint,
  predictedHand,
  prepPose33,
  situationOf,
  zoneLabel,
};
