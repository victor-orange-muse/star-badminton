import { aiSpeedNow } from "./ai/difficulty.js";
import { TUNING, hopMultOf, motionConfig } from "./config/defaults.js";
import { clamp, sstep } from "./math.js";
import { ball, gameState, player } from "./state.js";
import { movementAxis27, shotInput } from "../input/axis.js";

/* 两种跳，高度分开算，原地 Shift 或加速中主动选择进攻：
   hop   跑动中带方向弹跳救球：45cm（职业CMJ量级、带方向不掉太多）。常速削到5.4后弹跳作突击，弹速保持削速前：
         腾空速=起跳瞬间沿跳跃方向的移动速度×1.130×0.75（距离75%），
         封顶=移速属性×1.255×0.75（全速5.4起跳约5.08m/s、腾空0.61s
         位移约3.1m；半速约1.55m；站着按方向跳约0.71m，与削速前逐档相同）。
         跑得越快跳得越远，玩家/AI同公式；
         代价是落地恢复/重心随腾空速涨（动量落地要刹住）。
   smash 站稳垂直起跳：55cm（职业跳杀起跳均值53.6cm、CMJ约46.3cm，55cm略超职业均值），
         击球点约3.10m；前冲保留移速属性×0.294×0.75（位移≤0.86m，绝对值保持削速前），
         落地硬直小，杀速公式给垂直起跳单独加成。
   类型在起跳瞬间锁定（jumpLock：kind/amp/dur/airSp 一次写死）：空中再按
   方向选杀球线路、改按 Z/X/C 换球种，都不改跳高/腾空时长。腾空后速度也
   锁定（airVx/airVy）：空中不能变向、不能刹车；硬直中不能起跳。
   起跳是双方博弈：跳起来重杀威胁最大，但平高/高远/吊球照样能打，
   对手猜杀下蹲就被吊/平高打身后；代价是落地硬直按球种算。 */
