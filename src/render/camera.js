import { COURT, motionConfig } from "../game/config/defaults.js";
import { clamp, rand } from "../game/math.js";
import { gameState } from "../game/state.js";
import { reducedMotion, view3 } from "./state.js";

/* ============ 投影：真相机模型，视角七项独立可调 ============
   机位在近端底线后方 dist 米、高度 height 米、俯仰 pitch 度（向下为正），
   camYaw 绕球场中心左右环绕（0=正后方、±85°近侧面）、camFov 视野倍率，
   针孔透视投影；画面宽度 width 是横向拉伸倍率（竖屏 anamorphic，独立于高度），
   camX 是画面左右偏移。pitch 相对「对准球场中心」的瞄准角存偏移量，
   单独拖高度/距离时画面以球场为中心展开/缩放。机位固定，无飞行中变焦。 */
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

function updateCamera3() {
  if (!view3.camera3) return;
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
  if (gameState.shake > 0 && !reducedMotion) {
    view3.camera3.position.x += rand(-1, 1) * gameState.shake * 0.008;
    view3.camera3.position.y += rand(-1, 1) * gameState.shake * 0.008;
  }
  view3.camera3.aspect = view3.W / Math.max(1, view3.H);
  view3.camera3.fov = clamp(
    (view3.camera3.aspect < 0.85 ? 43 : view3.camera3.aspect < 1.15 ? 40 : 36) * (c.fovScale || 1),
    16,
    85,
  ); // 视野倍率：>1广角看全9m弧顶，<1长焦贴脸
  view3.camera3.updateProjectionMatrix();
  view3.camera3.projectionMatrix.elements[0] *= c.width / 0.75; // 画面宽度：横向变形倍率
  view3.camera3.projectionMatrixInverse.copy(view3.camera3.projectionMatrix).invert();
  view3.camera3.updateMatrixWorld();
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
