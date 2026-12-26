import { motionConfig } from "../config/defaults.js";
import { clamp } from "../math.js";

/* ============ AI 击球：懂空间选球 ============ */
/* AI 选球（纯函数，统计面板可采样分布）：
   深高远压底线 -> 多回高远/吊球，极少硬杀；平高/回球不到位 -> 抢抢点；
   对方退深 -> 平高快压/吊球；对方贴网 -> 高远压后场。 */
/* AI 选球打分：候选球种 × 3 条线路，用同一轨迹模型估飞行时间，
   与玩家跑到击球点所需时间对比（看横向位置+移动方向），选玩家最难受
   的一拍；再叠加 2-3 拍意图（调动/逼挑/抓不到位）与战术风格权重。
   不再是写死概率表；随机噪声保证分布不机械。 */
/* AI 策略层（可训练）：候选球种×线路 → 24维特征 → 线性打分。
   特征不只看这一拍落点：还估对手回球质量(replyWeak)、自己下一拍主动程度
   (nextOpp)、打完跟进/回位(followNet/recoverSlack)、线路与节奏变化制造
   的调动(setupChange/tempoChange)、比分与长回合的攻守取舍(scorePress/
   rallyFinish)、压边线与局面匹配(edgePress)、控球余量匹配(controlFit)。
   权重由「AI 训练室」本地强化学习训练（完整回合模拟+十对手池+镜像自对弈，
   奖励=整回合输赢），五流派分别训练分别导出；运行时只做特征点积，微秒级。
   强度差主要来自选球/站位/预判：反应封顶人类水平（标准300ms/职业225ms），
   新手实战使用独立的简化判断和较低移速。 */
