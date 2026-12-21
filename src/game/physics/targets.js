import { clamp, lerp, sstep } from "../math.js";

/* 杀球/扑球目标函数（预制网格与实战共用同一份，改这里网格要重烘）：
   杀速：站立/方向弹跳稍砍（满格400），垂直起跳55cm更快（满格432）；
   过网目标决定下压角与落点——垂直起跳更贴网更陡、落点更浅更尖，
   站立重杀略抬过网落得更深。落点/飞行/过网速/到达速全是衰减
   方程 a=-g-k|v|v 的输出，初速再高到网前也只剩约三成。 */
function smashKmhFor(power, vertical) {
  var p = clamp(power || 0, 0, 1);
  var kmh = 163 + 267 * Math.pow(p, 1.36);
  if (vertical) kmh += 14 + 18 * p;
  return Math.min(kmh, vertical ? 462 : 430);
}
function smashNetTargetFor(power, vertical) {
  /* 统一k后同过网高落点深约0.5-0.9m：过网目标整体压低0.05m保住落点
   （重杀贴网带约1.58m、点杀略高），下压角更陡、落点回中后场。 */
  return lerp(1.65, 1.58, clamp(power || 0, 0, 1)) - (vertical ? 0.015 : 0);
}
/* 软压（查教练/职业口径）：介于杀球与吊球之间，速度与弧线结合，落中场
   限制对手（只能挡/挑、回球向上），自己跟进网前。初速由机会+击球点定
   （速度优先同杀球），过网目标比杀球高一截保弧线，落点是衰减方程输出。
   k 统一后同落点所需初速整体下移：均势约140km/h落中场约3.6m、主动约
   165落约4.1m、受压约115落约3.1m（旧200/240是分叉k下被阻力吃掉的数，
   轨迹/落点/飞行不变，面板速现在与真实衰减同源）。 */
function softPressKmhFor(opp, z0, quality) {
  var kmh = 108 + 54 * sstep(0.3, 0.85, opp || 0.5) + clamp((z0 || 2.4) - 2.3, -0.5, 0.6) * 16;
  if (quality === "perfect") kmh += 8;
  else if (quality === "weak") kmh *= 0.9;
  return clamp(kmh, 102, 178);
}
/* 快吊/劈吊（Claude 审计问题4补的80-135km/h带）：慢吊约45、软压约140起，
   中间缺的职业快吊带。对方退深等杀（站位深≥4.75m）时点按X/软压意图自动
   改快吊：初速88-125km/h、过网更贴、落发球线后约2.3-3.0m，逼退深的人
   大步上网；对方站中场则仍是软压压中场限制。玩家/AI 同规则，看对方站位
   就能预判自己这拍出什么，不随机。 */
function chopDropKmhFor(opp, z0, quality) {
  var kmh = 86 + 36 * sstep(0.42, 0.88, opp || 0.6) + clamp((z0 || 2.4) - 2.3, -0.4, 0.6) * 12;
  if (quality === "perfect") kmh += 5;
  else if (quality === "weak") kmh *= 0.92;
  return clamp(kmh, 82, 130);
}
/* 落点随机偏移（杀球/软压共用一条发力曲线）：偏移只看发力程度，
   用出手初速作发力代理（点杀约230/软压约200-240/半杀约330/重杀400km/h
   本就是同一把尺子）。f=(kmh-130)/270 夹0..1，σ 随 f^1.6 非线性涨：
   小发力区很准（软压/点杀 σx≈0.06-0.08m，敢压边线落点也稳），
   接近满力陡增（重杀 σx≈0.27m，压边线仍有出界风险但不送分，
   爽快优先不按职业杀球失误11-13%硬核定价）；收中路打重杀很少出界，
   风险完全由瞄多边决定。接触质量修正：完美×0.72、勉强×1.25；
   受压/被动只小幅放大（爽快优先，不硬核拟真），抢点略收。返回落点高斯 σ（米），玩家/AI 同公式。 */
function powerOffsetSigma(kmh, quality, opp, passive, intercept) {
  var f = clamp(((kmh || 0) - 130) / 270, 0, 1);
  var curve = Math.pow(f, 1.6);
  var qMul = quality === "perfect" ? 0.72 : quality === "weak" ? 1.25 : 1; // 爽快口径：弱接触偏移放大1.45→1.25
  var sitMul =
    (1 + clamp(0.55 - (opp === undefined ? 0.6 : opp), 0, 0.55) * 0.4) *
    (passive ? 1.12 : 1) *
    (intercept ? 0.88 : 1); // 受压/被动偏移放大同步收小
  return { f: f, x: (0.03 + 0.24 * curve) * qMul * sitMul, y: (0.045 + 0.28 * curve) * qMul * sitMul }; // 爽快口径：重杀σx约0.27m（旧0.34），压边线不再拿一成多出界换
}
function netKillKmhFor(z0, depth, opp) {
  /* 扑压和杀球一样速度优先：初速由接触高/机会定，过网目标定下压角，
   落点是衰减方程输出。旧版按落点+过网反解最小初速，低点扑被解成
   40km/h飘球飞行0.8s；现在高点贴网扑约135km/h、0.27s落中前场，
   低点压约73km/h落得深些但不飘。 */
  return clamp(46 + Math.max(0, z0 - 1.62) * 150 + (opp || 0.5) * 24 + depth * 4, 52, 152);
}
function netKillNetTargetFor(z0, opp) {
  return clamp(1.64 - sstep(0.45, 0.95, opp || 0.5) * 0.05 - Math.max(0, z0 - 1.9) * 0.03, 1.58, 1.67); // 统一k后压低0.02保落点 // 过网目标必须高过判下网线(网高+球半径≈1.54-1.56)留余量，旧1.57贴线系统性挂网
}
var ORIGIN_DEPTH = {
  clear: 5.0,
  flatClear: 5.0,
  drop: 4.9,
  smash: 4.4,
  drive: 4.9,
  lift: 1.4,
  net: 1.5,
  push: 1.4,
  netKill: 1.2,
  serveShort: 2.5,
  serveFlick: 2.5,
};

export {
  ORIGIN_DEPTH,
  chopDropKmhFor,
  netKillKmhFor,
  netKillNetTargetFor,
  powerOffsetSigma,
  smashKmhFor,
  smashNetTargetFor,
  softPressKmhFor,
};
