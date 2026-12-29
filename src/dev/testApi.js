import { readBody, createMotionStream, motionCapture } from "./motionState.js";
import { launchScenario } from "./scenarios.js";
import { cornerReturnTime, runStats, runStatsChunked, simulateReceive } from "./stats.js";
import { startTraining, trainUI, trainingState } from "./trainingPanel.js";
import { chargeCap, forwardIntent, playerHit, tryPlayerHit } from "../game/actions.js";
import { chooseCpuShot, chooseCpuShotType, playerWeakRates } from "../game/ai/decision.js";
import { travelTime } from "../game/ai/defense.js";
import { aiSpeedNow } from "../game/ai/difficulty.js";
import {
  AI_POLICY_W,
  AI_STRENGTHS,
  aiCurrentEntry,
  aiEntryToParams,
  aiExportBundle,
  aiImportBundle,
  applyAiProfile,
  profile,
} from "../game/ai/profile.js";
import { trainBenchmark } from "../game/ai/training.js";
import { CAM_RANGES, REAL_JUMP_REF, REAL_MOVE_REF, TUNING, motionConfig } from "../game/config/defaults.js";
import { PRO_ERROR_REF, PRO_SPEED_REF, SHOT_DEFS } from "../game/config/shotTypes.js";
import {
  classifyContact,
  evaluateContact,
  handDetailOf,
  isInterceptContact,
  predictedHand,
  situationOf,
} from "../game/contact.js";
import { launchComputed } from "../game/launch.js";
import { beginServe, launchServe, startMatch } from "../game/match.js";
import { clamp } from "../game/math.js";
import {
  effReachOf,
  jumpHeightOf,
  planted374,
  playerJumpInput,
  playerReachFor,
  postureOf,
  reachEllipse,
  reachOf,
  reachTolOf,
  smashJumpReady,
  startJump,
  step372,
} from "../game/movement.js";
import { speedAfterDecay } from "../game/physics/drag.js";
import { trajCache, trajCacheStats } from "../game/physics/solver.js";
import { powerOffsetSigma } from "../game/physics/targets.js";
import { measureTrajectory, trajectoryPoint } from "../game/physics/trajectory.js";
import { computeShot, netModelOf, resolveShotIntent } from "../game/shots.js";
import {
  LONG_PRESS,
  aiTactic,
  ball,
  cpu,
  gameState,
  input,
  netDuel,
  player,
  shotKeyHeld,
} from "../game/state.js";
import { update } from "../game/update.js";
import { pressKey, releaseKey } from "../input/controls.js";
import { data26 } from "../input/shotPad.js";
import { aimPitch, camInfo, camString, proj, updateCamera3 } from "../render/camera.js";
import { animateStar3 } from "../render/character.js";
import { draw } from "../render/scene.js";
import { MODEL_RAW_H, frameTiming, view3 } from "../render/state.js";
import { el } from "../ui/components/elements.js";
import { activeCamPreset, applyCamPreset, importCamText, syncCamUI } from "../ui/settings/camera.js";
import { footBtn } from "../ui/settings/options.js";

/* 自检钩子（供构建验证读取真实状态） */

