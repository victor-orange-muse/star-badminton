import { autoPosition, preparationWindow, readyToSwing, wantsJump } from "./dynamic.js";
import { emitMatchEvent } from "./events.js";
import { SFX } from "../audio/sound.js";
import { launchScenario } from "../dev/scenarios.js";
import { lockPendingControl, pressElapsed, tryPlayerHit } from "./actions.js";
import { canDefend, commitCover, playback, read35, track32 } from "./ai/defense.js";
import { aiSpeedNow } from "./ai/difficulty.js";
import { profile } from "./ai/profile.js";
import { cpuHit } from "./ai/tactics.js";
import { TUNING, hopMultOf, motionConfig } from "./config/defaults.js";
import { bufferTriggerRadius, classifyContact, evaluateContact } from "./contact.js";
import { beginServe, endPoint, launchServe } from "./match.js";
import { clamp, dist2, lerp, sstep } from "./math.js";
import {
  aiReachEllipse,
  aiReachFor,
  effReachOf,
  jumpHeightOf,
  moveActor,
  moveFactorOf,
  playerReachFor,
  reachEllipse,
  reachTolOf,
  run36,
  smashJumpReady,
  startJump,
  tryRushJump,
} from "./movement.js";
import { isPush36 } from "./physics/solver.js";
import { groundTrack } from "./physics/shuttleGround.js";
import { trajectoryPoint } from "./physics/trajectory.js";
import {
  LONG_PRESS,
  aiTactic,
  ball,
  cpu,
  floats,
  gameState,
  input,
  particles,
  player,
  shotKeyHeld,
  shotPress,
  trail,
} from "./state.js";
import { movementAxis27, shotInput } from "../input/axis.js";
import { updateStepButton } from "../input/shotPad.js";
import { cue34 } from "../ui/battle/lessons.js";
import { replay37 } from "../ui/battle/replay.js";
import { feedback26 } from "../ui/components/elements.js";

