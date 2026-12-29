import { refreshInfo } from "./monitor.js";
import { names32 } from "./physicsPanel.js";
import { runStatsChunked } from "./stats.js";
import { playback } from "../game/ai/defense.js";
import { motionConfig, speedKmhOf } from "../game/config/defaults.js";
import { SHOT_DEFS } from "../game/config/shotTypes.js";
import { evaluateContact } from "../game/contact.js";
import { launchComputed } from "../game/launch.js";
import { resetPositions } from "../game/match.js";
import { rand } from "../game/math.js";
import { resetStep36 } from "../game/movement.js";
import { computeShot } from "../game/shots.js";
import { aiTactic, ball, cpu, gameState, netDuel, player } from "../game/state.js";
import { clear26 } from "../input/shotPad.js";
import { feed35 } from "../ui/battle/drills.js";
import { updateHud } from "../ui/battle/hud.js";
import { cue34, feed34, focus34 } from "../ui/battle/lessons.js";
import { replay37 } from "../ui/battle/replay.js";
import { by33, feedBall33 } from "../ui/battle/review.js";
import { el, feedback26 } from "../ui/components/elements.js";

/* ============ 场景 ============ */
var SCENARIOS = [
  {
    id: "deep-clear",
    label: "高远压底线",
    note: "现代模式 · 真实物理轨迹（二次阻力积分），非对称抛物线上升缓、弧顶7.0m在过网后约2.7m圆滑缓降、近底线陡落两角深约6.38m，飞约1.92s，下坠封顶终端速度不越落越快，无折线/三角形。身后/侧身也能过渡：判定椭圆两侧约1.86m、身后约1.77m，点按 J 身后高远过渡（发力弱、更高更慢）、L 侧身抽球/身后点杀；正位身前才有完整平高/重杀。长按 J 回高远买回位。面板会写明原因。",
  },
  { id: "flat-clear", label: "平高快压", note: "现代模式站稳后，短按 K 软压到前发球线后，长按 K 慢吊到线前。起跳抢到高点时短按 K 为劈吊。复盘里的落深从球网算起。" },
  {
    id: "serve-short",
    label: "短发球接发",
    note: "现代模式 · AI 短球发到你对角网前，落点就在接发站位附近、飞行约0.85s。站着提前点按J 推球/长按J 挑球/点按K 挡远网/长按K 细腻小球。L 是扑球，低点强攻有下网风险，按早了会缓冲到球进0.90m触发圈才出拍，不再外圈勉强；也可以先移动站位再接。",
  },
  {
    id: "intercept",
    label: "后场抢点",
    note: "现代模式 · 这是弱平高（弧顶约4.62m、更慢、落深5.85m），退到后场下降段预判起跳身前高点可抢击：L=抢点杀（L 不打平高）、点按K=软压/长按K=慢吊、点按J=平高续压。好平高弧顶4.5m飞约1.06s压底线，中场球高约4.2m跳起够不着，不会这样送。",
  },
  {
    id: "short-high",
    label: "短高球主动杀",
    note: "现代模式 · 来球偏短、击球点高且在身前。按住 L 只蓄力不自动跳；蓄力中自己按 Shift 垂直起跳55cm（按住左右选杀球方向不降高），蓄满时机完美松开=跳杀约420-432km/h落点尖浅；不按 Shift 站立重杀约390-400落点深沉；轻点 L=点杀约240-300几乎不掉重心。重杀/跳杀硬直明显，空中不能变向。杀速随蓄力/时机/击球点连续变化。",
  },
  {
    id: "net-shot",
    label: "网前斗网",
    note: "现代模式 · 球贴网落网前。点按K 挡远网平快落发球线后逼AI推球、跟进抓推（L扑/压）；长按K 放网，抢到好点才容易贴网，质量顶级有机会滚网；点按J 推球压后场、长按J 挑球解围（离网越近接触越低越难挑深）。斗网按接触高/离网远近/来球贴网分绿黄红，红区别硬搓。",
  },
  {
    id: "contact-judge",
    label: "击球点判定",
    note: "现代模式 · 深高远到你身后。点按J=身后平高、L=身后点杀或抽球过渡，蓄满也变不成重杀；下一轮提前抢身前高点，长按J=高远、点按J=抢点平高、L蓄满+完美时机=重杀约390-400（蓄力中按Shift垂直起跳约420-432）。",
  },
  {
    id: "net-duel",
    label: "斗网质量危险",
    note: "现代模式 · 对方放得太贴，这一拍红区（红牌）：继续长按 K 硬搓细腻小球回高/下网/滚网挂住率明显上升；点按 K 挡远网逼推跟进抓推，或长按 J 挑深拉开对手重置节奏（贴网低点挑球深度会让步、弧顶更高）；AI 回高时 L 扑球。质量好的拍子不会因为斗得久就白送。",
  },
  {
    id: "ai-tactic",
    label: "AI拉吊/控网",
    note: "预期：AI 先吊网前控网，你挑球不到位它抢点/扑球，挑深它拉吊压底线再吊网前。看顶部 AI 战术标签和它的站位（控网时压网前）。",
  },
  {
    id: "lift-out",
    label: "挑球解围",
    note: "现代模式 · 你在网前被动低点，长按J 挑球弧顶9.0m在过网后约4.1m，落底线两角深约6.42m（好球必到位），飞约2.32s初速约208买回位（不再破300）；点按J 则是推球压后场，下坠封顶终端速度不越落越快；贴网低点挑球自动陡挑过网（弧顶更高），极端贴网落点变短到中后场被抓，但不再百分百下网。",
  },
  {
    id: "push",
    label: "网前推球",
    note: "现代模式 · 对方放网，你在近网点按J 推球（L 低点也能推）：高点推压弧顶约3.10m推底线两角（飞约1.21s初速约75），低点推挑弧顶约3.55m落深约6.25m；对比挡远网弧顶约1.8m、平高4.5m，贴网低点自动陡挑过网不下网，安全回高买回位。推球只在网前/中前场，后场低手位请看抽球场景。配合左右方向打空当。",
  },
  {
    id: "drive",
    label: "后场抽球过渡",
    note: "现代模式 · 深高远压到你后场低手位，按 L 不是推球而是抽球：中点平抽压中后场（飞约0.84s）、低点/身后高抽回深过渡（飞约1.05s）。左右方向选线路，面板写明平抽/高抽与原因。",
  },
  {
    id: "corners",
    label: "四角调动",
    note: "预期：来球轮流打四角。看你从 base 到角落的距离、迟到时击球质量和可选球路怎么变。",
  },
  {
    id: "lanes",
    label: "左/中/右三路",
    note: "预期：中路高远来球。击球前按住左=左路、右=右路、不按=中路追身；方向在击球瞬间采样锁定。",
  },
  {
    id: "point-smash",
    label: "点杀",
    note: "现代模式 · 短高球来得快，轻点 L 点杀：初速随击球点约240-300km/h、落点相对浅、恢复快；蓄得越多越快，没有档位跳变。",
  },
  {
    id: "half-smash",
    label: "半杀",
    note: "现代模式 · 按住 L 到中段松开=半杀/控制杀，初速约330-380km/h随蓄力/时机/击球点连续变化（不再卡355），速度角度落点平衡。",
  },
  {
    id: "heavy-smash",
    label: "主动重杀",
    note: "现代模式 · L 蓄力不自动跳，蓄力中按 Shift 垂直起跳55cm，蓄满高点身前松开=跳杀约420-432km/h；不跳站立重杀约390-400。重杀/跳杀硬直明显+掉重心、空中不能变向，下一拍仓促打进攻球不到位，仓促挑/高远先挑高挑深；AI 同一公式。",
  },
  {
    id: "passive-smash",
    label: "被动杀",
    note: "预期：深高远压底线，蓄力白线被机会压低，蓄满也只有约230-310km/h、过网更高、散布大；想打390+要等短高球/回高蓄满，蓄力中按Shift垂直起跳才420+。被动吊球则高飘短落可扑、几乎不下网。",
  },
  {
    id: "scatter",
    label: "随机落点分布",
    note: "预期：自动跑模型采样统计，看同球种落点散布、完美/好/勉强失误率递增、AI 同样有波动。",
  },
  { id: "backhand", label: "头顶后场", note: "提前退到球后试头顶正手，再晚退对比反手。" },
  { id: "rear-transfer", label: "反手过渡", note: "先原地等球，再试靠前站位后撤。落脚后上网接下一拍。" },
  {
    id: "defense-block",
    label: "挡远网防守",
    note: "现代模式 · 对方杀球压到你网前/中场。点按 K/J 或 L 不再贴网放小球，而是借力挡远网落中场（来球越快挡得越远），长按 J 挑球解围会挑得非常高又深，普通受压很少不到位，失误偏向挑出界。看面板局面压力与落点深度。",
  },
  {
    id: "inertia",
    label: "惯性折返",
    note: "现代模式 · 落点左右交替。侧身判定换移速版：双方常速5.4、启动78/刹车115/无变向惩罚不粘，折返干脆；Shift 跑动提速，配合 L 抢高点突击（空中不能变向），连跳重心才晃。",
  },
];
function scenarioShot(type, fromX, fromY, fromZ, toX, toDepth, dur, peak, opts) {
  // 物理轨迹：peak=弧顶目标(弧顶型)，初速/角度由落点+弧顶/过网反解
  opts = opts || {};
  var c = {
    type: type,
    name: SHOT_DEFS[type].name,
    targetX: toX,
    targetDepth: toDepth,
    actualX: toX,
    actualDepth: toDepth,
    toX: toX,
    toY: toDepth,
    sigmaX: 0,
    sigmaY: 0,
    deviation: 0,
    speedKmh: 0,
    dur: dur,
    peak: peak,
    fault: null,
    quality: opts.quality || "good",
    contactScore: 0.72,
    smashClass: opts.smashClass || null,
    charge: 0,
    recover: 0.35,
    dirLane: 0,
    passive: false,
    color: SHOT_DEFS[type].color,
    tag: SHOT_DEFS[type].tag,
  };
  c.paceVh = opts.paceVh || SHOT_DEFS[type].pace || 12;
  c.paceRef = c.paceVh;
  c.netTarget = opts.netTarget !== undefined ? opts.netTarget : SHOT_DEFS[type].netTarget || null;
  c.durTarget = dur;
  c.apexTarget = SHOT_DEFS[type].mode === "apex" ? peak : null;
  c.apexDepth = opts.apexDepth !== undefined ? opts.apexDepth : SHOT_DEFS[type].apexDepth || null;
  c.speedKmh = speedKmhOf(c.paceVh);
  if (opts.netQuality !== undefined) c.netQuality = opts.netQuality;
  return launchComputed("cpu", c, fromX, fromY, fromZ, null);
}
let wingSide373 = 1;
function launchScenario(id, repeat) {
  replay37.reset();
  resetStep36(player);
  focus34(id);
  if (id === "scatter") {
    runStatsChunked();
    return;
  }
  by33("focus").classList.toggle("active", id === "stance33");
  if (id === "stance33")
    document.querySelectorAll("[data-drill]").forEach((b) => b.classList.remove("active"));
  clear26();
  feedback26.textContent = "";
  gameState.scenario = id;
  gameState.scenarioCount++;
  gameState.serveInfo = null;
  gameState.pendingHit = null;
  netDuel.streak = 0;
  el.menuOverlay.hidden = true;
  el.overOverlay.hidden = true;
  resetPositions();
  gameState.rally = 0;
  gameState.state = "rally";
  gameState.shot = null;
  var sc = SCENARIOS.filter(function (s) {
    return s.id === id;
  })[0];
  el.scenarioNote.textContent = sc ? sc.label + "：" + sc.note : "";
  el.serveTip.textContent = sc ? "场景：" + sc.label : "";
  document.querySelectorAll("[data-scenario]").forEach(function (b) {
    b.classList.toggle("on", b.dataset.scenario === id);
  });
  if (id === "wing373" || id === "dive373") {
    const dive = id === "dive373",
      side = repeat && gameState.scenarioCount > 1 ? -wingSide373 : 1;
    wingSide373 = side;
    player.x = dive ? -side * 0.66 : 0;
    player.y = 3.75;
    cpu.x = side * 0.8;
    cpu.y = -5.1;
    const src = scenarioShot("smash", cpu.x, cpu.y, 3.04, side * (dive ? 2.38 : 1.64), 5.2, 0.42, 0, {
      paceVh: 76,
      netTarget: 1.65,
      smashClass: "heavy",
    });
    src.wait355 = 1.1;
    src.start37 = (side > 0 ? "右侧 D" : "左侧 A") + " · 挡网";
    el.serveTip.textContent = dive ? "低点扑救 · 跟球移动" : "弓步接杀 · 比较原地和提前移动";
    cue34((side > 0 ? "右侧 D" : "左侧 A") + " · 先挡网");
  } else if (id === "net372") {
    player.x = 0;
    player.y = 2.02;
    cpu.x = -0.33;
    cpu.y = -1.42;
    scenarioShot(
      "net",
      -0.33,
      -1.42,
      1.63,
      player.left372 ? -0.69 : 0.69,
      0.55,
      motionConfig.params.netDur,
      SHOT_DEFS.net.peak,
    );
    el.serveTip.textContent = "弓步对照 · 原地挡网 / 提前按 W 靠近";
  } else if (id === "rear372") {
    player.x = 0;
    player.y = 4.48;
    cpu.x = -0.5;
    cpu.y = -4.9;
    scenarioShot(
      "flatClear",
      -0.5,
      -4.9,
      2.36,
      player.left372 ? -0.94 : 0.94,
      6.23,
      motionConfig.params.flatDur,
      4.36,
    );
    el.serveTip.textContent = "侧身对照 · 高远过渡 / 提前按 S 后退";
  } else if (id === "chase372") {
    const lane = cpu.left372 ? 1 : -1;
    player.x = 0.35;
    player.y = 5.78;
    cpu.x = -lane * 2.1;
    cpu.y = -1.35;
    const pt = { x: 0.35, y: 5.4, z: 2.48 },
      c = evaluateContact(player, true, pt);
    const f = computeShot("you", "flatClear", c, lane, 0, {
      plan: { x: lane * 1.95, deep: 0 },
      situation: { opp: 0.4, pressure: 0.44, control: 0.5, streak: 0 },
    });
    Object.assign(f, {
      actualDepth: 6.3,
      toY: -6.3,
      targetDepth: 6.3,
      actualX: lane * 1.95,
      toX: lane * 1.95,
      targetX: lane * 1.95,
      apexTarget: 4.2,
      quality: "perfect",
      passive: false,
      fault: null,
    });
    player.swing = 1;
    player.swingKind = "flatClear";
    const q = launchComputed("you", f, pt.x, pt.y, pt.z, c);
    q.bet32 = 0;
    el.serveTip.textContent = "侧身救球 · 向前回中观察对手出球";
  } else if (id === "flat371") {
    player.x = 0;
    player.y = 1.92;
    cpu.x = 0;
    cpu.y = -3.4;
    const pt = { x: -0.79, y: 1.86, z: 0.76 },
      c = evaluateContact(player, true, pt);
    const f = computeShot("you", "flatClear", c, 0, 0, {
      plan: { x: 0, deep: 0 },
      situation: { opp: 0.4, pressure: 0.44, control: 0.5, streak: 0 },
    });
    Object.assign(f, {
      toY: -4.53,
      actualDepth: 4.53,
      targetDepth: 4.53,
      toX: 0,
      actualX: 0,
      targetX: 0,
      apexTarget: 4.2,
      quality: "weak",
      fault: null,
      cost26: "固定测试球",
    });
    f.flat33 = { depth: 4.53, base: 4.53, delta: 0, penalty: 0, aim: 0, reason: "固定测试球" };
    player.swing = 1;
    player.swingKind = "flatClear";
    const test = launchComputed("you", f, pt.x, pt.y, pt.z, c);
    test.bet32 = 0;
    if (test.review33) test.review33.bet = 0;
    el.serveTip.textContent = "短平高复测 · 无人接球落深 4.53 m · 观察 AI 收步";
  } else if (id?.startsWith("strike35")) feed35(id);
  else if (id === "stance33") {
    feedBall33();
  } else if (id === "combo34" || id === "escape34") feed34();
  else if (id === "deep-clear" || id === "passive-smash") {
    const fixedFeed = id === "deep-clear" && playback.practice32 !== "auto";
    player.x = fixedFeed ? 0.65 : 0.4;
    player.y = fixedFeed ? 6.18 : 5.15;
    cpu.x = -0.6;
    cpu.y = -5.4;
    scenarioShot("clear", -0.6, -5.4, 2.5, 0.85, 6.38, motionConfig.params.clearDur, SHOT_DEFS.clear.peak);
  } else if (id === "short-high" || id === "point-smash" || id === "half-smash" || id === "heavy-smash") {
    player.x = -0.3;
    player.y = 3.9;
    cpu.x = 0.5;
    cpu.y = -4.6;
    scenarioShot("clear", 0.5, -4.6, 2.3, -0.55, 4.35, 1.45, 3.4, { apexDepth: 1.8 }); // 偏短高球
  } else if (id === "net-shot" || id === "push") {
    player.x = 0.2;
    player.y = id === "net-shot" ? 1.06 : 2.9;
    cpu.x = -0.4;
    cpu.y = -1.5;
    scenarioShot("net", -0.4, -1.5, 1.62, 0.55, 0.48, motionConfig.params.netDur, SHOT_DEFS.net.peak);
    if (id === "net-shot") {
      cue34("前场推挑 · 点 AI 换站位");
      feedback26.textContent = "AI · " + names32[playback.practice32] + "　按住球键后选方向";
    }
  } else if (id === "lift-out") {
    player.x = -0.7;
    player.y = 1.65;
    cpu.x = 0.6;
    cpu.y = -3.8;
    scenarioShot("drop", 0.6, -3.8, 2.35, -1.55, 0.85, motionConfig.params.dropDur, 2.9);
  } else if (id === "corners") {
    var corners = [
      [-2.05, 6.25],
      [2.05, 0.6],
      [2.05, 6.25],
      [-2.05, 0.6],
    ];
    var cn = corners[(gameState.scenarioCount - 1) % 4];
    player.x = 0;
    player.y = 3.55;
    cpu.x = -cn[0] * 0.4;
    cpu.y = -4.4;
    var isDeep = cn[1] > 3;
    scenarioShot(
      isDeep ? "clear" : "drop",
      cpu.x,
      -4.4,
      2.4,
      cn[0],
      cn[1],
      isDeep ? motionConfig.params.clearDur : motionConfig.params.dropDur,
      isDeep ? SHOT_DEFS.clear.peak : 2.9,
    );
  } else if (id === "flat-clear") {
    player.x = 0.4;
    player.y = 5.15;
    cpu.x = -0.6;
    cpu.y = -5.4;
    scenarioShot(
      "flatClear",
      -0.6,
      -5.4,
      2.5,
      0.85,
      6.38,
      motionConfig.params.flatDur,
      SHOT_DEFS.flatClear.peak,
    );
  } else if (id === "intercept") {
    player.x = -0.2;
    player.y = 3.7;
    cpu.x = 0.6;
    cpu.y = -5.0;
    scenarioShot("flatClear", 0.6, -5.0, 2.3, -1.45, 5.85, motionConfig.params.flatDur * 1.04, 4.62, {
      quality: "weak",
      apexDepth: 2.1,
    }); // 弱平高弧顶4.62m更慢、落浅一截，后场下降段才送拦截;
  } else if (id === "contact-judge") {
    player.x = 0.4;
    player.y = 5.3;
    cpu.x = -0.6;
    cpu.y = -5.5;
    scenarioShot("clear", -0.6, -5.5, 2.5, 0.85, 6.4, motionConfig.params.clearDur, SHOT_DEFS.clear.peak);
  } else if (id === "net-duel") {
    player.x = 0.3;
    player.y = 2.2;
    cpu.x = -0.3;
    cpu.y = -1.6;
    netDuel.streak = 3;
    netDuel.lastHitter = "cpu";
    scenarioShot("net", -0.3, -1.6, 1.66, 0.45, 0.5, motionConfig.params.netDur, SHOT_DEFS.net.peak, {
      netQuality: 0.86,
    }); // 对方放得太贴：顶部红牌，挑球脱离
    netDuel.streak = 3; // 场景预置连续斗网（launch 会清零，恢复为3）
  } else if (id === "ai-tactic") {
    player.x = 0;
    player.y = 3.55;
    cpu.x = 0.5;
    cpu.y = -4.8;
    aiTactic.mode = "控网抢攻";
    aiTactic.phase = "吊网前控网";
    scenarioShot("drop", 0.5, -4.8, 2.45, -1.45, 0.85, motionConfig.params.dropDur, 2.9);
  } else if (id === "drive") {
    player.x = 0.4;
    player.y = 5.35;
    cpu.x = -0.6;
    cpu.y = -5.5;
    scenarioShot("clear", -0.6, -5.5, 2.5, 0.85, 6.05, motionConfig.params.clearDur, 4.9, { apexDepth: 2.6 }); // 深高远压后场低手位，C=抽球过渡
  } else if (id === "lanes") {
    player.x = 0;
    player.y = 4.3;
    cpu.x = 0;
    cpu.y = -5.2;
    scenarioShot("clear", 0, -5.2, 2.5, 0.1, 5.9, motionConfig.params.clearDur, 4.7, { apexDepth: 2.5 });
  } else if (id === "backhand" || id === "rear-transfer") {
    player.x = id === "rear-transfer" ? -1.16 : -1.2;
    player.y = id === "rear-transfer" ? 4.95 : 6.14;
    cpu.x = 0.4;
    cpu.y = -5.2;
    aiTactic.intent = { kind: "针对反手", stepsLeft: 2 };
    scenarioShot("clear", 0.4, -5.2, 2.5, -2.05, 6.3, motionConfig.params.clearDur, SHOT_DEFS.clear.peak); // 深压反手角：站内侧站位对仍是反手
  } else if (id === "serve-short") {
    var sSide = gameState.scenarioCount % 2 === 0 ? 1 : -1;
    player.x = sSide * 0.72;
    player.y = 3.06;
    cpu.x = -sSide * 0.95;
    cpu.y = -2.5;
    scenarioShot(
      "serveShort",
      cpu.x + (cpu.left372 ? 0.22 : -0.22),
      -2.18,
      1.15,
      sSide * rand(0.55, 1.35),
      rand(2.14, 2.42),
      SHOT_DEFS.serveShort.dur,
      SHOT_DEFS.serveShort.peak,
    );
  } else if (id === "defense-block") {
    player.x = 0.3;
    player.y = 2.35;
    cpu.x = -0.4;
    cpu.y = -4.3;
    scenarioShot("smash", -0.4, -4.3, 2.55, 0.55, 2.75, 0.42, 0, {
      paceVh: 88,
      netTarget: 1.62,
      smashClass: "half",
    }); // 杀球压网前：挡远网借力
  } else if (id === "inertia") {
    var side = gameState.scenarioCount % 2 === 0 ? 1 : -1;
    player.x = -side * 1.55;
    player.y = 3.7;
    cpu.x = side * 0.5;
    cpu.y = -4.6;
    scenarioShot("drop", side * 0.5, -4.6, 2.45, side * 1.95, 0.85, motionConfig.params.dropDur, 2.9);
  }
  ball.visible = true;
  updateHud();
  refreshInfo();
}

export { SCENARIOS, launchScenario, scenarioShot };
