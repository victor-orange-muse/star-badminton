import { COURT, motionConfig } from "../config/defaults.js";
import { SHOT_DEFS } from "../config/shotTypes.js";
import { clamp, dist2, lerp } from "../math.js";
import { simulateDrag } from "./drag.js";
import { resolveNet } from "./net.js";
import { isPush36, physicsTable, solveDragSpeed, trajCacheStats } from "./solver.js";
import {
  ORIGIN_DEPTH,
  netKillKmhFor,
  netKillNetTargetFor,
  smashKmhFor,
  smashNetTargetFor,
} from "./targets.js";

function buildTrajectory(s) {
  var def = SHOT_DEFS[s.type] || {};
  var dx = s.toX - s.fromX,
    dy = s.toY - s.fromY;
  var range = Math.max(0.15, Math.sqrt(dx * dx + dy * dy));
  var ux = dx / range,
    uy = dy / range;
  var crossesNet = (s.fromY > 0 && s.toY < 0) || (s.fromY < 0 && s.toY > 0);
  var netDist = crossesNet ? (range * Math.abs(s.fromY)) / (Math.abs(s.fromY) + Math.abs(s.toY)) : null;
  var got = physicsTable(s, def, range, netDist);
  var table = got.table;
  var isSpeed = got.mode === "speed"; // 杀球落点由方程输出，其余球种落点精确
  var landShort = !!table.landShort || (isPush36(s) && table.netFallback && table.land < range - 0.035); // 贴网低点挑/推过网兜底后够不着底线：落点按方程变短
  if (isSpeed && table.land > 0.5 && Math.abs(dx) < table.land * 0.95) {
    /* 速度球落点深度由方程输出、常比瞄准深度深：方向按实际射程重算，
   让横向落点停在瞄准线路上（斜线杀不再因纵深 overshoot 横向出界），
   纵深仍由方程决定。 */
    ux = dx / table.land;
    uy = (dy >= 0 ? 1 : -1) * Math.sqrt(Math.max(0.05, 1 - ux * ux));
  }
  // Direction adjustment changes the distance to the net on diagonal smashes.
  if (isSpeed && s.type === "smash" && !s.fault && crossesNet && Math.abs(uy) > 0.2) {
    const revised = Math.abs(s.fromY / uy);
    if (Math.abs(revised - netDist) > 0.015) {
      const check = simulateDrag(got.K, got.g, s.fromZ, table.V, table.ang, revised, 0.002, false);
      if (check.netZ !== null && check.netZ < 1.575) {
        const fix = solveDragSpeed(got.K, got.g, s.fromZ, revised, 1.605, table.V);
        table = Object.assign({}, table, { pts: fix.sim.pts, land: fix.sim.land, ang: fix.ang, z0: s.fromZ });
      }
    }
  }
  var scale = isSpeed || landShort ? 1 : clamp(range / Math.max(0.1, table.land), 0.8, 1.15); // 240m/s天花板×1.15×3.6=994，显示永不四位数；量化误差水平缩放吸收
  /* 缩放夹住后仍差一截（初速封顶的极端角落）：绝不把最后一个轨迹点
   硬拽到瞄准落点——垂直下落段水平速度近零，硬拽就是末帧横移跳位
   （底线球显示错误根源）。改为只吸收3%量化量、落点按方程回写，
   落点圈跟着球走，球落哪圈在哪。 */
  if (!isSpeed && !landShort && Math.abs(range - table.land * scale) > 0.03) {
    landShort = true;
    scale = clamp(range / Math.max(0.1, table.land), 0.97, 1.03);
  }
  var landRange = table.land * scale;
  var dz0 = s.fromZ - (table.z0 === undefined ? s.fromZ : table.z0);
  s.path = table.pts.map(function (pt) {
    var dd = pt.d * scale,
      hs = pt.hs * scale;
    var zTaper = dz0 * clamp(1 - dd / Math.max(0.1, landRange), 0, 1);
    return {
      t: pt.t,
      x: s.fromX + ux * dd,
      y: s.fromY + uy * dd,
      z: Math.max(0, pt.z + zTaper),
      vx: ux * hs,
      vy: uy * hs,
      vz: pt.vz,
      hSpeed: Math.abs(hs),
      speed: Math.sqrt(hs * hs + pt.vz * pt.vz),
    };
  });
  var last = s.path[s.path.length - 1];
  /* 落点一律以轨迹末点为准回写（正常球与瞄准点只差毫米级量化量；
   够不着的球诚实落短/落长），不再改写末点坐标造假——球、落点圈、
   AI 预判、判定四者同源，垂直下落段不会再末帧横移。 */
  s.toX = last.x;
  s.toY = last.y;
  s.actualX = last.x;
  s.actualDepth = Math.abs(last.y);
  if (s.targetX !== undefined && s.targetDepth !== undefined)
    s.deviation = dist2(s.actualX, s.actualDepth, s.targetX, s.targetDepth);
  if (
    s.fault !== "net" &&
    (Math.abs(s.actualX) > COURT.singlesHalf || s.actualDepth > COURT.halfLen || s.actualDepth < 0.05)
  )
    s.fault = "out";
  else if (
    s.fault === "out" &&
    Math.abs(s.actualX) <= COURT.singlesHalf &&
    s.actualDepth <= COURT.halfLen &&
    s.actualDepth >= 0.05
  )
    s.fault = null;
  last.z = 0;
  var terminalVz = Math.sqrt(got.g / got.K);
  last = resolveNet(s, got, ux, uy, last, terminalVz);
  s.dur = Math.max(0.05, last.t);
  s.physK = got.K;
  s.physG = got.g;
  s.v0 = table.V;
  s.launchAng = table.ang;
  s.timeScale = got.alpha;
  s.solveMode = got.mode;
  s.solveTarget = got.target;
  s.netFallback = !!got.fallback;
  s.landShort = landShort;
  s.paceVh = table.V; // 初速以反解为准，面板/统计与画面同源
  s.v0h = s.path[0].hSpeed;
  s.v0z = s.path[0].vz;
  s.solveErr = 0;
  s.terminalVz = terminalVz; // 下坠封顶=终端速度(时间缩放后同步缩放)
  var apexIdx = 0,
    vzPeak = 0;
  for (var i = 0; i < s.path.length; i++) {
    if (s.path[i].z > s.path[apexIdx].z) apexIdx = i;
    if (s.path[i].vz < vzPeak) vzPeak = s.path[i].vz;
  }
  s.ascentT = s.path[apexIdx].t;
  s.descentT = Math.max(0, s.dur - s.ascentT);
  s.descentVzPeak = vzPeak;
  s.endRatio = s.path[s.path.length - 1].hSpeed / Math.max(1, s.v0h);
  s.v0Visual = s.path[0].speed * 3.6;
  s.vArrVisual = last.speed * 3.6;
  function distFracAt(tf) {
    var tt = tf * s.dur;
    for (var j = 1; j < s.path.length; j++) {
      if (s.path[j].t >= tt) {
        var a = s.path[j - 1],
          b = s.path[j],
          f = (tt - a.t) / (b.t - a.t || 1);
        return dist2(lerp(a.x, b.x, f), lerp(a.y, b.y, f), s.fromX, s.fromY) / Math.max(0.1, landRange);
      }
    }
    return 1;
  }
  s.frac12 = distFracAt(0.12);
  s.frac50 = distFracAt(0.5);
  return s;
}
/* 常用球路预热：菜单空闲时分片求解入缓存，开打后查表不卡帧 */
function prewarmTrajectories() {
  var cases = [];
  Object.keys(SHOT_DEFS).forEach(function (type) {
    var def = SHOT_DEFS[type];
    var fromDepth = ORIGIN_DEPTH[type] || 4.5;
    var fromZ =
      type === "lift" || type === "net" || type === "push"
        ? 1.35
        : type === "serveShort" || type === "serveFlick"
          ? 1.15
          : type === "netKill"
            ? 2.0
            : type === "drive"
              ? 1.6
              : 2.45;
    [-0.6, 0, 0.6].forEach(function (dd) {
      cases.push({
        type: type,
        fromX: 0,
        fromY: fromDepth + dd,
        fromZ: fromZ,
        toX: def.laneX,
        toY: -def.depth,
        apexTarget: def.mode === "apex" ? def.peak : null,
        apexDepth: def.apexDepth,
        durTarget:
          {
            clear: motionConfig.params.clearDur,
            flatClear: motionConfig.params.flatDur,
            lift: motionConfig.params.liftDur,
            drop: motionConfig.params.dropDur,
            net: motionConfig.params.netDur,
            push: motionConfig.params.pushDur,
            drive: motionConfig.params.driveDur,
          }[type] || def.dur, // 按游戏节奏 λ 预热，缓存才命中
        netTarget:
          type === "smash"
            ? smashNetTargetFor(0.85, false)
            : type === "netKill"
              ? netKillNetTargetFor(fromZ, 0.75)
              : def.netTarget,
        paceVh:
          type === "smash"
            ? smashKmhFor(0.85, false) / 3.6
            : type === "netKill"
              ? netKillKmhFor(fromZ, fromDepth, 0.75) / 3.6
              : def.pace,
        smashPower: type === "smash" ? 0.85 : null,
        opp: type === "netKill" ? 0.75 : null,
        quality: "good",
      });
    });
  });
  if (SHOT_DEFS.flatClear)
    cases.push({
      type: "flatClear",
      quality: "weak",
      fromX: 0,
      fromY: 5.0,
      fromZ: 2.3,
      toX: 2.16,
      toY: -5.85,
      apexTarget: 4.62,
      apexDepth: 2.1,
      durTarget: motionConfig.params.flatDur * 1.04,
      paceVh: 40,
    });
  var idx = 0;
  function step() {
    var t0 = performance.now();
    while (idx < cases.length && performance.now() - t0 < 12) {
      try {
        buildTrajectory(cases[idx]);
        trajCacheStats.prewarmed++;
      } catch (e) {
        /* 预热失败不影响实战求解 */
      }
      idx++;
    }
    if (idx < cases.length) setTimeout(step, 30);
  }
  setTimeout(step, 60);
}
function trajectoryPoint(s, t) {
  if (!s.path) buildTrajectory(s);
  var tt = clamp(t, 0, 1) * (s.dur || 1);
  var path = s.path,
    lo = 0,
    hi = path.length - 1;
  while (lo < hi - 1) {
    var mid = (lo + hi) >> 1;
    if (path[mid].t <= tt) lo = mid;
    else hi = mid;
  }
  var a = path[lo],
    b = path[hi],
    f = (tt - a.t) / (b.t - a.t || 1);
  f = clamp(f, 0, 1);
  return {
    x: lerp(a.x, b.x, f),
    y: lerp(a.y, b.y, f),
    z: lerp(a.z, b.z, f),
    vx: lerp(a.vx, b.vx, f),
    vy: lerp(a.vy, b.vy, f),
    vz: lerp(a.vz, b.vz, f),
    hSpeed: lerp(a.hSpeed, b.hSpeed, f),
    speed: lerp(a.speed, b.speed, f),
  };
}
function measureTrajectory(s) {
  buildTrajectory(s);
  var maxZ = 0,
    netZ = null,
    netT = 0.5;
  for (var i = 0; i < s.path.length; i++) {
    if (s.path[i].z > maxZ) maxZ = s.path[i].z;
    if (
      i > 0 &&
      netZ === null &&
      ((s.path[i - 1].y <= 0 && s.path[i].y >= 0) || (s.path[i - 1].y >= 0 && s.path[i].y <= 0))
    ) {
      var a = s.path[i - 1],
        b = s.path[i];
      var f = Math.abs(a.y) / (Math.abs(a.y) + Math.abs(b.y) || 1);
      netZ = lerp(a.z, b.z, f);
      netT = (a.t + f * (b.t - a.t)) / Math.max(0.01, s.dur);
    }
  }
  var apexPt = s.path[0];
  for (var ai = 1; ai < s.path.length; ai++) if (s.path[ai].z > apexPt.z) apexPt = s.path[ai];
  s.maxZ = maxZ;
  s.netZ = netZ;
  s.netT = netT;
  s.apexY = apexPt.y;
  s.apexDepthActual = Math.abs(apexPt.y);
  s.apexT = apexPt.t;
  s.angle =
    (Math.atan2(Math.max(0, s.fromZ - 0.2), Math.max(0.5, dist2(s.fromX, s.fromY, s.toX, s.toY))) * 180) /
    Math.PI;
  return s;
}

export { measureTrajectory, prewarmTrajectories, trajectoryPoint };