function moveSpeedOf(a) {
  return a === player || gameState.lan ? motionConfig.params.playerSpeed : aiSpeedNow();
} // 移速属性：腾空速度的绑定源
function planted374(a) {
  return a.brace374 && a.plant373 > 0 && gameState.timeNow - a.strikeTime30 < a.brace374.hold;
}
function startJump(a, kind, dirX, dirY, maxDisp) {
  if (planted374(a)) return false;
  // maxDisp：AI 按计划落点收力（真人也会控制起跳距离），玩家不传=全速飞
  if ((a.jumpT === undefined ? -1 : a.jumpT) >= 0 || (a.hopCd || 0) > 0 || (a.stunT || 0) > 0.05)
    return false;
  var moveSp = moveSpeedOf(a);
  if (kind === "smash") {
    a.jumpT = 0;
    a.jumpDur = TUNING.smashJumpDur;
    a.jumpAmp = TUNING.smashJumpAmp;
    a.jumpKind = "smash";
    a.hopBoostT = 0;
    a.hopCd = TUNING.smashJumpCd;
    /* 垂直起跳带一截前冲：水平动量保留移速属性×0.294×0.75，腾空位移≤0.86m（绝对值保持削速前）；
   空中仍不能变向，落点仍在起跳点前一小截。 */
    var vsp = Math.sqrt(a.vx * a.vx + a.vy * a.vy),
      vCap = moveSp * TUNING.vertAirRatio * TUNING.airDistScale;
    if (maxDisp) vCap = Math.min(vCap, Math.max(0.5, maxDisp / TUNING.smashJumpDur));
    if (vsp > vCap) {
      a.vx *= vCap / vsp;
      a.vy *= vCap / vsp;
    }
    a.airVx = a.vx;
    a.airVy = a.vy;
    a.airSpeed = Math.sqrt(a.vx * a.vx + a.vy * a.vy);
    a.jumpLock = { kind: "smash", amp: TUNING.smashJumpAmp, dur: TUNING.smashJumpDur, airSp: a.airSpeed };
    a.balance = Math.max(0.45, (a.balance === undefined ? 1 : a.balance) - TUNING.balancePerJump * 0.9); // 原地起落重心代价最小
    return true;
  }
  a.jumpT = 0;
  a.jumpDur = TUNING.jumpDur;
  a.jumpAmp = TUNING.jumpAmp;
  a.jumpKind = "hop";
  a.hopBoostT = TUNING.hopBoost;
  a.hopCd = TUNING.hopCd;
  if (dirX !== undefined && dirY !== undefined && (dirX || dirY)) {
    var dm = Math.sqrt(dirX * dirX + dirY * dirY) || 1,
      ux = dirX / dm,
      uy = dirY / dm;
    var along = a.vx * ux + a.vy * uy; // 起跳瞬间沿跳跃方向的移动速度（反向跑着跳=先刹住，腾空只剩小跨步）
    var launchSp =
      clamp(Math.max(0, along) * TUNING.airSpeedRatio, TUNING.hopBasePush, moveSp * TUNING.airSpeedRatio) *
      TUNING.airDistScale; // 腾空距离=原来的75%：速度整体缩放，腾空时长/跳高不变，位移精确75%
    if (maxDisp) launchSp = Math.min(launchSp, Math.max(0.6, maxDisp / TUNING.jumpDur)); // AI 按到目标距离收力别飞过拦截点（下限随75%距离同缩）
    a.vx = ux * launchSp;
    a.vy = uy * launchSp;
  } else {
    a.vx *= TUNING.airSpeedRatio * TUNING.airDistScale;
    a.vy *= TUNING.airSpeedRatio * TUNING.airDistScale; // 网前无方向小跳：动量同样只飞75%距离
    var hsp = Math.sqrt(a.vx * a.vx + a.vy * a.vy),
      hCap = moveSp * TUNING.airSpeedRatio * TUNING.airDistScale * 0.55;
    if (hsp > hCap) {
      a.vx *= hCap / hsp;
      a.vy *= hCap / hsp;
    }
  }
  a.airVx = a.vx;
  a.airVy = a.vy;
  a.airSpeed = Math.sqrt(a.vx * a.vx + a.vy * a.vy);
  a.jumpLock = { kind: "hop", amp: TUNING.jumpAmp, dur: TUNING.jumpDur, airSp: a.airSpeed };
  a.balance = Math.max(
    0.45,
    (a.balance === undefined ? 1 : a.balance) -
      TUNING.balancePerJump * (0.9 + a.airSpeed / Math.max(1, moveSp)),
  ); // 腾空越快落地动量越大，重心代价随腾空速涨（全速起跳≈旧1.5倍档，站着小跳≈垂直跳档）
  return true;
}
function jumpHeightOf(a) {
  if (a.jumpT === undefined || a.jumpT < 0) return 0;
  var lock = a.jumpLock || { amp: a.jumpAmp || TUNING.jumpAmp, dur: a.jumpDur || TUNING.jumpDur }; // 只读起跳瞬间锁定的类型，空中输入改不了
  var u = clamp(a.jumpT / Math.max(0.1, lock.dur), 0, 1);
  return 4 * lock.amp * u * (1 - u);
}
function reachOf(a) {
  return (a.height || 1.78) + 0.77;
} // 站立击球点：1.78m→2.55m（精英男子站立杀球接触约2.55m；旧+0.58=2.36m低约0.2m，Claude审计后抬）
function effReachOf(a) {
  return reachOf(a) + jumpHeightOf(a);
} // 起跳才抬高击球点：站立够不着平高弧顶，跳起来才够
function reachTolOf(a, incomingType) {
  if (incomingType === "flatClear") return jumpHeightOf(a) > 0.08 ? 0.07 : 0.04;
  return jumpHeightOf(a) > 0.08 ? 0.22 : 0.1;
} // 腾空伸拍判定放宽一档（玩家/AI同）；但接平高不吃这份放宽——旧版跳起够球点3.00+0.22=3.22m，弧顶3.62的缓降段随便截；平高贴跳截点过，够不够就看真跳高，容差只留0.07m拍面
/* 侧身判定（Victor 定，不做转身动画只改区域）：职业过渡球侧身、哪怕球在身后都能打，
   靠的是转髋侧身伸拍，不是脚跑到球正后方。所以判定从圆改椭圆：身前不变（抢点/扑压
   不白送），两侧×1.24、身后×1.18 扩大；代价是发力——越侧身/越身后 posturePower
   越低（正位1.0→侧身约0.80→身后约0.70→身后侧身拉满约0.52），computeShot 按它
   降速/抬弧/让深度/放大散布/加恢复，classifyContact 按它关重杀/平高/扑压门。
   够球范围换移速：常速因此 6.0→5.4，前后向压人更真实，侧向覆盖不降。 */
