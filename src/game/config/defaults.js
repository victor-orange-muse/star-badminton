import { clamp } from "../math.js";

/* ============ 真实场地（米） ============ */
var COURT = {
  halfLen: 6.7,
  singlesHalf: 2.59,
  doublesHalf: 3.05,
  shortServe: 1.98,
  doublesBack: 5.94,
  netH: 1.524,
  playerH: 1.8,
  racket: 0.675,
};
var WIN_SCORE = 7;
/* 美术层配置：换人形/皮肤只改这里，模拟不感知 */
var ART = {
  player: { shirt: "#ff8a1e", pants: "#173a6e", skin: "#f7cf9f", hair: "#3a1c00", racketColor: "#ff5e7a" },
  cpu: { shirt: "#7a3ff2", pants: "#2a1b6e", skin: "#f2c49b", hair: "#241038", racketColor: "#b388ff" },
};

/* 相机参数（米/度）：camYaw 绕球场中心左右环绕（0=正后方、±85°近侧面），camFov 是视野倍率（>1广角、<1长焦）；
   camPitchOff 是相对「对准球场中心」瞄准角的俯仰偏移，
   面板显示/复制的是实际俯仰角 = 瞄准角 + 偏移，这样单独拖高度或距离时
   画面仍以球场为中心展开/缩放，不会把球场拖出框。 */
/* 跑位对等·侧身判定换移速（Victor 定）：判定改椭圆（身前1.50/两侧约1.86/身后约1.77m，
   职业过渡球侧身、身后都能打，只是发力弱，见 postureOf/reachEllipse），够球范围扩大后
   双方常速 6.0→5.4 小砍一档——侧向多够约0.36m≈省0.07s跑动，覆盖不降；前后向没扩，
   平高/拉吊压人更真实（旧版平高老被抓是人太快不是球路不对）。启动78/刹车115/无变向惩罚
   保持现在，不恢复旧 AI 的 23/36/变向×0.62——粘手来自启动/刹车/变向惩罚，不来自常速。
   0→5.4约0.069s；静止跑3m约0.59s、4.5m约0.87s；全速折返约0.14s，起停折返不粘。
   Shift 弹跳/弹速保持削速前绝对值（跳高45/55cm、腾空时长、全速腾空约5.08m/s位移约3.1m、
   跳跃加速封顶约8.4m/s，见 TUNING 系数反比上调），常速慢下来后弹跳就是突击/救球的爆发手段；
   球速参数同样不动。强弱只差反应、预判、选球、失误，不靠腿。
   现实球员对照（别把常速读成回合平均）：顶尖选手长回合平均移速约2.2-2.6m/s
   (Shishido & Nishijima, Front. Sports Act. Living 2026, doi:10.3389/fspor.2026.1753118)；
   男子最大弓步的接近平均速度3.87m/s、弓步距1.47m (Lam et al., PLoS ONE 2018, e0205800)。
   游戏 5.4m/s=19.4km/h 仍是短冲峰值量级、不是场上平均；启动78≈8g 更不是人体持续加速
   （摩擦受限的持续加速约6-10m/s²量级为估算、非实测），它是输入响应/街机爽感值——
   按真实启动砍会比 6.6/42 版粘得多，故明示保留、双方同吃。AI 难度靠反应封顶与失误/选球压，不靠慢腿。 */
