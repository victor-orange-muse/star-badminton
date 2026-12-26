import { chooseCpuShot } from "../game/ai/decision.js";
import { travelTime } from "../game/ai/defense.js";
import { aiSpeedNow } from "../game/ai/difficulty.js";
import { COURT, TUNING, motionConfig, speedKmhOf } from "../game/config/defaults.js";
import { PRO_ERROR_REF, PRO_SPEED_REF, SHOT_DEFS } from "../game/config/shotTypes.js";
import { evaluateContact, isInterceptContact } from "../game/contact.js";
import { clamp, dist2, fmt, rand } from "../game/math.js";
import { effReachOf, reachOf } from "../game/movement.js";
import { trajCacheStats } from "../game/physics/solver.js";
import { chopDropKmhFor, powerOffsetSigma, softPressKmhFor } from "../game/physics/targets.js";
import { measureTrajectory, trajectoryPoint } from "../game/physics/trajectory.js";
import { computeShot, resolveShotIntent } from "../game/shots.js";
import { ball, cpu, gameState, player } from "../game/state.js";
import { camInfo, camString } from "../render/camera.js";
import { frameTiming, view3 } from "../render/state.js";
import { el } from "../ui/components/elements.js";

/* ============ 自动统计（模型采样） ============ */
function sampleStats(type, quality, contact, charge, n) {
  var speeds = [],
    devs = [],
    faults = 0,
    outs = 0,
    nets = 0,
    angles = [],
    netSpeeds = [],
    arrSpeeds = [],
    durs = [],
    peaks = [],
    depths = [],
    apexDepths = [],
    netTargets = [],
    punish = 0,
    highs = 0,
    scoreEst = 0,
    rolls = 0;
  for (var i = 0; i < n; i++) {
    var c = computeShot(
      "you",
      type,
      Object.assign({}, contact, { quality: quality }),
      [-1, 0, 1][i % 3],
      charge,
      {
        intercept: !!contact.intercept,
        situation: contact.situation || null,
        netStreak: contact.netStreak || 0,
        block: !!contact.block,
        farBlock: !!contact.farBlock,
        crossNet: !!contact.crossNet,
        contactDepth: contact.contactDepth,
        incomingType: contact.incomingType || null,
        hand: contact.hand,
        dropVariant: contact.dropVariant,
      },
    );
    speeds.push(c.speedKmh);
    devs.push(c.deviation);
    netSpeeds.push(c.speedNet);
    arrSpeeds.push(c.speedArrival);
    durs.push(c.dur);
    peaks.push(Math.max(c.peak, contact.z));
    depths.push(c.actualDepth);
    apexDepths.push(c.apexDepth || 0);
    netTargets.push(c.netTarget || 0);
    if (c.punishable) punish++;
    if (c.netHigh) highs++;
    if (c.netRoll) rolls++;
    // 模型估算得分率：防守方(AI)从base(0,3.55)按当前参数的反应/移速/加速度跑向落点身后，赶不到且未失误=得分
    if (!c.fault) {
      var runD = dist2(0, 3.55, c.actualX, Math.abs(c.actualDepth) + 0.3);
      var tAccS = motionConfig.params.aiSpeed / motionConfig.AI_ACCEL,
        dAccS = 0.5 * motionConfig.AI_ACCEL * tAccS * tAccS;
      var runT =
        runD <= dAccS
          ? Math.sqrt((2 * runD) / motionConfig.AI_ACCEL)
          : tAccS + (runD - dAccS) / motionConfig.params.aiSpeed;
      var needT = motionConfig.params.aiReact / 1000 + runT;
      if (needT > c.dur + 0.04) scoreEst++;
    }
    if (c.fault) {
      faults++;
      if (c.fault === "out") outs++;
      else nets++;
    }
    angles.push(
      (Math.atan2(Math.max(0, contact.z - 0.2), Math.max(0.5, c.actualDepth + 3.5)) * 180) / Math.PI,
    );
  }
  function avg(a) {
    return (
      a.reduce(function (x, y) {
        return x + y;
      }, 0) / a.length
    );
  }
  function sd(a) {
    var m = avg(a);
    return Math.sqrt(
      a.reduce(function (x, y) {
        return x + (y - m) * (y - m);
      }, 0) / a.length,
    );
  }
  return {
    speed: avg(speeds),
    speedNet: avg(netSpeeds),
    speedArrival: avg(arrSpeeds),
    dur: avg(durs),
    peak: avg(peaks),
    apexDepth: avg(apexDepths),
    depth: avg(depths),
    netTarget: avg(netTargets),
    punishRate: (punish / n) * 100,
    highRate: (highs / n) * 100,
    rollRate: (rolls / n) * 100,
    scoreRate: (scoreEst / n) * 100,
    dev: avg(devs),
    devSd: sd(devs),
    faultRate: (faults / n) * 100,
    outRate: (outs / n) * 100,
    netRate: (nets / n) * 100,
    angle: avg(angles),
  };
}

/* 接球可达性仿真：从 base 出发、带反应延迟、按真实移速/加速跑向拦截点，
   在球落地前进入判定半径即算接到。玩家/AI 共用，参数取当前滑杆。 */
function simulateReceive(type, laneX, reaction, speed, reachR, accel) {
  accel = accel || motionConfig.PLAYER_ACCEL;
  var def = SHOT_DEFS[type];
  var ORIGIN = {
    net: [-1.5, 1.55],
    push: [-1.35, 1.45],
    drop: [-4.9, 2.45],
    clear: [-5.6, 2.55],
    flatClear: [-5.0, 2.45],
    lift: [-1.4, 1.3],
    smash: [-4.2, 2.55],
    drive: [-5.0, 1.35],
  };
  var org = ORIGIN[type] || [-4.9, 2.45];
  var shotSim = {
    type: type,
    quality: "good",
    fromX: -laneX * 0.4,
    fromY: org[0],
    fromZ: org[1],
    toX: laneX,
    toY: def.depth,
    peak: def.peak,
    apexTarget: def.mode === "apex" ? def.peak : null,
    apexDepth: def.apexDepth,
    netTarget: def.netTarget || null,
    durTarget:
      {
        clear: motionConfig.params.clearDur,
        flatClear: motionConfig.params.flatDur,
        lift: motionConfig.params.liftDur,
        drop: motionConfig.params.dropDur,
        net: motionConfig.params.netDur,
        push: motionConfig.params.pushDur,
        drive: motionConfig.params.driveDur,
      }[type] || def.dur,
    paceVh: def.pace,
    paceRef: def.pace,
    dur: def.dur,
  };
  measureTrajectory(shotSim);
  var tx = laneX,
    ty = def.depth + 0.32; // 站落点身后 0.32m，球在身前
  var px = 0,
    py = 3.55,
    vx = 0,
    vy = 0,
    dt = 1 / 240,
    hitAt = -1,
    minD = 1e9;
  for (var t = 0; t <= shotSim.dur; t += dt) {
    if (t >= reaction) {
      var dx = tx - px,
        dy = ty - py,
        d = Math.sqrt(dx * dx + dy * dy);
      var want = d > 0.02 ? Math.min(speed, d / dt) : 0;
      var wvx = d > 0.02 ? (dx / d) * want : 0,
        wvy = d > 0.02 ? (dy / d) * want : 0;
      var _dvx = wvx - vx,
        _dvy = wvy - vy,
        _dv = Math.sqrt(_dvx * _dvx + _dvy * _dvy),
        _dm = accel * dt;
      if (_dv > _dm && _dv > 0) {
        _dvx *= _dm / _dv;
        _dvy *= _dm / _dv;
      }
      vx += _dvx;
      vy += _dvy; // 与 moveActor 同一向量加速度
      px += vx * dt;
      py += vy * dt;
    }
    var bp = trajectoryPoint(shotSim, clamp(t / shotSim.dur, 0, 1));
    var dd = dist2(bp.x, bp.y, px, py);
    if (dd < minD) minD = dd;
    if (hitAt < 0 && dd <= reachR && bp.y > -0.3 && bp.z >= 0.08 && bp.z <= 3.2) hitAt = t;
  }
  return {
    ok: hitAt >= 0,
    hitAt: hitAt,
    dur: shotSim.dur,
    maxZ: shotSim.maxZ,
    netZ: shotSim.netZ,
    minD: minD,
    runDist: dist2(0, 3.55, tx, ty),
  };
}
function cornerReturnTime(speed, accel) {
  // 四角（±1.95, 6.05 / 0.85）回 base (0,3.55)，双方同常速同启动78，回位时间应相等
  accel = accel || motionConfig.PLAYER_ACCEL;
  var worst = 0;
  [
    [-1.95, 6.05],
    [1.95, 6.05],
    [-1.95, 0.85],
    [1.95, 0.85],
  ].forEach(function (c) {
    var d = dist2(c[0], c[1], 0, 3.55),
      tAcc = speed / accel,
      dAcc = 0.5 * accel * tAcc * tAcc;
    var t = d <= dAcc ? Math.sqrt((2 * d) / accel) : tAcc + (d - dAcc) / speed;
    if (t > worst) worst = t;
  });
  return worst;
}
/* 轨迹采样表：逐球种验证单峰高度、水平速度单调衰减、合速度无跳变、面板与视觉一致。
   采样点 t=0/12.5%/…/100%，列：时间s 纵深y 高度z 面板速 视觉速 水平速(km/h)。 */