function postureOf(dx, rel) {
  var lateral = Math.abs(dx || 0);
  var sideAmt = sstep(0.5, 1.45, lateral) * (rel > 0.9 ? 0.55 : 1); // 球越在身侧越要侧身；远身前伸拍侧身程度打折
  var bRaw = clamp((-rel - 0.12) / 0.85, 0, 1),
    behindAmt = bRaw * bRaw * (3 - 2 * bRaw); // 身后量：rel=-0.12起算，-0.97拉满
  var power = clamp(1 - 0.2 * sideAmt - 0.3 * behindAmt, 0.52, 1);
  var label =
    behindAmt > 0.42 && sideAmt > 0.32
      ? "身后侧身"
      : behindAmt > 0.32
        ? "身后"
        : sideAmt > 0.36
          ? "侧身"
          : "正位";
  return { lateral: lateral, sideAmt: sideAmt, behindAmt: behindAmt, power: power, label: label };
}
function reachMulOf(dx, rel) {
  // 椭圆倍率：纯身前1.00/纯侧1.24/纯身后1.18，斜向按方向分量平方混合
  var d = Math.sqrt((dx || 0) * (dx || 0) + (rel || 0) * (rel || 0));
  if (d < 1e-6) return 1;
  var ux = Math.abs(dx || 0) / d,
    ur = (rel || 0) / d;
  return (
    1 +
    (TUNING.sideReachMul - 1) * ux * ux +
    (TUNING.behindReachMul - 1) * Math.max(0, -ur) * Math.max(0, -ur)
  );
}
function reachEllipse(base, dx, rel) {
  return base * reachMulOf(dx, rel);
}
function playerReachFor(contact, incomingType) {
  // 玩家椭圆判定（身前=滑杆1.50m）；接短发+0.35只补身前、总封顶1.95m，不让侧身接发扩到2.2m
  var r = reachEllipse(motionConfig.params.hitRadius, contact.dx || 0, contact.rel || 0);
  if (contact.ext372 && incomingType !== "serveShort") r = Math.max(r, contact.ext372.limit - TUNING.lunge);
  if (incomingType === "serveShort")
    r = Math.min(r + TUNING.serveShortReachBonus, motionConfig.params.hitRadius + 0.45);
  return r;
}
// A last ground step is usable only after committing toward a reachable low ball.
// Coordinates are relative to the court-facing player; no root displacement.
function step372(a, me, dx, rel, z, t) {
  const d = Math.hypot(dx, rel);
  if (
    ![
      "flatClear",
      "push",
      "drop",
      "net",
      "clear",
      "lift",
      "smash",
      "serveShort",
      "drive",
      "netKill",
    ].includes(t) ||
    d < 0.48 ||
    z < 0.05 ||
    z > 2.27 ||
    a.jumpT >= 0 ||
    a.stunT > 0.06 ||
    a.recover > 0.18
  )
    return null;
  const f = me ? -1 : 1,
    hand = a.left372 ? -1 : 1;
  const along = ((a.vx || 0) * dx + f * (a.vy || 0) * rel) / d;
  const drive = sstep(0.35, 4.8, along),
    back = sstep(-0.12, -0.92, rel),
    across = sstep(0.24, 1.28, dx * f * hand);
  const ready = clamp((a.balance ?? 1) - 0.6 * (a.recover || 0) - 0.22 * (a.load34 || 0), 0, 1);
  const span = (a.height || 1.78) / 1.78;
  const height = 1 - 0.36 * sstep(1.2, 2.15, z) - 0.052 * sstep(0.45, 0.04, z);
  let limit = span * (1.63 + 0.44 * drive + 0.18 * ready - 0.074 * across - 0.07 * back) * height;
  const smash = t === "smash" || t === "netKill" || t === "drive",
    lateral = Math.abs(dx) / d;
  const edge = smash && lateral > 0.64 && rel > -0.38;
  const diving =
    edge &&
    (a.stepAge373 || 0) > 0.036 &&
    t === "smash" &&
    z < 0.72 &&
    Math.abs(dx) > 1.64 * span &&
    d > 1.78 * span &&
    along > 1.05 &&
    ready > 0.53 &&
    a.recover < 0.06;
  if (smash) limit = span * (1.37 + 0.21 * ready + 0.24 * drive + 0.115 * lateral - 0.08 * across) * height;
  if (diving) limit = span * (1.93 + 0.27 * drive + 0.12 * ready - 0.09 * across);
  if (t === "serveShort") limit = Math.min(1.68, limit);
  const turn = sstep(0.19, 1.07, -rel) * sstep(0.46, 1.42, d) * (1 - 0.6 * sstep(1.68, 2.24, z));
  const effort = diving ? 1 : sstep(1.16 * span, Math.max(1.47, limit), d);
  const pose = Math.max(turn, sstep(0.48 * span, 1.37 * span, d) * (0.68 + 0.32 * sstep(1.72, 0.64, z)));

  const name =
    back > 0.45 ? (across > 0.48 ? "转身追反手" : "侧身后撤") : rel > 0.44 ? "前场弓步" : "侧跨伸拍";
  return {
    limit,
    effort,
    name: diving ? "鱼跃救球" : edge ? "侧弓步接杀" : turn > 0.42 ? "转身侧接" : name,
    drive,
    along,
    d,
    across,
    diving,
    turn,
    pose,
    edge,
  };
}
function reach372(c, base) {
  return Math.max(base, c.ext372?.limit || 0);
}
function aiReachEllipse(s, contact) {
  return reach372(contact, reachEllipse(aiReachFor(s), contact.dx || 0, contact.rel || 0));
} // AI 同椭圆形状，基础半径仍小一档
function moveFactorOf(a) {
  // 硬直中几乎站桩（可感），恢复期明显打折，站稳才全速
  if ((a.stunT || 0) > 0) return 0.16;
  if (a.recover > 0) return motionConfig.quick28 && !a.recoverSmash28 ? 0.84 : 0.62;
  return 1;
}
/* 到位判定（垂直起跳55cm的门槛）：站位在中后场、重心稳、没在
   全速救球、来球是能压的高球且落点不深。不到位硬跳只给45cm方向
   弹跳——55cm是站稳了才有的起跳，不是救球瞬移。 */
