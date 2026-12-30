import { COURT, motionConfig } from "../game/config/defaults.js";
import { baselineAnchor, clearCrop, cropAt, finishWeight, planClear } from "./broadcastLens.js";
import { trajectoryPoint } from "../game/physics/trajectory.js";
import { impactOf, recoilAt } from "../impact.js";
import { clamp, sstep } from "../game/math.js";
import { jumpHeightOf } from "../game/movement.js";
import { ball, cpu, gameState, player } from "../game/state.js";
import { reducedMotion, view3 } from "./state.js";

/* ============ 投影：真相机模型，视角七项独立可调 ============
   机位在近端底线后方 dist 米、高度 height 米、俯仰 pitch 度（向下为正），
   camYaw 绕球场中心左右环绕（0=正后方、±85°近侧面）、camFov 视野倍率，
   针孔透视投影；画面宽度 width 是横向拉伸倍率（竖屏 anamorphic，独立于高度），
   camX 是画面左右偏移。pitch 相对「对准球场中心」的瞄准角存偏移量，
   单独拖高度/距离时画面以球场为中心展开/缩放。自定义机位保持固定。 */
function aimPitch(height, dist) {
  return (Math.atan2(height, dist + COURT.halfLen) * 180) / Math.PI;
}
function camPitchDeg() {
  return clamp(
    aimPitch(motionConfig.params.camHeight, motionConfig.params.camDist) + motionConfig.params.camPitchOff,
    -8,
    75,
  );
} // 俯仰放宽：可抬头看9m挑球弧顶，也可压到近俯视
function camSetup() {
  return {
    height: motionConfig.params.camHeight,
    pitch: camPitchDeg(),
    dist: motionConfig.params.camDist,
    width: motionConfig.params.camWidth * clamp(view3.W / Math.max(1, view3.H) / 0.7767, 0.92, 1.15), // 宽屏自动用满横向空间，竖屏保持设定值
    camX: motionConfig.params.camX,
    yaw: motionConfig.params.camYaw || 0,
    fovScale: motionConfig.params.camFov || 1,
  };
}
function camInfo() {
  var c = camSetup();
  var far = proj(0, -COURT.halfLen, 0),
    near = proj(0, COURT.halfLen, 0);
  var netG = proj(0, 0, 0),
    tape = proj(0, 0, COURT.netH);
  var corners = [
    [-COURT.doublesHalf, COURT.halfLen],
    [COURT.doublesHalf, COURT.halfLen],
    [-COURT.doublesHalf, -COURT.halfLen],
    [COURT.doublesHalf, -COURT.halfLen],
  ].map(function (pt) {
    return proj(pt[0], pt[1], 0);
  });
  var cornersIn = corners.every(function (pt) {
    return pt.x >= 0 && pt.x <= view3.W && pt.groundY >= 0 && pt.groundY <= view3.H;
  });
  return {
    dist: motionConfig.params.camDist,
    height: motionConfig.params.camHeight,
    pitch: camPitchDeg(),
    pitchOff: motionConfig.params.camPitchOff,
    width: motionConfig.params.camWidth,
    widthEff: c.width,
    camX: motionConfig.params.camX,
    camYaw: c.yaw,
    camFov: c.fovScale,
    effDist: c.dist,
    effPitch: c.pitch,
    farBasePct: (far.groundY / view3.H) * 100,
    netPct: (netG.groundY / view3.H) * 100,
    tapePct: (tape.y / view3.H) * 100,
    nearBasePct: (near.groundY / view3.H) * 100,
    scaleRatio: far.unit / near.unit,
    cornersIn: cornersIn,
    nearCornerXPct:
      (Math.max(Math.abs(corners[0].x - view3.W / 2), Math.abs(corners[1].x - view3.W / 2)) / (view3.W / 2)) *
      100,
    nearPlayerPct:
      ((proj(0, 3.55, 0).groundY - proj(0, 3.55, motionConfig.params.playerHeight).y) / view3.H) * 100,
    netVsPlayer: COURT.netH / motionConfig.params.playerHeight,
    racketVsPlayer: COURT.racket / motionConfig.params.playerHeight,
    singlesWidthNearPct:
      ((proj(COURT.singlesHalf, COURT.halfLen, 0).x - proj(-COURT.singlesHalf, COURT.halfLen, 0).x) /
        view3.W) *
      100,
    farPlayerPct:
      ((proj(0, -3.55, 0).groundY - proj(0, -3.55, motionConfig.params.aiHeight).y) / view3.H) * 100,
  };
}
function camString() {
  return (
    "机位高度=" +
    motionConfig.params.camHeight.toFixed(1) +
    "m，俯仰角度=" +
    camPitchDeg().toFixed(1) +
    "°，机位距离=" +
    motionConfig.params.camDist.toFixed(1) +
    "m，画面宽度=" +
    motionConfig.params.camWidth.toFixed(2) +
    "，左右偏移=" +
    motionConfig.params.camX.toFixed(2) +
    "m，左右环绕=" +
    (motionConfig.params.camYaw || 0).toFixed(0) +
    "°，视野倍率=" +
    (motionConfig.params.camFov || 1).toFixed(2)
  );
}

