import { approachFloor, makeShuttle3, MESH_DIAMETER, placeGroundShuttle, SKIRT_DIAMETER } from "./shuttle.js";
import { bindContactShade } from "./environment/contact.js";
import { createHands } from "./hands.js";
import { COURT, TUNING, motionConfig } from "../game/config/defaults.js";
import { evaluateContact } from "../game/contact.js";
import { clamp } from "../game/math.js";
import { playerReachFor } from "../game/movement.js";
import { trajectoryPoint } from "../game/physics/trajectory.js";
import { ball, cpu, gameState, player, trail } from "../game/state.js";
import { refresh26 } from "../input/shotPad.js";
import { updateLive } from "../ui/battle/live.js";
import { renderPortrait } from "./portrait.js";
import { updateCamera3 } from "./camera.js";
import { animateStar3, makeStar3 } from "./character.js";
import { buildLighting, drawScoreBoard3 } from "./arena.js";
import { buildCourt3 } from "./court.js";
import { drawFxOverlay } from "./effects.js";
import { canvasTex } from "./materials.js";
import { frameTiming, trailSprites, view3 } from "./state.js";
import { canvas } from "../ui/components/elements.js";

function resize() {
  var r = canvas.getBoundingClientRect(),
    dpr = Math.min(window.devicePixelRatio || 1, view3.adaptiveDpr); // dpr自适应封顶1.5，掉帧自动降
  const width = Math.max(320, Math.round(r.width)), height = Math.max(1, Math.round(r.height));
  const changed = width !== view3.W || height !== view3.H || dpr !== view3.bufferDpr;
  view3.W = width;
  view3.H = height;
  view3.bufferDpr = dpr;
  view3.fxCanvas = document.getElementById("fx");
  if (changed && view3.fxCanvas) {
    view3.fxCanvas.width = Math.round(view3.W * dpr);
    view3.fxCanvas.height = Math.round(view3.H * dpr);
    view3.fxCtx = view3.fxCanvas.getContext("2d");
    if (view3.fxCtx) view3.fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  if (init3D() && view3.renderer3) {
    if (changed) view3.renderer3.setDrawingBufferSize(view3.W, view3.H, dpr);
    updateCamera3();
  }
}
let drawHands;
function init3D() {
  if (view3.renderer3 || typeof THREE === "undefined") return !!view3.renderer3;
  try {
    view3.renderer3 = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: matchMedia("(pointer:fine)").matches,
      powerPreference: "high-performance",
    }); // 关MSAA：低机位场景锯齿不明显，省一大块填充
  } catch (e) {
    view3.renderer3 = null;
    return false;
  }
  view3.renderer3.shadowMap.enabled = true;
  view3.renderer3.shadowMap.type = THREE.PCFShadowMap;
  view3.renderer3.outputColorSpace = THREE.SRGBColorSpace;
  view3.renderer3.toneMapping = THREE.ACESFilmicToneMapping;
  view3.renderer3.toneMappingExposure = 1.12;
  view3.scene3 = new THREE.Scene();
  view3.scene3.background = new THREE.Color(0x12082e);
  view3.scene3.fog = new THREE.Fog(0x12082e, 26, 52);
  view3.camera3 = new THREE.PerspectiveCamera(42, view3.W / view3.H, 0.1, 90);
  view3.keyLight3 = buildLighting(view3.scene3);
  view3.keyLight3.castShadow = view3.shadowOn;
  view3.scene3.add(buildCourt3());
  view3.starYou = makeStar3(0xbd2438, 0xffc05a, 0xff3860);
  bindContactShade(view3.starYou);
  view3.scene3.add(view3.starYou.root);
  view3.starCpu = makeStar3(0xedeff4, 0x167ed6, 0x37e0ff);
  bindContactShade(view3.starCpu);
  view3.scene3.add(view3.starCpu.root);
  view3.shuttle3 = makeShuttle3();
  view3.scene3.add(view3.shuttle3);
  view3.shuttleShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.14, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false }),
  );
  view3.shuttleShadow.rotation.x = -Math.PI / 2;
  view3.shuttleShadow.position.y = 0.02;
  view3.shuttleShadow.renderOrder = 1;
  view3.scene3.add(view3.shuttleShadow);
  // 轨迹残影：柔边圆点精灵池
  var dotTex = canvasTex(64, 64, function (c) {
    var gr = c.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.55, "rgba(255,255,255,0.55)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = gr;
    c.fillRect(0, 0, 64, 64);
  });
  for (var i = 0; i < 16; i++) {
    // 残影池26→16
    var sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: dotTex, transparent: true, opacity: 0, depthWrite: false }),
    );
    sp.visible = false;
    view3.scene3.add(sp);
    trailSprites.push(sp);
  }
  drawHands = createHands();
  drawScoreBoard3();
  return true;
}
var _lastDrawTs = 0;
function draw() {
  if (!gameState.lan) refresh26();
  if (!init3D()) {
    if (view3.fxCtx) {
      view3.fxCtx.clearRect(0, 0, view3.W, view3.H);
      view3.fxCtx.fillStyle = "#fff";
      view3.fxCtx.font = "700 16px sans-serif";
      view3.fxCtx.textAlign = "center";
      view3.fxCtx.fillText("3D 引擎加载失败，请刷新页面", view3.W / 2, view3.H / 2);
    }
    return;
  }
  var nowMs = performance.now();
  var dt = clamp((nowMs - _lastDrawTs) / 1000 || 0.016, 0.001, 0.05);
  _lastDrawTs = nowMs;
  updateCamera3(gameState.paused ? 0 : dt);
  if (!gameState.lan) updateLive();
  drawScoreBoard3();
  animateStar3(view3.starYou, player, true, dt);
  animateStar3(view3.starCpu, cpu, false, dt);
  // 羽毛球 + 朝向飞行方向 + 地面影子
  view3.shuttle3.visible = ball.visible;
  view3.shuttleShadow.visible = ball.visible;
  const ground = gameState.ground;
  view3.shuttle3.scale.setScalar(SKIRT_DIAMETER / MESH_DIAMETER);
  if (ball.visible && ground && (gameState.state === "pointEnd" || gameState.state === "over")) {
    placeGroundShuttle(view3.shuttle3, view3.shuttleShadow, ground.track, gameState.timeNow - ground.start);
  } else if (ball.visible) {
    const position = view3.shuttle3.position;
    const waiting = gameState.state === "serveWait" && gameState.serveInfo;
    if (waiting) {
      // Display the held shuttle at the free hand until the simulation releases it.
      const ownServe = waiting.server === "you";
      const server = ownServe ? view3.starYou : view3.starCpu;
      const hand = server.limbs.find((limb) => limb.side > 0).hand;
      hand.getWorldPosition(position);
      const side = Math.sign(position.x - server.root.position.x);
      position.x += side * 0.084;
      position.y -= 0.11;
      view3.shuttle3.rotation.set(Math.PI / 2, 0, side * 0.46, "ZXY");
    } else position.set(ball.x, ball.z, ball.y);
    const diameter = SKIRT_DIAMETER;
    var dir = null;
    if (gameState.state === "rally" && gameState.shot) {
      var ahead = trajectoryPoint(gameState.shot, clamp(gameState.shot.t + 0.03, 0, 1));
      dir = new THREE.Vector3(ahead.x - ball.x, ahead.z - ball.z, ahead.y - ball.y);
    }
    if (dir && dir.lengthSq() > 1e-6) {
      dir.normalize();
      view3.shuttle3.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      if (gameState.shot && gameState.shot.netRoll && Math.abs(ball.y) < 0.45 && ball.z < 1.75) {
        var rollQ = new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(1, 0, 0),
          gameState.timeNow * 22,
        ); // 滚网翻滚
        view3.shuttle3.quaternion.multiply(rollQ);
      }
    } else if (!waiting) view3.shuttle3.rotation.set(0.4, 0, 0);
    const shS = (diameter + 0.015 * clamp(position.y, 0, 4)) / 0.28;
    view3.shuttleShadow.position.set(position.x, 0.02, position.z);
    view3.shuttleShadow.rotation.z = 0;
    view3.shuttleShadow.scale.set(shS, shS, 1);
    view3.shuttleShadow.material.opacity = clamp(0.46 - ball.z * 0.07, 0.16, 0.46);
    if (dir) approachFloor(view3.shuttle3, view3.shuttleShadow);
  }
  // 出界与界内落点使用同一方的颜色，保留触网提示。
  var showLand = gameState.landingOn && gameState.state === "rally" && gameState.shot; // 下网也显示落点(网根红圈)：旧版 fault=net 直接藏圈，AI吊球像没落点
  view3.landRing.visible = !!showLand;
  view3.landBeam.visible = !view3.theme && !!showLand && gameState.shot.hitter === "cpu";
  if (showLand) {
    view3.landRing.position.set(gameState.shot.toX, 0.025, gameState.shot.toY);
    view3.landBeam.position.set(gameState.shot.toX, 0.8, gameState.shot.toY);
    var pulse = 1 + Math.sin(gameState.timeNow * 9) * 0.14;
    view3.landRing.scale.set(pulse, pulse, 1);
    var col = gameState.shot.fault === "net" ? 0xff3860 : gameState.shot.hitter === "cpu" ? 0xffd23f : 0x37e0ff;
    if (
      !gameState.shot.fault &&
      gameState.shot.type === "net" &&
      gameState.shot.netQuality !== null &&
      gameState.shot.netQuality !== undefined
    )
      col = gameState.shot.netRoll
        ? 0x8dffb0
        : gameState.shot.netDanger === 2
          ? 0xff3860
          : gameState.shot.netDanger === 1
            ? 0xffd23f
            : 0x51ff9e; // 斗网落点圈按模型分级亮红/黄/绿，滚网亮绿
    view3.landRing.material.color.setHex(col);
    view3.landBeam.material.color.setHex(col);
  }
  // 发球区高亮
  var showServe =
    view3.theme !== "A" &&
    view3.followMode !== "first" &&
    gameState.state === "serveWait" &&
    gameState.serveInfo;
  view3.serveZoneA.visible = !!showServe;
  view3.serveZoneB.visible = !!showServe;
  if (showServe) {
    var srvSignY = gameState.serveInfo.server === "you" ? 1 : -1;
    view3.serveZoneA.position.set(
      (gameState.serveInfo.sign * COURT.singlesHalf) / 2,
      0.02,
      (srvSignY * (COURT.shortServe + COURT.halfLen)) / 2,
    );
    view3.serveZoneB.position.set(
      (gameState.serveInfo.recvSign * COURT.singlesHalf) / 2,
      0.02,
      (-srvSignY * (COURT.shortServe + COURT.halfLen)) / 2,
    );
  }
  // 玩家判定环 + 蓄力环
  var ringCol = 0xffffff,
    ringOp = 0.35;
  if (gameState.state === "rally" && gameState.shot && gameState.shot.hitter === "cpu") {
    var wc0 = evaluateContact(player, true);
    if (wc0.dxy <= playerReachFor(wc0, gameState.shot.type) && ball.y > -0.05) {
      ringCol = wc0.quality === "perfect" ? 0xffd23f : wc0.quality === "good" ? 0x7df9ff : 0xffb3c2;
      ringOp = 0.95;
    } else ringOp = 0.5;
  }
  view3.windowRing.material.color.setHex(ringCol);
  view3.windowRing.material.opacity = ringOp;
  view3.windowRing.visible = view3.followMode !== "first" && (view3.theme !== "A" || ringOp > 0.5);
  /* 判定环=侧身椭圆：横向两侧1.50×1.24≈1.86m，纵向身前1.50/身后1.77m（环心向身后偏0.14m） */
  var _sideR = motionConfig.params.hitRadius * TUNING.sideReachMul,
    _backR = motionConfig.params.hitRadius * TUNING.behindReachMul;
  view3.windowRing.position.set(player.x, 0.022, player.y + (_backR - motionConfig.params.hitRadius) / 2);
  view3.windowRing.scale.set(_sideR / 0.57, (_backR + motionConfig.params.hitRadius) / 2 / 0.57, 1);
  view3.chargeRing.position.set(player.x, 0.024, player.y);
  view3.chargeRing.material.opacity = player.charging ? 0.35 + clamp(player.charge, 0, 1) * 0.6 : 0;
  var cr = 0.8 + clamp(player.charge, 0, 1) * 0.55;
  view3.chargeRing.scale.set(cr, cr, 1);
  // 轨迹残影
  for (var i = 0; i < trailSprites.length; i++) {
    var sp = trailSprites[i],
      tp = trail[trail.length - 1 - i]; // 精灵池16<残影18/24：取最新一段对齐球头，旧版取最旧16个，垂直下落时残影头与球脱开约0.2m
    if (!tp || view3.theme || !gameState.trailOn) {
      sp.visible = false;
      continue;
    }
    sp.visible = true;
    sp.position.set(tp.x, tp.z, tp.y);
    var age = clamp(tp.life / 0.3, 0, 1);
    sp.material.opacity = 0.35 * (1 - age);
    sp.material.color.set(tp.hot ? "#ff7a3a" : tp.color || "#ffffff");
    const ss = view3.shuttle3.scale.x * (tp.hot ? 0.34 : 0.24) * (1 - age * 0.55);
    sp.scale.set(ss, ss, 1);
  }
  drawHands();
  if (view3.portrait) renderPortrait(view3, view3.portrait);
  else view3.renderer3.render(view3.scene3, view3.camera3);
  frameTiming.drawCalls = view3.renderer3.info.render.calls;
  frameTiming.triangles = view3.renderer3.info.render.triangles;
  if (view3.portrait) view3.fxCtx?.clearRect(0, 0, view3.W, view3.H);
  else drawFxOverlay();
}

export { draw, resize };