function update(dt) {
  if (gameState.state === "rally" && gameState.shot?.wait355 > 0) {
    gameState.shot.wait355 -= dt;
    if (gameState.shot.wait355 > 0) return;
    cue34(gameState.shot.start37 || "接杀　U 挑深 · I 挡网 · O 反抽");
  }
  gameState.timeNow += dt;
  const ground = gameState.ground;
  if (ground?.tap && gameState.timeNow - ground.start >= ground.tap.time) {
    if (gameState.state === "pointEnd" || gameState.state === "over") SFX.groundTap(ground.tap);
    ground.tap = null;
  }
  gameState.shake = Math.max(0, gameState.shake - dt * 30);
  player.height = motionConfig.params.playerHeight;
  cpu.height = motionConfig.params.aiHeight;
  [player, cpu].forEach(function (a) {
    a.load34 = Math.max(
      0,
      (a.load34 || 0) - dt * (0.26 + (Math.hypot(a.vx, a.vy) < 1.5 && Math.abs(a.y) > 3.3 ? 0.48 : 0)),
    );
    a.stepAge373 = Math.hypot(a.vx, a.vy) > 1 ? (a.stepAge373 || 0) + dt : 0;
    a.plant373 = Math.max(0, (a.plant373 || 0) - dt);
    a.swing = Math.max(0, a.swing - dt * 3.4);
    a.recover = Math.max(0, a.recover - dt);
    a.stunT = Math.max(0, (a.stunT || 0) - dt);
    a.crouch = 0.22 + Math.min(0.38, (a.stunT || 0) * 0.75); // 硬直时明显下沉站桩，肉眼可感
    a.hopCd = Math.max(0, (a.hopCd || 0) - dt);
    a.hopBoostT = Math.max(0, (a.hopBoostT || 0) - dt);
    var boostTarget = (a.hopBoostT || 0) > 0 ? 1 : 0; // 空格加速斜坡：渐入~0.11s/渐出~0.17s
    a.boost = clamp(
      (a.boost || 0) + clamp(boostTarget - (a.boost || 0), -TUNING.hopRampDown * dt, TUNING.hopRampUp * dt),
      0,
      1,
    );
    a.landSquashT = Math.max(0, (a.landSquashT || 0) - dt);
    if (a.jumpT !== undefined && a.jumpT >= 0) {
      a.jumpT += dt;
      var lockDur = a.jumpLock ? a.jumpLock.dur : a.jumpDur || TUNING.jumpDur;
      if (a.jumpT >= lockDur) {
        var landKind = a.jumpLock ? a.jumpLock.kind : a.jumpKind,
          landAirSp = a.jumpLock && a.jumpLock.airSp !== undefined ? a.jumpLock.airSp : a.airSpeed || 0;
        a.recover = Math.max(
          a.recover,
          landKind === "smash" ? 0.1 : clamp(0.14 + landAirSp * 0.028, 0.14, 0.3),
        );
        a.jumpT = -1;
        a.jumpKind = null;
        a.jumpLock = null;
        a.landSquashT = 0.24;
      }
    } // 落地恢复按锁定类型+腾空速：垂直原地起落快(0.10s)，带方向跳动量落地要刹住——腾空越快恢复越慢（站着跳约0.18s、全速起跳约0.30s）；球种硬直另算见 computeShot
    a.whiffCd = Math.max(0, a.whiffCd - dt);
    a.lunge = Math.max(0, (a.lunge || 0) - dt);
    a.turn = 0;
    a.turnTarget = 0; // 不做转身：海星始终正对网
  });
  if (player.charging) {
    player.charge = Math.min(1.15, player.charge + dt / TUNING.chargeFull); // 约0.42s蓄满、约0.27s过重杀门槛，过蓄力后击球点自然变差
    /* 杀球跳跃解耦：蓄力期间不自动起跳。想跳杀在蓄力中自己按 空格
   （站稳/选方向=55cm垂直起跳，类型起跳瞬间锁定），时机对错自己负责；空中不能变向，空中全球种、落地硬直按球种。 */
  }
  /* 残留缓冲清理（不包在 hitter==="cpu" 判断里）：绑定的来球已换/回合
   已结束，静默作废——不浮"没够着"、不设 whiffCd 吞掉下一拍。
   接发提前按键 awaitServe：发球打出后绑到那颗发球上继续等进圈。 */
  /* 长按定版：按满0.18s把自己那份缓冲从快球改成控节奏（点按在松手时定版） */
  ["z", "x"].forEach(function (key) {
    if (
      shotKeyHeld[key] &&
      shotPress[key] &&
      gameState.pendingHit &&
      gameState.pendingHit === shotPress[key].pending &&
      !gameState.pendingHit.decided &&
      pressElapsed(key) >= LONG_PRESS
    )
      lockPendingControl(key);
  });
  if (gameState.pendingHit) {
    if (gameState.pendingHit.awaitServe) {
      if (gameState.state === "rally" && gameState.shot && gameState.shot.hitter === "cpu") {
        gameState.pendingHit.forShot = gameState.shot;
        gameState.pendingHit.awaitServe = false;
        if (gameState.pendingHit.plan?.dynamic)
          gameState.pendingHit.until = gameState.timeNow + preparationWindow;
      } else if (gameState.state !== "serveWait" || gameState.timeNow > gameState.pendingHit.until)
        gameState.pendingHit = null;
    } else if (!gameState.pendingHit.forShot || gameState.pendingHit.forShot !== gameState.shot)
      gameState.pendingHit = null;
  }
  // 玩家四向移动：键盘/摇杆向量优先，其次拖动到点
  var kx = movementAxis27(0),
    ky = movementAxis27(1);
  var kmag = Math.sqrt(kx * kx + ky * ky);
  if (kmag > 1) {
    kx /= kmag;
    ky /= kmag;
    kmag = 1;
  }
  // Manual input always wins. Auto positioning supplies a destination, never
  // writes an actor position and uses the same dash and jump cooldowns as Shift.
  let auto;
  if (shotInput.dynamic && gameState.state === "rally" && gameState.shot && kmag <= 0.08 && !input.dragTarget) {
    const shot = gameState.shot;
    auto = autoPosition(shot, player, motionConfig.params.playerSpeed);
    const dx = auto.x - player.x, dy = auto.y - player.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 0.09) {
      kx = dx / distance;
      ky = dy / distance;
      const time = auto.t == null ? Infinity : (auto.t - shot.t) * shot.dur;
      if (distance > 1.35 && distance > (time - 0.1) * motionConfig.params.playerSpeed &&
          player.cool36 <= 0 && player.jumpT < 0) player.arm36 = 0.12;
    }
    if (shot.hitter === "cpu" && wantsJump(shot, player, gameState.pendingHit?.plan) &&
        smashJumpReady(player, true)) startJump(player, "smash");
  }
  run36(player, kx, ky, dt);
  if (!shotInput.classic) tryRushJump(player, kx, ky, shotInput.held26, trajectoryPoint);
  updateStepButton(player);
  input.mx = kx;
  input.my = ky;
  if (Math.abs(kx) > 0.32) {
    input.lastDirX = kx < 0 ? -1 : 1;
    input.lastDirAt = gameState.timeNow;
  }
  if (Math.abs(ky) > 0.32) {
    input.lastDirY = ky < 0 ? -1 : 1;
    input.lastDirYAt = gameState.timeNow;
  }
  var pSpeed = motionConfig.params.playerSpeed * moveFactorOf(player);
  // Leave short analogue inputs, assisted positioning and the dash envelope
  // alone. Only cap unboosted manual travel, before the net approach brake.
  const boost = hopMultOf(player);
  const cruise = .90 + .10 * sstep(1, 1.22, boost);
  if (gameState.state === "serveWait" && gameState.server === "you") {
    player.vx = player.vy = 0;
    input.dragTarget = null; // 你发球锁定站位；接发可提前移动
  } else if (auto) {
    moveActor(player, auto.x, auto.y, pSpeed * hopMultOf(player), dt, true);
  } else if (kmag > 0.08) {
    // 移动方向严格跟随按键/摇杆；辅助跑位只在按住方向且方向大体朝落点时
    // 轻微修正跑位（手动60%+落点方向40%），不抢方向、不自动跑、到位死区停稳
    var mvx = kx,
      mvy = ky,
      brake373 = 1;
    // Ease only the approach component on an already queued low frontcourt stroke.
    // The player can still release, turn, or run sideways immediately.
    if (
      !shotInput.classic && gameState.pendingHit?.forShot === gameState.shot &&
      gameState.shot &&
      gameState.shot.hitter === "cpu" &&
      player.jumpT < 0 &&
      ["serveShort", "net", "drop"].includes(gameState.shot.type) &&
      gameState.shot.toY < 2.45 &&
      ball.y > -0.25 &&
      ball.z < 1.72
    ) {
      const gap = player.y - ball.y;
      if (mvy < 0 && gap > 0 && gap < 1.65 && Math.abs(player.x - ball.x) < 1.12) {
        mvy *= lerp(0.24, 1, sstep(0.78, 1.65, gap));
        brake373 = Math.min(1, Math.hypot(mvx, mvy) / Math.max(0.01, kmag));
      }
    }
    if (
      !shotInput.classic && !shotInput.dynamic && gameState.footworkAssist &&
      gameState.state === "rally" &&
      gameState.shot &&
      gameState.shot.hitter === "cpu" &&
      gameState.shot.fault !== "net"
    ) {
      var atx = clamp(gameState.shot.toX, -2.9, 2.9),
        aty = clamp(gameState.shot.toY + 0.3, 0.55, 6.55);
      var adx = atx - player.x,
        ady = aty - player.y,
        ad = Math.sqrt(adx * adx + ady * ady) || 1;
      // Modern controls ease into alignment on the final approach only.
      const assist = shotInput.modern ? 0.4 * sstep(1.65, 0.8, ad) : 0.4;
      if (assist > 0 && ad > 0.3 && (kx * adx + ky * ady) / ad > 0.35) {
        mvx = kx * (1 - assist) + (adx / ad) * assist;
        mvy = ky * (1 - assist) + (ady / ad) * assist;
        var mm = Math.sqrt(mvx * mvx + mvy * mvy) || 1;
        mvx /= mm;
        mvy /= mm;
      }
    }
    moveActor(
      player,
      player.x + mvx * 3,
      player.y + mvy * 3,
      pSpeed * Math.min(cruise, Math.max(0.35, kmag)) * brake373 * boost,
      dt,
      true,
    );
    if (gameState.state === "serveWait") player.y = Math.max(1.55, player.y); // 接发别贴网
    input.dragTarget = null;
    if (kmag > 0.85 && Math.random() < dt * 1.4) SFX.squeak();
  } else if (input.dragTarget) {
    if (dist2(player.x, player.y, input.dragTarget.x, input.dragTarget.y) > 0.18)
      moveActor(player, input.dragTarget.x, input.dragTarget.y, pSpeed * boost * cruise, dt, true);
    else moveActor(player, player.x, player.y, 0, dt, true); // 拖到点附近死区停稳
    var ddx = input.dragTarget.x - player.x;
    if (Math.abs(ddx) > 0.35) {
      input.lastDirX = ddx < 0 ? -1 : 1;
      input.lastDirAt = gameState.timeNow;
      input.mx = clamp(ddx, -1, 1);
    }
  } else {
    // 无输入：原地站稳，永不自动回中
    moveActor(player, player.x, player.y, 0, dt, true);
  }

  if (gameState.state === "serveWait" || gameState.state === "pointEnd") {
    gameState.stateTimer -= dt;
    if (gameState.state === "serveWait") {
      var srvA = gameState.server === "you" ? player : cpu;
      ball.x = srvA.x + (srvA.left372 ? -0.22 : 0.22) * (gameState.server === "you" ? 1 : -1);
      ball.y = srvA.y + (gameState.server === "you" ? -0.32 : 0.32);
      ball.z = 1.15 + Math.sin(gameState.timeNow * 6) * 0.04;
      ball.visible = true;
      cpu.vx = cpu.vy = 0; // AI 同样锁定在发球/接发区
      if (gameState.server === "cpu" && gameState.stateTimer <= 0) launchServe();
    } else if (gameState.stateTimer <= 0) {
      if (gameState.scenario) launchScenario(gameState.scenario, true);
      else beginServe();
    }
  } else if (gameState.state === "over") {
    if (gameState.stateTimer > 0) {
      gameState.stateTimer -= dt;
      if (gameState.stateTimer <= 0) {
        emitMatchEvent("match:end", { you: gameState.scoreYou, cpu: gameState.scoreCpu });
      }
    }
  } else if (gameState.state === "rally" && gameState.shot) {
    gameState.shot.t += dt / gameState.shot.dur;
    if (gameState.shot.cue35 && gameState.shot.t * gameState.shot.dur >= gameState.shot.cue35) {
      gameState.shot.cue35 = 0;
      cue34("原地 Shift → 点杀或吊球");
    }
    var t = clamp(gameState.shot.t, 0, 1);
    var p = trajectoryPoint(gameState.shot, t);
    replay37.sample(gameState.shot, p, t);
    ball.x = p.x;
    ball.y = p.y;
    ball.z = p.z;
    ball.visible = true;

    if (gameState.shot.hitter === "you") {
      if (cpu.react <= 0) {
        const running = clamp(Math.hypot(cpu.vx, cpu.vy) / aiSpeedNow(), 0, 1);
        gameState.shot.prep27 = (gameState.shot.prep27 || 0) + dt * (1 - 0.68 * running) * moveFactorOf(cpu);
      }
      if (gameState.shot.type === "flatClear") track32(gameState.shot, p, dt);
      else read35(gameState.shot, p, dt);
      replay37.watch(gameState.shot, p);
      if (
        gameState.shot.fault !== "net" &&
        !cpu.tried &&
        !cpu.leaveIt &&
        canDefend(gameState.shot, p) &&
        ball.y <= (gameState.shot.type === "net" ? -0.002 : -0.04)
      ) {
        var cNow = evaluateContact(cpu, false);
        var nearIntercept = cpu.intercept && gameState.shot.view35.clock >= cpu.intercept.at - 0.034;
        var serveGate = gameState.shot.type !== "serveShort" || (ball.y <= -1.45 && ball.z <= 1.62); // 接短发等球进深处下落，不在网前扑死
        /* 触发距离与 cpuHit 判定共用 aiReachFor。快球不在刚进判定圈边缘就挥：
   旧版 dxy≈1.1m 时触发+38%伸拍挥空锁死，球明明还会飞近却已判死。
   现在等到接近计划拦截时刻/球已到身前低点才出拍（一次挥拍，用在
   最佳接触点），普通球保持原触发。 */
        var aiReachNow = aiReachEllipse(gameState.shot, cNow);
        var fastTrig =
          gameState.shot.type === "smash" ||
          gameState.shot.type === "netKill" ||
          gameState.shot.variant === "fastDrop" ||
          gameState.shot.variant === "chopDrop";
        var trigReady =
          gameState.shot.type === "flatClear"
            ? cNow.rel < 0.52 || cNow.dxy < 0.74 || ball.z < 1.1
            : fastTrig
              ? (cpu.intercept && gameState.shot.view35.clock >= cpu.intercept.at - 0.014) ||
                cNow.dxy <= 0.8 ||
                ball.z <= 0.52 ||
                (cNow.rel <= 0.05 && cNow.dxy <= aiReachNow)
              : nearIntercept || cNow.dxy <= 0.72 || (cNow.rel <= 0.05 && cNow.dxy <= aiReachNow); // 球到身侧/身后：侧身过渡出拍，不等滑走
        if (cpu.react > 0 && gameState.shot.view35?.cover) trigReady = true;
        // Wait for a playable contact during a forward lunge. A player already at the tape can take it early.
        if (
          gameState.shot.type === "drop" ||
          gameState.shot.type === "net" ||
          gameState.shot.variant === "farBlock"
        ) {
          const plant = sstep(3.7, 0.5, cNow.speed || 0) * (1 - sstep(0.6, 1.28, cNow.dxy));
          const early = ball.z > 1.665 && cNow.dxy < 0.76 && cNow.speed < 2.35;
          if (
            !early &&
            -ball.y < Math.min(0.2, Math.abs(gameState.shot.toY) * 0.27) &&
            ball.z < 1.84 &&
            gameState.shot.t < 0.93
          )
            trigReady = false;
          if (!early && ball.z > 1.29 + 0.2 * plant && p.vz < 0 && cNow.rel > 0.025 && cNow.dxy > 0.22)
            trigReady = false;
        }
        if (cNow.ext372 && cNow.dxy > reachEllipse(aiReachFor(gameState.shot), cNow.dx, cNow.rel)) {
          // Wait for a closer strike when still closing fast. Never jump from an extended stance.
          const closing = cNow.ext372.along - (p.vx * cNow.dx + p.vy * cNow.rel) / Math.max(0.1, cNow.dxy);
          trigReady =
            p.vz < 0 &&
            (cNow.ext372.diving || ball.z < 0.66 || closing < 0.85 || (ball.z < 1.25 && closing < 2.5));
        }
        if (isPush36(gameState.shot) && p.vz < 0 && ball.z < 0.64 && cNow.dxy <= aiReachNow) trigReady = true;
        if (
          serveGate &&
          ball.z <= cNow.wing34.ceiling38 &&
          cNow.dxy <= aiReachNow &&
          ball.z <= effReachOf(cpu) + reachTolOf(cpu, gameState.shot.type) &&
          ball.z >= 0.05 &&
          trigReady
        )
          cpuHit();
        else if (ball.z < 0.17 && p.vz < 0 && cNow.dxy <= aiReachNow) cpuHit(); // 落地前最后扑救/挥空判定
      }
    } else {
      // 球飞向玩家：AI 按战术站位——控网时压到网前抓推球/扑回高，拉吊时回中后场
      var baseY =
        gameState.shot.type === "serveShort"
          ? -3.05 // AI发短球后守中前场，不压网也不退太深，短回球接得着
          : gameState.shot.type === "serveFlick"
            ? -3.55
            : gameState.shot.type === "net" || gameState.shot.type === "drop"
              ? -2.3
              : gameState.shot.type === "netKill" || gameState.shot.type === "smash"
                ? -2.95
                : gameState.shot.type === "push" || gameState.shot.type === "drive"
                  ? -2.85
                  : -3.72;
      baseY -=
        gameState.shot.type === "net" || gameState.shot.type === "drop"
          ? profile.aiStation[1]
          : profile.aiStation[0]; // 站位深度由训练爬山定：跟进/回位各一份
      /* 根据起跳和来球判断威胁：玩家起跳/接到回高短球时，AI 不等
   出手才反应——先退到防守位约-4.05m架拍，横向往玩家站位侧偏。
   代价是真吊球时要大步上网（快吊专打这个），玩家可以起跳假动作骗退深
   再吊网前。流派差异：防守反击退更深、控网强攻压得更前。 */
      var smashThreat =
        (jumpHeightOf(player) > 0.1 && player.y > 2.3) ||
        (player.y > 2.3 &&
          player.y < 4.65 &&
          ball.y > 1 &&
          ball.z > 2.5 &&
          p.vz < 0 &&
          Math.abs(ball.x - player.x) < 1.25);
      var styleBaseOff =
        { counter: -0.16, netAttack: 0.2, speedPress: 0.07, pureRally: -0.05, rallyAttack: 0 }[
          profile.aiStyleId
        ] || 0;
      if (smashThreat) baseY = player.y < 4.65 ? -3.14 + styleBaseOff : Math.min(baseY, -4.02 + styleBaseOff);
      else if (baseY < -3.4 && player.y > 3.1) baseY += styleBaseOff - 0.1; // 玩家在后场站稳：防守位略深于旧-3.72
      cpu.baseX = clamp(
        gameState.shot.toX * (baseY > -3 ? 0.45 : 0.22) +
          aiTactic.playerLaneBias * 0.3 * profile.aiStation[2] +
          (smashThreat ? clamp(player.x, -1.8, 1.8) * 0.38 : 0),
        -1.35,
        1.35,
      ); // 威胁时站位明显往杀球站位侧偏（直线杀先防住，斜线靠扑救），不死站中路
      if (smashThreat && !gameState.scenario)
        cpu.baseX = clamp(cpu.baseX + aiTactic.playerLaneBias * 0.42, -1.48, 1.48);
      if (smashThreat) commitCover(gameState.shot);
      if (gameState.shot.coverSide) cpu.baseX = clamp(cpu.baseX + 0.68 * gameState.shot.coverSide, -1.85, 1.85);
      else if (gameState.shot.bet32 && ball.y > 1.4 && ball.z < 4.8 && ball.y > 0 && gameState.shot.t > 0.32) {
        gameState.shot.committed32 = true;
        baseY = -4.92;
        cpu.baseX = gameState.shot.bet32 * 1.58;
      }
      if (gameState.scenario === "net-shot" && gameState.rally === 0 && playback.practice32 !== "auto") {
        baseY = playback.practice32 === "0" ? -2.05 : -4.45;
        cpu.baseX = Number(playback.practice32) * 1.78;
      }
      if (gameState.scenario === "strike35set" && gameState.rally === 0) {
        baseY = -2.66;
        cpu.baseX = 1.03;
      }
      moveActor(
        cpu,
        cpu.baseX,
        baseY,
        aiSpeedNow() * (smashThreat ? 1.0 : 0.94) * moveFactorOf(cpu),
        dt,
        false,
      );
    }

    if (
      gameState.pendingHit &&
      gameState.shot &&
      gameState.shot.hitter === "cpu" &&
      gameState.pendingHit.forShot === gameState.shot
    ) {
      var pendContact = evaluateContact(player, true);
      var pendTrig = bufferTriggerRadius(
        gameState.shot,
        gameState.pendingHit.key,
        gameState.pendingHit.zMode,
        gameState.pendingHit.ctx,
      );
      var pendReach =
        pendTrig !== null
          ? pendTrig
          : motionConfig.params.hitRadius +
            (gameState.shot.type === "serveShort" ? TUNING.serveShortReachBonus : 0);
      const ext = pendContact.ext372;
      const front373 =
        gameState.shot.type === "serveShort" ||
        gameState.shot.type === "net" ||
        (gameState.shot.type === "drop" && ball.y < 2.35);
      const last372 =
        ext &&
        ball.y > 0.015 &&
        p.vz < 0 &&
        pendContact.dxy <= ext.limit &&
        ((ext.edge && ball.z < 1.04 && pendContact.rel < 0.65) ||
          (front373 && ball.z < 1.43 && pendContact.rel < 1.32 && pendContact.dxy < 1.55) ||
          ball.z < 0.79);
      var pendReady =
        last372 ||
        (ball.y > 0 &&
          ball.z >= 0.05 &&
          ball.z < 0.5 &&
          p.vz < 0 &&
          gameState.pendingHit.ctx === "net" &&
          pendContact.dxy <= playerReachFor(pendContact, gameState.shot.type)) ||
        (pendContact.dxy <= pendReach &&
          ball.y > -0.05 &&
          !(
            (gameState.pendingHit.key === "z" || gameState.pendingHit.key === "x") &&
            gameState.pendingHit.ctx === "back" &&
            ball.y < player.y - 0.45
          )) ||
        ball.y > player.y + 0.25 || // 后场Z/X缓冲在身前窗口(rel<=0.45)才出拍
        (pendContact.rel <= 0.05 &&
          pendContact.dxy <= playerReachFor(pendContact, gameState.shot.type) &&
          ball.z >= 0.05) || // 球滑到身侧/身后且在椭圆内：侧身过渡出拍，不白等身前窗口
        (pendTrig !== null &&
          ball.y >= gameState.shot.toY - 0.02 &&
          pendContact.dxy <=
            playerReachFor(pendContact, gameState.shot.type) + TUNING.serveShortReachBonus) || // 球已到落点深度还没进触发圈（横向偏了）：最后机会出拍，不白等
        gameState.timeNow > gameState.pendingHit.until - 0.05;
      if (gameState.pendingHit.plan?.dynamic) {
        pendReady = readyToSwing(gameState.shot, player, p, pendContact, motionConfig.params.playerSpeed);
      }
      /* C 扑压缓冲：球还在往身前飞且高度够扑时不出拍，等进扑压几何；
   球已过身/掉到网带下/快落地时放行，推挡兜底不白等。 */
      /* 决策窗：手指还按着且没到0.18s，先等松手(快球)/按满(控节奏)；
   球快过身(ball.y>player.y+0.18)或掉太低就提前放行出快球，不把球等丢 */
      if (
        pendReady &&
        gameState.pendingHit.decideUntil &&
        gameState.timeNow < gameState.pendingHit.decideUntil &&
        shotKeyHeld[gameState.pendingHit.key] &&
        !gameState.pendingHit.decided &&
        ball.y <= player.y + 0.18 &&
        ball.z >= 0.45 &&
        gameState.timeNow <= gameState.pendingHit.until - 0.05
      )
        pendReady = false;
      if (
        !gameState.pendingHit.plan &&
        pendReady &&
        gameState.pendingHit.key === "c" &&
        gameState.pendingHit.ctx === "net" &&
        ball.y > -0.05 &&
        ball.y < player.y - 0.05 &&
        ball.z >= 1.62 &&
        gameState.shot.t < 0.92 &&
        gameState.timeNow <= gameState.pendingHit.until - 0.05
      ) {
        var pendCls = classifyContact(player, pendContact, gameState.shot, { forPlayer: true, ctx: "net" });
        if (!pendCls.canNetKill) pendReady = false;
      }
      /* 接触点复核站位区：提前网前按X、退到后场接触=吊球不误判斗网；
   后场按X冲到网前接触=挡远网/细腻小球。中场带保持锁定。 */
      if (
        gameState.pendingHit &&
        !gameState.pendingHit.plan &&
        (gameState.pendingHit.key === "x" || gameState.pendingHit.key === "z") &&
        ball
      ) {
        var pendContactDepth = Math.abs(ball.y);
        if (pendContactDepth >= 2.85 && gameState.pendingHit.ctx !== "back") {
          gameState.pendingHit.ctx = "back";
          gameState.pendingHit.forceCross = false;
        } else if (
          pendContactDepth <= 1.55 &&
          gameState.pendingHit.ctx !== "net" &&
          !(
            gameState.pendingHit.key === "z" &&
            gameState.pendingHit.zMode !== "long" &&
            ball.z >= 1.68 &&
            player.y > 1.95
          )
        )
          gameState.pendingHit.ctx = "net"; // 中场高点点按Z平高不被复核翻成网前推球
      }
      if (
        pendReady &&
        tryPlayerHit(gameState.pendingHit.key, gameState.pendingHit.charge, {
          plan: gameState.pendingHit.plan,
          zMode: gameState.pendingHit.zMode,
          ctx: gameState.pendingHit.ctx,
          snap: gameState.pendingHit.snap,
          dropVariant: gameState.pendingHit.dropVariant,
          forceCross: gameState.pendingHit.forceCross,
        })
      ) {
        /* 窗口内击中 */
      } else if (gameState.timeNow > gameState.pendingHit.until) {
        if (gameState.pendingHit.plan?.dynamic) feedback26.textContent = "还没到击球点 · 再点一次";
        else if (gameState.pendingHit.plan) feedback26.textContent = "没够到 · 提前移动或稍晚出拍";
        gameState.pendingHit = null;
      }
    }
    if (gameState.shot && gameState.shot.t >= 1) {
      var s = gameState.shot;
      // Keep ball, verdict and shot data at first contact. Only the mesh moves on.
      const track = groundTrack(p);
      gameState.ground = { track, start: gameState.timeNow, tap: track.tap };
      SFX.land(track);
      /* 落在击球方自己半场=没过网，绝不判击球方得分（勾对角 bug 守卫） */
      if (!s.fault && ((s.hitter === "you" && ball.y > 0.02) || (s.hitter === "cpu" && ball.y < -0.02)))
        s.fault = "net";
      if (s.fault === "net") {
        SFX.net();
        endPoint(s.hitter === "you" ? "cpu" : "you", (s.hitter === "you" ? "你" : "AI") + "下网");
      } else if (s.fault === "out")
        endPoint(s.hitter === "you" ? "cpu" : "you", (s.hitter === "you" ? "你" : "AI") + "出界");
      else endPoint(s.hitter, s.hitter === "you" ? "你得分" : "AI得分");
    }
  } else {
    moveActor(cpu, 0, -3.55, aiSpeedNow() * 0.6, dt, false);
  }

  if (ball.visible && gameState.state === "rally" && gameState.trailOn) {
    trail.push({
      x: ball.x,
      y: ball.y,
      z: ball.z,
      life: 0,
      hot: gameState.shot && gameState.shot.type === "smash",
      color: gameState.shot ? gameState.shot.color : "#fff",
    });
    if (trail.length > (gameState.shot && gameState.shot.type === "smash" ? 24 : 18)) trail.shift();
  }
  for (var i = trail.length - 1; i >= 0; i--) {
    trail[i].life += dt;
    if (trail[i].life > 0.3) trail.splice(i, 1);
  }
  for (var j = floats.length - 1; j >= 0; j--) {
    floats[j].life += dt;
    floats[j].y -= dt * 52;
    if (floats[j].life > floats[j].max) floats.splice(j, 1);
  }
  for (var k = particles.length - 1; k >= 0; k--) {
    var pp = particles[k];
    pp.life += dt;
    pp.x += pp.vx * dt;
    pp.y += pp.vy * dt;
    pp.vy += 620 * dt;
    if (pp.life > pp.max) particles.splice(k, 1);
  }
  // HUD 每帧只刷一次(frame里)，不在物理子步里重复写DOM——卡顿主因之一
}

export { update };