const motionConfig = {};
motionConfig.MOVE_SPEED = 5.45;
motionConfig.MOVE_ACCEL = 82;
motionConfig.MOVE_BRAKE = 132;
motionConfig.quick28 = true;
motionConfig.fast28 = true;
var REAL_MOVE_REF = {
  rallyAvgTopMs: [2.2, 2.6],
  lungeApproachMaleMs: 3.87,
  lungeDistMaleM: 1.47,
  note: "5.4m/s=侧身判定扩大后小砍/短冲峰值量级非回合平均；启动78=街机输入响应非人体持续加速，双方同吃；弹跳绝对速度保持削速前",
  sources: ["Front. Sports Act. Living 2026 doi:10.3389/fspor.2026.1753118", "PLoS ONE 2018 e0205800"],
};
var REAL_JUMP_REF = {
  cmjEliteMaleCm: 46.3,
  jumpSmashJumpCm: 53.6,
  jumpSmashContactM: 2.9,
  gameVertCm: 55,
  gameHopCm: 45,
  gameVertContactM: 3.1,
  gameHopContactM: 3.0,
  note: "垂直55略高于职业跳杀起跳均值53.6、接触3.10比职业2.90高约20cm=爽感档；带方向45≈职业CMJ量级；滞空按sqrt(h)拉长(0.65/0.61s)，水平腾空位移保持不变(全速约3.1m)",
  sources: [
    "Ooi et al. J Sports Sci 2009;27:1591-9 (CMJ 46.3cm)",
    "Towler & King, Int J Racket Sports Sci 2023;5(1):47-56 (跳杀起跳53.6cm/接触2.90m)",
  ],
};
var DEFAULTS = {
  playerSpeed: motionConfig.MOVE_SPEED,
  ballSpeed: 1.0,
  aiSpeed: motionConfig.MOVE_SPEED,
  aiError: 10,
  aiReact: 300,
  hitRadius: 1.29,
  swingWindow: 0.45,
  scatter: 1.0,
  camHeight: 5.4,
  camPitchOff: -5.7,
  camDist: 9.0,
  camWidth: 0.84,
  camX: 0,
  camYaw: 0,
  camFov: 1.19,
  clearDur: 1.92,
  flatDur: 1.2,
  dropDur: 0.94,
  netDur: 1.04,
  pushDur: 1.24,
  liftDur: 2.32,
  driveDur: 0.9,
  dragScale: 1.0,
  downDragScale: 1.0,
  playerHeight: 1.78,
  aiHeight: 1.78,
};
var CAM_PRESETS = {
  match: {
    label: "正后转播",
    camHeight: 5.65,
    pitch: 21,
    camDist: 7.8,
    camWidth: 0.68,
    camX: 0,
    camYaw: 0,
    camFov: 1.1,
  },
  low: {
    label: "正后平视",
    camHeight: 2.35,
    pitch: 7.8,
    camDist: 4.1,
    camWidth: 0.65,
    camX: 0,
    camYaw: 0,
    camFov: 1.38,
  },
  overhead: {
    label: "全场俯瞰",
    camHeight: 12,
    pitch: 39.5,
    camDist: 9,
    camWidth: 0.72,
    camX: 0,
    camYaw: 0,
    camFov: 1,
  },
  corner: {
    label: "斜后场边",
    camHeight: 4.35,
    pitch: 14.4,
    camDist: 8.2,
    camWidth: 0.65,
    camX: 0.18,
    camYaw: 24,
    camFov: 1.08,
  },
  side: {
    label: "场边平视",
    camHeight: 2.22,
    pitch: 8.7,
    camDist: 4.7,
    camWidth: 0.65,
    camX: 0,
    camYaw: 6,
    camFov: 1.24,
    follow: true,
  },
  shoulder: {
    label: "肩后追踪",
    camHeight: 3.1,
    pitch: 14.8,
    camDist: 5.6,
    camWidth: 0.65,
    camX: 0,
    camYaw: 0,
    camFov: 1.5,
    follow: true,
  },
  first: {
    label: "第一人称",
    camHeight: 1.68,
    pitch: 14,
    camDist: 2.5,
    camWidth: 0.65,
    camX: 0,
    camYaw: 0,
    camFov: 1.7,
    follow: true,
  },
  classic: {
    label: "经典",
    camHeight: 5.4,
    pitch: (Math.atan2(5.4, 9 + COURT.halfLen) * 180) / Math.PI - 5.7,
    camDist: 9,
    camWidth: 0.84,
    camX: 0,
    camYaw: 0,
    camFov: 1.19,
  },
  broadcast: {
    label: "转播低机位",
    camHeight: 4.2,
    pitch: 15,
    camDist: 8.4,
    camWidth: 0.68,
    camX: 0,
    camYaw: 0,
    camFov: 1.0,
  },
  standard: {
    label: "标准机位",
    camHeight: 5.4,
    pitch: 19.5,
    camDist: 9.0,
    camWidth: 0.68,
    camX: 0,
    camYaw: 0,
    camFov: 1.0,
  },
  sky: {
    label: "高空全景",
    camHeight: 16.0,
    pitch: 35,
    camDist: 16.0,
    camWidth: 0.95,
    camX: 0,
    camYaw: 0,
    camFov: 1.05,
  },
};
/* 视角自由度放宽（Victor 定）：高度贴地1m到高空20m、距离2.5-24m、俯仰可抬到看天/压到近俯视、
   左右偏移±7m，另加左右环绕 camYaw（绕球场中心转到侧面，±85°）与视野 camFov（广角/长焦倍率）。
   比赛默认机位由视角面板初始化。 */