// Fit the court at neutral lens settings on narrow screens. Keep the player's
// zoom, horizontal stretch and pan independent so editing never snaps the view.
function courtFov(aspect, radius, height, yaw, pitch) {
  const base = aspect < 0.85 ? 43 : aspect < 1.15 ? 40 : 36;
  if (aspect >= 1.6) return base;
  const cos = Math.cos(yaw),
    sin = Math.sin(yaw);
  const stretch = (0.68 * clamp(aspect / 0.7767, 0.92, 1.15)) / 0.75;
  let tangent = 0;
  // Opposite corners have equal horizontal offsets. Only the nearer one limits the fit.
  for (const x of [-COURT.doublesHalf, COURT.doublesHalf]) {
    const across = Math.abs(x * cos - COURT.halfLen * sin);
    const forward = radius - Math.abs(x * sin + COURT.halfLen * cos);
    const depth = forward * Math.cos(pitch) + height * Math.sin(pitch);
    if (depth > 0) tangent = Math.max(tangent, (across * stretch) / (depth * aspect * 0.94));
  }
  return Math.max(base, (360 * Math.atan(tangent)) / Math.PI);
}

// Follow modes use a player-relative rig. The body is never moved by the camera.
let lastMode,
  lastScenario,
  followX,
  followZ,
  elevation,
  gazeYaw,
  lensScale = 1,
  lensOffset = 0;

// Lead a fast descending shuttle slightly. Once it passes overhead, keep facing
// the net and ease back to neutral rather than flipping the camera backwards.
function eyeGaze(x, y, z, heading, base) {
  const shot = gameState.shot;
  if (reducedMotion || !ball.visible || gameState.state !== "rally" || !shot?.path) {
    return { pitch: base, yaw: 0 };
  }
  const lead = shot.hitter === "cpu" ? 0.065 : 0.035;
  const next = trajectoryPoint(shot, shot.t + lead / shot.dur);
  const forward = z - next.y,
    lateral = next.x - x;
  const depth = Math.max(0.36, forward);
  const vertical = (Math.atan2(next.z - y, Math.hypot(depth, lateral)) * 180) / Math.PI;
  const turn = Math.atan2(lateral, depth) - heading;
  // Keep looking up until the shuttle crosses the player's head. Then return
  // gradually to the net. Near the zenith lateral noise must not spin the view.
  const ahead = 1 - sstep(0.05, 0.96, ball.y - player.y);
  const target = clamp(vertical, -52, 77);
  // Dead zone around the normal viewing direction prevents constant head bob.
  const pitch = target > base ? Math.max(base, target - 13) : Math.min(base, target + 10);
  return {
    pitch: base + (pitch - base) * ahead,
    yaw: clamp(turn * 0.58, -0.46, 0.46) * ahead * sstep(0.2, 1.4, depth),
  };
}

