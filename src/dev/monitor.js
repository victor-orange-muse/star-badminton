import { paramString } from "./stats.js";
import { aiProfileSourceNote } from "./trainingPanel.js";
import { chargeCap, currentDirLane } from "../game/actions.js";
import { travelTime } from "../game/ai/defense.js";
import { AI_STRENGTHS, AI_STYLES, profile } from "../game/ai/profile.js";
import { CAM_PRESETS, COURT, TUNING, motionConfig } from "../game/config/defaults.js";
import { KEYMAP, SHOT_DEFS } from "../game/config/shotTypes.js";
import { contextOf, evaluateContact, predictedHand, situationOf, zoneLabel } from "../game/contact.js";
import { clamp, dist2, fmt } from "../game/math.js";
import { playerReachFor, reachOf } from "../game/movement.js";
import { aiTactic, ball, cpu, gameState, netDuel, player } from "../game/state.js";
import { camInfo } from "../render/camera.js";
import { MODEL_RAW_H, frameTiming } from "../render/state.js";
import { el } from "../ui/components/elements.js";

/* ============ 测试面板信息 ============ */
var _devTextCache = "";
function refreshDevText() {
  // 说明文案由参数实时生成：滑杆/常数改了文案跟着改，不再写死假话
  var key =
    paramString() + "|" + TUNING.hopMult + "|" + SHOT_DEFS.serveShort.pace + "|" + SHOT_DEFS.serveFlick.pace;
  if (key === _devTextCache) return;
  _devTextCache = key;
  var sub = document.getElementById("devSub"),
    grid = document.getElementById("devGrid");
  if (!sub || !grid) return;
  var FI = TUNING.flatIntercept;
  sub.textContent =
    "真实单打场 13.40×5.18m，网高" +
    COURT.netH +
    "m，海星高" +
    fmt(motionConfig.params.playerHeight) +
    "m圆润可爱。轨迹=真实物理预制积分表、运行时查表插值：全部球种同一条二次阻力方程 a=-g-k|v|v（k=9.81/vt²≈0.2185/m全球种统一，终端速度" +
    TUNING.terminalVz +
    "m/s；旧版杀/吊等球种k分叉已修），出手初速/角度二分反解落点+弧顶高（高远/平高/挑/推/高远发球）或落点+过网高（吊/小球/短发/抽/扑），杀球/扑压查预制网格角度、一次正向积分算衰减落点；弧顶位置/飞行/衰减全是方程输出，非对称抛物线：上升缓、弧顶圆滑、下降陡直封顶。平高弧顶约" +
    fmt(SHOT_DEFS.flatClear.peak) +
    "m过网后约" +
    fmt(SHOT_DEFS.flatClear.apexDepth, 1) +
    "m、中场跳截够不着退后场下降段截（点按Z身前高点，接触≥1.85m）、高远弧顶约" +
    fmt(SHOT_DEFS.clear.peak, 1) +
    "m过网后约" +
    fmt(SHOT_DEFS.clear.apexDepth, 1) +
    "m缓降、近底线陡落（长按Z），挑球弧顶约" +
    fmt(SHOT_DEFS.lift.peak, 1) +
    "m、好球落深约" +
    fmt(SHOT_DEFS.lift.depth) +
    "m必到位。Z/X键：点按快球(后场平高/软压、网前推球/勾对角，松手立刻出拍、翻金色)，长按满0.18s控节奏(高远/慢吊、挑球/小球，翻青色确认)；C点按点杀、按住蓄力重杀；按键瞬间锁定站位区与击球点判定，缓冲期间跑过分界线球种不翻面，实战播报只报击球质量分级（完美/好球/勉强），不报球种名。弧顶型球过网不足时自动改解过网高（贴网低点挑/推出手更陡、弧顶更高，极端时落点变短），不再几何必然下网。局面函数约束每一拍：主动程度决定平高/重杀/扑球触发与质量，来球压力决定挡远网落点，斗网失误只看击球质量（质量好斗多久都不白送，危险亮黄/红牌；挑球脱离挑得非常高又深拉开对手重置节奏，极端贴网低点才挑短）；被动吊球过网偏高、落点偏短可扑，几乎不下网。常速" +
    fmt(motionConfig.params.playerSpeed, 1) +
    "，Shift 原地跳，跑动提速配合 C 可起跳突击：站稳/蓄力垂直55cm（按左右选方向不降高、起跳瞬间锁定类型）、跑动带方向45cm弹跳加速×" +
    TUNING.hopMult.toFixed(2) +
    "，空中速度锁定不能变向，空中平高/高远/吊/杀全能打、落地硬直按球种+跳法（带方向跳>垂直跳，重杀最长），空中按键缓冲延长到落地后0.15s、腾空伸拍判定放宽；发力足失误偏出界不偏半场/下网；无步法术语无复杂判定，只拼球路落点。短球发球飞行约" +
    fmt(SHOT_DEFS.serveShort.dur) +
    "s，提前按键缓冲到球进" +
    fmt(TUNING.serveShortTrigger) +
    "m触发圈才出拍，站着也能接且不勉强。反手只看接触点一侧，不做转身动画；侧身判定椭圆（身前1.50/两侧约1.86/身后约1.77m）球在身侧身后能过渡、发力打折，常速因此小砍到5.4。AI选球分布见统计。";
  var rows = [
    [
      "移速",
      "玩家常速" +
        fmt(motionConfig.params.playerSpeed, 1) +
        "/AI" +
        fmt(motionConfig.params.aiSpeed, 1) +
        "m/s，Shift跳跃加速×" +
        TUNING.hopMult.toFixed(2) +
        "≈" +
        fmt(motionConfig.params.playerSpeed * TUNING.hopMult, 1) +
        "（斜坡渐入渐出+加速" +
        TUNING.hopAccel +
        "+超速衰减，无1帧硬切，冷却" +
        TUNING.hopCd +
        "s、带方向弹跳" +
        TUNING.jumpAmp +
        "m击球点约" +
        fmt(reachOf(player) + TUNING.jumpAmp) +
        "m；Shift站稳垂直起跳（选方向不降高）" +
        TUNING.smashJumpAmp +
        "m击球点约" +
        fmt(reachOf(player) + TUNING.smashJumpAmp) +
        "m，起跳前冲保留移速×" +
        TUNING.vertAirRatio +
        "×" +
        TUNING.airDistScale +
        "腾空位移≤0.86m；带方向腾空距离=原来的75%：腾空速=起跳瞬间沿向移速×" +
        TUNING.airSpeedRatio +
        "×" +
        TUNING.airDistScale +
        "（玩家全速起跳腾空约" +
        fmt(motionConfig.params.playerSpeed * TUNING.airSpeedRatio * TUNING.airDistScale, 1) +
        "m/s位移约" +
        fmt(
          motionConfig.params.playerSpeed * TUNING.airSpeedRatio * TUNING.airDistScale * TUNING.jumpDur,
          1,
        ) +
        "m、半速约" +
        fmt(
          motionConfig.params.playerSpeed * 0.5 * TUNING.airSpeedRatio * TUNING.airDistScale * TUNING.jumpDur,
          2,
        ) +
        "m、站着跳小跨步约" +
        fmt(TUNING.hopBasePush * TUNING.airDistScale * TUNING.jumpDur, 2) +
        "m，AI同公式按AI移速；落地恢复随腾空速0.14-0.30s））；跑位对等：双方启动" +
        motionConfig.MOVE_ACCEL +
        "/刹车" +
        motionConfig.MOVE_BRAKE +
        "/无变向惩罚同吃（0→" +
        fmt(motionConfig.params.playerSpeed, 1) +
        "约" +
        fmt(motionConfig.params.playerSpeed / motionConfig.MOVE_ACCEL) +
        "s、静止跑3m约" +
        fmt(travelTime(3, motionConfig.params.playerSpeed, motionConfig.MOVE_ACCEL)) +
        "s，空中速度锁定不能变向）；常速跑不晃重心，每跳扣" +
        TUNING.balancePerJump +
        "、恢复" +
        TUNING.balanceRecover +
        "/s，连跳有代价",
    ],
    [
      "判定/挥拍",
      "侧身椭圆判定：玩家身前" +
        fmt(motionConfig.params.hitRadius) +
        "m/两侧约" +
        fmt(motionConfig.params.hitRadius * TUNING.sideReachMul) +
        "m/身后约" +
        fmt(motionConfig.params.hitRadius * TUNING.behindReachMul) +
        "m（AI基础1.18m同形状约1.46/1.39m），球在身侧/身后能侧身过渡但发力打折（正位100%→侧身约80%→身后约70%→身后侧身拉满约52%，回球更高更慢更短、散布/恢复涨，重杀/扑压要正位）；接短发身前判定" +
        fmt(motionConfig.params.hitRadius + TUNING.serveShortReachBonus) +
        "m封顶" +
        fmt(motionConfig.params.hitRadius + 0.45) +
        "m、缓冲出拍半径接短球" +
        fmt(TUNING.serveShortTrigger) +
        "m/平高Z" +
        fmt(TUNING.flatTrigger) +
        "m、扑救伸拍+" +
        fmt(TUNING.lunge) +
        "m不瞬移、窗口" +
        Math.round(motionConfig.params.swingWindow * 1000) +
        "ms缓冲、早挥也缓冲",
    ],
    [
      "AI反应",
      "默认" +
        Math.round(motionConfig.params.aiReact) +
        "ms±随机，预判拦截点跑位；平高起跳拦截站位上限深" +
        fmt(TUNING.aiFlatJumpMaxDepth0, 1) +
        "m，base位也能预判起跳",
    ],
    [
      "面板速度",
      "面板=画面合速度(m/s)×3.6真实口径，不乘展示倍率；杀速=蓄力×机会（玩家/AI同一公式）：原始力量=52%蓄力+48%击球点，力量上限=0.16+0.92×主动程度^1.4，初速178+222×力量^1.06，垂直起跳55cm再+18~40；站立机会好满蓄约390-400、垂直起跳约420-432，均势满蓄约320-350，受压约265-290，被动约215-250；点杀几乎不掉重心，半杀硬直约0.24s、站立重杀约0.40s、垂直跳杀约0.44s、带方向跳杀约0.56s（带横移动量落地硬直最大；硬直中移速16%、不能起跳），发力足失误偏出界不偏半场/下网，重心没拉回来仓促打平高/抽球不到位，仓促挑/高远则先挑高挑深、错偏出界；弧球初速由物理反解轨迹合速度给出（节奏滑杆/初速倍率走时间缩放λ：初速×λ、飞行÷λ、弧形不变，λ夹[0.8,1.3]）；蓄力" +
        TUNING.chargeFull +
        "s满，白线随机会走（深高远压低、短高球才满格）",
    ],
    [
      "落点口径",
      "落点压边线分级（整体外推）：站中轴选方向受压弱球瞄约1.62-1.66m、均势好球约1.94-1.97m、主动约2.17-2.19m、机会好+完美压2.34-2.36m贴线（边线2.59m）；站进左/右半场同侧直线加成随|站位x|0.18→1.85m涨满（均势x=1.0瞄约2.15m σ×0.78、x=1.4瞄约2.30m σ×0.63、贴边σ×0.55），玩家没选方向默认同侧直线，斜线瞄点略收散布放大；杀边线不降速全速压；杀球/软压随机偏移走发力曲线 powerOffsetSigma（σx=0.030+0.24×f^1.6，f=(初速kmh-130)/270）：软压200km/h σx≈0.06m、点杀230≈0.08m落点准敢压边，半杀330≈0.18m、重杀400≈0.27m偏移大但不送分（爽快口径）、收中路很少出界；完美接触偏移×0.72、勉强×1.25；慢吊落网前约0.76m降节奏、软压五六成力压中场约3.6m限制回球、小球贴网约0.42m、杀球方程落点深约4.4-5.0m；斗网失误只看击球质量（危险亮黄/红牌），挑深拉开对手重置节奏；好挑封底≥6.28m必到位，普通被动挑/高远仍压底线（爽快口径：不到位失误大幅减少，勉强/受压也大多到位），只有真极端救球才短一截；过网目标高过判下网线留余量，主动吊/勾对角不系统性挂网，下网也显示红圈落点",
    ],
    [
      "发球节奏",
      "短球飞行约" +
        fmt(SHOT_DEFS.serveShort.dur) +
        "s（落点+过网反解），高远发球飞行约" +
        fmt(SHOT_DEFS.serveFlick.dur) +
        "s（落点+弧顶反解）；接发靠落点+站位+缓冲触发，不靠放慢短球",
    ],
    [
      "平高拦截",
      "窗口：站位深" +
        fmt(FI.minDepth) +
        "-" +
        fmt(FI.maxDepth) +
        "m（中前段，退深等下降不算拦截）、球高" +
        fmt(FI.minZ) +
        "-" +
        fmt(FI.maxZ) +
        "m、横向距≤" +
        fmt(FI.maxDxy) +
        "m、腾空≥" +
        fmt(FI.minJump) +
        "m（接近跳最高点）；平高贴跳截点过，接平高够球容差只留0.07m，预判起跳卡时机+对准线路才截",
    ],
    [
      "飞行时间",
      "飞行是物理方程输出，节奏滑杆按物理名义值重标、±10%时间缩放λ微调（g_eff=λ²g、K不变、V'=λV，λ夹[0.8,1.45]，弧形/落点/弧顶/过网全保，名义T等于滑杆值）：高远约" +
        fmt(motionConfig.params.clearDur) +
        "s/平高约" +
        fmt(motionConfig.params.flatDur) +
        "s/吊球约" +
        fmt(motionConfig.params.dropDur) +
        "s/小球约" +
        fmt(motionConfig.params.netDur) +
        "s/网前推球约" +
        fmt(motionConfig.params.pushDur) +
        "s/挑球约" +
        fmt(motionConfig.params.liftDur) +
        "s/抽球约" +
        fmt(motionConfig.params.driveDur) +
        "s；杀球/扑压无节奏滑杆，飞行由初速+过网目标经衰减方程输出（实测见自动统计采样表）",
    ],
    [
      "弧顶对照",
      "挡远网约1.8m＜抽球约2.0m＜推球" +
        fmt(SHOT_DEFS.push.peak, 1) +
        "m(低点推挑3.55m)＜平高" +
        fmt(SHOT_DEFS.flatClear.peak, 1) +
        "m＜高远" +
        fmt(SHOT_DEFS.clear.peak, 1) +
        "m＜挑球" +
        fmt(SHOT_DEFS.lift.peak, 1) +
        "m；推/挑无单独弧顶实测数据集(Cohen et al. 2015 挑球=低下手高远；Chen et al. 2009 精英高远151-184km/h；Zhou 2024 高远弧顶约7.0m飞约2.34s)，挑球9m靠放慢飞行到约" +
        fmt(motionConfig.params.liftDur) +
        "s把初速压到约208，不再破300",
    ],
    [
      "相机/比例",
      "默认标准机位（高" +
        CAM_PRESETS.standard.camHeight +
        "m/俯仰" +
        CAM_PRESETS.standard.pitch +
        "°/距离" +
        CAM_PRESETS.standard.camDist +
        "m/宽度" +
        CAM_PRESETS.standard.camWidth +
        "）；网高" +
        COURT.netH +
        "在海星头顶" +
        fmt(motionConfig.params.playerHeight) +
        "以下、拍长约" +
        COURT.racket +
        "；模型原始高" +
        MODEL_RAW_H +
        "已按标注缩放对齐；面板可调七项+五预设",
    ],
    [
      "仍有差异",
      "C蓄力杀、近网三球映射、落点散布、真3D海星角色（高" +
        fmt(motionConfig.params.playerHeight) +
        "圆润胖身体）与真实场线为本版原创扩展；弧顶位置是方程输出（推球3.1m/平高4.5m过网后约2.0m/高远7.0m过网后约2.7m/挑球9.0m过网后约4.1m，之后缓降近底线陡落——硬推弧顶到底线前会变成三角形，故不做），面板初速=合速度×3.6",
    ],
  ];
  grid.innerHTML = rows
    .map(function (r) {
      return '<div><span class="k">' + r[0] + '：</span><span class="v">' + r[1] + "</span></div>";
    })
    .join("");
}
function refreshInfo() {
  if (document.getElementById("devPanel").hidden) return;
  refreshDevText();
  var km = KEYMAP[contextOf(player)];
  var incoming = gameState.shot && gameState.shot.hitter === "cpu" ? gameState.shot : null;
  var cNow = incoming ? evaluateContact(player, true) : null;
  var s = gameState.lastShot;
  var rows = [
    [
      "比分/回合",
      gameState.scoreYou +
        ": " +
        gameState.scoreCpu +
        " · " +
        gameState.rally +
        " 拍 · " +
        gameState.state +
        (gameState.scenario ? " · 场景:" + gameState.scenario : ""),
    ],
    [
      "发球",
      gameState.serveInfo
        ? (gameState.serveInfo.server === "you" ? "你" : "AI") +
          " " +
          gameState.serveInfo.serverScore +
          "分" +
          (gameState.serveInfo.side === "right" ? "偶数右区" : "奇数左区") +
          "→对角" +
          (gameState.serveInfo.type ? " · " + SHOT_DEFS[gameState.serveInfo.type].name : " · 待发") +
          " · 站位(" +
          fmt(player.x) +
          "," +
          fmt(player.y) +
          ")/(" +
          fmt(cpu.x) +
          "," +
          fmt(cpu.y) +
          ")"
        : "-",
    ],
    [
      "AI 流派/强度",
      AI_STYLES[profile.aiStyleId].name +
        "·" +
        AI_STRENGTHS[profile.aiStrengthId].name +
        " 反应" +
        motionConfig.params.aiReact +
        "ms(人类) 站位[" +
        profile.aiStation
          .map(function (x) {
            return x.toFixed(2);
          })
          .join(",") +
        "] " +
        aiProfileSourceNote(),
    ],
    [
      "AI 战术/斗网",
      aiTactic.mode +
        "·" +
        aiTactic.phase +
        (aiTactic.intent
          ? " · 意图:" + aiTactic.intent.kind + "(剩" + aiTactic.intent.stepsLeft + "拍)"
          : "") +
        " · 连续斗网×" +
        netDuel.streak +
        (gameState.lastReason ? " · 上一拍原因:" + gameState.lastReason : ""),
    ],
    [
      "AI 拦截",
      cpu.intercept
        ? (cpu.planLabel ? cpu.planLabel + " · " : "") +
          "目标(" +
          fmt(cpu.targetX) +
          "," +
          fmt(cpu.targetY) +
          ") 速度" +
          fmt(cpu.moveSpeed, 1) +
          "m/s" +
          (cpu.misread ? " · 误判" : "") +
          (cpu.leaveIt ? " · 放掉出界" : "")
        : "-",
    ],
    [
      "来球",
      incoming
        ? incoming.name + " 初速" + Math.round(incoming.speedKmh) + "km/h"
        : gameState.shot
          ? "你打出的 " + gameState.shot.name
          : "无",
    ],
    [
      "你的位置",
      zoneLabel(player.x, player.y) +
        " (" +
        fmt(player.x) +
        ", " +
        fmt(player.y) +
        ")m 距边线" +
        fmt(COURT.singlesHalf - Math.abs(player.x)) +
        "m 距底线" +
        fmt(COURT.halfLen - player.y) +
        "m",
    ],
    [
      "AI 位置",
      zoneLabel(cpu.x, cpu.y) +
        " (" +
        fmt(cpu.x) +
        ", " +
        fmt(cpu.y) +
        ")m 回位距 " +
        fmt(dist2(cpu.x, cpu.y, cpu.baseX || 0, -3.62)) +
        "m",
    ],
    ["球坐标 x/y/z", fmt(ball.x) + " / " + fmt(ball.y) + " / " + fmt(ball.z) + " m"],
    [
      "现在击球点",
      cNow
        ? cNow.label +
          " · " +
          cNow.timing +
          " · 距人" +
          fmt(cNow.dxy) +
          "m/椭圆判定" +
          fmt(playerReachFor(cNow, incoming && incoming.type)) +
          "m · 发力" +
          Math.round((cNow.posturePower || 1) * 100) +
          "% · 质量分" +
          fmt(cNow.score)
        : "-",
    ],
    [
      "局面",
      (function () {
        var sitNow =
          incoming && cNow
            ? situationOf(player, true, cNow, incoming)
            : s && s.situation
              ? s.situation
              : null;
        return sitNow
          ? sitNow.label +
              (sitNow.incomingKmh ? " · 来球接触速约" + Math.round(sitNow.incomingKmh) + "km/h" : "") +
              "（平高/重杀要主动过线；斗网看接触高/离网远近/来球贴网分绿黄红，轻点挡远网逼推、长按细腻小球可滚网，挑球贴网低点深度让步）"
          : "-";
      })(),
    ],
    ["Z/X/C 当前", km.labels.join(" / ") + "（" + km.zone + "）"],
    [
      "方向采样",
      ["左路", "中路", "右路"][currentDirLane() + 1] +
        " · 蓄力 " +
        Math.round(clamp(player.charge, 0, 1) * 100) +
        "%（上限" +
        Math.round(chargeCap() * 100) +
        "%）",
    ],
    [
      "上一拍",
      s
        ? (s.hitter === "you" ? "你 " : "AI ") +
          s.name +
          " · " +
          s.quality +
          " · " +
          s.contactLabel +
          " · " +
          s.timing
        : "-",
    ],
    [
      "目标区→实际落点",
      s
        ? "(" +
          fmt(s.targetX) +
          "," +
          fmt(s.targetDepth) +
          ") → (" +
          fmt(s.actualX) +
          "," +
          fmt(s.actualDepth) +
          ") 偏差" +
          fmt(s.deviation) +
          "m σx" +
          fmt(s.sigmaX) +
          " σy" +
          fmt(s.sigmaY)
        : "-",
    ],
    [
      "初速→过网→到达",
      s
        ? Math.round(s.speedKmh) +
          " → " +
          Math.round(s.speedNet || 0) +
          " → " +
          Math.round(s.speedArrival || 0) +
          " km/h（强阻力衰减）· 飞行" +
          fmt(s.dur) +
          "s · 最高" +
          fmt(s.maxZ) +
          "m · 前12%飞" +
          fmt((s.frac12 || 0) * 100, 0) +
          "%/50%时飞" +
          fmt((s.frac50 || 0) * 100, 0) +
          "%"
        : "-",
    ],
    [
      "过网高度",
      s && s.netZ !== null && s.netZ !== undefined
        ? fmt(s.netZ) + "m（网高1.524，余量" + fmt(s.netZ - COURT.netH) + "m）"
        : "-",
    ],
    [
      "失误/得分原因",
      (s && s.fault ? (s.fault === "net" ? "下网" : "出界") : "无") + " · " + gameState.lastPointReason,
    ],
    ["恢复时间", "你 " + fmt(player.recover) + "s · AI " + fmt(cpu.recover) + "s"],
    [
      "身高/击球点",
      "你" +
        fmt(motionConfig.params.playerHeight) +
        "m 站立击球点" +
        fmt(reachOf(player)) +
        "m · AI" +
        fmt(motionConfig.params.aiHeight) +
        "m 站立" +
        fmt(reachOf(cpu)) +
        "m（高个杀/截强、低手位吃亏）",
    ],
    [
      "正反手/重心",
      "预计接触你" +
        (gameState.shot && gameState.shot.hitter === "cpu"
          ? (predictedHand(player, true) || "-") + "位 "
          : "-") +
        " · 重心" +
        fmt(player.balance) +
        " 速度" +
        fmt(Math.sqrt(player.vx * player.vx + player.vy * player.vy), 1) +
        "m/s(常速" +
        fmt(motionConfig.params.playerSpeed, 1) +
        "/跳跃加速" +
        fmt(motionConfig.params.playerSpeed * TUNING.hopMult, 1) +
        ") · AI重心" +
        fmt(cpu.balance),
    ],
    [
      "比例尺",
      "海星" +
        fmt(motionConfig.params.playerHeight) +
        "m 网1.524m(头顶以下) 圆润胖身体 拍约0.675m 场13.40×5.18m · 真3D同一空间",
    ],
    [
      "视角",
      (function () {
        var ci = camInfo();
        return (
          "高" +
          fmt(ci.height, 1) +
          "m 俯仰" +
          fmt(ci.pitch, 1) +
          "° 距离" +
          fmt(ci.dist, 1) +
          "m 宽度" +
          fmt(ci.width) +
          " 偏移" +
          fmt(ci.camX) +
          "m · 远底线" +
          fmt(ci.farBasePct, 0) +
          "%H 网带" +
          fmt(ci.tapePct, 0) +
          "%H 近底线" +
          fmt(ci.nearBasePct, 0) +
          "%H · 近角占半宽" +
          fmt(ci.nearCornerXPct, 0) +
          "% · 四角" +
          (ci.cornersIn ? "在框内" : "出框") +
          " · 近端球员" +
          fmt(ci.nearPlayerPct, 0) +
          "%H/远端" +
          fmt(ci.farPlayerPct, 0) +
          "%H"
        );
      })(),
    ],
    [
      "帧时间定位",
      Math.round(gameState.fps) +
        "fps · 更新" +
        fmt(frameTiming.updateMs, 2) +
        "ms + HUD" +
        fmt(frameTiming.hudMs, 2) +
        "ms + 渲染" +
        fmt(frameTiming.drawMs, 2) +
        "ms · drawCall " +
        (frameTiming.drawCalls || "-") +
        " · 三角面" +
        (frameTiming.triangles || "-") +
        " · 峰值" +
        fmt(frameTiming.maxMs, 1) +
        "ms · 长帧(>25ms)" +
        frameTiming.longFrames +
        "/" +
        frameTiming.frames +
        " · " +
        gameState.timeScale +
        "x" +
        (gameState.paused ? " · 已暂停" : ""),
    ],
    [
      "重心",
      "你" +
        fmt(player.balance) +
        " · AI" +
        fmt(cpu.balance) +
        "（跑急/急变向下降，慢下来恢复；影响击球质量）",
    ],
  ];
  el.infoGrid.innerHTML = rows
    .map(function (r) {
      return '<div><span class="k">' + r[0] + '：</span><span class="v">' + r[1] + "</span></div>";
    })
    .join("");
}

export { refreshInfo };