function trajectoryTable() {
  var cases = [
    [
      "高远",
      {
        type: "clear",
        quality: "good",
        fromX: 0,
        fromY: 5.0,
        fromZ: 2.45,
        toX: SHOT_DEFS.clear.laneX,
        toY: -SHOT_DEFS.clear.depth,
        peak: SHOT_DEFS.clear.peak,
        apexDepth: SHOT_DEFS.clear.apexDepth,
        durTarget: motionConfig.params.clearDur,
        paceVh: SHOT_DEFS.clear.pace,
        paceRef: SHOT_DEFS.clear.pace,
      },
    ],
    [
      "平高(好)",
      {
        type: "flatClear",
        quality: "good",
        fromX: 0,
        fromY: 5.0,
        fromZ: 2.45,
        toX: SHOT_DEFS.flatClear.laneX,
        toY: -SHOT_DEFS.flatClear.depth,
        peak: SHOT_DEFS.flatClear.peak,
        apexDepth: SHOT_DEFS.flatClear.apexDepth,
        netTarget: SHOT_DEFS.flatClear.netTarget,
        durTarget: motionConfig.params.flatDur,
        paceVh: SHOT_DEFS.flatClear.pace,
        paceRef: SHOT_DEFS.flatClear.pace,
      },
    ],
    [
      "平高(弱)",
      {
        type: "flatClear",
        quality: "weak",
        fromX: 0,
        fromY: 5.0,
        fromZ: 2.3,
        toX: 2.16,
        toY: -5.85,
        peak: 4.62,
        apexTarget: 4.62,
        apexDepth: 2.1,
        durTarget: motionConfig.params.flatDur * 1.04,
        paceVh: 40,
        paceRef: 40,
      },
    ],
    [
      "慢吊(好)",
      {
        type: "drop",
        variant: "slowDrop",
        quality: "good",
        fromX: 0,
        fromY: 4.9,
        fromZ: 2.45,
        toX: 1.55,
        toY: -0.75,
        peak: 2.82,
        apexDepth: -2.6,
        netTarget: 1.63,
        durTarget: 1.06,
        paceVh: 13,
      },
    ],
    [
      "快吊(好)",
      {
        type: "drop",
        variant: "chopDrop",
        quality: "good",
        fromX: 0,
        fromY: 4.9,
        fromZ: 2.45,
        toX: 1.7,
        toY: -2.7,
        peak: 2.45,
        apexDepth: -1.9,
        netTarget: 1.7,
        durTarget: 0.72,
        durRef: 0.72,
        paceVh: chopDropKmhFor(0.66, 2.45, "good") / 3.6,
      },
    ],
    [
      "软压(好)",
      {
        type: "drop",
        variant: "fastDrop",
        quality: "good",
        fromX: 0,
        fromY: 4.9,
        fromZ: 2.45,
        toX: 1.7,
        toY: -3.6,
        peak: 2.45,
        apexDepth: -1.55,
        netTarget: 1.76,
        durTarget: 0.66,
        durRef: 0.66,
        paceVh: softPressKmhFor(0.66, 2.45, "good") / 3.6,
      },
    ],
    [
      "勾对角小球",
      {
        type: "net",
        crossNet: true,
        quality: "good",
        fromX: 1.35,
        fromY: 1.25,
        fromZ: 1.45,
        toX: -1.45,
        toY: -0.42,
        peak: 2.33,
        apexDepth: -0.68,
        netTarget: 1.645,
        durTarget: 1.04,
        paceVh: 6,
      },
    ],
    [
      "吊球(弱·可扑)",
      {
        type: "drop",
        quality: "weak",
        punishable: true,
        fromX: 0,
        fromY: 5.2,
        fromZ: 2.3,
        toX: 1.9,
        toY: -1.25,
        peak: 2.95,
        apexDepth: -2.2,
        netTarget: 1.84,
        durTarget: 1.18,
        paceVh: 15,
      },
    ],
    [
      "吊球(跳)",
      {
        type: "drop",
        quality: "good",
        fromX: 0,
        fromY: 4.9,
        fromZ: 3.0,
        toX: 1.9,
        toY: -0.85,
        peak: 2.74,
        apexDepth: -2.6,
        netTarget: 1.6,
        durTarget: 1.07,
        paceVh: 15,
      },
    ],
    [
      "重杀(站立)",
      {
        type: "smash",
        smashClass: "heavy",
        quality: "perfect",
        fromX: 0,
        fromY: 4.2,
        fromZ: 2.55,
        toX: 2.08,
        toY: -4.6,
        peak: 0,
        netTarget: 1.63,
        durTarget: 0.38,
        paceVh: 111,
        paceRef: 111,
        smashPower: 0.97,
      },
    ],
    [
      "重杀(方向弹跳45cm)",
      {
        type: "smash",
        smashClass: "heavy",
        quality: "perfect",
        fromX: 0,
        fromY: 4.2,
        fromZ: 3.0,
        toX: 2.08,
        toY: -4.2,
        peak: 0,
        netTarget: 1.63,
        durTarget: 0.35,
        paceVh: 109,
        paceRef: 109,
        smashPower: 0.97,
      },
    ],
    [
      "重杀(垂直起跳55cm)",
      {
        type: "smash",
        smashClass: "heavy",
        quality: "perfect",
        fromX: 0,
        fromY: 4.2,
        fromZ: 3.1,
        toX: 2.08,
        toY: -3.7,
        peak: 0,
        netTarget: 1.6,
        durTarget: 0.29,
        paceVh: 120,
        paceRef: 120,
        smashPower: 0.98,
        smashVertical: true,
      },
    ],
    [
      "半杀",
      {
        type: "smash",
        smashClass: "half",
        quality: "good",
        fromX: 0,
        fromY: 4.4,
        fromZ: 2.4,
        toX: 2.08,
        toY: -5.0,
        peak: 0,
        netTarget: 1.64,
        durTarget: 0.38,
        paceVh: 98,
        paceRef: 98,
      },
    ],
    [
      "点杀",
      {
        type: "smash",
        smashClass: "point",
        quality: "good",
        fromX: 0,
        fromY: 4.6,
        fromZ: 2.3,
        toX: 2.08,
        toY: -4.6,
        peak: 0,
        netTarget: 1.58,
        durTarget: 0.42,
        paceVh: 80,
        paceRef: 80,
      },
    ],
    [
      "被动杀",
      {
        type: "smash",
        smashClass: "passive",
        quality: "weak",
        fromX: 0,
        fromY: 5.8,
        fromZ: 2.0,
        toX: 2.08,
        toY: -3.6,
        peak: 0,
        netTarget: 1.78,
        durTarget: 0.8,
        paceVh: 57,
        paceRef: 57,
      },
    ],
    [
      "平抽",
      {
        type: "drive",
        variant: "flat",
        fromX: 0,
        fromY: 4.8,
        fromZ: 1.6,
        toX: 2.1,
        toY: -5.15,
        peak: 1.95,
        apexDepth: 0.34,
        netTarget: 1.9,
        durTarget: 0.84,
        paceVh: 61,
      },
    ],
    [
      "高抽",
      {
        type: "drive",
        variant: "high",
        fromX: 0,
        fromY: 5.2,
        fromZ: 1.05,
        toX: 2.1,
        toY: -5.75,
        peak: 2.3,
        apexDepth: 1.6,
        netTarget: 2.15,
        durTarget: 1.05,
        durRef: 1.07,
        paceVh: 63,
      },
    ],
    [
      "挑球",
      {
        type: "lift",
        quality: "good",
        fromX: 0,
        fromY: 1.4,
        fromZ: 1.3,
        toX: SHOT_DEFS.lift.laneX,
        toY: -SHOT_DEFS.lift.depth,
        peak: SHOT_DEFS.lift.peak,
        apexDepth: SHOT_DEFS.lift.apexDepth,
        durTarget: motionConfig.params.liftDur,
        paceVh: SHOT_DEFS.lift.pace,
        paceRef: SHOT_DEFS.lift.pace,
      },
    ],
    [
      "挑球(弱低点)",
      {
        type: "lift",
        quality: "weak",
        fromX: 0,
        fromY: 1.6,
        fromZ: 0.8,
        toX: 2.1,
        toY: -6.08,
        peak: 9.18,
        apexTarget: 9.18,
        apexDepth: 3.9,
        durTarget: 2.48,
        paceVh: 56,
        paceRef: 56,
      },
    ],
    [
      "挑球(贴网低点)",
      {
        type: "lift",
        quality: "good",
        fromX: 0,
        fromY: 0.5,
        fromZ: 0.7,
        toX: 2.1,
        toY: -6.38,
        peak: 9.0,
        apexTarget: 9.0,
        apexDepth: 4.08,
        durTarget: motionConfig.params.liftDur,
        paceVh: 56,
        paceRef: 56,
      },
    ],
    [
      "推挑(贴网低点)",
      {
        type: "push",
        variant: "pushLift",
        quality: "good",
        fromX: 0,
        fromY: 0.5,
        fromZ: 0.9,
        toX: 2.08,
        toY: -6.25,
        peak: 3.55,
        apexTarget: 3.55,
        apexDepth: 3.35,
        durTarget: 1.38,
        durRef: 1.43,
        paceVh: 23,
      },
    ],
    [
      "网前推球",
      {
        type: "push",
        variant: "push",
        quality: "good",
        fromX: 0,
        fromY: 1.35,
        fromZ: 1.45,
        toX: SHOT_DEFS.push.laneX,
        toY: -6.05,
        peak: SHOT_DEFS.push.peak,
        apexDepth: SHOT_DEFS.push.apexDepth,
        durTarget: motionConfig.params.pushDur,
        paceVh: SHOT_DEFS.push.pace,
        paceRef: SHOT_DEFS.push.pace,
      },
    ],
    [
      "小球",
      {
        type: "net",
        fromX: 0,
        fromY: 1.5,
        fromZ: 1.55,
        toX: 1.55,
        toY: -0.42,
        peak: SHOT_DEFS.net.peak,
        apexDepth: SHOT_DEFS.net.apexDepth,
        durTarget: SHOT_DEFS.net.dur,
        netTarget: SHOT_DEFS.net.netTarget,
        paceVh: SHOT_DEFS.net.pace,
      },
    ],
    [
      "扑压z1.68",
      {
        type: "netKill",
        quality: "good",
        fromX: 0,
        fromY: 0.8,
        fromZ: 1.68,
        toX: 1.6,
        toY: -4.05,
        peak: 0,
        netTarget: 1.6,
        durTarget: 0.56,
        paceVh: 20,
        opp: 0.6,
      },
    ],
    [
      "扑压z2.05",
      {
        type: "netKill",
        quality: "good",
        fromX: 0,
        fromY: 1.2,
        fromZ: 2.05,
        toX: 1.6,
        toY: -3.2,
        peak: 0,
        netTarget: 1.57,
        durTarget: 0.28,
        paceVh: 38,
        opp: 0.85,
      },
    ],
    [
      "扑压z2.4",
      {
        type: "netKill",
        quality: "good",
        fromX: 0,
        fromY: 1.6,
        fromZ: 2.4,
        toX: 1.6,
        toY: -3.1,
        peak: 0,
        netTarget: 1.57,
        durTarget: 0.3,
        paceVh: 42,
        opp: 0.85,
      },
    ],
    [
      "短球发球",
      {
        type: "serveShort",
        fromX: -0.73,
        fromY: -2.18,
        fromZ: 1.15,
        toX: 0.95,
        toY: 2.42,
        peak: SHOT_DEFS.serveShort.peak,
        apexDepth: SHOT_DEFS.serveShort.apexDepth,
        durTarget: SHOT_DEFS.serveShort.dur,
        netTarget: SHOT_DEFS.serveShort.netTarget,
        paceVh: SHOT_DEFS.serveShort.pace,
      },
    ],
    [
      "高远发球",
      {
        type: "serveFlick",
        quality: "good",
        fromX: -0.73,
        fromY: -2.18,
        fromZ: 1.15,
        toX: 1.35,
        toY: 6.22,
        peak: SHOT_DEFS.serveFlick.peak,
        apexDepth: SHOT_DEFS.serveFlick.apexDepth,
        durTarget: SHOT_DEFS.serveFlick.dur,
        paceVh: SHOT_DEFS.serveFlick.pace,
        paceRef: SHOT_DEFS.serveFlick.pace,
      },
    ],
  ];
  var lines = [
    "轨迹采样表（真实物理预制积分表、运行时查表插值：全部球种 a=-g-k|v|v，k=9.81/vt²≈0.2185/m全球种统一、vt=" +
      TUNING.terminalVz +
      "m/s；弧顶型解落点+弧顶高、过网型解落点+过网高、杀球杀速定初速解过网；缓存命中" +
      trajCacheStats.hits +
      "/未命中" +
      trajCacheStats.misses +
      "/预热" +
      trajCacheStats.prewarmed +
      "；面板速=画面合速度×3.6真实口径）非对称抛物线：上升缓、弧顶圆滑、下降陡直且 vz 封顶终端速度(杀/扑下压除外)：平高弧顶约3.35m（出手高+约0.8m）过网后约1.05m贴跳截点过、高远弧顶约" +
      fmt(SHOT_DEFS.clear.peak) +
      "m过网后约2.84m缓降近底线陡落、挑球弧顶约" +
      fmt(SHOT_DEFS.lift.peak) +
      "m好球落底线两角必到位、杀速连续区间重杀深沉/点杀相对尖浅",
  ];
  cases.forEach(function (cs) {
    var sim = cs[1];
    if (SHOT_DEFS[sim.type].mode === "apex" && sim.apexTarget === undefined) sim.apexTarget = sim.peak;
    if (sim.apexDepth === undefined) sim.apexDepth = SHOT_DEFS[sim.type].apexDepth;
    measureTrajectory(sim);
    sim.speedKmh = Math.round(speedKmhOf(sim.path[0].speed)); // 面板初速=轨迹合速度×3.6，与画面同源
    var zs = sim.path.map(function (q) {
      return q.z;
    });
    var peakIdx = zs.indexOf(Math.max.apply(null, zs));
    var singlePeak = true,
      i;
    for (i = 1; i <= peakIdx; i++) if (zs[i] < zs[i - 1] - 0.002) singlePeak = false;
    for (i = peakIdx + 1; i < zs.length; i++) if (zs[i] > zs[i - 1] + 0.002) singlePeak = false;
    var hMono = true;
    for (i = 1; i < sim.path.length; i++)
      if (sim.path[i].hSpeed > sim.path[i - 1].hSpeed + 1e-6) hMono = false;
    var slopeUp = 0; // S形拐点量：弧线斜率 dz/dd=vz/水平速 应单调变陡(只降不升)，上升总量越小越无S形
    for (i = 1; i < sim.path.length; i++) {
      var sl0 = sim.path[i - 1].vz / Math.max(0.05, sim.path[i - 1].hSpeed),
        sl1 = sim.path[i].vz / Math.max(0.05, sim.path[i].hSpeed);
      if (sl1 > sl0) slopeUp += sl1 - sl0;
    }
    var endZ = sim.path[sim.path.length - 1].z;
    var panelArr = Math.round(speedKmhOf(sim.path[sim.path.length - 1].speed));
    var samples = [];
    for (var k = 0; k <= 4; k++) {
      var fr = k / 4,
        pt = trajectoryPoint(sim, fr);
      samples.push(
        fmt(fr * sim.dur) +
          "s y" +
          fmt(pt.y, 1) +
          " z" +
          fmt(pt.z) +
          " 面板" +
          Math.round(speedKmhOf(pt.speed)),
      );
    }
    var landErrMm = Math.round(
      dist2(sim.path[sim.path.length - 1].x, sim.path[sim.path.length - 1].y, sim.toX, sim.toY) * 1000,
    );
    var vzPeak = Math.min.apply(
      null,
      sim.path.map(function (q) {
        return q.vz;
      }),
    ); // 下坠垂直速度峰值：除杀/扑下压外封顶终端速度
    var vzCapOk =
      sim.type === "smash" ||
      sim.type === "netKill" ||
      vzPeak >= -(sim.terminalVz || TUNING.terminalVz) - 0.02;
    var netOk = sim.netZ === null || sim.netZ >= COURT.netH || sim.fault === "net";
    lines.push(
      cs[0] +
        " 飞行" +
        fmt(sim.dur) +
        "s 初速" +
        fmt(sim.v0, 1) +
        "m/s 出手角" +
        fmt(sim.launchAng, 1) +
        "° 弧顶" +
        fmt(sim.maxZ) +
        "m@y=" +
        fmt(sim.apexY) +
        "m 过网" +
        (sim.netZ === null ? "-" : fmt(sim.netZ) + "m") +
        " 前12%飞" +
        fmt(sim.frac12 * 100, 0) +
        "% 50%时飞" +
        fmt(sim.frac50 * 100, 0) +
        "% 面板" +
        sim.speedKmh +
        "→到达" +
        panelArr +
        " 视觉" +
        Math.round(sim.v0Visual) +
        "→" +
        Math.round(sim.vArrVisual) +
        "km/h" +
        " vz峰" +
        fmt(vzPeak, 1) +
        "m/s 下坠" +
        fmt(sim.descentT) +
        "s 封顶" +
        (vzCapOk ? "✓" : "✗") +
        " 落地z" +
        fmt(endZ) +
        " 落点误差" +
        landErrMm +
        "mm" +
        (sim.fault === "net" ? " 判下网" : "") +
        " 单峰" +
        (singlePeak ? "✓" : "✗") +
        " 水平单调降" +
        (hMono ? "✓" : "✗") +
        " 无S形" +
        (slopeUp < 0.25 ? "✓" : "✗") +
        "(斜率上升量" +
        fmt(slopeUp) +
        ")" +
        " 无穿网" +
        (netOk ? "✓" : "✗"),
    );
    lines.push("  " + samples.join(" | "));
  });
  return lines.join("\n");
}
function buildStatsTasks(lines) {
  var goodFront = { score: 0.86, rel: 0.45, z: 2.55 };
  var passiveBack = { score: 0.38, rel: -0.55, z: 1.85 };
  var mid = { score: 0.66, rel: 0.3, z: 2.2 };
  var tasks = [];
  function aiDist(o) {
    // 顺序采样：每拍把上一拍喂回历史/配额(与实战cpuHit同一机制)，不是独立同分布
    var cnt = {},
      lanes = {},
      N = 400,
      hist = [],
      counts = {};
    for (var i = 0; i < N; i++) {
      var oo = Object.assign({}, o, { history: hist.slice(), typeCounts: Object.assign({}, counts) });
      var ch = chooseCpuShot(oo);
      cnt[ch.type] = (cnt[ch.type] || 0) + 1;
      lanes[ch.lane] = (lanes[ch.lane] || 0) + 1;
      hist.push(ch.kind || ch.type);
      if (hist.length > 8) hist.shift();
      counts[ch.kind || ch.type] = (counts[ch.kind || ch.type] || 0) + 1;
    }
    var types = Object.keys(cnt)
      .sort(function (a, b) {
        return cnt[b] - cnt[a];
      })
      .map(function (k) {
        return SHOT_DEFS[k].name + Math.round((cnt[k] / N) * 100) + "%";
      })
      .join(" ");
    return (
      types +
      "｜线路 左" +
      Math.round(((lanes[-1] || 0) / N) * 100) +
      "% 中" +
      Math.round(((lanes[0] || 0) / N) * 100) +
      "% 右" +
      Math.round(((lanes[1] || 0) / N) * 100) +
      "%"
    );
  }
  tasks.push(function () {
    lines.push(
      "星星对打 · 自动统计（模型采样 n=140/组(降采样+分片，手机不卡)，仅作参考，真人手感以 Victor 实测为准）",
    );
    lines.push("参数：" + paramString());
    lines.push("");
    lines.push("球速层级对比表（好球质量采样均值）：球种 初速→过网→到达km/h / 弧顶m / 飞行s / 落点深度m");
    var hierarchyRows = [
      [
        "垂直起跳重杀55cm",
        sampleStats(
          "smash",
          "perfect",
          Object.assign({}, goodFront, { z: 3.1, jumpH: 0.55, jumpKind: "smash" }),
          0.95,
          140,
        ),
      ],
      ["主动重杀(站立)", sampleStats("smash", "perfect", goodFront, 0.95, 140)],
      ["半杀", sampleStats("smash", "good", goodFront, 0.5, 140)],
      ["点杀", sampleStats("smash", "good", mid, 0.1, 140)],
      ["平高球", sampleStats("flatClear", "good", mid, 0, 140)],
      ["平抽球(后场中点)", sampleStats("drive", "good", { score: 0.66, rel: 0.2, z: 1.6 }, 0, 140)],
      ["高抽球(后场低点)", sampleStats("drive", "good", { score: 0.6, rel: -0.2, z: 1.05 }, 0, 140)],
      ["高远球", sampleStats("clear", "good", mid, 0, 140)],
      ["挑球", sampleStats("lift", "good", { score: 0.7, rel: 0.35, z: 1.5 }, 0, 140)],
      ["网前推球(点按Z)", sampleStats("push", "good", { score: 0.7, rel: 0.35, z: 1.5 }, 0, 140)],
      ["慢吊球(X)", sampleStats("drop", "good", Object.assign({}, mid, { dropVariant: "slow" }), 0, 140)],
      ["软压(点按X)", sampleStats("drop", "good", Object.assign({}, mid, { dropVariant: "fast" }), 0, 140)],
      ["被动杀", sampleStats("smash", "weak", passiveBack, 0.95, 140)],
      ["扑球(网前高点)", sampleStats("netKill", "good", { score: 0.75, rel: 0.35, z: 2.0 }, 0, 140)],
      [
        "细腻小球(长按X)",
        sampleStats("net", "good", { score: 0.7, rel: 0.35, z: 1.5, contactDepth: 1.1 }, 0, 140),
      ],
      [
        "挡远网(网前轻点X)",
        sampleStats(
          "push",
          "good",
          { score: 0.7, rel: 0.35, z: 1.45, contactDepth: 1.1, farBlock: true },
          0,
          140,
        ),
      ],
      [
        "贴网低点挑球",
        sampleStats("lift", "good", { score: 0.55, rel: 0.25, z: 0.65, contactDepth: 0.45 }, 0, 140),
      ],
    ];
    hierarchyRows.forEach(function (r) {
      lines.push(
        r[0] +
          "：" +
          Math.round(r[1].speed) +
          "→" +
          Math.round(r[1].speedNet) +
          "→" +
          Math.round(r[1].speedArrival) +
          "km/h / 弧顶" +
          fmt(r[1].peak) +
          "m" +
          (r[1].apexDepth > 0.5 ? "@对方深" + fmt(r[1].apexDepth) + "m" : "") +
          " / 飞行" +
          fmt(r[1].dur) +
          "s / 落深" +
          fmt(r[1].depth) +
          "m",
      );
    });
    lines.push(
      "职业球速对照表（游戏采样初速 vs 职业初速区间 km/h；锚点：Tsai 等精英头顶球研究经 Chen et al. 2009 转引 + 现代 BWF Hawk-Eye 比赛杀速；平高/抽/挑/推/扑/网前为职业比赛常见区间参考）：",
    );
    var proKeys = [
      "smashJump",
      "smash",
      "half",
      "point",
      "flatClear",
      "drive",
      "drive",
      "clear",
      "lift",
      "push",
      "drop",
      "softPress",
      null,
      "netKill",
      "net",
    ];
    hierarchyRows.forEach(function (r, ri) {
      var ref = proKeys[ri] ? PRO_SPEED_REF[proKeys[ri]] : null;
      if (ref)
        lines.push(
          ref.label +
            "：游戏 " +
            Math.round(r[1].speed) +
            " ｜ 职业 " +
            ref.pro +
            (ref.note ? " ｜ " + ref.note : ""),
        );
    });
    lines.push(
      "读法：弧顶对照挡远网约1.8m<抽球约2.0m<推球3.1m(低点推挑3.55m)<平高4.5m<高远7.0m<挑球9.0m。研究锚点：推/挑没有单独弧顶实测数据集——Cohen et al. 2015 把挑球归为网前低下手高远，Chen et al. 2009 转引精英高远初速42-51m/s(151-184km/h)、吊球22-29m/s，Zhou 2024 轨迹仿真高远弧顶约7.0m飞约2.34s，Texier et al. 高远示例58m/s/52°弧顶约9.1m但自然飞行约2.7s——9m弧顶本身不是假的，假的是把飞行压到1.95s还指望初速正常。现挑球飞约2.32s初速约208(仍高于职业、是9m试行档的代价，但不再破300)；推球弧顶3.1m飞约1.21s初速约75，与深推反解量级一致。平高4.5m(主动飞约1.06s/初速约224，中场跳截够不着、退后场下降段截)、高远7.0m(飞约1.92s/初速约198)不变；慢吊偏低是节奏压缩的取舍。起跳博弈：空中平高/高远/吊/杀全能打，落地硬直重杀>平高>高远≈吊>网前小跳，带方向45cm(横移动量落地)比垂直55cm(原地起落)硬直重一档；起跳类型起跳瞬间锁定，空中选方向不改跳高。",
    );
    lines.push(
      "层级校验（按上表采样初速排序生成）： " +
        hierarchyRows
          .slice()
          .sort(function (a, b) {
            return b[1].speed - a[1].speed;
          })
          .map(function (r) {
            return r[0] + Math.round(r[1].speed);
          })
          .join(" > ") +
        "；面板=合速度×3.6真实口径，与画面同源。物理预制表：高远弧顶约" +
        fmt(SHOT_DEFS.clear.peak) +
        "m在过网后约" +
        fmt(SHOT_DEFS.clear.apexDepth, 1) +
        "m缓降、近底线陡落 vs 平高保弧顶约" +
        fmt(SHOT_DEFS.flatClear.peak) +
        "m在过网后约" +
        fmt(SHOT_DEFS.flatClear.apexDepth, 1) +
        "m缓降快压、落深" +
        fmt(SHOT_DEFS.flatClear.depth) +
        "m，站立够不着弧顶、预判起跳截缓降段、退深等下降接；挑球好球落深约" +
        fmt(SHOT_DEFS.lift.depth) +
        "m必到位。平高只由点按Z触发，身前高点基本触发、局面差打勉强平高，真身后/低点改高远，C永不平高；网前点按Z推球/长按Z挑球、点按X勾对角/长按X小球；后场低手位抽球，推球只在网前/中前场。",
    );
    lines.push("");
  });
  tasks.push(function () {
    /* 职业男单失误统计 vs 本模型各局面不到位/失误率（好球接触采样）：
   不到位=深球落深<5.85m或吊/小球回高可扑；挡远网落中场是设计不算不到位。 */
    lines.push("职业男单失误统计（查证锚点）：");
    PRO_ERROR_REF.forEach(function (r) {
      lines.push("· " + r);
    });
    lines.push(
      "本模型各局面采样（好球接触，n=300/格，出界/下网/不到位%）：爽快口径——不到位大幅减少，只在真受迫/极端救球偶尔出现，主动失误以攻边线出界为主，多拍靠拉开站位分胜负。",
    );
    var errSit = [
      ["主动", 0.85, 0.25, 0.85],
      ["均势", 0.62, 0.42, 0.7],
      ["受压", 0.42, 0.62, 0.5],
      ["被动", 0.25, 0.78, 0.35],
    ];
    var errTypes = [
      ["高远", "clear", { score: 0.66, rel: 0.35, z: 2.3, quality: "good", balance: 0.95 }, 0],
      ["平高", "flatClear", { score: 0.66, rel: 0.35, z: 2.3, quality: "good", balance: 0.95 }, 0],
      ["挑球", "lift", { score: 0.66, rel: 0.3, z: 1.55, quality: "good", balance: 0.95 }, 0],
      ["吊球", "drop", { score: 0.66, rel: 0.35, z: 2.3, quality: "good", balance: 0.95 }, 0],
      ["小球", "net", { score: 0.66, rel: 0.3, z: 1.55, quality: "good", balance: 0.95 }, 0],
      ["杀球(蓄0.85)", "smash", { score: 0.66, rel: 0.35, z: 2.3, quality: "good", balance: 0.95 }, 0.85],
    ];
    errTypes.forEach(function (et) {
      var cells = errSit.map(function (es) {
        var out = 0,
          net = 0,
          short = 0,
          N = 300;
        for (var i = 0; i < N; i++) {
          var c = computeShot(
            i % 2 ? "you" : "cpu",
            et[1],
            Object.assign({}, et[2]),
            [-1, 0, 1][i % 3],
            et[3],
            {
              situation: {
                opp: es[1],
                pressure: es[2],
                control: es[3],
                tier: es[0],
                depth: 4.8,
                tight: 0.1,
                streak: 0,
              },
              netStreak: 0,
            },
          );
          if (c.fault === "out") out++;
          else if (c.fault === "net") net++;
          else if (
            et[1] === "clear" || et[1] === "flatClear" || et[1] === "lift"
              ? c.actualDepth < 5.85
              : c.punishable || c.netHigh
          )
            short++;
        }
        return (
          es[0] +
          " " +
          fmt((out / N) * 100, 1) +
          "/" +
          fmt((net / N) * 100, 1) +
          "/" +
          fmt((short / N) * 100, 1)
        );
      });
      lines.push(et[0] + "：" + cells.join(" ｜ "));
    });
    lines.push(
      "弹跳突击（常速削5.4、弹速保持削速前）：腾空距离=原来的75%（airDistScale=" +
        TUNING.airDistScale +
        "，跳高45/55cm、滞空随√h拉长、水平位移不变）：腾空速=起跳瞬间沿向移速×" +
        TUNING.airSpeedRatio +
        "×" +
        TUNING.airDistScale +
        "，玩家全速" +
        fmt(motionConfig.params.playerSpeed, 1) +
        "起跳腾空约" +
        fmt(
          motionConfig.params.playerSpeed * TUNING.airSpeedRatio * TUNING.airDistScale * TUNING.jumpDur,
          1,
        ) +
        "m、半速约" +
        fmt(
          motionConfig.params.playerSpeed * 0.5 * TUNING.airSpeedRatio * TUNING.airDistScale * TUNING.jumpDur,
          2,
        ) +
        "m、站着跳约" +
        fmt(TUNING.hopBasePush * TUNING.airDistScale * TUNING.jumpDur, 2) +
        "m；AI按AI移速" +
        fmt(motionConfig.params.aiSpeed, 1) +
        "同公式全速约" +
        fmt(motionConfig.params.aiSpeed * TUNING.airSpeedRatio * TUNING.airDistScale * TUNING.jumpDur, 1) +
        "m。落地恢复随腾空速涨（0.14-0.30s）。",
    );
    lines.push("");
  });
  tasks.push(function () {
    lines.push(trajectoryTable());
    lines.push("");
  });
  tasks.push(function () {
    lines.push(
      "杀球对比（杀速=蓄力×机会×起跳方式：站立满格400/垂直起跳432，点杀几乎不掉重心、半杀/重杀/跳杀硬直递增且可感、发力足失误偏出界，玩家/AI同公式） 初速→过网→到达km/h / 飞行s / 落深m / 模型估算得分率% / 失误%(出界+下网) / 落点偏差m（重杀深沉、点杀尖浅）",
    );
    [
      ["点杀(轻点)", sampleStats("smash", "good", mid, 0.1, 140)],
      ["半杀(中蓄)", sampleStats("smash", "good", goodFront, 0.5, 140)],
      ["主动重杀(短高球蓄满高点身前)", sampleStats("smash", "perfect", goodFront, 0.95, 140)],
      [
        "垂直起跳重杀(到位55cm)",
        sampleStats(
          "smash",
          "perfect",
          Object.assign({}, goodFront, { z: 3.1, jumpH: 0.55, jumpKind: "smash" }),
          0.95,
          140,
        ),
      ],
      [
        "抢点点杀(中场抢高点)",
        sampleStats("smash", "good", { score: 0.8, rel: 0.45, z: 2.3, intercept: true }, 0.15, 140),
      ],
      ["被动硬杀(深高远底线身后)", sampleStats("smash", "weak", passiveBack, 0.95, 140)],
    ].forEach(function (r) {
      lines.push(
        r[0] +
          "：" +
          Math.round(r[1].speed) +
          "→" +
          Math.round(r[1].speedNet) +
          "→" +
          Math.round(r[1].speedArrival) +
          " / " +
          fmt(r[1].dur) +
          "s / 落深" +
          fmt(r[1].depth) +
          "m / 得分率~" +
          fmt(r[1].scoreRate, 0) +
          "% / 失误" +
          fmt(r[1].faultRate, 1) +
          "%(" +
          fmt(r[1].outRate, 1) +
          "+" +
          fmt(r[1].netRate, 1) +
          ") / 偏" +
          fmt(r[1].dev) +
          "±" +
          fmt(r[1].devSd) +
          "m",
      );
    });
    lines.push(
      "读法：深高远硬杀初速和到达速都远低于短高重杀，飞行更久、得分率低；抢点初速不是最高，但飞行最短、抢时间，得分率不输重杀。",
    );
    lines.push(
      "落点偏移发力曲线 σx（好球接触）：快吊105km/h σx" +
        fmt(powerOffsetSigma(105, "good", 0.7).x) +
        "m / 软压140km/h σx" +
        fmt(powerOffsetSigma(140, "good", 0.7).x) +
        "m / 点杀230 σx" +
        fmt(powerOffsetSigma(230, "good", 0.7).x) +
        "m / 半杀330 σx" +
        fmt(powerOffsetSigma(330, "good", 0.7).x) +
        "m / 重杀400 σx" +
        fmt(powerOffsetSigma(400, "good", 0.7).x) +
        "m（完美接触×0.72、勉强×1.25）：发力小落点准敢压边，发力大偏移大但不送分，爽快优先。",
    );
    lines.push("");
  });
  tasks.push(function () {
    /* 局面函数采样：同一按键在不同局面下的降档/质量，证明不是随时主动球 */
    function sit(opp, pressure, control, streak, tight) {
      return {
        opp: opp,
        pressure: pressure,
        control: control,
        tier: opp >= 0.72 ? "主动" : opp >= 0.54 ? "均势" : opp >= 0.36 ? "受压" : "被动",
        incomingType: null,
        incomingKmh: 45,
        streak: streak || 0,
        tight: tight || 0,
      };
    }
    lines.push("局面函数采样（主动opp/压力/控球 → 出球质量）：");
    [
      [
        "杀球 好机会满蓄 opp0.90",
        "smash",
        "perfect",
        { score: 0.9, rel: 0.42, z: 2.58, situation: sit(0.9, 0.25, 0.9) },
        1,
      ],
      [
        "杀球 好机会半蓄 opp0.90",
        "smash",
        "perfect",
        { score: 0.9, rel: 0.42, z: 2.58, situation: sit(0.9, 0.25, 0.9) },
        0.5,
      ],
      [
        "杀球 均势满蓄 opp0.60",
        "smash",
        "good",
        { score: 0.72, rel: 0.35, z: 2.42, situation: sit(0.6, 0.4, 0.75) },
        1,
      ],
      [
        "杀球 受压满蓄 opp0.40",
        "smash",
        "good",
        { score: 0.58, rel: 0.15, z: 2.25, situation: sit(0.4, 0.55, 0.6) },
        1,
      ],
      [
        "杀球 被动满蓄 opp0.25",
        "smash",
        "weak",
        { score: 0.4, rel: -0.4, z: 2.0, situation: sit(0.25, 0.6, 0.5) },
        1,
      ],
      [
        "平高 主动 opp0.85",
        "flatClear",
        "good",
        { score: 0.8, rel: 0.4, z: 2.45, situation: sit(0.85, 0.3, 0.85) },
        0,
      ],
      [
        "平高 均势边缘 opp0.58",
        "flatClear",
        "good",
        { score: 0.62, rel: 0.25, z: 2.3, situation: sit(0.58, 0.45, 0.7) },
        0,
      ],
      [
        "挡远网 接杀压力0.92",
        "push",
        "good",
        { score: 0.62, rel: 0.3, z: 1.25, block: true, situation: sit(0.32, 0.92, 0.55) },
        0,
      ],
      [
        "挡远网 接抽压力0.72",
        "push",
        "good",
        { score: 0.66, rel: 0.3, z: 1.35, block: true, situation: sit(0.42, 0.72, 0.65) },
        0,
      ],
      [
        "小球 斗网第1拍控球0.85",
        "net",
        "good",
        { score: 0.72, rel: 0.35, z: 1.55, netStreak: 0, situation: sit(0.62, 0.3, 0.85, 0, 0.3) },
        0,
      ],
      [
        "小球 斗网第4拍贴网控球0.30",
        "net",
        "good",
        { score: 0.58, rel: 0.25, z: 1.05, netStreak: 3, situation: sit(0.42, 0.4, 0.3, 3, 0.85) },
        0,
      ],
      [
        "小球 斗网第6拍贴网控球0.16",
        "net",
        "weak",
        { score: 0.45, rel: 0.15, z: 0.85, netStreak: 5, situation: sit(0.34, 0.45, 0.16, 5, 0.95) },
        0,
      ],
      [
        "挑球 正常 opp0.62",
        "lift",
        "good",
        { score: 0.7, rel: 0.35, z: 1.35, netStreak: 0, situation: sit(0.62, 0.35, 0.75, 0, 0.35) },
        0,
      ],
      [
        "挑球 斗网贴网脱离 opp0.36控球0.28",
        "lift",
        "weak",
        { score: 0.48, rel: 0.25, z: 0.95, netStreak: 3, situation: sit(0.36, 0.45, 0.28, 3, 0.9) },
        0,
      ],
      [
        "挑球 普通被动 opp0.30",
        "lift",
        "weak",
        { score: 0.42, rel: 0.1, z: 0.9, netStreak: 0, situation: sit(0.3, 0.55, 0.45, 0, 0.55) },
        0,
      ],
      [
        "挑球 极端贴网低点 opp0.12",
        "lift",
        "weak",
        { score: 0.3, rel: -0.1, z: 0.5, netStreak: 4, situation: sit(0.12, 0.7, 0.14, 4, 0.95) },
        0,
      ],
      [
        "高远 普通被动身后 opp0.28",
        "clear",
        "weak",
        { score: 0.4, rel: -0.45, z: 2.05, situation: sit(0.28, 0.6, 0.5) },
        0,
      ],
      [
        "吊球 主动 opp0.82",
        "drop",
        "good",
        { score: 0.8, rel: 0.4, z: 2.45, situation: sit(0.82, 0.3, 0.85) },
        0,
      ],
      [
        "吊球 太被动 opp0.26",
        "drop",
        "weak",
        { score: 0.38, rel: -0.45, z: 1.85, situation: sit(0.26, 0.6, 0.5) },
        0,
      ],
    ].forEach(function (r) {
      var st = sampleStats(r[1], r[2], r[3], r[4], 200);
      lines.push(
        r[0] +
          "：初速" +
          Math.round(st.speed) +
          "km/h 落深" +
          fmt(st.depth) +
          "m 弧顶" +
          fmt(st.peak) +
          "m" +
          (st.netTarget ? " 过网目标" + fmt(st.netTarget) + "m" : "") +
          " 飞行" +
          fmt(st.dur) +
          "s 失误" +
          fmt(st.faultRate, 1) +
          "%(下网" +
          fmt(st.netRate, 1) +
          "%)" +
          (st.punishRate ? " 可扑" + fmt(st.punishRate, 0) + "%" : "") +
          (st.highRate ? " 回高" + fmt(st.highRate, 0) + "%" : ""),
      );
    });
    var flatCases = [
      [
        "短高球身前高点",
        { x: 0, y: 4.0 },
        { rel: 0.42, z: 2.5, score: 0.88, label: "高点·身前" },
        { type: "clear", actualDepth: 4.35, quality: "good", speedKmh: 180 },
      ],
      [
        "深高远压底线身前",
        { x: 0, y: 5.6 },
        { rel: 0.25, z: 2.35, score: 0.62, label: "高点·身前" },
        { type: "clear", actualDepth: 6.38, quality: "good", speedKmh: 260 },
      ],
      [
        "深高远身后",
        { x: 0, y: 5.8 },
        { rel: -0.45, z: 2.2, score: 0.5, label: "高点·身后" },
        { type: "clear", actualDepth: 6.38, quality: "good", speedKmh: 260 },
      ],
      [
        "平高来球中场",
        { x: 0, y: 4.4 },
        { rel: 0.3, z: 2.3, score: 0.66, label: "高点·身前" },
        { type: "flatClear", actualDepth: 6.32, quality: "good", speedKmh: 275 },
      ],
    ];
    lines.push(
      "平高触发判定（点按Z）： " +
        flatCases
          .map(function (fc) {
            var rr = resolveShotIntent("z", fc[1], true, fc[2], fc[3], { zMode: "short", ctx: "back" });
            return (
              fc[0] +
              "→" +
              SHOT_DEFS[rr.type].name +
              "(" +
              rr.reason +
              "·主动" +
              Math.round(rr.cls.sit.opp * 100) +
              "%)"
            );
          })
          .join(" ｜ "),
    );
    lines.push(
      "读法：400+只出现在好机会满蓄、压边线不降速；平高受压自动改高远；挡网随来球压力变远；斗网失误只看击球质量（危险黄/红牌），挑球脱离超高又深拉开对手（极端才短）；软压五六成力压中场限制回球；主动吊下网率近乎零，被动吊回高可扑。",
    );
    lines.push("");
  });
  tasks.push(function () {
    lines.push("初速 / 偏差 / 失误%");
    ["clear", "drop", "lift", "net", "push", "drive"].forEach(function (type) {
      var contact =
        type === "lift" || type === "net" || type === "push"
          ? { score: 0.7, rel: 0.35, z: 1.5 }
          : type === "drive"
            ? { score: 0.6, rel: -0.1, z: 1.2 }
            : mid;
      var parts = ["perfect", "good", "weak"].map(function (q) {
        var st = sampleStats(
          type,
          q,
          Object.assign({}, contact, { score: q === "perfect" ? 0.88 : q === "good" ? 0.66 : 0.4 }),
          0,
          140,
        );
        return q + " " + Math.round(st.speed) + "km/h 偏" + fmt(st.dev) + " 失" + fmt(st.faultRate, 1) + "%";
      });
      lines.push(SHOT_DEFS[type].name + "：" + parts.join(" ｜ "));
    });
    lines.push("");
    lines.push(
      "同球种多次采样落点不重合，偏差标准差见上；瞄边线/底线时出界率自然上升。AI 与玩家共用同一散布/失误模型。",
    );
    lines.push("");
  });
  tasks.push(function () {
    ["clear", "flatClear"].forEach(function (type) {
      var st = sampleStats(type, "good", mid, 0, 140);
      lines.push(
        SHOT_DEFS[type].name +
          "(好球)：" +
          Math.round(st.speed) +
          "→" +
          Math.round(st.speedNet) +
          "→" +
          Math.round(st.speedArrival) +
          "km/h · 飞行" +
          fmt(st.dur) +
          "s · 失误" +
          fmt(st.faultRate, 1) +
          "% · " +
          SHOT_DEFS[type].tag,
      );
    });
    (function () {
      /* 平高可截率：与实战同一 isInterceptContact 判据。防守方站位深度固定、
   只横移追线路（反应+跑位时间够才算到），到点后用同一函数判能不能截。 */
      function interceptRate(quality, stanceY, jumping) {
        var hit = 0,
          N = 140;
        for (var i = 0; i < N; i++) {
          var lane = [-1, 0, 1][i % 3];
          var c = computeShot(
            "you",
            "flatClear",
            {
              score: quality === "weak" ? 0.4 : quality === "perfect" ? 0.86 : 0.72,
              rel: 0.35,
              z: quality === "weak" ? 2.3 : 2.45,
              quality: quality,
            },
            lane,
            0,
          );
          if (c.fault) continue;
          var sim = {
            type: "flatClear",
            quality: quality,
            netHigh: c.netHigh,
            actualDepth: c.actualDepth,
            fromX: 0,
            fromY: 5.0,
            fromZ: quality === "weak" ? 2.3 : 2.45,
            toX: c.actualX,
            toY: -c.actualDepth,
            peak: c.peak,
            apexTarget: c.apexTarget,
            apexDepth: c.apexDepth,
            netTarget: c.netTarget,
            durTarget: c.durTarget,
            paceVh: c.paceVh,
            paceRef: c.paceRef,
            speedKmh: c.speedKmh,
          };
          measureTrajectory(sim);
          var startX = rand(-0.8, 0.8),
            can = false;
          for (var t = 0.08; t <= 0.95 && !can; t += 0.012) {
            var pp = trajectoryPoint(sim, t);
            if (pp.y > -0.2) continue;
            var dist = Math.abs(pp.x - startX);
            var need =
              motionConfig.params.aiReact / 1000 +
              travelTime(Math.max(0, dist - 0.35), aiSpeedNow(), motionConfig.AI_ACCEL);
            if (need > t * sim.dur) continue;
            var contact = { z: pp.z, rel: pp.y + stanceY, dxy: Math.abs(pp.y + stanceY) };
            var actorSim = jumping
              ? {
                  x: pp.x,
                  y: -stanceY,
                  jumpT: TUNING.jumpDur / 2,
                  jumpDur: TUNING.jumpDur,
                  jumpAmp: TUNING.jumpAmp,
                }
              : { x: pp.x, y: -stanceY, jumpT: -1 };
            if (isInterceptContact(sim, actorSim, contact)) can = true;
          }
          if (can) hit++;
        }
        return (hit / N) * 100;
      }
      ["perfect", "good", "weak"].forEach(function (q) {
        var st = sampleStats(
          "flatClear",
          q,
          {
            score: q === "perfect" ? 0.86 : q === "good" ? 0.72 : 0.4,
            rel: 0.35,
            z: q === "weak" ? 2.3 : 2.45,
          },
          0,
          200,
        );
        lines.push(
          "平高(" +
            (q === "perfect" ? "完美" : q === "good" ? "好球" : "弱球") +
            ")出界率 " +
            fmt(st.outRate, 1) +
            "% · 总失误 " +
            fmt(st.faultRate, 1) +
            "% · 落深均值 " +
            fmt(st.depth) +
            "m（好球落点约6.32压底线，弱球也压后场、很少短到送截）",
        );
      });
      lines.push(
        "平高可截率(isInterceptContact统一口径，窗口深" +
          fmt(TUNING.flatIntercept.minDepth) +
          "-" +
          fmt(TUNING.flatIntercept.maxDepth) +
          "m/球高" +
          fmt(TUNING.flatIntercept.minZ) +
          "-" +
          fmt(TUNING.flatIntercept.maxZ) +
          "m/横向≤" +
          fmt(TUNING.flatIntercept.maxDxy) +
          "m/腾空≥" +
          fmt(TUNING.flatIntercept.minJump) +
          "m)：站立截好平高 ~" +
          fmt(interceptRate("good", 2.6, false), 0) +
          "%、base位站立 ~" +
          fmt(interceptRate("good", 3.55, false), 0) +
          "%（弧顶4.5m，中场站着/跳起都够不着）；预判起跳 base(深3.55m) ~" +
          fmt(interceptRate("good", 3.55, true), 0) +
          "% · 退到下降段(深5.0m) ~" +
          fmt(interceptRate("good", 5.0, true), 0) +
          "% · 退深(深5.2m) ~" +
          fmt(interceptRate("good", 5.2, true), 0) +
          "%；弱平高预判起跳退到深5.0m ~" +
          fmt(interceptRate("weak", 5.0, true), 0) +
          "%（退太深截不了，只能退底线接）",
      );
      (function () {
        var simF = {
          type: "flatClear",
          quality: "good",
          fromX: 0,
          fromY: 5.0,
          fromZ: 2.45,
          toX: SHOT_DEFS.flatClear.laneX,
          toY: -SHOT_DEFS.flatClear.depth,
          peak: SHOT_DEFS.flatClear.peak,
          apexTarget: SHOT_DEFS.flatClear.peak,
          apexDepth: SHOT_DEFS.flatClear.apexDepth,
          netTarget: SHOT_DEFS.flatClear.netTarget,
          durTarget: motionConfig.params.flatDur * 0.88,
          paceVh: SHOT_DEFS.flatClear.pace,
          paceRef: SHOT_DEFS.flatClear.pace,
          speedKmh: speedKmhOf(SHOT_DEFS.flatClear.pace),
        }; // 主动平高 durTarget=flatDur×0.88，与 computeShot 同口径
        measureTrajectory(simF);
        var z23 = null,
          z32 = null,
          midZ = null;
        for (var t = 0.05; t <= 0.98; t += 0.01) {
          var pp = trajectoryPoint(simF, t);
          if (z23 === null && -pp.y >= 2.3) z23 = pp.z;
          if (z32 === null && -pp.y >= 3.2) z32 = pp.z;
          if (midZ === null && -pp.y >= 3.9) midZ = pp.z;
        }
        lines.push(
          "平高高度实测(好球，击球点2.45m)：弧顶" +
            fmt(simF.maxZ) +
            "m@对方深" +
            fmt(simF.apexDepthActual) +
            "m(物理输出) · 过网" +
            fmt(simF.netZ) +
            "m · 对方深2.3m处" +
            fmt(z23) +
            "m · 深3.2m处" +
            fmt(z32) +
            "m · 深3.9m处" +
            fmt(midZ) +
            "m · 飞行" +
            fmt(simF.dur) +
            "s落深" +
            fmt(SHOT_DEFS.flatClear.depth) +
            "m压底线两角；站立击球点" +
            fmt(reachOf(player)) +
            "m够不着中场球高，退到后场下降段预判起跳截，或退底线等下降接。AI起跳只按计划(站位深≤" +
            fmt(TUNING.aiFlatJumpMaxDepth0, 1) +
            "m+线路预判带误差+腾空对准击球点)，跑位救球不乱跳。",
        );
      })();
      lines.push(
        "AI选球分布(顺序采样含连打惩罚/配额) 后场可平高·你站中场：" +
          aiDist({
            ctx: "back",
            incomingType: "clear",
            incomingDepth: 5.4,
            cpuY: -4.8,
            rel: 0.3,
            z: 2.3,
            intercept: false,
            playerX: 0,
            playerY: 3.55,
            canFlat: true,
            tactic: "拉吊",
            intent: { kind: "调动", stepsLeft: 2 },
          }) +
          "（旧版平高85%）",
      );
      lines.push(
        "AI选球分布 你退深时：" +
          aiDist({
            ctx: "back",
            incomingType: "lift",
            incomingDepth: 5.4,
            cpuY: -4.8,
            rel: 0.3,
            z: 2.3,
            intercept: false,
            playerX: 0,
            playerY: 5.6,
            canFlat: true,
            tactic: "拉吊",
            intent: { kind: "调动", stepsLeft: 2 },
          }) +
          "（旧版吊球95%）",
      );
      lines.push(
        "AI选球分布 深高远压底线：" +
          aiDist({
            ctx: "back",
            incomingType: "clear",
            incomingDepth: 6.3,
            cpuY: -5.9,
            rel: -0.4,
            z: 2.0,
            intercept: false,
            playerX: 0,
            playerY: 3.55,
            canFlat: false,
            tactic: "拉吊",
            intent: { kind: "调动", stepsLeft: 2 },
          }),
      );
      lines.push(
        "AI选球分布 后场低手位接杀：" +
          aiDist({
            ctx: "back",
            incomingType: "smash",
            incomingDepth: 3.2,
            cpuY: -4.9,
            rel: 0.1,
            z: 1.05,
            intercept: false,
            playerX: 0,
            playerY: 3.55,
            canFlat: false,
            tactic: "拉吊",
            intent: { kind: "调动", stepsLeft: 2 },
          }) +
          "（应含抽球、无推球）",
      );
      lines.push(
        "AI选球分布 中性意图·你站正手侧(x=0.6)：" +
          aiDist({
            ctx: "back",
            incomingType: "clear",
            incomingDepth: 5.4,
            cpuY: -4.8,
            rel: 0.3,
            z: 2.3,
            intercept: false,
            playerX: 0.6,
            playerY: 3.9,
            canFlat: true,
            tactic: "拉吊",
            intent: null,
          }) +
          "（线路偏置只在针对反手意图生效，旧版中性72%打反手侧）",
      );
      lines.push(
        "击球点判定案例（意图→实际）：身前高点点按Z=" +
          resolveShotIntent(
            "z",
            { x: 0, y: 4.2 },
            true,
            { rel: 0.4, z: 2.45, score: 0.85, label: "高点·身前" },
            null,
            { zMode: "short" },
          ).reason +
          " / Z=" +
          resolveShotIntent(
            "z",
            { x: 0, y: 4.2 },
            true,
            { rel: 0.4, z: 2.45, score: 0.85, label: "高点·身前" },
            null,
            { zMode: "long" },
          ).reason +
          " / 身后点按Z=" +
          resolveShotIntent(
            "z",
            { x: 0, y: 5.6 },
            true,
            { rel: -0.5, z: 2.2, score: 0.5, label: "高点·身后" },
            null,
            { zMode: "short" },
          ).reason +
          " / 身后C=" +
          resolveShotIntent(
            "c",
            { x: 0, y: 5.6 },
            true,
            { rel: -0.45, z: 2.2, score: 0.55, label: "高点·身后" },
            null,
            {},
          ).reason +
          " / 低手位C=" +
          resolveShotIntent(
            "c",
            { x: 0, y: 4.6 },
            true,
            { rel: 0.2, z: 0.95, score: 0.45, label: "低点·身前" },
            null,
            {},
          ).reason +
          " / 身前高点C=" +
          resolveShotIntent(
            "c",
            { x: 0, y: 4.2 },
            true,
            { rel: 0.4, z: 2.45, score: 0.85, label: "高点·身前" },
            null,
            {},
          ).reason +
          "(C永不平高)" +
          " / 过顶迟到C=" +
          resolveShotIntent(
            "c",
            { x: 0, y: 5.8 },
            true,
            { rel: -0.7, z: 1.5, score: 0.35, label: "中点·身后" },
            null,
            {},
          ).reason +
          " / 网前点按Z=" +
          resolveShotIntent(
            "z",
            { x: 0, y: 1.6 },
            true,
            { rel: 0.3, z: 1.5, score: 0.7, label: "中点·身前" },
            null,
            { zMode: "short" },
          ).reason +
          " / 网前Z=" +
          resolveShotIntent(
            "z",
            { x: 0, y: 1.6 },
            true,
            { rel: 0.3, z: 1.1, score: 0.6, label: "低点·身前" },
            null,
            { zMode: "long" },
          ).reason +
          " / 网前低点C=" +
          resolveShotIntent(
            "c",
            { x: 0, y: 1.6 },
            true,
            { rel: 0.3, z: 1.1, score: 0.6, label: "低点·身前" },
            null,
            {},
          ).reason +
          "(推球只在网前)",
      );
      (function () {
        var duelCases = [
          ["好点高位", { quality: "perfect", score: 0.85, rel: 0.35, z: 1.7 }, 6],
          ["均势中点", { quality: "good", score: 0.66, rel: 0.3, z: 1.55 }, 6],
          ["贴网低点", { quality: "good", score: 0.52, rel: 0.2, z: 1.05 }, 3],
          ["极端低点", { quality: "weak", score: 0.36, rel: 0.05, z: 0.75 }, 3],
        ];
        var parts = duelCases.map(function (dc) {
          var faults = 0,
            highs = 0,
            qSum = 0,
            N = 200;
          for (var i = 0; i < N; i++) {
            var c = computeShot("you", "net", Object.assign({}, dc[1]), [-1, 0, 1][i % 3], 0, {
              netStreak: dc[2],
            });
            if (c.fault) faults++;
            if (c.netHigh) highs++;
            qSum += c.netQuality || 0;
          }
          return (
            dc[0] +
            "(质量" +
            fmt(qSum / N, 2) +
            ")失误" +
            fmt((faults / N) * 100, 1) +
            "%/回高" +
            fmt((highs / N) * 100, 0) +
            "%"
          );
        });
        lines.push(
          "斗网失误（按击球质量采样，拍数本身不扣）：" +
            parts.join(" → ") +
            "；质量好基本不失误，贴网低点质量危险才回高/下网，挑球脱离拉开对手。",
        );
      })();
    })(); // 关闭平高拦截/AI分布外层 IIFE（不跨分片）
  });
  tasks.push(function () {
    lines.push(
      "AI战术分布 突击·你被拉开站边线： " +
        aiDist({
          ctx: "back",
          incomingType: "clear",
          incomingDepth: 5.4,
          cpuY: -4.8,
          rel: 0.3,
          z: 2.3,
          intercept: false,
          playerX: 1.8,
          playerY: 4.6,
          canFlat: true,
          tactic: "拉吊",
          intent: { kind: "突击", stepsLeft: 1 },
        }) +
        "（拉开后转突击：平高/杀/软压打空当，不再慢慢拉吊）",
    );
    lines.push(
      "AI战术分布 网前·你站中场：" +
        aiDist({
          ctx: "net",
          incomingType: "net",
          incomingDepth: 0.7,
          cpuY: -1.6,
          rel: 0.3,
          z: 1.55,
          intercept: false,
          playerX: 0,
          playerY: 3.55,
          tactic: "控网抢攻",
          netStreak: 1,
          intent: { kind: "逼挑", stepsLeft: 2 },
        }) +
        "（旧版推球72%）",
    );
    lines.push(
      "AI战术分布 网前·你退深：" +
        aiDist({
          ctx: "net",
          incomingType: "net",
          incomingDepth: 0.7,
          cpuY: -1.6,
          rel: 0.3,
          z: 1.55,
          intercept: false,
          playerX: 0,
          playerY: 5.6,
          tactic: "控网抢攻",
          netStreak: 1,
          intent: { kind: "逼挑", stepsLeft: 2 },
        }) +
        "（旧版小球100%）",
    );
    lines.push(
      "AI战术分布 斗网第4拍：" +
        aiDist({
          ctx: "net",
          incomingType: "net",
          incomingDepth: 0.7,
          cpuY: -1.6,
          rel: 0.3,
          z: 1.55,
          intercept: false,
          playerX: 0,
          playerY: 3.55,
          tactic: "控网抢攻",
          netStreak: 3,
          intent: { kind: "逼挑", stepsLeft: 2 },
        }),
    );
    var ci = camInfo();
    lines.push(
      "比例实测(真3D)：默认宽度" +
        fmt(ci.width) +
        " 距离" +
        fmt(ci.dist, 1) +
        "m 俯仰" +
        fmt(ci.pitch, 1) +
        "° · 近角占半宽" +
        fmt(ci.nearCornerXPct, 0) +
        "% 四角" +
        (ci.cornersIn ? "在框内" : "出框") +
        " · 近端球员" +
        fmt(ci.nearPlayerPct, 0) +
        "%H 远端" +
        fmt(ci.farPlayerPct, 0) +
        "%H · 网高/星高=" +
        fmt(ci.netVsPlayer) +
        " 拍长/星高=" +
        fmt(ci.racketVsPlayer) +
        " · 近底线单打宽占屏宽" +
        fmt(ci.singlesWidthNearPct, 0) +
        "%",
    );
    lines.push("");
  });
  tasks.push(function () {
    lines.push("接球可达性（从 base 出发，含反应延迟，移速/判定取当前参数）：");
    [
      [
        "玩家接普通吊球(左/中/右)",
        "drop",
        0.4,
        motionConfig.params.playerSpeed,
        motionConfig.params.hitRadius,
        motionConfig.PLAYER_ACCEL,
      ],
      [
        "AI 接普通吊球(左/中/右)",
        "drop",
        motionConfig.params.aiReact / 1000,
        motionConfig.params.aiSpeed,
        motionConfig.params.hitRadius - 0.12,
        motionConfig.AI_ACCEL,
      ],
      [
        "AI 接网前推球(左/中/右)",
        "push",
        motionConfig.params.aiReact / 1000,
        motionConfig.params.aiSpeed,
        motionConfig.params.hitRadius - 0.12,
        motionConfig.AI_ACCEL,
      ],
      [
        "玩家接网前推球(左/中/右)",
        "push",
        0.4,
        motionConfig.params.playerSpeed,
        motionConfig.params.hitRadius,
        motionConfig.PLAYER_ACCEL,
      ],
      [
        "玩家接网前小球(左/中/右)",
        "net",
        0.4,
        motionConfig.params.playerSpeed,
        motionConfig.params.hitRadius,
        motionConfig.PLAYER_ACCEL,
      ],
      [
        "玩家接高远(左/中/右)",
        "clear",
        0.4,
        motionConfig.params.playerSpeed,
        motionConfig.params.hitRadius,
        motionConfig.PLAYER_ACCEL,
      ],
      [
        "玩家接平高(左/中/右)",
        "flatClear",
        0.4,
        motionConfig.params.playerSpeed,
        motionConfig.params.hitRadius,
        motionConfig.PLAYER_ACCEL,
      ],
      [
        "玩家接抽球(左/中/右)",
        "drive",
        0.4,
        motionConfig.params.playerSpeed,
        motionConfig.params.hitRadius,
        motionConfig.PLAYER_ACCEL,
      ],
      [
        "AI 接抽球(左/中/右)",
        "drive",
        motionConfig.params.aiReact / 1000,
        motionConfig.params.aiSpeed,
        motionConfig.params.hitRadius - 0.12,
        motionConfig.AI_ACCEL,
      ],
    ].forEach(function (r) {
      var parts = [-1.95, 0, 1.95].map(function (lx) {
        var sim = simulateReceive(r[1], lx, r[2], r[3], r[4], r[5]);
        return (
          (lx < 0 ? "左" : lx > 0 ? "右" : "中") +
          (sim.ok ? "接到@" + fmt(sim.hitAt) + "s" : "没接到(最近" + fmt(sim.minD) + "m)") +
          "/飞行" +
          fmt(sim.dur) +
          "s 跑" +
          fmt(sim.runDist) +
          "m"
        );
      });
      lines.push(r[0] + "：" + parts.join(" ｜ "));
    });
    var pushSim = simulateReceive(
      "push",
      1.62,
      motionConfig.params.aiReact / 1000,
      motionConfig.params.aiSpeed,
      motionConfig.params.hitRadius - 0.12,
      motionConfig.AI_ACCEL,
    );
    var pushSample = sampleStats("push", "good", { score: 0.7, rel: 0.35, z: 1.5 }, 0, 140);
    lines.push(
      "网前推球实测(物理预制表)：飞行 " +
        fmt(pushSim.dur) +
        "s · 落点深度约 " +
        fmt(SHOT_DEFS.push.depth) +
        "m(后场) · 初速约 " +
        Math.round(pushSample.speed) +
        "km/h · 最高点 " +
        fmt(pushSim.maxZ) +
        "m · 过网余量 " +
        fmt(pushSim.netZ - COURT.netH) +
        "m · AI从base接 " +
        (pushSim.ok ? "接到@" + fmt(pushSim.hitAt) + "s" : "没接到") +
        "；对比小球 " +
        fmt(motionConfig.params.netDur) +
        "s / 挑球 " +
        fmt(motionConfig.params.liftDur) +
        "s，网前推球介于两者之间、安全回高。",
    );
    var dropSim = simulateReceive(
      "drop",
      1.52,
      0.4,
      motionConfig.params.playerSpeed,
      motionConfig.params.hitRadius,
      motionConfig.PLAYER_ACCEL,
    );
    lines.push(
      "吊球飞行 " +
        fmt(dropSim.dur) +
        "s · 最高点 " +
        fmt(dropSim.maxZ) +
        "m · 过网 " +
        fmt(dropSim.netZ) +
        "m（余量 " +
        fmt(dropSim.netZ - COURT.netH) +
        "m）· 玩家移速 " +
        motionConfig.params.playerSpeed.toFixed(1) +
        "m/s / AI " +
        motionConfig.params.aiSpeed.toFixed(1) +
        "m/s · 四角回 base 最慢 " +
        fmt(cornerReturnTime(motionConfig.params.playerSpeed, motionConfig.PLAYER_ACCEL)) +
        "s（玩家）/ " +
        fmt(cornerReturnTime(motionConfig.params.aiSpeed, motionConfig.AI_ACCEL)) +
        "s（AI）",
    );
    lines.push(
      "身高/击球点：你" +
        fmt(motionConfig.params.playerHeight) +
        "m 站立" +
        fmt(reachOf(player)) +
        "m；AI" +
        fmt(motionConfig.params.aiHeight) +
        "m 站立" +
        fmt(reachOf(cpu)) +
        "m。重杀威胁来自完美满蓄初速站立约400/垂直起跳约432km/h+贴网下压，统一阻力k=0.2185后衰减后过网约三成半、到达约一成半（旧分叉k过网约三成）；半杀/点杀按蓄力与击球点连续分布，点杀几乎不掉重心。",
    );
    (function () {
      var backLane = 0,
        N2 = 300;
      for (var i2 = 0; i2 < N2; i2++) {
        var ch = chooseCpuShot({
          ctx: "back",
          incomingType: "clear",
          incomingDepth: 5.4,
          cpuY: -4.8,
          rel: 0.3,
          z: 2.3,
          intercept: false,
          playerX: 0.6,
          playerY: 3.9,
          playerVx: 0,
          playerVy: 0,
          diff: 3,
          tactic: "拉吊",
          canFlat: true,
          intent: { kind: "针对反手", stepsLeft: 2 },
        });
        if (ch.lane < 0) backLane++;
      }
      var neutralLane = 0;
      for (var i4 = 0; i4 < N2; i4++) {
        var ch4 = chooseCpuShot({
          ctx: "back",
          incomingType: "clear",
          incomingDepth: 5.4,
          cpuY: -4.8,
          rel: 0.3,
          z: 2.3,
          intercept: false,
          playerX: 0.6,
          playerY: 3.9,
          playerVx: 0,
          playerVy: 0,
          canFlat: true,
          tactic: "拉吊",
          intent: null,
        });
        if (ch4.lane < 0) neutralLane++;
      }
      lines.push(
        "AI线路偏置：中性意图打反手侧 ~" +
          fmt((neutralLane / N2) * 100, 0) +
          "%（基础偏置已删，只剩距离自然倾向，旧版72%）；针对反手意图时见下行。",
      );
      lines.push(
        "AI针对反手：打向反手侧线路占比 ~" +
          fmt((backLane / N2) * 100, 0) +
          "%；反手回球更慢更散、线路×0.62，反手不杀/不点杀/不平高。移动：玩家移速" +
          fmt(motionConfig.params.playerSpeed, 1) +
          "封顶、AI" +
          fmt(motionConfig.params.aiSpeed, 1) +
          "，Shift跳跃加速×" +
          TUNING.hopMult.toFixed(2) +
          "斜坡、无步法术语/转身，只拼球路落点；重心每跳扣" +
          TUNING.balancePerJump +
          "、恢复" +
          TUNING.balanceRecover +
          "/s。",
      );
    })();
    var thinkTotalMs = 0,
      thinkCount = 300;
    var thinkMs = (function () {
      // 实测选球耗时：总耗时/次数
      var o = {
        ctx: "back",
        incomingType: "clear",
        incomingDepth: 5.4,
        cpuY: -4.8,
        rel: 0.3,
        z: 2.3,
        intercept: false,
        playerX: 0.4,
        playerY: 3.9,
        canFlat: true,
        tactic: "拉吊",
        intent: { kind: "调动", stepsLeft: 2 },
        history: ["drop", "clear"],
        typeCounts: { drop: 2, clear: 1 },
      };
      var t0 = performance.now();
      for (var i = 0; i < thinkCount; i++) chooseCpuShot(o);
      thinkTotalMs = performance.now() - t0;
      return thinkTotalMs / thinkCount;
    })();
    lines.push(
      "AI策略表(离线机器学习烘焙):本地简化回合模拟器自对弈6000局面,随机搜索优化14维特征权重(时间压力/距离/开阔度/风险/回位/局面契合/意图/连打/弱区/接触难度)+11球种偏置,模拟收益0.575→0.603;运行时只做候选点积(见选球耗时),零训练不拖性能。局内还记玩家弱区/线路习惯往弱区打。旧版噪声1.05近乎乱选,现0.16。",
    );
    lines.push(
      "验收：面板初速=合速度×3.6真实口径(与画面同源)；轨迹缓存命中" +
        trajCacheStats.hits +
        "/未命中" +
        trajCacheStats.misses +
        "/预热" +
        trajCacheStats.prewarmed +
        "；机位固定飞行中零位移（effDist=" +
        fmt(camInfo().effDist, 1) +
        "m）；AI选球耗时总" +
        fmt(thinkTotalMs, 2) +
        "ms/" +
        thinkCount +
        "次=平均" +
        fmt(thinkMs, 3) +
        "ms/次；玩家移速" +
        fmt(motionConfig.params.playerSpeed, 1) +
        "封顶、AI" +
        fmt(aiSpeedNow(), 2) +
        "封顶，快球pace>移速（平高" +
        SHOT_DEFS.flatClear.pace +
        "/抽" +
        SHOT_DEFS.drive.pace +
        "），人不能比快球快。",
    );
    lines.push(
      "帧时间定位(本机实测均值)：更新" +
        fmt(frameTiming.updateMs, 2) +
        "ms + HUD" +
        fmt(frameTiming.hudMs, 2) +
        "ms + 渲染" +
        fmt(frameTiming.drawMs, 2) +
        "ms · drawCall " +
        (frameTiming.drawCalls || "-") +
        " · dpr" +
        fmt(view3.adaptiveDpr) +
        "(自适应1.5→1.0) · 阴影" +
        (view3.shadowOn ? "开512" : "关") +
        " · 长帧" +
        frameTiming.longFrames +
        "/" +
        frameTiming.frames +
        "。优化：静态网格合并(场线/看台Instanced、广告板单面)、海星部件精简、残影池16、观众240、HUD每帧一次、关MSAA、关阴影选项。AI打分/统计分片均非卡顿源。",
    );
    (function () {
      function handSample(hand) {
        var sp = 0,
          dv = 0,
          N3 = 140;
        for (var i3 = 0; i3 < N3; i3++) {
          var c3 = computeShot("you", "clear", { score: 0.66, rel: 0.3, z: 2.3, quality: "good" }, 1, 0, {
            hand: hand,
          });
          sp += c3.speedKmh;
          dv += c3.deviation;
        }
        return { speed: sp / N3, dev: dv / N3 };
      }
      var fh = handSample("正手"),
        bh = handSample("反手");
      var turnT = (motionConfig.params.playerSpeed / motionConfig.MOVE_ACCEL) * 2; // 全速折返：无变向惩罚，速度反向 Δv=2×常速/启动78，双方同约0.15s
      lines.push(
        "正反手对比(高远采样)：正手初速~" +
          Math.round(fh.speed) +
          "km/h 偏差" +
          fmt(fh.dev) +
          "m vs 反手~" +
          Math.round(bh.speed) +
          "km/h 偏差" +
          fmt(bh.dev) +
          "m（反手更慢更散）。惯性折返：移速急停约" +
          fmt(turnT) +
          "s+重新加速，回位延迟可见；被动挑/高远高/深/慢、失误偏出界由击球点与重心决定，极端才短，非随机。",
      );
    })();
    lines.push(
      "速度比例(跑位对等·侧身判定换移速/弹跳突击)：双方常速" +
        fmt(motionConfig.params.playerSpeed, 1) +
        "、Shift跳跃加速×" +
        TUNING.hopMult.toFixed(2) +
        "≈" +
        fmt(motionConfig.params.playerSpeed * TUNING.hopMult, 1) +
        "斜坡短促弹跳；各球pace(由SHOT_DEFS生成)：平高" +
        SHOT_DEFS.flatClear.pace +
        "/高远" +
        SHOT_DEFS.clear.pace +
        "/吊" +
        SHOT_DEFS.drop.pace +
        "/挑" +
        SHOT_DEFS.lift.pace +
        "/推" +
        SHOT_DEFS.push.pace +
        "/高远发球" +
        SHOT_DEFS.serveFlick.pace +
        "/短球发球" +
        SHOT_DEFS.serveShort.pace +
        "/小球" +
        SHOT_DEFS.net.pace +
        "。四角回base约" +
        fmt(cornerReturnTime(motionConfig.params.playerSpeed, motionConfig.PLAYER_ACCEL)) +
        "s。",
    );
    lines.push(
      "跑位对等定调·侧身判定换移速：双方常速" +
        fmt(motionConfig.params.playerSpeed, 1) +
        "/启动" +
        motionConfig.MOVE_ACCEL +
        "/刹车" +
        motionConfig.MOVE_BRAKE +
        "/无变向惩罚同吃（常速6.0→5.4，侧身椭圆判定两侧约1.86/身后约1.77m换覆盖，启动78/刹车115保持现在不粘，不恢复旧AI23/36/变向×0.62，中点6.6/42/72粘手版不用；Shift弹跳跳高/腾空速/位移/加速封顶约8.4保持削速前绝对值作突击，球速不动）。现实对照：顶尖长回合平均移速约2.2-2.6m/s、男子弓步接近平均3.87m/s，游戏5.4是短冲峰值量级非回合平均，启动78是街机输入响应非人体持续加速（真实持续加速约6-10量级为估算），按真实启动砍会粘故明示保留、双方同吃，AI强弱靠反应/预判/失误。轨迹=二次阻力方程预制积分表、运行时查表插值（弧顶型解落点+弧顶高、过网型解落点+过网高、杀球杀速定初速；节奏滑杆±10%时间缩放）；平高弧顶=出手高+约0.8m(主动约3.35m压平贴跳截点)、高远弧顶6.0m/挑球5.65m过网后缓降近底线陡落（λ时间缩放压回原节奏）、主动好挑必到位、普通被动挑/高远超高压底线且失误偏出界、极端才不到位；反解初速封顶，面板无四位数；真机手感以 Victor 实测为准，bot只证明参数生效。",
    );
    (function () {
      // 短发球接发可达性：站着不动提前按键，落点全范围采样
      var okStand = 0,
        tot = 0,
        durSum = 0,
        weakTrig = 0;
      for (var gx = 0.5; gx <= 1.401; gx += 0.15)
        for (var gd = 2.24; gd <= 2.601; gd += 0.12) {
          var simS = {
            type: "serveShort",
            fromX: -0.73,
            fromY: -2.18,
            fromZ: 1.15,
            toX: gx,
            toY: gd,
            peak: SHOT_DEFS.serveShort.peak,
            apexDepth: SHOT_DEFS.serveShort.apexDepth,
            durTarget: SHOT_DEFS.serveShort.dur,
            netTarget: SHOT_DEFS.serveShort.netTarget,
            paceVh: SHOT_DEFS.serveShort.pace,
            speedKmh: speedKmhOf(SHOT_DEFS.serveShort.pace),
          };
          measureTrajectory(simS);
          durSum += simS.dur;
          tot++;
          var canHit = false,
            trigQuality = null;
          var savedBall = { x: ball.x, y: ball.y, z: ball.z };
          for (var tt = 0; tt <= 1; tt += 0.005) {
            var pp2 = trajectoryPoint(simS, tt);
            var dd2 = dist2(pp2.x, pp2.y, 0.72, 3.06);
            if (
              !canHit &&
              pp2.y > -0.05 &&
              pp2.z >= 0.05 &&
              pp2.z <= effReachOf(player) + 0.1 &&
              dd2 <= motionConfig.params.hitRadius + TUNING.serveShortReachBonus
            )
              canHit = true;
            if (!trigQuality && dd2 <= 1.55 && pp2.y > 1.74 && pp2.z < 1.43) {
              // 缓冲触发瞬间击球质量（站位0.72,3.06不动）
              ball.x = pp2.x;
              ball.y = pp2.y;
              ball.z = pp2.z;
              trigQuality = evaluateContact(
                {
                  x: 0.72,
                  y: 3.06,
                  vx: 0,
                  vy: 0,
                  height: motionConfig.params.playerHeight,
                  balance: 1,
                  recover: 0,
                },
                true,
              ).quality;
            }
            if (canHit && trigQuality) break;
          }
          ball.x = savedBall.x;
          ball.y = savedBall.y;
          ball.z = savedBall.z;
          if (canHit) okStand++;
          if (trigQuality === "weak") weakTrig++;
        }
      var simFlick = {
        type: "serveFlick",
        quality: "good",
        fromX: -0.73,
        fromY: -2.18,
        fromZ: 1.15,
        toX: 0.95,
        toY: SHOT_DEFS.serveFlick.depth,
        peak: SHOT_DEFS.serveFlick.peak,
        apexTarget: SHOT_DEFS.serveFlick.peak,
        apexDepth: SHOT_DEFS.serveFlick.apexDepth,
        durTarget: SHOT_DEFS.serveFlick.dur,
        paceVh: SHOT_DEFS.serveFlick.pace,
        paceRef: SHOT_DEFS.serveFlick.pace,
      };
      measureTrajectory(simFlick);
      lines.push(
        "短发球接发实测(站着不动、提前按键缓冲)：落点全范围 " +
          okStand +
          "/" +
          tot +
          " 可接，平均飞行" +
          fmt(durSum / tot) +
          "s，按接发窗口估算勉强占比 " +
          weakTrig +
          "/" +
          tot +
          "（判定" +
          fmt(motionConfig.params.hitRadius + TUNING.serveShortReachBonus) +
          "m只管能不能接到）；高远发球飞行" +
          fmt(simFlick.dur) +
          "s。真人路径另加可提前移动站位。AI接玩家短球：向身前留出接球空间等下落、不前压扑网、反应0.30-0.40s。",
      );
    })();
    lines.push(
      "比分 " +
        gameState.scoreYou +
        ":" +
        gameState.scoreCpu +
        " 回合" +
        gameState.rally +
        "拍 最佳连击" +
        gameState.bestRally +
        " 上一拍 " +
        (gameState.lastShot
          ? gameState.lastShot.name +
            " " +
            Math.round(gameState.lastShot.speedKmh) +
            "km/h 落点(" +
            fmt(gameState.lastShot.actualX) +
            "," +
            fmt(gameState.lastShot.actualDepth) +
            ") 偏差" +
            fmt(gameState.lastShot.deviation) +
            "m"
          : "无"),
    );
  });
  return tasks;
}
function finalizeStats(lines) {
  gameState.statsCache = lines.join("\n");
  el.reportText.value = gameState.statsCache;
  document.getElementById("reportStatus").textContent = "统计完成，可复制报告";
  return gameState.statsCache;
}
function runStats() {
  var lines = [];
  buildStatsTasks(lines).forEach(function (fn) {
    fn();
  });
  return finalizeStats(lines);
}
var statsRunning = false;
function runStatsChunked() {
  // 分片执行：每片让出主线程，手机上不卡死
  if (statsRunning) return;
  statsRunning = true;
  var lines = [],
    tasks = buildStatsTasks(lines),
    idx = 0;
  var status = document.getElementById("reportStatus");
  function step() {
    var t0 = performance.now();
    try {
      while (idx < tasks.length && performance.now() - t0 < 24) {
        tasks[idx]();
        idx++;
      }
    } catch (e) {
      statsRunning = false;
      status.textContent = "统计出错：" + e.message;
      return;
    }
    status.textContent = "统计中… " + idx + "/" + tasks.length;
    el.reportText.value = lines.join("\n");
    if (idx < tasks.length) setTimeout(step, 0);
    else {
      statsRunning = false;
      finalizeStats(lines);
    }
  }
  step();
}
function paramString() {
  return (
    "玩家常速=" +
    motionConfig.params.playerSpeed.toFixed(1) +
    "m/s(Shift跳×" +
    TUNING.hopMult.toFixed(2) +
    ")，AI移速=" +
    motionConfig.params.aiSpeed.toFixed(1) +
    "m/s，AI反应=" +
    Math.round(motionConfig.params.aiReact) +
    "ms，AI失误率=" +
    motionConfig.params.aiError +
    "%，身前判定=" +
    motionConfig.params.hitRadius.toFixed(2) +
    "m/两侧" +
    (motionConfig.params.hitRadius * TUNING.sideReachMul).toFixed(2) +
    "m/身后" +
    (motionConfig.params.hitRadius * TUNING.behindReachMul).toFixed(2) +
    "m，挥拍窗口=" +
    motionConfig.params.swingWindow.toFixed(2) +
    "s，网前推球节奏=" +
    motionConfig.params.pushDur.toFixed(2) +
    "s，吊球节奏=" +
    motionConfig.params.dropDur.toFixed(2) +
    "s，高远节奏=" +
    motionConfig.params.clearDur.toFixed(2) +
    "s，平高节奏=" +
    motionConfig.params.flatDur.toFixed(2) +
    "s，小球节奏=" +
    motionConfig.params.netDur.toFixed(2) +
    "s，挑球节奏=" +
    motionConfig.params.liftDur.toFixed(2) +
    "s，抽球节奏=" +
    motionConfig.params.driveDur.toFixed(2) +
    "s，初速=" +
    motionConfig.params.ballSpeed.toFixed(2) +
    "x，阻力=" +
    motionConfig.params.dragScale.toFixed(2) +
    "x，下压阻力=" +
    motionConfig.params.downDragScale.toFixed(2) +
    "x，身高你/AI=" +
    motionConfig.params.playerHeight.toFixed(2) +
    "/" +
    motionConfig.params.aiHeight.toFixed(2) +
    "m，落点随机=" +
    motionConfig.params.scatter.toFixed(1) +
    "x，视角[" +
    camString() +
    "]"
  );
}

export { cornerReturnTime, paramString, runStats, runStatsChunked, simulateReceive };