// Aim only part of the way to a high clear or a low fast return. The lens
// takes up the rest, keeping the near player in view throughout the stroke.
function followPitch(x, y, z, azimuth, base) {
  const shot = gameState.shot;
  if (reducedMotion || !ball.visible || gameState.state !== "rally" || !shot?.path) return base;
  const next = trajectoryPoint(shot, shot.t + 0.105 / shot.dur);
  const depth = (z - next.y) * Math.cos(azimuth) + (next.x - x) * Math.sin(azimuth);
  const pitch = (Math.atan2(next.z - y, Math.max(0.5, depth)) * 180) / Math.PI;
  const delta = pitch - base;
  return base + clamp((delta - clamp(delta, -11, 8)) * 0.53, -17, 16);
}

function trackCue(camera, first) {
  view3.shuttleCue = null;
  if (gameState.state !== "rally" || !ball.visible || gameState.shot?.hitter !== "cpu") return;
  _pv ??= new THREE.Vector3();
  const v = _pv.set(ball.x, ball.z, ball.y).project(camera);
  const dx = ball.x - player.x;
  if (first && ball.y > player.y) {
    view3.shuttleCue = { behind: true, dx: Math.abs(dx) < 0.18 ? 0 : Math.sign(dx), dy: 1 };
    return;
  }
  const top = !view3.theme && Math.abs(v.x) < 0.5 ? 0.56 : 0.83;
  if (Math.abs(v.x) <= 0.95 && v.y <= top && v.y >= -0.88 && Math.abs(v.z) <= 1) return;
  // At/behind the near plane the perspective divide reverses both axes.
  if (Math.abs(v.z) > 1 || !Number.isFinite(v.x + v.y)) {
    view3.shuttleCue = { behind: false, dx: Math.sign(dx), dy: Math.sign(camera.position.y - ball.z) };
  } else {
    const size = Math.max(Math.abs(v.x), Math.abs(v.y));
    view3.shuttleCue = { behind: false, dx: v.x / size, dy: -v.y / size };
  }
}
function updateTrackingCamera(dt) {
  const mode = view3.followMode,
    camera = view3.camera3;
  const eye = mode === "first";
  const side = mode === "side";
  const snap =
    lastMode !== mode ||
    lastScenario !== gameState.scenarioCount ||
    gameState.state === "serveWait" ||
    gameState.state === "menu";
  lastScenario = gameState.scenarioCount;
  const blend = snap || eye || reducedMotion ? 1 : 1 - Math.exp(-dt * 12);
  followX = snap ? player.x : followX + (player.x - followX) * blend;
  followZ = snap ? player.y : followZ + (player.y - followZ) * blend;
  const rise = jumpHeightOf(player);
  const x = eye ? followX : side ? 1.28 + followX * 0.31 : followX * 0.9;
  const z = followZ + (eye ? 0.25 : side ? 4.7 : 5.6);
  const y = eye ? 1.68 + rise * 0.78 : side ? 2.22 : 3.1;
  const ax = eye ? -followX * 0.15 : side ? -0.15 : -followX * 0.45;
  const az = eye ? -4.7 : -2;
  let azimuth = Math.atan2(ax - x, z - az);
  const base = eye ? -18 : side ? -7.8 : -14.8;
  const gaze = eye ? eyeGaze(x, y, z, azimuth, base) : { pitch: followPitch(x, y, z, azimuth, base), yaw: 0 };
  const damping = 1 - Math.exp(-dt * 12);
  const maxPitchStep = dt * (eye ? 180 : 115);
  elevation = snap
    ? gaze.pitch
    : elevation + clamp((gaze.pitch - elevation) * damping, -maxPitchStep, maxPitchStep);
  gazeYaw = snap ? gaze.yaw : gazeYaw + (gaze.yaw - gazeYaw) * damping;
  azimuth += gazeYaw;
  const pitch = (elevation * Math.PI) / 180;
  camera.position.set(x, y, z);
  camera.lookAt(x + Math.sin(azimuth), y + Math.tan(pitch), z - Math.cos(azimuth));
  camera.aspect = view3.W / Math.max(1, view3.H);
  camera.fov = (eye ? 78 : side ? 46 : 55) + clamp(1.45 - camera.aspect, 0, 0.8) * (eye ? 15 : 23);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  if (snap) {
    lensScale = 1;
    lensOffset = 0;
  }
  if (!eye && !reducedMotion) fitTrackedShuttle(camera, dt);
  trackCue(camera, eye);
  lastMode = mode;
}
function updateCamera3(dt = 1 / 60) {
  if (!view3.camera3) return;
  if (view3.followMode) {
    push = pan = 0;
    return updateTrackingCamera(dt);
  }
  lastMode = null;
  view3.shuttleCue = null;
  var c = camSetup();
  var pitch = (c.pitch * Math.PI) / 180;
  var yaw = ((c.yaw || 0) * Math.PI) / 180;
  var camR = COURT.halfLen + c.dist; // 机位到球场中心的水平距离，环绕时保持不变
  /* 环绕：机位地面位置 (-camX, camR) 绕球场中心转 yaw（游戏坐标 x横/y纵 → three x/z），
   朝向始终指向中心方向，俯仰 pitch 不变；yaw=0 与旧机位逐项相同。 */
  var gx = -c.camX * Math.cos(yaw) + camR * Math.sin(yaw);
  var gy = c.camX * Math.sin(yaw) + camR * Math.cos(yaw);
  view3.camera3.position.set(gx, c.height, gy);
  var lookDist = camR;
  var fx = -Math.sin(yaw),
    fy = -Math.cos(yaw); // 水平朝向（指向球场中心）
  view3.camera3.lookAt(
    gx + fx * Math.cos(pitch) * lookDist,
    c.height - Math.sin(pitch) * lookDist,
    gy + fy * Math.cos(pitch) * lookDist,
  );
  view3.camera3.aspect = view3.W / Math.max(1, view3.H);
  view3.camera3.fov = clamp(
    courtFov(view3.camera3.aspect, camR, c.height, yaw, pitch) * (c.fovScale || 1),
    16,
    85,
  ); // 视野倍率：>1广角看全9m弧顶，<1长焦贴脸
  view3.camera3.updateProjectionMatrix();
  view3.camera3.projectionMatrix.elements[0] *= c.width / 0.75; // 画面宽度：横向变形倍率
  view3.camera3.updateMatrixWorld();
  if (view3.frameClears && !reducedMotion && ball.visible && gameState.state === "rally") {
    frameHighShuttle(view3.camera3);
  }
  directMatch(view3.camera3, dt);
  // A small kick on the broadcast lens only. Recomputing from shot time also
  // makes paused frames stable and keeps the input ray in sync with the image.
  const s = gameState.shot;
  if (view3.impactFx && view3.liveLens && view3.matchLens && !reducedMotion &&
      !gameState.scenario && gameState.state === "rally" && s && s.t * s.dur < 0.132 &&
      (s.type === "smash" || s.type === "netKill")) {
    const kick = recoilAt(s.t * s.dur, impactOf(s).kick);
    const m = view3.camera3.projectionMatrix.elements;
    m[8] += kick * clamp((s.toX - s.fromX) / 4, -1, 1) * 0.008;
    m[9] += kick * (s.hitter === "you" ? -0.013 : 0.013);
  }
  view3.camera3.projectionMatrixInverse.copy(view3.camera3.projectionMatrix).invert();
  if (reducedMotion && view3.frameClears) trackCue(view3.camera3, false);
}
// Optical push for the rear broadcast preset. Keep the same perspective and
// picking matrix, and limit movement against the actual projected subjects.
let push = 0, pan = 0;
function directMatch(camera, dt) {
  const { state, scenario, stateTimer, pointHold } = gameState;
  const ended = state === "pointEnd" || state === "over";
  if (!view3.liveLens || !view3.matchLens || reducedMotion || scenario ||
      (!ended && state !== "rally") || !ball.visible) {
    push = pan = 0;
    return;
  }
  _pv ??= new THREE.Vector3();
  _pv.set(ball.x, ball.z, ball.y).project(camera);
  const x = _pv.x, y = _pv.y;
  // Stay on the rear master through contact. The end of a point has a
  // separate, time-based shot, with no carry-over into the next serve.
  if (ended || view3.broadcast) {
    push = pan = 0;
    if (ended) {
      const weight = finishWeight(pointHold, stateTimer);
      if (weight > 0) finishFrame(camera, x, y, weight, view3.broadcast && view3.nearLine);
    }
    return;
  }
  const nearNet = 1 - sstep(2.2, 4.8, Math.max(player.y, -cpu.y));
  const demand = (0.018 + nearNet * 0.074) * (1 - sstep(0.42, 0.70, y));
  const alpha = 1 - Math.exp(-dt * 4.6);
  push += (demand - push) * alpha;
  const direction = (player.x + cpu.x) * 0.009;
  pan += (clamp(direction, -0.095, 0.095) - pan) * alpha;
  const feet = _pv.set(player.x, 0, player.y).project(camera).y;
  const head = _pv.set(cpu.x, 2.1 + jumpHeightOf(cpu), cpu.y).project(camera).y;
  const scale = Math.max(1, Math.min(1 + push,
    (0.93 - Math.abs(pan)) / Math.max(0.01, Math.abs(x)),
    0.83 / Math.max(0.01, head, y),
    0.92 / Math.max(0.01, -feet, -y)));
  const m = camera.projectionMatrix.elements;
  m[0] *= scale;
  m[5] *= scale;
  m[8] += clamp(pan, -Math.max(0, 0.93 - x * scale), Math.max(0, 0.93 + x * scale));
}

