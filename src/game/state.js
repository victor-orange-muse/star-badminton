import { TUNING } from "./config/defaults.js";

/* ============ 状态 ============ */
const gameState = {};
gameState.state = "menu"; // menu serveWait rally pointEnd over
gameState.scoreYou = 0;
gameState.scoreCpu = 0;
gameState.rally = 0;
gameState.bestRally = 0;
gameState.server = "cpu";
gameState.stateTimer = 0;
gameState.revived = false;
gameState.bonusStars = 0;
gameState.timeNow = 0;
gameState.ground = null;
gameState.scenario = null;
gameState.scenarioCount = 0;
gameState.lastPointReason = "无";
gameState.paused = false;
gameState.timeScale = 1;
gameState.stepOnce = false;
gameState.landingOn = true;
gameState.shuttleAssist = true;
gameState.trailOn = true; // 机位固定：无飞行中变焦（Victor 决定删除动态视角，手动滑杆/预设保留）
gameState.fps = 60;
gameState.lastShot = null;
gameState.lastContact = null;
gameState.statsCache = "";
gameState.serveInfo = null;
gameState.lastServe = null; // 对角发球状态机信息
gameState.pendingHit = null;
gameState.dynamicAssist = "balanced";
gameState.dynamicHint = "";
gameState.footworkAssist = false; // 默认手动跑位：无输入稳稳站住不乱动；辅助只在按住方向时修正跑位，到位死区停稳，永不自动回中
gameState.prevShot = null;
gameState.lastVerdict = ""; // 球速面板：上一拍保留 + 落点判定
var netDuel = { streak: 0, lastHitter: null }; // 连续斗网计数：越斗失误率越高，不能无限安全斗网
var aiTactic = {
  mode: "拉吊",
  phase: "拉开调动",
  shots: 0,
  lastLane: 0,
  lastZone: "",
  intent: null,
  history: [],
  typeCounts: {},
  lastThinkMs: 0,
  playerWeak: {},
  playerZoneN: {},
  playerLaneBias: 0,
  playerShots: 0,
}; // AI 战术状态机 + 2-3拍意图 + 本局内记玩家弱区/线路习惯(只在内存,重开清零)
var LONG_PRESS = 0.18; // 长按阈值0.18s（Victor 定）：点按=0.18s内松手出快球，按满0.18s=控节奏。判定用真实时间戳+游戏时间双轨取大，帧率量化（60fps一帧16.7ms）不吃掉区分精度
var shotKeyHeld = { z: false, x: false }; // Z/X 物理按住状态（键盘/按钮共用）
var shotPress = { z: null, x: null }; // 本次按下的 {at, pending}：长按判定只认自己那份缓冲
// 点按=快球（Z平高/推球、X软压/勾对角、C点杀），长按Z/X=控节奏（高远/挑球、慢吊/小球）；C按住蓄力重杀。无双击、无空格
gameState.lastReason = ""; // 上一拍判定原因（抢点平高/身后高远/低手位抽球…）

function makeActor(isPlayer) {
  return {
    x: 0,
    y: isPlayer ? 3.55 : -3.55,
    vx: 0,
    vy: 0,
    swing: 0,
    swingKind: "",
    recover: 0,
    recoverTotal: 0,
    whiffCd: 0,
    face: 1,
    charge: 0,
    charging: false,
    lunge: 0,
    height: 1.78,
    balance: 1,
    lastHand: "正手",
    crouch: 0.45,
    turn: 0,
    turnTarget: 0,
    jumpT: -1,
    jumpDur: TUNING.jumpDur,
    jumpAmp: TUNING.jumpAmp,
    jumpKind: null,
    jumpLock: null,
    stunT: 0,
    landSquashT: 0,
    hopBoostT: 0,
    hopCd: 0,
    boost: 0,
  };
}
var player = makeActor(true),
  cpu = makeActor(false);
cpu.targetX = 0;
cpu.targetY = -3.55;
cpu.react = 0;
cpu.tried = false;
cpu.planKey = null;
cpu.baseX = 0;
cpu.moveSpeed = 5.0;
cpu.leaveIt = false;
cpu.misread = false;
cpu.intercept = null;
gameState.shot = null;
var ball = { x: 0.3, y: -1.5, z: 2.2, visible: true };
var floats = [],
  particles = [],
  trail = [];
var input = {
  mx: 0,
  my: 0,
  keys: {},
  joyX: 0,
  joyY: 0,
  dragTarget: null,
  lastDirX: 0,
  lastDirAt: -9,
  lastDirY: 0,
  lastDirYAt: -9,
};

export {
  LONG_PRESS,
  aiTactic,
  ball,
  cpu,
  floats,
  gameState,
  input,
  netDuel,
  particles,
  player,
  shotKeyHeld,
  shotPress,
  trail,
};