function smashJumpReady(a, isPlayer) {
  var d = Math.abs(a.y);
  if (d < 2.1 || d > 6.05) return false;
  if ((a.balance === undefined ? 1 : a.balance) < 0.55) return false;
  if (Math.sqrt(a.vx * a.vx + a.vy * a.vy) > 4.4) return false;
  if (a.recover > 0.14) return false;
  if (!gameState.shot || gameState.shot.hitter === (isPlayer ? "you" : "cpu")) return false;
  if (gameState.shot.type === "serveShort") return false;
  if (gameState.shot.actualDepth !== undefined && gameState.shot.actualDepth > 6.45) return false; // 到位挑球落深约6.3m也给原地跳杀(旧5.85把好挑全挡在门外，是跳杀难打的主因)；真压线外才先退到位
  return ball.z >= 1.7;
}
// A neutral keyboard press in the front half may be the first half of
// Shift + direction. Hold reserves sprint, a tap without movement jumps.
// Briefly allow both orders of the chord, even across two simulation ticks.
const frontShiftGrace=.09;
function resetStep36(a) {
  a.arm36 = a.dash36 = a.cool36 = 0;
  a.step36 = "";
  a.bonus36 = 1;
  a.tap361 = null;
  a.held361 = false;
}
function step361(a, src) {
  if (
    gameState.paused ||
    (gameState.state !== "rally" && !(gameState.state === "serveWait" && gameState.server === "cpu")) ||
    a.jumpT >= 0 ||
    a.stunT > 0.05
  )
    return;
  const neutral=Math.hypot(movementAxis27(0), movementAxis27(1)) < .22;
  if(gameState.state==="rally" && src==="keyboard" && neutral && a.y<3.35){
    a.tap361={src,neutralTime:0};
    a.held361=true;
    return;
  }
  if (gameState.state === "rally" &&
      (neutral || (shotInput.classic && a.dash36 > 0))) {
    playerJumpInput();
    return;
  }
  a.tap361 = { src };
  a.held361 = true;
  if (a.cool36 <= 0) a.arm36 = 0.265;
}
function release361(a, src) {
  if (a.tap361?.src === src) {
    if(a.tap361.neutralTime==null || a.tap361.neutralTime>.25 || gameState.paused)a.tap361=null;
    a.held361 = false;
  }
}
function run36(a, x, y, dt) {
  a.cool36 = Math.max(0, (a.cool36 || 0) - dt);
  const mag = Math.hypot(x, y);
  if(a.tap361?.neutralTime!=null){
    a.tap361.neutralTime+=dt;
    if(gameState.state!=="rally" || gameState.paused || a.jumpT>=0){
      a.tap361=null;
      a.held361=false;
    } else if(mag>=.22){
      a.tap361={src:a.tap361.src};
      if(a.cool36<=0)a.arm36=.265;
      if(!a.held361)a.tap361=null;
    } else if(!a.held361 && a.tap361.neutralTime>=frontShiftGrace){
      a.tap361=null;
      a.held361=false;
      playerJumpInput();
    }
  }
  if (a.arm36 > 0) {
    a.arm36 = Math.max(0, a.arm36 - dt);
    if (mag > 0.18 && a.jumpT < 0 && a.stunT <= 0.05 && !planted374(a)) {
      a.arm36 = 0;
      a.cool36 = 0.89;
      a.dash36 = 0.61;
      a.dx36 = x / mag;
      a.dy36 = y / mag;
      a.step36 = y / mag < -0.44 ? "上网" : y / mag > 0.44 ? "后撤" : "侧移";
    }
  }
  if (a.dash36 > 0) {
    const dot = (x * a.dx36 + y * a.dy36) / (mag || 1);
    if (mag < 0.12 || dot < 0.32 || a.jumpT >= 0 || a.stunT > 0.05) a.dash36 = 0;
    else a.dash36 = Math.max(0, a.dash36 - dt);
  }
  const t = 0.61 - a.dash36,
    cut = a.held361 ? 0.61 : 0.315;
  if (t >= cut) a.dash36 = 0;
  a.bonus36 =
    a.dash36 > 0
      ? 1 +
        (a.step36 === "后撤" ? 0.54 : 0.61) * (1 - 0.48 * sstep(0.2, 0.34, t)) * sstep(cut, cut - 0.065, t)
      : 1;
}
// Assist only with takeoff. The player's C input still owns the shot and release.
export function tryRushJump(a, x, y, held, sample) {
  const { shot, pendingHit: pending, timeNow } = gameState;
  if (!a.held361 || !(a.dash36 > 0) || gameState.state !== "rally" || gameState.paused ||
      !shot?.path || shot.hitter !== "cpu" || shot.wait355 > 0 || a.jumpT >= 0 ||
      a.hopCd > 0 || planted374(a) || a.recover > 0.14 || a.stunT > 0.05 ||
      a.balance < 0.52 || a.y < 1.82 || !["clear", "flatClear", "lift", "push", "serveFlick"].includes(shot.type)) return;
  const queued = pending?.forShot === shot && pending.key === "c" && pending.ctx !== "net" &&
    (!pending.plan || pending.plan.modern || pending.plan.type === "smash") && pending.until >= timeNow;
  if (!queued && !(held?.source === shot && held.index === 2 && held.ctx !== "net")) return;
  const mag = Math.hypot(x, y);
  if (mag < 0.22) return;
  const ux = x / mag, uy = y / mag, along = a.vx * ux + a.vy * uy;
  if (along < Math.max(1.25, Math.hypot(a.vx, a.vy) * 0.6)) return;
  const d = TUNING.jumpDur, max = moveSpeedOf(a);
  const drive = driveRatio(a, ux, uy);
  const sp = Math.min(2.04/d, Math.max(1.04/d, Math.min(1.38/d,
    clamp(along*TUNING.airSpeedRatio, TUNING.hopBasePush, max*TUNING.airSpeedRatio)*TUNING.airDistScale))*(1+0.46*drive));
  for (const dt of [0.32, 0.28, 0.24, 0.20, 0.16]) {
    if (dt >= shot.dur * (1 - shot.t)) continue;
    const p = sample(shot, shot.t + dt / shot.dur);
    const rel = a.y + uy * sp * dt - p.y, dx = p.x - a.x - ux * sp * dt;
    const high = reachOf(a) + 4 * TUNING.jumpAmp * dt/d * (1 - dt/d);
    if (p.y < 1.55 || p.vz > 0.35 || p.z < 2.18 || p.z > high + 0.035 ||
        rel < -0.08 || rel > 0.88 || Math.hypot(dx, rel-0.34) > 0.74 || dx*(a.left372 ? -1 : 1) < -0.59) continue;
    if (playerJumpInput()) {
      a.jumpLock.auto376 = true;
      if (queued) pending.until = Math.max(pending.until, timeNow + d + 0.15);
    }
    return;
  }
}