var AI_FEATURES = [
  "bias",
  "slackPress",
  "dist",
  "latOpen",
  "depthOpen",
  "mvAgainst",
  "risk",
  "recoverSlack",
  "oppFit",
  "intentFit",
  "repeat",
  "share",
  "weakZone",
  "contactDiff",
  "nextOpp",
  "replyWeak",
  "followNet",
  "setupChange",
  "tempoChange",
  "crossCost",
  "scorePress",
  "rallyFinish",
  "edgePress",
  "controlFit",
];
var AI_KIND_ORDER = [
  "smash",
  "flatClear",
  "clear",
  "dropFast",
  "dropSlow",
  "drive",
  "net",
  "pushDeep",
  "pushFar",
  "lift",
  "netKill",
];
var AI_BASE_W = {
  bias: -0.21,
  slackPress: 1.79,
  dist: 1.03,
  latOpen: 0.25,
  depthOpen: 0.37,
  mvAgainst: 0.09,
  risk: 0.57,
  recoverSlack: 1.01,
  oppFit: 0.47,
  intentFit: 0.23,
  repeat: 0.36,
  share: 0.06,
  weakZone: 0.31,
  contactDiff: 0.52,
  nextOpp: 0.6,
  replyWeak: 0.5,
  followNet: 0.35,
  setupChange: 0.25,
  tempoChange: 0.1,
  crossCost: 0.3,
  scorePress: 0.2,
  rallyFinish: 0.15,
  edgePress: 0.3,
  controlFit: 0.35,
};
var AI_POLICY_W = Object.assign({}, AI_BASE_W);
var AI_STYLES = {
  rallyAttack: { name: "拉吊突击", kind: {}, feat: {} },
  pureRally: {
    name: "纯拉吊",
    kind: {
      clear: 0.35,
      dropSlow: 0.3,
      net: 0.18,
      lift: 0.1,
      smash: -0.45,
      flatClear: -0.25,
      dropFast: -0.15,
    },
    feat: { risk: 0.25, setupChange: 0.15, edgePress: -0.1, tempoChange: -0.05 },
  },
  netAttack: {
    name: "控网强攻",
    kind: { net: 0.35, pushFar: 0.35, pushDeep: 0.15, netKill: 0.3, dropFast: 0.2, clear: -0.25, lift: -0.2 },
    feat: { followNet: 0.3, nextOpp: 0.15, replyWeak: 0.1 },
  },
  counter: {
    name: "防守反击",
    kind: { lift: 0.3, clear: 0.25, drive: 0.25, smash: -0.2, dropFast: 0.1 },
    feat: { recoverSlack: 0.25, risk: 0.2, oppFit: 0.2 },
  },
  speedPress: {
    name: "速度压迫",
    kind: { flatClear: 0.35, dropFast: 0.3, drive: 0.2, pushFar: 0.2, clear: -0.2, dropSlow: -0.2 },
    feat: { tempoChange: 0.2, slackPress: 0.2, risk: -0.15, rallyFinish: 0.1 },
  },
};
// 新手按当前玩家基础跑速折算。其余四档继续与玩家同步。
const ROOKIE_SPEED = 0.75;
var AI_STRENGTHS = {
  rookie: {
    name: "新手",
    aiSpeed: motionConfig.MOVE_SPEED * ROOKIE_SPEED,
    aiReact: 420,
    aiError: 22,
    noise: 0.34,
    cpuSpeed: motionConfig.MOVE_SPEED * ROOKIE_SPEED,
    reactAi: 0.42,
    faultMul: 1.45,
  },
  amateur: {
    name: "业余",
    aiSpeed: motionConfig.MOVE_SPEED,
    aiReact: 350,
    aiError: 16,
    noise: 0.26,
    cpuSpeed: motionConfig.MOVE_SPEED,
    reactAi: 0.35,
    faultMul: 1.22,
  },
  standard: {
    name: "标准",
    aiSpeed: motionConfig.MOVE_SPEED,
    aiReact: 300,
    aiError: 10,
    noise: 0.16,
    cpuSpeed: motionConfig.MOVE_SPEED,
    reactAi: 0.3,
    faultMul: 1.0,
  },
  expert: {
    name: "高手",
    aiSpeed: motionConfig.MOVE_SPEED,
    aiReact: 260,
    aiError: 6,
    noise: 0.1,
    cpuSpeed: motionConfig.MOVE_SPEED,
    reactAi: 0.26,
    faultMul: 0.82,
  },
  pro: {
    name: "职业",
    aiSpeed: motionConfig.MOVE_SPEED,
    aiReact: 225,
    aiError: 3.5,
    noise: 0.06,
    cpuSpeed: motionConfig.MOVE_SPEED,
    reactAi: 0.225,
    faultMul: 0.66,
  },
};
const profile = {};
profile.aiStyleId = "rallyAttack";
profile.aiStrengthId = "pro";
profile.aiStation = [0, 0, 1]; // 站位参数[回位深度偏移, 跟进深度偏移, 预判偏向强度]，训练爬山优化
profile.aiNoise = AI_STRENGTHS.standard.noise;
/* 出厂烘焙权重：2026-12-19 本地狂跑五流派合计约445万拍完整回合模拟强化学习（含对手适应与整局配额：不打深球会被压网前、只打一边会被偏站、连杀有配额），留出基准胜率 拉吊突击65%/纯拉吊66%/控网强攻64%/防守反击65%/速度压迫66%。训练室可继续狂跑覆盖，导出权重包互通 Python 版。 */
// prettier-ignore
var AI_BAKED = {"styles":{"rallyAttack":{"weights":{"bias":-0.21,"slackPress":2.1382,"dist":1.03362,"latOpen":0.41084,"depthOpen":0.1454,"mvAgainst":0.08089,"risk":0.42837,"recoverSlack":0.53206,"oppFit":0.47604,"intentFit":0.4875,"repeat":0.22729,"share":0.06578,"weakZone":0.31085,"contactDiff":0.6463,"nextOpp":0.59954,"replyWeak":0.79682,"followNet":0.34421,"setupChange":0.29011,"tempoChange":0.04838,"crossCost":0.24284,"scorePress":0.19912,"rallyFinish":0.16756,"edgePress":0.31034,"controlFit":0.31425},"kindBias":{"smash":0.40533,"flatClear":-0.23098,"clear":0.0741,"dropFast":0.05299,"dropSlow":-0.01329,"drive":-0.59816,"net":-0.22049,"pushDeep":-0.28885,"pushFar":0.06296,"lift":0.11993,"netKill":0.16646},"station":[0.0546,-0.038,1.2728],"meta":{"style":"rallyAttack","strength":"standard","rallies":324000,"shots":874871,"bench":0.6767,"heldout":0.6518,"perArch":{"balanced":0.655,"attacker":0.65,"netter":0.664,"defender":0.605,"backhand":0.673,"deep":0.691,"front":0.65,"novice":0.818,"pro":0.495,"mirror":0.618},"trainedSeconds":54}},"pureRally":{"weights":{"bias":-0.21,"slackPress":2.17409,"dist":0.99965,"latOpen":0.44736,"depthOpen":0.05815,"mvAgainst":0.06392,"risk":0.61628,"recoverSlack":0.44212,"oppFit":0.50442,"intentFit":0.3269,"repeat":0.26359,"share":0.03472,"weakZone":0.31118,"contactDiff":0.66573,"nextOpp":0.5827,"replyWeak":0.82384,"followNet":0.32104,"setupChange":0.32535,"tempoChange":0.04359,"crossCost":0.27417,"scorePress":0.19695,"rallyFinish":0.27227,"edgePress":0.22674,"controlFit":0.28979},"kindBias":{"smash":0.04584,"flatClear":-0.43006,"clear":0.39558,"dropFast":-0.04287,"dropSlow":0.11873,"drive":-0.59722,"net":-0.03378,"pushDeep":-0.37915,"pushFar":0.04492,"lift":0.26511,"netKill":0.22292},"station":[-0.0566,-0.0303,1.17],"meta":{"style":"pureRally","strength":"standard","rallies":320000,"shots":917101,"bench":0.6858,"heldout":0.655,"perArch":{"balanced":0.627,"attacker":0.618,"netter":0.623,"defender":0.555,"backhand":0.709,"deep":0.755,"front":0.686,"novice":0.795,"pro":0.555,"mirror":0.627},"trainedSeconds":55}},"netAttack":{"weights":{"bias":-0.21,"slackPress":2.05369,"dist":1.03957,"latOpen":0.48063,"depthOpen":0.18144,"mvAgainst":0.07052,"risk":0.45367,"recoverSlack":0.64569,"oppFit":0.44984,"intentFit":0.36037,"repeat":0.31664,"share":0.05388,"weakZone":0.31048,"contactDiff":0.59338,"nextOpp":0.7482,"replyWeak":0.8199,"followNet":0.65322,"setupChange":0.16912,"tempoChange":0.12022,"crossCost":0.16607,"scorePress":0.13985,"rallyFinish":0.17527,"edgePress":0.26974,"controlFit":0.36196},"kindBias":{"smash":0.35513,"flatClear":-0.26261,"clear":-0.15436,"dropFast":0.21317,"dropSlow":0.05281,"drive":-0.56413,"net":0.17758,"pushDeep":-0.21234,"pushFar":0.37875,"lift":-0.0174,"netKill":0.4634},"station":[-0.0989,0.0016,1.0825],"meta":{"style":"netAttack","strength":"standard","rallies":320000,"shots":885868,"bench":0.6667,"heldout":0.6445,"perArch":{"balanced":0.636,"attacker":0.636,"netter":0.6,"defender":0.627,"backhand":0.686,"deep":0.741,"front":0.618,"novice":0.764,"pro":0.455,"mirror":0.682},"trainedSeconds":56}},"counter":{"weights":{"bias":-0.21,"slackPress":2.2091,"dist":0.98807,"latOpen":0.4563,"depthOpen":-0.00029,"mvAgainst":-0.05141,"risk":0.55783,"recoverSlack":0.6333,"oppFit":0.66768,"intentFit":0.3435,"repeat":0.08601,"share":0.02935,"weakZone":0.31147,"contactDiff":0.6752,"nextOpp":0.58738,"replyWeak":0.86339,"followNet":0.33763,"setupChange":0.17247,"tempoChange":0.05526,"crossCost":0.18318,"scorePress":0.13335,"rallyFinish":0.21533,"edgePress":0.2456,"controlFit":0.33694},"kindBias":{"smash":0.37405,"flatClear":-0.38738,"clear":0.34216,"dropFast":0.23413,"dropSlow":-0.06816,"drive":-0.40479,"net":-0.18778,"pushDeep":-0.36126,"pushFar":0.04989,"lift":0.43901,"netKill":0.20014},"station":[0.1728,0.3022,1.0081],"meta":{"style":"counter","strength":"standard","rallies":320000,"shots":888377,"bench":0.6767,"heldout":0.6518,"perArch":{"balanced":0.686,"attacker":0.623,"netter":0.573,"defender":0.636,"backhand":0.7,"deep":0.723,"front":0.664,"novice":0.8,"pro":0.445,"mirror":0.668},"trainedSeconds":54}},"speedPress":{"weights":{"bias":-0.21,"slackPress":2.29116,"dist":1.05648,"latOpen":0.4733,"depthOpen":0.1746,"mvAgainst":0.14378,"risk":0.28297,"recoverSlack":0.5985,"oppFit":0.48748,"intentFit":0.35557,"repeat":0.17222,"share":0.02139,"weakZone":0.31082,"contactDiff":0.60829,"nextOpp":0.59713,"replyWeak":0.74707,"followNet":0.35345,"setupChange":0.17461,"tempoChange":0.31912,"crossCost":0.25609,"scorePress":0.22455,"rallyFinish":0.27056,"edgePress":0.29134,"controlFit":0.3213},"kindBias":{"smash":0.50116,"flatClear":0.01824,"clear":-0.04997,"dropFast":0.27394,"dropSlow":-0.13756,"drive":-0.46582,"net":-0.19322,"pushDeep":-0.34874,"pushFar":0.21112,"lift":0.18843,"netKill":0.18242},"station":[-0.0173,0.1624,0.8607],"meta":{"style":"speedPress","strength":"standard","rallies":336000,"shots":887966,"bench":0.6592,"heldout":0.6614,"perArch":{"balanced":0.723,"attacker":0.609,"netter":0.636,"defender":0.618,"backhand":0.691,"deep":0.714,"front":0.618,"novice":0.805,"pro":0.495,"mirror":0.705},"trainedSeconds":63}}},"combos":{"rallyAttack@standard":{"weights":{"bias":-0.21,"slackPress":2.1382,"dist":1.03362,"latOpen":0.41084,"depthOpen":0.1454,"mvAgainst":0.08089,"risk":0.42837,"recoverSlack":0.53206,"oppFit":0.47604,"intentFit":0.4875,"repeat":0.22729,"share":0.06578,"weakZone":0.31085,"contactDiff":0.6463,"nextOpp":0.59954,"replyWeak":0.79682,"followNet":0.34421,"setupChange":0.29011,"tempoChange":0.04838,"crossCost":0.24284,"scorePress":0.19912,"rallyFinish":0.16756,"edgePress":0.31034,"controlFit":0.31425},"kindBias":{"smash":0.40533,"flatClear":-0.23098,"clear":0.0741,"dropFast":0.05299,"dropSlow":-0.01329,"drive":-0.59816,"net":-0.22049,"pushDeep":-0.28885,"pushFar":0.06296,"lift":0.11993,"netKill":0.16646},"station":[0.0546,-0.038,1.2728],"meta":{"style":"rallyAttack","strength":"standard","rallies":324000,"shots":874871,"bench":0.6767,"heldout":0.6518,"perArch":{"balanced":0.655,"attacker":0.65,"netter":0.664,"defender":0.605,"backhand":0.673,"deep":0.691,"front":0.65,"novice":0.818,"pro":0.495,"mirror":0.618},"trainedSeconds":54}},"pureRally@standard":{"weights":{"bias":-0.21,"slackPress":2.17409,"dist":0.99965,"latOpen":0.44736,"depthOpen":0.05815,"mvAgainst":0.06392,"risk":0.61628,"recoverSlack":0.44212,"oppFit":0.50442,"intentFit":0.3269,"repeat":0.26359,"share":0.03472,"weakZone":0.31118,"contactDiff":0.66573,"nextOpp":0.5827,"replyWeak":0.82384,"followNet":0.32104,"setupChange":0.32535,"tempoChange":0.04359,"crossCost":0.27417,"scorePress":0.19695,"rallyFinish":0.27227,"edgePress":0.22674,"controlFit":0.28979},"kindBias":{"smash":0.04584,"flatClear":-0.43006,"clear":0.39558,"dropFast":-0.04287,"dropSlow":0.11873,"drive":-0.59722,"net":-0.03378,"pushDeep":-0.37915,"pushFar":0.04492,"lift":0.26511,"netKill":0.22292},"station":[-0.0566,-0.0303,1.17],"meta":{"style":"pureRally","strength":"standard","rallies":320000,"shots":917101,"bench":0.6858,"heldout":0.655,"perArch":{"balanced":0.627,"attacker":0.618,"netter":0.623,"defender":0.555,"backhand":0.709,"deep":0.755,"front":0.686,"novice":0.795,"pro":0.555,"mirror":0.627},"trainedSeconds":55}},"netAttack@standard":{"weights":{"bias":-0.21,"slackPress":2.05369,"dist":1.03957,"latOpen":0.48063,"depthOpen":0.18144,"mvAgainst":0.07052,"risk":0.45367,"recoverSlack":0.64569,"oppFit":0.44984,"intentFit":0.36037,"repeat":0.31664,"share":0.05388,"weakZone":0.31048,"contactDiff":0.59338,"nextOpp":0.7482,"replyWeak":0.8199,"followNet":0.65322,"setupChange":0.16912,"tempoChange":0.12022,"crossCost":0.16607,"scorePress":0.13985,"rallyFinish":0.17527,"edgePress":0.26974,"controlFit":0.36196},"kindBias":{"smash":0.35513,"flatClear":-0.26261,"clear":-0.15436,"dropFast":0.21317,"dropSlow":0.05281,"drive":-0.56413,"net":0.17758,"pushDeep":-0.21234,"pushFar":0.37875,"lift":-0.0174,"netKill":0.4634},"station":[-0.0989,0.0016,1.0825],"meta":{"style":"netAttack","strength":"standard","rallies":320000,"shots":885868,"bench":0.6667,"heldout":0.6445,"perArch":{"balanced":0.636,"attacker":0.636,"netter":0.6,"defender":0.627,"backhand":0.686,"deep":0.741,"front":0.618,"novice":0.764,"pro":0.455,"mirror":0.682},"trainedSeconds":56}},"counter@standard":{"weights":{"bias":-0.21,"slackPress":2.2091,"dist":0.98807,"latOpen":0.4563,"depthOpen":-0.00029,"mvAgainst":-0.05141,"risk":0.55783,"recoverSlack":0.6333,"oppFit":0.66768,"intentFit":0.3435,"repeat":0.08601,"share":0.02935,"weakZone":0.31147,"contactDiff":0.6752,"nextOpp":0.58738,"replyWeak":0.86339,"followNet":0.33763,"setupChange":0.17247,"tempoChange":0.05526,"crossCost":0.18318,"scorePress":0.13335,"rallyFinish":0.21533,"edgePress":0.2456,"controlFit":0.33694},"kindBias":{"smash":0.37405,"flatClear":-0.38738,"clear":0.34216,"dropFast":0.23413,"dropSlow":-0.06816,"drive":-0.40479,"net":-0.18778,"pushDeep":-0.36126,"pushFar":0.04989,"lift":0.43901,"netKill":0.20014},"station":[0.1728,0.3022,1.0081],"meta":{"style":"counter","strength":"standard","rallies":320000,"shots":888377,"bench":0.6767,"heldout":0.6518,"perArch":{"balanced":0.686,"attacker":0.623,"netter":0.573,"defender":0.636,"backhand":0.7,"deep":0.723,"front":0.664,"novice":0.8,"pro":0.445,"mirror":0.668},"trainedSeconds":54}},"speedPress@standard":{"weights":{"bias":-0.21,"slackPress":2.29116,"dist":1.05648,"latOpen":0.4733,"depthOpen":0.1746,"mvAgainst":0.14378,"risk":0.28297,"recoverSlack":0.5985,"oppFit":0.48748,"intentFit":0.35557,"repeat":0.17222,"share":0.02139,"weakZone":0.31082,"contactDiff":0.60829,"nextOpp":0.59713,"replyWeak":0.74707,"followNet":0.35345,"setupChange":0.17461,"tempoChange":0.31912,"crossCost":0.25609,"scorePress":0.22455,"rallyFinish":0.27056,"edgePress":0.29134,"controlFit":0.3213},"kindBias":{"smash":0.50116,"flatClear":0.01824,"clear":-0.04997,"dropFast":0.27394,"dropSlow":-0.13756,"drive":-0.46582,"net":-0.19322,"pushDeep":-0.34874,"pushFar":0.21112,"lift":0.18843,"netKill":0.18242},"station":[-0.0173,0.1624,0.8607],"meta":{"style":"speedPress","strength":"standard","rallies":336000,"shots":887966,"bench":0.6592,"heldout":0.6614,"perArch":{"balanced":0.723,"attacker":0.609,"netter":0.636,"defender":0.618,"backhand":0.691,"deep":0.714,"front":0.618,"novice":0.805,"pro":0.495,"mirror":0.705},"trainedSeconds":63}}}};
profile.aiBundle = { styles: {}, combos: {} }; // 内存中的权重包（烘焙/训练/导入），导出才落盘
function aiStylePriorParams(styleId) {
  var st = AI_STYLES[styleId] || AI_STYLES.rallyAttack,
    p = [];
  AI_FEATURES.forEach(function (f) {
    p.push(AI_BASE_W[f] + (st.feat[f] || 0));
  });
  AI_KIND_ORDER.forEach(function (k) {
    p.push(AI_KIND_FACTORY_BIAS[k] + (st.kind[k] || 0));
  });
  return p;
}
function aiParamsToEntry(params, station, meta) {
  var w = {},
    kb = {};
  AI_FEATURES.forEach(function (f, i) {
    w[f] = Math.round(params[i] * 100000) / 100000;
  });
  AI_KIND_ORDER.forEach(function (k, j) {
    kb[k] = Math.round(params[AI_FEATURES.length + j] * 100000) / 100000;
  });
  return {
    weights: w,
    kindBias: kb,
    station: station.map(function (x) {
      return Math.round(x * 10000) / 10000;
    }),
    meta: meta || {},
  };
}
function aiEntryToParams(entry, styleId) {
  var p = aiStylePriorParams(styleId),
    station = [0, 0, 1];
  if (!entry) return { params: p, station: station };
  var w = entry.weights || {},
    kb = entry.kindBias || {};
  AI_FEATURES.forEach(function (f, i) {
    if (typeof w[f] === "number" && isFinite(w[f])) p[i] = clamp(w[f], -2.4, 2.4);
  });
  AI_KIND_ORDER.forEach(function (k, j) {
    if (typeof kb[k] === "number" && isFinite(kb[k])) p[AI_FEATURES.length + j] = clamp(kb[k], -0.95, 0.95);
  });
  if (Array.isArray(entry.station) && entry.station.length >= 3)
    station = [
      clamp(+entry.station[0] || 0, -0.4, 0.4),
      clamp(+entry.station[1] || 0, -0.4, 0.4),
      clamp(+entry.station[2] || 1, 0.4, 1.8),
    ];
  return { params: p, station: station };
}
function aiCurrentEntry(styleId, strengthId) {
  return profile.aiBundle.combos[styleId + "@" + strengthId] || profile.aiBundle.styles[styleId] || null;
}
export function aiSpeedScale() {
  return profile.aiStrengthId === "rookie" ? ROOKIE_SPEED : 1;
}
function syncAiSpeed() {
  motionConfig.params.aiSpeed = motionConfig.params.playerSpeed * aiSpeedScale();
}
function applyAiProfile(styleId, strengthId) {
  if (AI_STYLES[styleId]) profile.aiStyleId = styleId;
  if (AI_STRENGTHS[strengthId]) profile.aiStrengthId = strengthId;
  var got = aiEntryToParams(aiCurrentEntry(profile.aiStyleId, profile.aiStrengthId), profile.aiStyleId);
  AI_FEATURES.forEach(function (f, i) {
    AI_POLICY_W[f] = got.params[i];
  });
  AI_KIND_ORDER.forEach(function (k, j) {
    AI_KINDS[k].bias = got.params[AI_FEATURES.length + j];
  });
  profile.aiStation = got.station;
  var s = AI_STRENGTHS[profile.aiStrengthId];
  syncAiSpeed();
  motionConfig.params.aiReact = s.aiReact;
  motionConfig.params.aiError = s.aiError;
  profile.aiNoise = s.noise;
  notifyProfileChanged();
  return { style: profile.aiStyleId, strength: profile.aiStrengthId };
}
function aiExportBundle() {
  var strengths = {};
  Object.keys(AI_STRENGTHS).forEach(function (k) {
    var s = AI_STRENGTHS[k];
    strengths[k] = {
      name: s.name,
      aiSpeed: s.aiSpeed,
      aiReact: s.aiReact,
      aiError: s.aiError,
      noise: s.noise,
    };
  });
  return {
    format: "star-badminton-ai",
    version: 2,
    exportedAt: new Date().toISOString(),
    styles: profile.aiBundle.styles,
    combos: profile.aiBundle.combos,
    strengths: strengths,
    active: { style: profile.aiStyleId, strength: profile.aiStrengthId },
  };
}
function aiImportBundle(obj) {
  if (!obj || typeof obj !== "object") return "权重包不是 JSON 对象";
  var styles = obj.styles || {},
    combos = obj.combos || {},
    n = 0;
  Object.keys(styles).forEach(function (k) {
    if (AI_STYLES[k] && styles[k] && styles[k].weights) {
      profile.aiBundle.styles[k] = styles[k];
      n++;
    }
  });
  Object.keys(combos).forEach(function (k) {
    var parts = k.split("@");
    if (AI_STYLES[parts[0]] && AI_STRENGTHS[parts[1]] && combos[k] && combos[k].weights) {
      profile.aiBundle.combos[k] = combos[k];
      n++;
    }
  });
  if (!n) return "没找到可用的流派权重（需要 styles/combos 里的 weights）";
  if (obj.active && AI_STYLES[obj.active.style]) profile.aiStyleId = obj.active.style;
  if (obj.active && AI_STRENGTHS[obj.active.strength]) profile.aiStrengthId = obj.active.strength;
  applyAiProfile(profile.aiStyleId, profile.aiStrengthId);
  return null;
}
var AI_KINDS = {
  // 候选球种变体:吊球软压/慢吊、推球推深/挡远网分开选,不再选完随机变体
  smash: {
    type: "smash",
    land: 4.75,
    flight: 0.34,
    base: 3.4,
    risk: 0.13,
    attack: 1,
    ease: 0.05,
    bias: 0.04,
  }, // 统一k后杀球落更深、飞更快，训练口径同步
  flatClear: {
    type: "flatClear",
    land: 6.32,
    flight: 1.08,
    base: 3.4,
    risk: 0.03,
    attack: 1,
    ease: 0.32,
    bias: -0.09,
  }, // 弧顶4.5m飞约1.06-1.25s：时间变多但中场截不到、必须退后场（ease0.30→0.32）
  clear: {
    type: "clear",
    land: 6.38,
    flight: 1.92,
    base: 3.7,
    risk: 0.02,
    attack: 0,
    ease: 0.58,
    bias: 0.16,
  }, // 弧顶7m飞约1.92s
  dropFast: {
    type: "drop",
    variant: "fast",
    land: 3.6,
    flight: 0.62,
    base: 3.0,
    risk: 0.04,
    attack: 1,
    ease: 0.25,
    bias: 0.06,
  },
  dropSlow: {
    type: "drop",
    variant: "slow",
    land: 0.8,
    flight: 1.0,
    base: 2.6,
    risk: 0.03,
    attack: 0,
    ease: 0.35,
    bias: 0.09,
  },
  drive: {
    type: "drive",
    land: 5.15,
    flight: 0.88,
    base: 3.55,
    risk: 0.05,
    attack: 0.5,
    ease: 0.3,
    bias: -0.57,
  },
  net: { type: "net", land: 0.5, flight: 1.04, base: 2.5, risk: 0.04, attack: 0.5, ease: 0.3, bias: -0.16 },
  pushDeep: {
    type: "push",
    variant: "deep",
    land: 6.16,
    flight: 1.24,
    base: 3.55,
    risk: 0.03,
    attack: 0.5,
    ease: 0.52,
    bias: -0.25,
  }, // 弧顶3.1m飞约1.21-1.24s
  pushFar: {
    type: "push",
    variant: "far",
    land: 2.6,
    flight: 0.72,
    base: 2.6,
    risk: 0.035,
    attack: 1,
    ease: 0.25,
    bias: -0.01,
  },
  lift: { type: "lift", land: 6.42, flight: 2.32, base: 3.7, risk: 0.025, attack: 0, ease: 0.68, bias: 0.18 }, // 弧顶9m飞约2.32s（放慢压初速到约208），买回位时间更多、对手也更好接
  netKill: {
    type: "netKill",
    land: 3.55,
    flight: 0.31,
    base: 2.9,
    risk: 0.06,
    attack: 1,
    ease: 0.05,
    bias: 0.08,
  },
};
var AI_KIND_FACTORY_BIAS = {};
AI_KIND_ORDER.forEach(function (k) {
  AI_KIND_FACTORY_BIAS[k] = AI_KINDS[k].bias;
});
let notifyProfileChanged = () => {};
function onProfileChanged(callback) {
  notifyProfileChanged = callback;
}

export {
  AI_BAKED,
  AI_FEATURES,
  AI_KINDS,
  AI_KIND_ORDER,
  AI_POLICY_W,
  AI_STRENGTHS,
  AI_STYLES,
  aiCurrentEntry,
  aiEntryToParams,
  aiExportBundle,
  aiImportBundle,
  aiParamsToEntry,
  aiStylePriorParams,
  applyAiProfile,
  onProfileChanged,
  syncAiSpeed,
  profile,
};