// Fit the shuttle and both players into the usable vertical span. The offset
// moves the frame only as far as necessary. Expand immediately to avoid clipping,
// then ease back to avoid a sudden jump after a return or an unplayed smash.
function fitTrackedShuttle(camera, dt) {
  _pv ??= new THREE.Vector3();
  const v = _pv.set(ball.x, ball.z, ball.y).project(camera);
  const active = ball.visible && gameState.state === "rally" && Math.abs(v.z) <= 1;
  const top = view3.theme ? 0.77 : 0.54;
  const bottom = -0.8;
  let scale = 1,
    offset = 0;
  const release = 1 - Math.exp(-dt * 9);
  if (active) {
    const sx = v.x,
      sy = v.y;
    const feet = _pv.set(player.x, 0, player.y).project(camera).y;
    const head = _pv.set(cpu.x, 1.8 + jumpHeightOf(cpu), cpu.y).project(camera).y;
    // The fixed margins prevent zooming in when all three subjects converge.
    const high = Math.max(sy, head, 0.48);
    const low = Math.min(sy, feet, -0.6);
    const span = Math.max((high - low) / (top - bottom), Math.abs(sx) / 0.9);
    if (span > 0.93) scale = 1 / (span < 1.07 ? 1 + (span - 0.93) ** 2 / 0.28 : span);
    scale = Math.min(scale, lensScale + (1 - lensScale) * release);
    offset = clamp(lensOffset * (1 - release), high * scale - top, low * scale - bottom);
  } else {
    scale = lensScale + (1 - lensScale) * release;
    offset = lensOffset * (1 - release);
  }
  lensScale = scale;
  lensOffset = offset;
  const m = camera.projectionMatrix.elements;
  m[0] *= scale;
  m[5] *= scale;
  m[9] = offset;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

// Hold the landing, not the later skid. Keep space for both players and
// their follow-through, on either side of the baseline and on narrow screens.
function finishFrame(camera, x, y, weight, line) {
  const m = camera.projectionMatrix.elements;
  let left = x, right = x, bottom = y, top = y;
  for (const actor of [player, cpu]) {
    const h = 2.12 + jumpHeightOf(actor);
    for (let i = 0; i < 2; i++) {
      const p = _pv.set(actor.x, i * h, actor.y).applyMatrix4(camera.matrixWorldInverse);
      const margin = 0.43 * m[0] / Math.max(0.1, -p.z);
      p.applyMatrix4(camera.projectionMatrix);
      left = Math.min(left, p.x - margin);
      right = Math.max(right, p.x + margin);
      bottom = Math.min(bottom, p.y);
      top = Math.max(top, p.y);
    }
  }
  const scale = Math.max(1, Math.min(1 + weight * (line ? 0.29 : 0.20),
    1.86 / (right - left), 1.72 / (top - bottom)));
  const panX = weight * clamp(x * (line ? 0.44 : 0.32), -0.17, 0.17);
  const panY = weight * clamp(y * 0.28, -0.17, 0.14);
  m[0] *= scale;
  m[5] *= scale;
  m[8] += clamp(panX, right * scale - Math.max(0.93, right), left * scale - Math.min(-0.93, left));
  m[9] += clamp(panY, top * scale - Math.max(0.81, top), bottom * scale - Math.min(-0.91, bottom));
}

let flight, planned, plannedW, plannedH, plannedTheme, plannedCeiling;
function masterCeiling() {
  const base = view3.theme === "A" ? 0.78 : clamp(1 - 128 / view3.H, 0.54, 0.75);
  // Practice has another row under the scoreboard. Read its size only when
  // planning a new flight or resizing, never on each simulated frame.
  const tip = gameState.scenario && document.getElementById("serveTip");
  if (!tip?.textContent || !tip.offsetHeight) return base;
  return Math.min(base, Math.max(0.28, 1 - 2 * (tip.offsetTop + tip.offsetHeight + 10) / view3.H));
}
function frameHighShuttle(camera) {
  _pv ??= new THREE.Vector3();
  const y = _pv.set(ball.x, ball.z, ball.y).project(camera).y;
  const shot = gameState.shot;
  const master = view3.matchLens && view3.broadcast && view3.liveLens;
  let crop;
  if (master && shot?.path && shot.dur > 0) {
    if (shot !== flight || view3.W !== plannedW || view3.H !== plannedH || view3.theme !== plannedTheme) {
      flight = shot;
      plannedW = view3.W;
      plannedH = view3.H;
      plannedTheme = view3.theme;
      plannedCeiling = masterCeiling();
      planned = planClear(shot, plannedCeiling, p => _pv.set(p.x, p.z, p.y).project(camera).y);
    }
    // Preserve the exact instantaneous safety bound between samples.
    const floor = y > plannedCeiling ? (y - plannedCeiling) / (y + baselineAnchor) : 0;
    crop = Math.max(floor, cropAt(planned, shot.t * shot.dur));
  } else {
    crop = clearCrop(y, view3.theme === "A" ? 0.78 : 0.56);
  }
  if (!crop) return;
  const m = camera.projectionMatrix.elements;
  m[0] *= 1 - crop;
  m[5] *= 1 - crop;
  m[9] = crop * baselineAnchor;
}
var _pv = null;
function proj(x, y, z) {
  if (!view3.camera3) {
    // 3D 未就绪时的兜底（不参与正式渲染）
    return {
      x: view3.W / 2 + x * 40,
      y: view3.H * 0.55 - (z || 0) * 40 - y * 18,
      groundY: view3.H * 0.55 - y * 18,
      unit: 40,
      xUnit: 40,
      halfW: 122,
      depth: 16,
    };
  }
  if (!_pv) _pv = new THREE.Vector3();
  function toScreen(px, py, pz) {
    _pv.set(px, pz, py).project(view3.camera3);
    return { x: (_pv.x * 0.5 + 0.5) * view3.W, y: (-_pv.y * 0.5 + 0.5) * view3.H };
  }
  var p = toScreen(x, y, z || 0),
    g = toScreen(x, y, 0);
  var up = toScreen(x, y, (z || 0) + 1),
    side = toScreen(x + 1, y, z || 0);
  return {
    x: p.x,
    y: p.y,
    groundY: g.y,
    unit: Math.abs(p.y - up.y),
    xUnit: Math.abs(side.x - p.x),
    halfW: COURT.doublesHalf * Math.abs(side.x - p.x),
    depth: 0,
  };
}

export { aimPitch, camInfo, camPitchDeg, camString, proj, updateCamera3 };