function driveRatio(a, x, y) {
  if (!(a.dash36 > 0)) return 0;
  return clamp((a.bonus36 - 1) / 0.61, 0, 1) *
    sstep(0.38, 0.92, a.dx36*x + a.dy36*y) *
    sstep(0.12, 0.89, (a.vx*x + a.vy*y) / motionConfig.params.playerSpeed);
}

function playerJumpInput() {
  const a = player;
  if (gameState.paused || gameState.state !== "rally" || a.jumpT >= 0 || a.hopCd > 0 || a.stunT > 0.05)
    return false;
  const x = movementAxis27(0),
    y = movementAxis27(1),
    m = Math.hypot(x, y);
  const drive373 = m >= 0.22 ? driveRatio(a, x/m, y/m) : 0;
  a.dash36 = a.arm36 = 0;
  a.bonus36 = 1;
  a.tap361 = null;
  a.held361 = false;
  if (m < 0.22) {
    a.vx = a.vy = 0;
    return startJump(a, "smash");
  }
  // Short directional jump. A stationary takeoff still moves in the chosen direction.
  const ux = x / m,
    uy = y / m;
  if (!startJump(a, "hop", ux, uy, 1.38)) return false;
  const v = Math.min(2.04 / a.jumpDur, Math.max(a.airSpeed, 1.04 / a.jumpDur) * (1 + 0.46 * drive373));
  a.jumpLock.drive373 = drive373;
  a.airVx = a.vx = ux * v;
  a.airVy = a.vy = uy * v;
  a.airSpeed = a.jumpLock.airSp = v;
  return true;
}