var CAM_RANGES = {
  camHeight: [1.0, 20.0],
  camPitchOff: [-30, 40],
  camDist: [2.5, 24.0],
  camWidth: [0.3, 1.6],
  camX: [-7.0, 7.0],
  camYaw: [-85, 85],
  camFov: [0.55, 1.7],
};
motionConfig.params = Object.assign({}, DEFAULTS);
motionConfig.PLAYER_ACCEL = motionConfig.MOVE_ACCEL;
motionConfig.AI_ACCEL = motionConfig.MOVE_ACCEL; // 别名保留：判定/训练/统计全部读同一启动加速度，不再分叉
/* 判定/面板/统计文案统一常数：全部读这里，不再各写一份。
   面板速度 = 画面合速度(m/s) × 3.6 真实口径，不乘展示倍率。
   hop*：Shift 跳跃加速斜坡（boost 0→1 渐入渐出）+ 封顶倍率 + 超速衰减，无 1 帧硬切。
   balance*：每跳扣重心 + 恢复速率，连跳有代价。trigger：缓冲出拍半径（判定半径不变）。 */
var TUNING = {
  speedScale: 1, // 面板速度=真实初速(m/s)×3.6，不再乘展示倍率
  hopMult: 1.16,
  hopAccel: 82,
  hopRampUp: 9,
  hopRampDown: 6,
  overspeedDecay: 16, // 跳跃加速封顶倍率随常速6.0→5.4反比上调：5.4×1.56=8.42≈旧8.40，弹速绝对值不变作突击；落地加速150双方同吃
  balancePerJump: 0.12,
  balanceRecover: 0.3,
  serveShortTrigger: 0.9,
  serveShortReachBonus: 0.35,
  flatTrigger: 1.0,
  lunge: 0.1,
  sideReachMul: 1.24,
  behindReachMul: 1.18, // 侧身椭圆判定：身前×1.00/两侧×1.24/身后×1.18（玩家1.50→1.86/1.77m，AI基础1.18→1.46/1.39m）；判定已扩大，扑救伸拍只再+0.10m
  flatIntercept: { minDepth: 4.55, maxDepth: 5.45, minZ: 2.82, maxZ: 3.08, maxDxy: 0.68, minJump: 0.29 }, // 平高弧顶4.5m试行：中场base深3.55m球高约4.17m，跳截（击球点3.00m）根本够不着；拦截窗只剩后场下降段深4.55-5.45m、球高2.82-3.08m（深5.0m约2.96m），退到后场预判起跳+横向对准（≤0.68m）才截得到，深过5.45m算退底线接球不算拦截
  chargeFull: 0.26,
  jumpAmp: 0.45,
  jumpDur: 0.61,
  hopBoost: 0.3,
  hopCd: 0.72,
  airSpeedRatio: 1.255,
  hopBasePush: 1.561,
  airDistScale: 0.75, // 加速突击(方向+Shift+C)：45cm，击球点约3.00m，腾空0.61s；腾空速度=起跳瞬间沿跳跃方向的移动速度×1.255蹬地加速，再整体×airDistScale=0.75（腾空距离75%定版不变）。系数随常速6.0→5.4反比上调：全速5.4起跳腾空仍约5.08m/s位移约3.1m、半速约1.55m、站着跳约0.71m，与削速前逐档相同，弹跳作突击不跟着常速掉；玩家/AI同公式，落地恢复/重心随实际腾空速算
  smashJumpAmp: 0.55,
  smashJumpDur: 0.65,
  smashJumpCd: 0.7,
  vertAirRatio: 0.327, // 到位垂直起跳：55cm（职业核对：精英男单CMJ约46.3cm，Towler&King 2023精英国际男选手跳杀起跳平均53.6cm/接触2.90m；55cm略高于职业均值一截、击球点约3.10m比职业接触高约20cm，爽感档非拟真档），腾空0.65s(按√h缩放，滞空更久跳杀窗口更宽)；垂直起跳带一点前冲：水平动量保留移速属性×0.327再×airDistScale 0.75（系数随常速下调反比上调，5.4→约1.32m/s、腾空位移≤0.86m，与削速前同），落地硬直仍比带方向跳小
  aiFlatJumpMaxDepth0: 4.6, // AI 起跳截平高（弧顶4.5m）站位上限：拦截点在后场下降段，已退过4.6m就老实站定接，不再回头跳
  terminalVz: 6.7,
  physG: 9.81,
};
function speedKmhOf(v) {
  return v * 3.6;
} // 面板速度=画面合速度(m/s)×3.6，初速/过网/到达/实时同一口径
function hopMultOf(a) {
  return Math.max(a.bonus36 || 1, 1 + (TUNING.hopMult - 1) * clamp(a.boost || 0, 0, 1));
}
var SLIDERS = [
  {
    key: "playerSpeed",
    label: "双方常速 m/s(跑位对等·Shift弹跳突击×" + TUNING.hopMult.toFixed(2) + "·腾空距离75%)",
    min: 4.2,
    max: 7.6,
    step: 0.1,
    fmt: function (v) {
      return v.toFixed(1);
    },
  },
  {
    key: "aiSpeed",
    label: "AI 常速 m/s(与玩家同步对等)",
    min: 4.2,
    max: 7.6,
    step: 0.1,
    fmt: function (v) {
      return v.toFixed(1);
    },
  },
  {
    key: "aiReact",
    label: "AI反应 ms(人类水平)",
    min: 180,
    max: 520,
    step: 10,
    fmt: function (v) {
      return Math.round(v) + "ms";
    },
  },
  {
    key: "aiError",
    label: "AI 失误率(爽快低失误)",
    min: 0,
    max: 50,
    step: 1,
    fmt: function (v) {
      return v + "%";
    },
  },
  {
    key: "hitRadius",
    label: "判定半径 m(身前·侧身椭圆两侧×1.24/身后×1.18)",
    min: 0.9,
    max: 2.4,
    step: 0.05,
    fmt: function (v) {
      return v.toFixed(2) + "m";
    },
  },
  {
    key: "swingWindow",
    label: "挥拍窗口 s",
    min: 0.1,
    max: 0.7,
    step: 0.05,
    fmt: function (v) {
      return v.toFixed(2) + "s";
    },
  },
  {
    key: "pushDur",
    label: "网前推球节奏 s(弧顶3.1m)",
    min: 1.05,
    max: 1.45,
    step: 0.01,
    fmt: function (v) {
      return v.toFixed(2) + "s";
    },
  },
  {
    key: "dropDur",
    label: "吊球节奏 s",
    min: 0.88,
    max: 1.21,
    step: 0.01,
    fmt: function (v) {
      return v.toFixed(2) + "s";
    },
  },
  {
    key: "clearDur",
    label: "高远节奏 s(弧顶7m)",
    min: 1.55,
    max: 2.25,
    step: 0.01,
    fmt: function (v) {
      return v.toFixed(2) + "s";
    },
  },
  {
    key: "flatDur",
    label: "平高节奏 s(弧顶4.5m)",
    min: 0.95,
    max: 1.45,
    step: 0.01,
    fmt: function (v) {
      return v.toFixed(2) + "s";
    },
  },
  {
    key: "netDur",
    label: "小球节奏 s",
    min: 0.94,
    max: 1.14,
    step: 0.01,
    fmt: function (v) {
      return v.toFixed(2) + "s";
    },
  },
  {
    key: "driveDur",
    label: "抽球节奏 s",
    min: 0.76,
    max: 0.92,
    step: 0.01,
    fmt: function (v) {
      return v.toFixed(2) + "s";
    },
  },
  {
    key: "liftDur",
    label: "挑球节奏 s(弧顶9m·放慢压球速)",
    min: 1.85,
    max: 2.6,
    step: 0.01,
    fmt: function (v) {
      return v.toFixed(2) + "s";
    },
  },
  {
    key: "ballSpeed",
    label: "初速倍率",
    min: 0.8,
    max: 1.3,
    step: 0.05,
    fmt: function (v) {
      return v.toFixed(2) + "x";
    },
  },
  {
    key: "dragScale",
    label: "弧线衰减强度",
    min: 0.65,
    max: 1.45,
    step: 0.05,
    fmt: function (v) {
      return v.toFixed(2) + "x";
    },
  },
  {
    key: "downDragScale",
    label: "杀球阻力倍率(放水旋钮·1=真实)",
    min: 0.65,
    max: 1.45,
    step: 0.05,
    fmt: function (v) {
      return v.toFixed(2) + "x";
    },
  },
  {
    key: "scatter",
    label: "落点随机",
    min: 0,
    max: 2.2,
    step: 0.1,
    fmt: function (v) {
      return v.toFixed(1) + "x";
    },
  },
  {
    key: "playerHeight",
    label: "你的身高 m",
    min: 1.68,
    max: 1.86,
    step: 0.01,
    fmt: function (v) {
      return v.toFixed(2) + "m";
    },
  },
  {
    key: "aiHeight",
    label: "AI 身高 m",
    min: 1.68,
    max: 1.86,
    step: 0.01,
    fmt: function (v) {
      return v.toFixed(2) + "m";
    },
  },
];
/* 视角滑杆（七项）在球场下方常驻面板（不在测试模式里藏着），配置见 CAM_SLIDERS（面板初始化处） */

export {
  CAM_PRESETS,
  CAM_RANGES,
  COURT,
  DEFAULTS,
  REAL_JUMP_REF,
  REAL_MOVE_REF,
  SLIDERS,
  TUNING,
  WIN_SCORE,
  hopMultOf,
  motionConfig,
  speedKmhOf,
};