function initTestApi() {
  window.__gameTest = {
    getState: function () {
      return {
        state: gameState.state,
        paused: gameState.paused,
        scoreYou: gameState.scoreYou,
        scoreCpu: gameState.scoreCpu,
        rally: gameState.rally,
        server: gameState.server,
        serveInfo: gameState.serveInfo,
        lastServe: gameState.lastServe,
        player: { x: player.x, y: player.y },
        cpu: {
          x: cpu.x,
          y: cpu.y,
          targetX: cpu.targetX,
          targetY: cpu.targetY,
          moveSpeed: cpu.moveSpeed,
          tried: cpu.tried,
          jumpPlan: cpu.jumpPlan || null,
          planLabel: cpu.planLabel || "",
          balance: cpu.balance,
        },
        ball: { x: ball.x, y: ball.y, z: ball.z },
        shot: gameState.shot
          ? {
              type: gameState.shot.type,
              name: gameState.shot.name,
              hitter: gameState.shot.hitter,
              t: gameState.shot.t,
              dur: gameState.shot.dur,
              toX: gameState.shot.toX,
              toY: gameState.shot.toY,
              actualX: gameState.shot.actualX,
              actualDepth: gameState.shot.actualDepth,
              maxZ: gameState.shot.maxZ,
              apexY: gameState.shot.apexY,
              apexDepth: gameState.shot.apexDepthActual,
              netZ: gameState.shot.netZ,
              speedKmh: gameState.shot.speedKmh,
              speedNet: gameState.shot.speedNet,
              speedArrival: gameState.shot.speedArrival,
              punishable: !!gameState.shot.punishable,
              v0h: gameState.shot.v0h,
              paceVh: gameState.shot.paceVh,
              intercept: !!gameState.shot.intercept,
              quality: gameState.shot.quality,
              fault: gameState.shot.fault,
              descentVzPeak: gameState.shot.descentVzPeak,
              descentT: gameState.shot.descentT,
              terminalVz: gameState.shot.terminalVz,
              physK: gameState.shot.physK,
              v0: gameState.shot.v0,
              launchAng: gameState.shot.launchAng,
              netFallback: !!gameState.shot.netFallback,
              landShort: !!gameState.shot.landShort,
              opp: gameState.shot.opp,
              pressure: gameState.shot.pressure,
              control: gameState.shot.control,
              tier: gameState.shot.tier,
              variant: gameState.shot.variant,
              netHigh: !!gameState.shot.netHigh,
              netRoll: !!gameState.shot.netRoll,
              netDanger: gameState.shot.netDanger,
              netQuality: gameState.shot.netQuality,
            }
          : null,
        trajCache: {
          hits: trajCacheStats.hits,
          misses: trajCacheStats.misses,
          prewarmed: trajCacheStats.prewarmed,
          pregrid: trajCacheStats.pregrid || 0,
          size: trajCache.size,
        },
        pendingHit: gameState.pendingHit
          ? {
              key: gameState.pendingHit.key,
              zMode: gameState.pendingHit.zMode,
              ctx: gameState.pendingHit.ctx,
              atk: !!gameState.pendingHit.atk,
              fast: !!gameState.pendingHit.atk,
              decided: !!gameState.pendingHit.decided,
              dropVariant: gameState.pendingHit.dropVariant,
              forceCross: !!gameState.pendingHit.forceCross,
              how: gameState.pendingHit.how || null,
            }
          : null,
        lastShot: gameState.lastShot,
        scenario: gameState.scenario,
        lastPointReason: gameState.lastPointReason,
      };
    },
    start: startMatch,
    scenario: launchScenario,
    stats: runStats,
    hit: playerHit,
    press: pressKey,
    step: function (dt) {
      var n = Math.max(1, Math.round((dt || 1 / 60) / (1 / 240)));
      for (var i = 0; i < n; i++) update((dt || 1 / 60) / n);
    },
    tuning: function () {
      return JSON.parse(JSON.stringify(TUNING));
    },
    shotDefs: function () {
      return JSON.parse(JSON.stringify(SHOT_DEFS));
    },
    serve: launchServe,
    forceServe: function (you, cpuScore, srv) {
      gameState.scoreYou = you;
      gameState.scoreCpu = cpuScore;
      gameState.server = srv;
      gameState.scenario = null;
      el.menuOverlay.hidden = true;
      el.overOverlay.hidden = true;
      beginServe();
    },
    movePlayer: function (x, y) {
      input.dragTarget = { x: x, y: y };
    },
    receive: simulateReceive,
    cornerReturn: cornerReturnTime,
    getParams: function () {
      return Object.assign({}, motionConfig.params);
    },
    proj: proj,
    camInfo: camInfo,
    setPlayer: function (x, y) {
      player.x = x;
      player.y = y;
    },
    getCam: function () {
      var ci = camInfo();
      ci.preset = activeCamPreset();
      ci.text = "星星对打视角：" + camString();
      return ci;
    },
    setCam: function (o) {
      if (o.camHeight !== undefined)
        motionConfig.params.camHeight = clamp(o.camHeight, CAM_RANGES.camHeight[0], CAM_RANGES.camHeight[1]);
      if (o.camDist !== undefined)
        motionConfig.params.camDist = clamp(o.camDist, CAM_RANGES.camDist[0], CAM_RANGES.camDist[1]);
      if (o.camWidth !== undefined)
        motionConfig.params.camWidth = clamp(o.camWidth, CAM_RANGES.camWidth[0], CAM_RANGES.camWidth[1]);
      if (o.camX !== undefined)
        motionConfig.params.camX = clamp(o.camX, CAM_RANGES.camX[0], CAM_RANGES.camX[1]);
      if (o.camYaw !== undefined)
        motionConfig.params.camYaw = clamp(o.camYaw, CAM_RANGES.camYaw[0], CAM_RANGES.camYaw[1]);
      if (o.camFov !== undefined)
        motionConfig.params.camFov = clamp(o.camFov, CAM_RANGES.camFov[0], CAM_RANGES.camFov[1]);
      if (o.pitch !== undefined)
        motionConfig.params.camPitchOff = clamp(
          o.pitch - aimPitch(motionConfig.params.camHeight, motionConfig.params.camDist),
          CAM_RANGES.camPitchOff[0],
          CAM_RANGES.camPitchOff[1],
        );
      if (o.camPitchOff !== undefined)
        motionConfig.params.camPitchOff = clamp(
          o.camPitchOff,
          CAM_RANGES.camPitchOff[0],
          CAM_RANGES.camPitchOff[1],
        );
      syncCamUI();
      return camInfo();
    },
    camPreset: applyCamPreset,
    importCam: importCamText,
    camString: camString,
    setPaused: function (v) {
      gameState.paused = !!v;
    },
    hop: function () {
      return playerJumpInput();
    },
    smashJump: function () {
      return startJump(player, "smash");
    },
    smashJumpReady: function () {
      return smashJumpReady(player, true);
    },
    footwork: function (v) {
      if (v !== undefined) {
        gameState.footworkAssist = !!v;
        footBtn.textContent = "辅助跑位：" + (gameState.footworkAssist ? "开" : "关（手动）");
        footBtn.classList.toggle("on", gameState.footworkAssist);
      }
      return gameState.footworkAssist;
    },
    speedPanel: function () {
      var n = document.getElementById("speedPanel");
      return n ? n.textContent.replace(/\s+/g, " ").trim() : "";
    },
    three: function () {
      return {
        ok: !!view3.renderer3,
        scene: !!view3.scene3,
        starYou: !!view3.starYou,
        playerVisible: view3.starYou?.root.visible,
        handsVisible: view3.hands?.visible,
        cam: view3.camera3
          ? {
              x: view3.camera3.position.x,
              y: view3.camera3.position.y,
              z: view3.camera3.position.z,
              fov: view3.camera3.fov,
            }
          : null,
      };
    },
    chooseCpu: chooseCpuShotType,
    isIntercept: isInterceptContact,
    speedAfterDecay: speedAfterDecay,
    computeShot: computeShot,
    forwardIntent: forwardIntent,
    resolveShot: resolveShotIntent,
    classify: classifyContact,
    netModelOf: netModelOf,
    proSpeedRef: function () {
      return JSON.parse(JSON.stringify(PRO_SPEED_REF));
    },
    proErrorRef: function () {
      return PRO_ERROR_REF.slice();
    },
    jumpInfo: function () {
      return {
        vertAmp: TUNING.smashJumpAmp,
        vertDur: TUNING.smashJumpDur,
        hopAmp: TUNING.jumpAmp,
        hopDur: TUNING.jumpDur,
        vertContact: reachOf(player) + TUNING.smashJumpAmp,
        hopContact: reachOf(player) + TUNING.jumpAmp,
        realJumpRef: REAL_JUMP_REF,
        airSpeedRatio: TUNING.airSpeedRatio,
        airDistScale: TUNING.airDistScale,
        vertAirRatio: TUNING.vertAirRatio,
        hopBasePush: TUNING.hopBasePush,
        playerMove: motionConfig.params.playerSpeed,
        aiMove: motionConfig.params.aiSpeed,
        playerFullAir: motionConfig.params.playerSpeed * TUNING.airSpeedRatio * TUNING.airDistScale,
        playerFullDisp:
          motionConfig.params.playerSpeed * TUNING.airSpeedRatio * TUNING.airDistScale * TUNING.jumpDur,
        playerHalfDisp:
          motionConfig.params.playerSpeed * 0.5 * TUNING.airSpeedRatio * TUNING.airDistScale * TUNING.jumpDur,
        playerStandDisp: TUNING.hopBasePush * TUNING.airDistScale * TUNING.jumpDur,
        aiFullDisp: motionConfig.params.aiSpeed * TUNING.airSpeedRatio * TUNING.airDistScale * TUNING.jumpDur,
        playerAirSpeed: player.airSpeed || 0,
        cpuAirSpeed: cpu.airSpeed || 0,
      };
    },
    situationOf: situationOf,
    chargeCap: chargeCap,
    trajectory: trajectoryPoint,
    measure: measureTrajectory,
    tactic: function () {
      return {
        mode: aiTactic.mode,
        phase: aiTactic.phase,
        intent: aiTactic.intent,
        netStreak: netDuel.streak,
        lastReason: gameState.lastReason,
        playerLaneBias: aiTactic.playerLaneBias,
        playerShots: aiTactic.playerShots,
        weakRates: playerWeakRates(),
        thinkMs: aiTactic.lastThinkMs,
      };
    },
    chooseCpuShot: chooseCpuShot,
    statsChunked: runStatsChunked,
    setNetStreak: function (n) {
      netDuel.streak = n;
    },
    frameTiming: function () {
      return Object.assign({}, frameTiming);
    },
    playerState: function () {
      return {
        x: player.x,
        y: player.y,
        vx: player.vx,
        vy: player.vy,
        boost: player.boost || 0,
        crouch: player.crouch,
        balance: player.balance,
        jumpHeight: jumpHeightOf(player),
        jumpKind: player.jumpKind,
        jumpLock: player.jumpLock ? Object.assign({}, player.jumpLock) : null,
        balance: player.balance,
        stunT: player.stunT || 0,
        recover: player.recover,
        hopBoostT: player.hopBoostT,
        hopCd: player.hopCd,
        speed: Math.sqrt(player.vx * player.vx + player.vy * player.vy),
        turnDeg: 0,
        hand: handDetailOf(player, true, (ball.y - player.y) * -1, ball.z),
        predictedHand: predictedHand(player, true),
        predicted: gameState.shot ? gameState.shot.pred : null,
      };
    },
    speeds: function () {
      return {
        move: {
          speed: motionConfig.MOVE_SPEED,
          accel: motionConfig.MOVE_ACCEL,
          brake: motionConfig.MOVE_BRAKE,
          turnMult: 1,
          hopAccel: TUNING.hopAccel,
          realRef: REAL_MOVE_REF,
          playerAccel: motionConfig.PLAYER_ACCEL,
          aiAccel: motionConfig.AI_ACCEL,
          travel3mPlayer: travelTime(3, motionConfig.params.playerSpeed, motionConfig.PLAYER_ACCEL),
          travel3mAi: travelTime(3, motionConfig.params.aiSpeed, motionConfig.AI_ACCEL),
          cornerPlayer: cornerReturnTime(motionConfig.params.playerSpeed, motionConfig.PLAYER_ACCEL),
          cornerAi: cornerReturnTime(motionConfig.params.aiSpeed, motionConfig.AI_ACCEL),
        },
        player: motionConfig.params.playerSpeed,
        shiftHop: motionConfig.params.playerSpeed * TUNING.hopMult,
        hopMult: TUNING.hopMult,
        speedScale: TUNING.speedScale,
        ai: motionConfig.params.aiSpeed,
        aiNow: aiSpeedNow(),
        hitRadius: motionConfig.params.hitRadius,
        sideReach: motionConfig.params.hitRadius * TUNING.sideReachMul,
        behindReach: motionConfig.params.hitRadius * TUNING.behindReachMul,
        aiSideReach: 1.18 * TUNING.sideReachMul,
        aiBehindReach: 1.18 * TUNING.behindReachMul,
        paces: Object.keys(SHOT_DEFS).reduce(function (o, k) {
          o[k] = SHOT_DEFS[k].pace;
          return o;
        }, {}),
      };
    },
    modelInfo: function () {
      // Box3 实测（去球拍臂/影子，重置姿态后量）
      if (!view3.starYou || typeof THREE === "undefined") return null;
      var bg = view3.starYou.bodyG,
        saved = {
          p: bg.position.clone(),
          s: bg.scale.clone(),
          r: bg.rotation.clone(),
          rootR: view3.starYou.root.rotation.y,
          rootP: view3.starYou.root.position.clone(),
        };
      var ms = motionConfig.params.playerHeight / MODEL_RAW_H;
      bg.position.set(0, 0, 0);
      bg.scale.set(ms, ms, ms);
      bg.rotation.set(0, 0, 0); // 按渲染缩放量：实测应≈标注身高
      view3.starYou.root.rotation.y = 0;
      view3.starYou.root.position.set(0, 0, 0);
      view3.starYou.root.updateMatrixWorld(true);
      var box = new THREE.Box3(),
        tmp = new THREE.Box3();
      bg.traverse(function (o) {
        if (o.isMesh && o !== view3.starYou.blob) {
          var inArm = false,
            n = o;
          while (n) {
            if (n === view3.starYou.armG) {
              inArm = true;
              break;
            }
            n = n.parent;
          }
          if (!inArm) {
            tmp.setFromObject(o);
            box.union(tmp);
          }
        }
      });
      var size = box.getSize(new THREE.Vector3());
      bg.position.copy(saved.p);
      bg.scale.copy(saved.s);
      bg.rotation.copy(saved.r);
      view3.starYou.root.rotation.y = saved.rootR;
      view3.starYou.root.position.copy(saved.rootP);
      return {
        height: size.y,
        width: size.x,
        thickness: size.z,
        heightParam: motionConfig.params.playerHeight,
        widthHeightRatio: size.x / size.y,
        measured: "Box3",
      };
    },
    handAt: function (x, y, contactX, rel, z) {
      return handDetailOf({ x: x, y: y, turn: 0 }, true, rel, z, contactX);
    },
    postureOf: postureOf,
    reachEllipse: reachEllipse,
    playerReachFor: playerReachFor,
    evaluateContact: evaluateContact,
    rendererInfo: function () {
      return {
        drawCalls: frameTiming.drawCalls || null,
        triangles: frameTiming.triangles || null,
        dpr: view3.adaptiveDpr,
        shadow: view3.shadowOn,
      };
    },
    setShadow: function (v) {
      view3.shadowOn = !!v;
      if (view3.keyLight3) view3.keyLight3.castShadow = view3.shadowOn;
      return view3.shadowOn;
    },
    trainer: {
      start: startTraining,
      state: function () {
        return trainingState.T
          ? {
              running: trainingState.T.running,
              paused: trainingState.T.paused,
              style: trainingState.T.style,
              strength: trainingState.T.strength,
              rallies: trainingState.T.rallies,
              shots: trainingState.T.shots,
              bench0: trainingState.T.bench0,
              bestBench: trainingState.T.bestBench,
            }
          : null;
      },
      benchmark: function (style, strength, per) {
        var got = aiEntryToParams(
          aiCurrentEntry(style || profile.aiStyleId, strength || profile.aiStrengthId),
          style || profile.aiStyleId,
        );
        return trainBenchmark(
          got.params,
          got.station,
          AI_STRENGTHS[strength || profile.aiStrengthId],
          per || 40,
          12345,
        );
      },
      exportBundle: aiExportBundle,
      importBundle: aiImportBundle,
      applyProfile: applyAiProfile,
      profile: function () {
        return {
          style: profile.aiStyleId,
          strength: profile.aiStrengthId,
          station: profile.aiStation.slice(),
          noise: profile.aiNoise,
          weights: Object.assign({}, AI_POLICY_W),
        };
      },
      setTrainUI: function (o) {
        Object.assign(trainUI, o || {});
        return Object.assign({}, trainUI);
      },
    },
    atkInfo: function () {
      return {
        longPress: LONG_PRESS,
        held: { z: shotKeyHeld.z, x: shotKeyHeld.x },
        pendingFast: gameState.pendingHit ? !!gameState.pendingHit.atk : null,
        pendingDecided: gameState.pendingHit ? !!gameState.pendingHit.decided : null,
        pendingKey: gameState.pendingHit ? gameState.pendingHit.key : null,
        how: gameState.pendingHit ? gameState.pendingHit.how || null : null,
      };
    },
    release: releaseKey,
    powerOffset: powerOffsetSigma,
  };
  window.__gameTest.log26 = () => data26.slice();
  if (window.__installMotionAudit)
    window.__installMotionAudit({
      readBody, createMotionStream, motionCapture,
      player,
      cpu,
      ball,
      input,
      gameState,
      view3,
      updateCamera3,
      draw,
      animateStar3,
      planted374,
      step372,
      reachOf,
      effReachOf,
      reachTolOf,
      playerReachFor,
      evaluateContact,
      tryPlayerHit,
      launchComputed,
      jumpHeightOf,
      playerJumpInput,
      startJump,
    });
}
export { initTestApi };