function aiReachFor(s) {
  return s && (s.type === "smash" || s.type === "netKill") ? motionConfig.params.hitRadius : 1.18;
}
/* ============ 更新 ============ */
function moveActor(a, tx, ty, maxSpeed, dt, isPlayer) {
  if (a.jumpT !== undefined && a.jumpT >= 0) {
    /* 空中不能变向：速度锁定在起跳瞬间，输入/辅助跑位/AI目标都改不了，
   也不能刹车；落地后才恢复控制（并吃落地恢复/硬直）。 */
    a.vx = a.airVx !== undefined ? a.airVx : a.vx;
    a.vy = a.airVy !== undefined ? a.airVy : a.vy;
    a.x += a.vx * dt;
    a.y += a.vy * dt;
    var ax2 = clamp(a.x, -3.05, 3.05);
    if (ax2 !== a.x) {
      a.x = ax2;
      a.vx = 0;
      a.airVx = 0;
    }
    var ayLo = isPlayer ? 0.32 : -6.9,
      ayHi = isPlayer ? 6.9 : -0.32;
    var ay2 = clamp(a.y, ayLo, ayHi);
    if (ay2 !== a.y) {
      a.y = ay2;
      a.vy = 0;
      a.airVy = 0;
    }
    return;
  }
  var dx = tx - a.x,
    dy = ty - a.y,
    d = Math.sqrt(dx * dx + dy * dy);
  var wantVx = 0,
    wantVy = 0;
  var dead = 0.05; // 到位死区双方同
  if (d > dead && maxSpeed > 0) {
    var sp = Math.min(maxSpeed, Math.max(0.9, d * 5.5));
    wantVx = (dx / d) * sp;
    wantVy = (dy / d) * sp;
  }
  // Keep steering responsive. Only shorten the final step along the existing direction.
  if (a.plant373 > 0 && a.brace374) {
    const b = a.brace374,
      elapsed = gameState.timeNow - a.strikeTime30;
    const gain = sstep(b.hold, b.release, elapsed);
    wantVx *= gain;
    wantVy *= gain;
  } else if (a.plant373 > 0) {
    const dot = wantVx * a.px373 + wantVy * a.py373;
    const factor = a.step372?.diving ? 0.8 : a.step372?.turn > 0.4 ? 0.5 : 0.39;
    if (dot > 0) {
      wantVx -= dot * factor * a.px373;
      wantVy -= dot * factor * a.py373;
    } else if (a.step372?.turn > 0.4 || a.step372?.diving) {
      wantVx *= 0.69;
      wantVy *= 0.69;
    }
  }
  var braking = wantVx === 0 && wantVy === 0;
  /* 跑位对等·常速5.4（侧身判定换移速）：启动78/刹车115/跳跃落地加速150/无变向惩罚保持现在，双方同一套，
   不看 isPlayer。只砍巡航封顶不砍响应——变向惩罚/低启动才是粘手来源，折返只吃向量加速度本身。 */
  var accel =
    !braking && a.dash36 > 0
      ? 151
      : braking
        ? motionConfig.MOVE_BRAKE
        : (a.hopBoostT || 0) > 0
          ? TUNING.hopAccel
          : motionConfig.MOVE_ACCEL;
  if (motionConfig.quick28 && !braking && a.vx * wantVx + a.vy * wantVy < 0) accel = 112;
  /* 向量钳制：旧逐轴钳制斜向加速度√2倍、折返时两轴先后到位走弧线，手感发飘 */
  var dvx = wantVx - a.vx,
    dvy = wantVy - a.vy,
    dv = Math.sqrt(dvx * dvx + dvy * dvy),
    dvMax = accel * dt;
  if (dv > dvMax && dv > 0) {
    dvx *= dvMax / dv;
    dvy *= dvMax / dv;
  }
  a.vx += dvx;
  a.vy += dvy;
  var hardCap = (isPlayer || gameState.lan ? motionConfig.params.playerSpeed : aiSpeedNow()) * hopMultOf(a); // 常速封顶5.4+跳跃加速×1.56≈8.4（弹速保持削速前），双方同
  var spdNow = Math.sqrt(a.vx * a.vx + a.vy * a.vy);
  if (spdNow > hardCap) {
    // 超速衰减不瞬钳：boost结束时速度平滑落回常速，无1帧硬切
    var decayed = Math.max(hardCap, spdNow - TUNING.overspeedDecay * dt);
    a.vx *= decayed / spdNow;
    a.vy *= decayed / spdNow;
    spdNow = decayed;
  }
  var balThresh = (isPlayer || gameState.lan ? motionConfig.params.playerSpeed : motionConfig.params.aiSpeed) * 1.02; // 只有超常速(方向跳加速)才晃重心，常速跑不扣
  if (spdNow > balThresh)
    a.balance = Math.max(0.45, (a.balance === undefined ? 1 : a.balance) - dt * (spdNow - balThresh) * 0.16); // 连跳重心晃
  else if ((a.jumpT === undefined || a.jumpT < 0) && (a.hopBoostT || 0) <= 0)
    a.balance = Math.min(
      1,
      (a.balance === undefined ? 1 : a.balance) +
        dt * TUNING.balanceRecover * ((a.stunT || 0) > 0 ? 0.35 : a.recover > 0 ? 0.6 : 1),
    ); // 重心恢复0.30/s，硬直/恢复期更慢，腾空/加速期间不回
  /* 急变向不再扣重心：重心只由连跳/超常速影响，正常跑位不惩罚 */
  if (braking && Math.abs(a.vx) < 0.12) a.vx = 0;
  if (braking && Math.abs(a.vy) < 0.12) a.vy = 0;
  a.x += a.vx * dt;
  a.y += a.vy * dt;
  var cx2 = clamp(a.x, -3.05, 3.05);
  if (cx2 !== a.x) {
    a.x = cx2;
    a.vx = 0;
  } // 顶边速度清零
  var yLo = isPlayer ? 0.32 : -6.9,
    yHi = isPlayer ? 6.9 : -0.32;
  var cy2 = clamp(a.y, yLo, yHi);
  if (cy2 !== a.y) {
    a.y = cy2;
    a.vy = 0;
  }
  if (Math.abs(a.vx) > 0.4) a.face = a.vx > 0 ? 1 : -1;
}

export {
  aiReachEllipse,
  aiReachFor,
  effReachOf,
  jumpHeightOf,
  moveActor,
  moveFactorOf,
  planted374,
  playerJumpInput,
  playerReachFor,
  postureOf,
  reachEllipse,
  reachMulOf,
  reachOf,
  reachTolOf,
  release361,
  resetStep36,
  run36,
  smashJumpReady,
  startJump,
  step361,
  step372,
};
