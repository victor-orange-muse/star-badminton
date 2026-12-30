import { COURT, motionConfig, speedKmhOf } from "./config/defaults.js";
import { SHOT_DEFS, SHOT_SPEED_CAP } from "./config/shotTypes.js";
import { classifyContact, contextOf, flatDepth33 } from "./contact.js";
import { clamp, dist2, lerp, rand, randn, sstep } from "./math.js";
import {
  ORIGIN_DEPTH,
  chopDropKmhFor,
  netKillKmhFor,
  netKillNetTargetFor,
  powerOffsetSigma,
  smashKmhFor,
  smashNetTargetFor,
  softPressKmhFor,
} from "./physics/targets.js";
import { ball, gameState, netDuel } from "./state.js";

/* ============ 斗网物理模型（预制分级，玩家/AI 同一套） ============
   网前这一拍能不能细腻、会不会下网、挑球到不到位，不看斗了几拍，
   只看四个真实量：接触高度、接触点离网距离、来球贴网程度、控球余量。
   - 接触点离网 0.7-1.4m + 高过网带：最适合细腻小球/滚网；
   - 贴网根（<0.5m）又低（<网带）：搓不起来，强放下网/回高，挑球也
     很难挑深（要陡挑、弧顶更高、落点让一截）；
   - 离网远（>1.8m）伸拍够球：放小球要送一程，质量打折，但挑球
     有发力空间、到位反而稳。
   输出 quality 0..1 + danger 0绿/1黄/2红 + 下网/回高概率 + 滚网
   概率 + 挑球深度让步 liftShort（米）。危险牌、落点圈、失误、AI
   选球全部读这一份，不再各算各的。 */
function netModelOf(contact, sit, opts) {
  opts = opts || {};
  sit = sit || {};
  var cs = contact.score !== undefined ? contact.score : 0.66;
  var z = contact.z !== undefined ? contact.z : 1.35;
  var rel = contact.rel || 0;
  var contactDepth =
    opts.contactDepth !== undefined && opts.contactDepth !== null
      ? opts.contactDepth
      : clamp((sit.depth !== undefined ? sit.depth : 1.45) - rel, 0.12, 3.4); // 接触点离网距离（站位深-身前量）
  var control = sit.control !== undefined ? sit.control : 0.7;
  var inQ = sit.incomingNetQuality;
  var heightF = sstep(0.55, 1.62, z); // 高过网带(1.524)才有搓/勾的空间，网带以下只能托
  var distF =
    contactDepth < 0.7
      ? lerp(0.55, 1, sstep(0.25, 0.7, contactDepth))
      : contactDepth <= 1.45
        ? 1
        : lerp(1, 0.62, sstep(1.45, 2.6, contactDepth)); // 离网太近没摆幅、太远伸拍送球
  var tightIn = sit.incomingNetRoll ? 1 : inQ !== null && inQ !== undefined ? sstep(0.55, 0.92, inQ) : 0; // 来球越贴越难处理
  var quality = clamp(
    0.4 * cs +
      0.24 * heightF +
      0.16 * distF +
      0.2 * control +
      (sit.incomingNetHigh ? 0.14 : 0) -
      tightIn * 0.13 -
      (opts.crossNet ? 0.06 : 0) -
      (rel < -0.1 ? 0.06 : 0) -
      0,
    0.02,
    1,
  );
  var danger = quality >= 0.7 ? 0 : quality >= 0.5 ? 1 : 2;
  if (z < 0.85 && contactDepth < 0.6)
    danger = 2; // 贴网根低点：不管分数，物理上就是红区
  else if (z < 1.05 && tightIn > 0.6 && danger < 1) danger = 1;
  /* 挑球到位：离网越近、接触越低，越挑不深。正常网前(1.2m/1.1m高)
   让步≈0 必到位；贴网根低点(0.4m/0.6m)让步约0.8m，落中后场可抓
   但弧顶更高买时间；离网远(>1.6m)有摆幅，让步归零。爽快口径：
   让步只在真贴真低时出现，不搞随机不到位。 */
  var closeF = clamp((1.05 - contactDepth) / 0.85, 0, 1);
  var lowF = clamp((1.3 - z) / 0.95, 0, 1);
  var liftShort = clamp(
    closeF * lowF * 1.05 + tightIn * closeF * lowF * 0.25 - (quality - 0.55) * 0.22,
    0,
    1.05,
  );
  var liftPeakAdd = closeF * lowF * 0.45; // 贴网低点陡挑：弧顶先抬够再谈深度
  /* 下网/回高只看质量分级：绿几乎不失误，黄小概率，红才明显。
   滚网是细腻小球的奖励：质量够好、瞄得够贴才有机会擦网带滚过去
   落网根；质量不够还硬贴，滚网变成挂网（rollFail 并入下网）。 */
  var netFaultP =
    danger === 0 ? 0.0015 : danger === 1 ? 0.01 + (0.7 - quality) * 0.045 : 0.032 + (0.5 - quality) * 0.14;
  var highP =
    danger === 0 ? 0.006 : danger === 1 ? 0.03 + (0.7 - quality) * 0.1 : 0.095 + (0.5 - quality) * 0.22;
  var rollP = quality >= 0.72 ? clamp((quality - 0.72) * 0.38, 0, 0.1) * (opts.crossNet ? 0.55 : 1) : 0;
  var rollFailP = danger === 2 ? 0.018 : danger === 1 ? 0.006 : 0.001;
  return {
    quality: quality,
    danger: danger,
    contactDepth: contactDepth,
    heightF: heightF,
    distF: distF,
    tightIn: tightIn,
    liftShort: liftShort,
    liftPeakAdd: liftPeakAdd,
    netFaultP: clamp(netFaultP, 0.001, 0.12),
    highP: clamp(highP, 0.004, 0.24),
    rollP: rollP,
    rollFailP: rollFailP,
    label: danger === 2 ? "红区" : danger === 1 ? "黄区" : "绿区",
  };
}
/* 意图解析：按键是意图，击球点是上限。返回实际球种+原因+蓄力上限。
   平高球【只能】由点按Z 在中后场身前高点抢球时触发（canFlat），长按Z=高远，
   身后/低点/迟到点按Z 也只能防守高远。网前点按Z=推球、长按Z=挑球、点按X=勾对角、长按X=放小球。
   C 键任何身位都【不打平高】：高点身前=杀、身后高点=点杀封顶、低手位/过顶迟到=抽球过渡
   （后场没有推球，只有平抽/高抽；推球只发生在网前/中前场）、近网高点=扑球、低点=推球，无跳跃机制。X 永远吊球/小球。 */
function resolveShotIntent(key, actor, isPlayer, contact, incoming, opts) {
  opts = opts || {};
  var cls = classifyContact(actor, contact, incoming, { forPlayer: !!isPlayer, ctx: opts.ctx });
  var ctxName = opts.ctx || contextOf(actor); // 按键瞬间锁定站位区（中场缓冲带内不翻面）
  /* 后场吊球不误判斗网：站位区按「接触点离网距离」复核，不只看按键
   那一刻站哪。提前在网前按了 X、退到后场才接触（接触点离网≥2.85m）
   ——这就是后场吊球/软压，绝不判成斗网小球；反过来后场按 X 冲到
   网前贴网接触（≤1.55m）就是网前球。1.55-2.85m 中场带保持按键
   锁定，不来回翻。 */
  var contactDepth = clamp(Math.abs(actor.y || 0) - (contact.rel || 0), 0, 6.7);
  if (contactDepth >= 2.85) ctxName = "back";
  else if (contactDepth <= 1.55 && key === "x") ctxName = "net";
  else if (contactDepth <= 1.55 && key === "z" && !(cls.canFlat && opts.zMode !== "long")) ctxName = "net"; // 中场高点点按Z=平高，不被斗网站位复核吞成推球；低点/长按才算网前推挑
  var lane = opts.lane || 0;
  var crossNet =
    ctxName === "net" && key === "x" && lane !== 0 && Math.sign(lane) !== Math.sign(ball.x || lane); // 网前X方向选对侧=勾（挡远网/小球都可勾）；没选方向不自动勾，轻点默认直线挡远网
  /* C 扑压优先于站位区：站位深2.45-3.05m按旧分界算"后场"，旧版 C 只能
   进蓄力杀/抽，中前场高点永远扑不了。几何够扑且接触不算太高(太高是
   中场杀球的活)时，C 直接扑压，不看 ctx。 */
  if (key === "c" && cls.canNetKill && (ctxName === "net" || contact.z < 2.28))
    return { type: "netKill", reason: "网前高点扑压", cls: cls, intercept: true, capCharge: 0 };
  if (key === "z" && cls.canFlat && opts.zMode !== "long" && Math.abs(actor.y || 0) > 1.95)
    return {
      type: "flatClear",
      reason: contact.hand === "反手" ? "反手平高" : cls.intercept ? "拦截续压平高" : "抢点平高",
      cls: cls,
      intercept: cls.intercept,
    }; // 中场高点平高优先于站位区
  if (ctxName === "back") {
    if (key === "z") {
      if (cls.canFlat && opts.zMode !== "long")
        return {
          type: "flatClear",
          reason: contact.hand === "反手" ? "反手平高" : cls.intercept ? "拦截续压平高" : "抢点平高",
          cls: cls,
          intercept: cls.intercept,
        };
      if (cls.canFlat && opts.zMode === "long")
        return { type: "clear", reason: "高远买回位", cls: cls, intercept: false };
      return {
        type: "clear",
        reason: cls.flatBlocked
          ? "受压改高远买回位"
          : contact.hand === "反手"
            ? "反手高远过渡"
            : cls.overTopLate
              ? "过顶迟到防守高远"
              : contact.posture && contact.posture !== "正位"
                ? contact.posture + "高远过渡"
                : cls.low
                  ? "低点防守高远"
                  : "防守高远",
        cls: cls,
        intercept: false,
      };
    }
    if (key === "x") {
      if (cls.sit.pressure >= 0.62 && cls.depth <= 4.6 && contact.z < 1.7)
        return { type: "push", reason: "挡远网借力", cls: cls, intercept: false, block: true }; // 中场挡杀/挡抽：借来球速度挡到中场，不贴网送扑
      if (cls.low || cls.overTopLate)
        return { type: "drop", reason: "被动过渡吊", cls: cls, intercept: false, dropVariant: "slow" };
      var dv = opts.dropVariant === "fast" ? "fast" : "slow";
      return {
        type: "drop",
        reason: cls.intercept
          ? dv === "fast"
            ? "拦截软压"
            : "拦截慢吊"
          : contact.posture && contact.posture !== "正位"
            ? contact.posture + "吊球过渡"
            : dv === "fast"
              ? "软压压中场·限制回球"
              : "慢吊降节奏",
        cls: cls,
        intercept: cls.intercept,
        dropVariant: dv,
      };
    }
    // key c：身位不够就是抽球（平抽/高抽由击球点高度定），反手同样抽球不杀
    if (contact.hand === "反手")
      return {
        type: "drive",
        reason: contact.z >= 1.35 ? "反手平抽过渡" : "反手高抽过渡",
        cls: cls,
        intercept: false,
        capCharge: 0,
      };
    if (cls.low || cls.overTopLate || contact.z < 1.35)
      return {
        type: "drive",
        reason: cls.overTopLate ? "过顶迟到抽球过渡" : "低手位抽球·不能杀",
        cls: cls,
        intercept: false,
        capCharge: 0,
      };
    if (cls.canPoint)
      return {
        type: "smash",
        reason: "身后点杀",
        cls: cls,
        intercept: false,
        capCharge: 0.35,
        smashCap: "point",
      };
    if (cls.canSmash)
      return {
        type: "smash",
        reason: cls.intercept ? "抢点杀" : cls.canHeavy ? "高点身前主动杀" : "中点半杀",
        cls: cls,
        intercept: cls.intercept,
        capCharge: cls.canHeavy ? 1 : 0.78,
        smashCap: cls.canHeavy ? null : "half",
      };
    return {
      type: "drive",
      reason:
        contact.posture && contact.posture !== "正位"
          ? contact.posture + "抽球过渡"
          : cls.sit.opp < 0.34
            ? "受压抽球过渡"
            : "身位不够抽球过渡",
      cls: cls,
      intercept: false,
      capCharge: 0,
    };
  }
  // 近网
  var blockDef = cls.sit.pressure >= 0.58; // 对面来球快（杀/抽/平高）：挡网天然挡远，借力不贴网
  if (key === "z") {
    if (opts.zMode === "long") {
      var lm = netModelOf(contact, cls.sit, { contactDepth: contactDepth });
      return {
        type: "lift",
        reason:
          lm.liftShort > 0.45
            ? "贴网低点陡挑·深度让步"
            : netDuel.streak >= 2
              ? "斗网脱离挑深拉开"
              : cls.low
                ? "低点挑球解围"
                : "挑球压底线",
        cls: cls,
        intercept: false,
        netModel: lm,
      };
    }
    if (blockDef)
      return { type: "push", reason: "挡远网借力", cls: cls, intercept: false, capCharge: 0, block: true };
    return {
      type: "push",
      reason: contact.z >= 1.55 ? "推球压后场" : "推挑回高",
      cls: cls,
      intercept: cls.intercept,
      capCharge: 0,
    };
  }
  if (key === "x") {
    if (blockDef && opts.dropVariant !== "slow")
      return { type: "push", reason: "挡远网借力", cls: cls, intercept: false, capCharge: 0, block: true }; // 快球到网前轻点：借力挡远
    if (opts.dropVariant === "slow") {
      var nm = netModelOf(contact, cls.sit, { crossNet: crossNet, contactDepth: contactDepth });
      return {
        type: "net",
        reason: crossNet
          ? "勾对角细腻小球"
          : nm.danger === 2
            ? "细腻小球·红区危险"
            : nm.danger === 1
              ? "细腻小球·黄区"
              : "细腻小球控网",
        cls: cls,
        intercept: false,
        crossNet: crossNet,
        netModel: nm,
      };
    }
    /* 网前 X 轻点=挡远网：平快、落点靠后（发球线后），对面很难再搓
   回来，大概率只能推球/挑球——自己跟进网前抓推。想斗细腻小球
   就长按 X。方向选对侧=勾挡远网。 */
    return {
      type: "push",
      reason: crossNet ? "勾挡远网逼推" : "挡远网逼推·跟进抓推",
      cls: cls,
      intercept: false,
      capCharge: 0,
      farBlock: true,
      crossNet: crossNet,
    };
  }
  if (cls.canNetKill)
    return { type: "netKill", reason: "网前高点扑球", cls: cls, intercept: true, capCharge: 0 };
  if (blockDef)
    return { type: "push", reason: "挡远网借力", cls: cls, intercept: false, capCharge: 0, block: true };
  if (contact.z >= 1.55 && contact.rel >= 0)
    return { type: "push", reason: "网前推球压后场", cls: cls, intercept: cls.intercept, capCharge: 0 };
  return { type: "push", reason: "网前低点推挑回高", cls: cls, intercept: false, capCharge: 0 };
}
function flightTimeEst(type, pace, range) {
  var def = SHOT_DEFS[type] || {};
  var nominalRange = (ORIGIN_DEPTH[type] || 4.5) + (def.depth || 4.5);
  var baseDur =
    type === "clear"
      ? motionConfig.params.clearDur
      : type === "flatClear"
        ? motionConfig.params.flatDur
        : type === "lift"
          ? motionConfig.params.liftDur
          : def.dur || 1; // 高远/平高/挑球按节奏滑杆估飞行（新弧顶自然飞行2.01/1.50/2.44s，实战飞行1.92/1.06/2.32s，挑球只轻压保初速不破格），AI 选球不拿旧时长算账
  return baseDur * Math.pow(Math.max(0.4, range) / nominalRange, 0.35); // 名义飞行随距离缩放，实测以积分轨迹为准
}
// Use the velocity at contact, not the smash launch speed. All degrees of
// pressure are continuous. A late arrival affects control even with room to swing.
function space355(c, sit, net, type, cross) {
  const d = c.save35,
    fore = c.handDetail === "正手",
    lift = type === "lift";
  const z = c.z ?? 1.3,
    rel = c.rel ?? 0.4,
    dx = Math.abs(c.dx || 0);
  const kmh = sit.incomingKmh || 0;
  const fast = sstep(35, 108, kmh);
  const low = sstep(0.69, 0.14, z);
  const jam = (1 - sstep(0.12, 0.54, dx)) * (1 - sstep(0.03, 0.47, rel));
  const side = sstep(1.02, 1.83, dx);
  const late = sstep(-0.13, -1.05, rel);
  const shortTime = d ? sstep(0.065, -0.128, d.margin) : 0;
  const body = d ? clamp(0.54 * jam + 0.53 * side + 0.34 * low + 0.53 * late, 0, 1) : 0;
  const speedLoad = d ? clamp(0.27 * fast + 0.45 * shortTime + 0.28 * d.stress, 0, 1) : 0;
  const squeezed = d ? speedLoad * (0.21 + 0.91 * body) + 0.15 * low * side : 0;
  const tight = lift ? Math.min(1, (net?.liftShort || 0) * 0.86) : 0;
  const lowScoop = lift ? sstep(0.42, 0.095, z) * (0.42 + 0.31 * side + 0.26 * late) : 0;
  const overhead = !lift
    ? Math.max(
        0.74 * late + 0.23 * side,
        sstep(1.55, 0.58, z) * (0.37 + 0.34 * side + 0.28 * late),
        c.wing34?.deep ? 0.82 * (1 - sstep(0.24, 0.79, c.wing34.prep)) : 0,
      )
    : 0;
  const loss = clamp(
    Math.max(tight, lowScoop, overhead, squeezed) * (fore ? 0.91 : 1) * (cross ? 1.09 : 1),
    0,
    1,
  );
  const wild = clamp(
    0.52 * (1 - (c.score ?? 0.65)) +
      0.24 * (1 - (c.balance ?? 1)) +
      0.16 * sstep(1.1, 5.4, c.speed || 0) +
      0.24 * (d?.stress || 0) +
      0.18 * (1 - (sit.control ?? 0.7)) +
      0.16 * side,
    0,
    1,
  );
  const cause =
    loss < 0.17
      ? "有空间发力"
      : tight >= Math.max(lowScoop, overhead, squeezed)
        ? "贴网低点"
        : squeezed >= Math.max(overhead, lowScoop)
          ? jam > 0.48
            ? "追身挤拍"
            : side > 0.38
              ? "伸拍接杀"
              : low > 0.55
                ? "低点接杀"
                : "来球压缩挥拍时间"
          : lowScoop >= overhead
            ? "低点捞球"
            : c.wing34?.deep
              ? "反手伸拍"
              : late > 0.28
                ? "击球点靠后"
                : "低点过渡";
  return { loss, wild, cause, kmh: Math.round(kmh), fast, body, low, shortTime };
}
function computeShot(hitter, type, contact, dirLane, charge, opts) {
  opts = opts || {};
  var intercept = !!opts.intercept;
  var def = SHOT_DEFS[type];
  var q = contact.quality,
    cs = contact.score;
  if (opts.capCharge !== undefined && opts.capCharge !== null) charge = Math.min(charge || 0, opts.capCharge);
  /* 局面（主动/压力/控球）：实战由 resolve/cpuHit 传入，统计采样可显式给；
   没给时按接触质量合成中性局面，保证旧采样口径不崩。 */
  var sit = opts.situation || {
    opp: clamp(0.25 + cs * 0.65, 0, 1),
    pressure: opts.incomingType === "smash" ? 0.85 : opts.incomingType === "drive" ? 0.7 : 0.35,
    control: clamp(0.85 - Math.max(0, opts.netStreak || 0) * 0.14 - (contact.z < 1.0 ? 0.25 : 0), 0.05, 1),
    tier: cs >= 0.72 ? "主动" : cs >= 0.44 ? "均势" : "受压",
    incomingType: opts.incomingType || null,
    incomingKmh: opts.incomingSpeedKmh || 45,
    tight: 0,
    streak: opts.netStreak || 0,
  };
  var opp = sit.opp,
    pressure = sit.pressure,
    control = sit.control;
  var netPressure = Math.max(0, opts.netStreak !== undefined ? opts.netStreak : sit.streak || 0); // 斗网拍数对小球/挑球都算
  var netQuality = null; // 斗网质量（type=net 时算）：失误/回高/危险牌都只看它，不看拍数
  var netModel =
    type === "net" || type === "lift" || (type === "push" && (opts.farBlock || opts.block))
      ? opts.netModel ||
        netModelOf(contact, sit, { crossNet: !!opts.crossNet, contactDepth: opts.contactDepth })
      : null; // 斗网物理模型：接触高×离网距×来球贴网×控球余量
  var netRoll = false,
    rollFail = false; // 滚网：细腻小球擦网带滚过去落网根；rollFail=滚网挂住不过
  var qFactor = q === "perfect" ? 0.55 : q === "good" ? 1 : 1.3; // 弱接触散布放大1.55→1.30
  var posturePower = contact.posturePower === undefined ? 1 : contact.posturePower,
    postureWeak = 1 - posturePower; // 侧身发力系数：正位1→身后侧身拉满约0.52，全球种共用
  const wing = contact.wing34,
    bh = wing?.deep,
    poised = bh && wing.prep >= 0.66;
  var passive =
    (!poised && contact.rel < -0.32) ||
    posturePower < 0.68 ||
    contact.z < (type === "net" || type === "push" || type === "lift" ? 0.55 : 1.0) ||
    cs < 0.34 ||
    opp < 0.26; // 被动判定收紧：普通受压不算被动；侧身拉满算被动过渡
  /* 受压系数（爽快优先版）：小程序不硬核拟真，不到位失误频率再压一档——
   strainF 只在 opp<0.34 的真受迫区才出现且封顶0.65（旧opp<0.46封顶1），
   弱接触的短球/回高惩罚随之整体打折；均势/普通受压基本打到位，
   多拍靠拉吊拉开站位分胜负，不靠送不到位失误。 */
  var strainF = clamp((0.34 - opp) / 0.34, 0, 1) * 0.65;
  var proDeep = 0,
    extremeF = 0,
    powerF = 0; // 职业被动深球又高又深、失误偏出界，极端才不到位；powerF=发力程度，发力足失误同样偏出界不偏半场/下网
  var smashClass = null,
    smashPower = null,
    smashContact = null,
    smashVertical = false; // 杀速连续量（见下方公式），档位名只做标签
  var laneTargetX = dirLane === 0 ? rand(-0.3, 0.3) : dirLane * (def.laneX + rand(-0.12, 0.12));

  var depth = def.depth + rand(-(def.jitter || 0.12), def.jitter || 0.12),
    peak = def.peak;
  var DUR_PARAM = {
    clear: "clearDur",
    flatClear: "flatDur",
    drop: "dropDur",
    lift: "liftDur",
    net: "netDur",
    push: "pushDur",
    drive: "driveDur",
  }; // 杀球无节奏滑杆：飞行由杀速+过网反解输出
  var durNom =
    DUR_PARAM[type] && motionConfig.params[DUR_PARAM[type]] ? motionConfig.params[DUR_PARAM[type]] : def.dur;
  var pace = def.pace || 10; // 名义初速(m/s)估计；弧球/网前球实际初速由落点+弧顶/过网反解，杀球按连续公式
  var netTarget = def.netTarget || null;
  var apexTarget = def.mode === "apex" ? def.peak : null;
  var apexDepth = def.apexDepth || null;
  var durTarget = durNom;
  var durRef = def.dur; // 变体名义飞行(推挑/高抽形状不同)，引擎 λ=durRef/durTarget
  var variant = null;
  var recover = def.recover;
  var stun = 0,
    balanceCost = 0; // 重杀/跳杀硬直与重心代价（见 smash 分支）
  var netHigh = false,
    punishable = false;
  if (type === "smash") {
    /* 杀速 = 蓄力 × 机会 × 起跳方式（玩家/AI 同一公式）：
   原始力量 = 52% 蓄力 + 48% 击球点，力量上限由局面 opp 决定
   （0.16 + 0.92×opp^1.4）。站立/方向弹跳杀速稍砍：满格约400；
   到位垂直起跳55cm更快：同力量+30-40，满格约432。均势满蓄约
   320-350，受压约265-290，被动约215-250。出手角由预制网格按
   过网目标给出，落点/飞行/衰减全是阻力方程输出。 */
    var chargeEff = clamp(charge || 0, 0, 1);
    smashVertical = contact.jumpKind === "smash" && (contact.jumpH || 0) >= 0.2;
    var smashDirectional = contact.jumpKind === "hop" && (contact.jumpH || 0) > 0.12; // 带方向跳杀：横移动量落地，硬直比垂直跳杀更大
    var heightF = clamp((contact.z - 1.82) / 0.98, 0, 1); // 击球点越高越能发力，55cm垂直起跳约2.80m接触满格
    var frontF =
      contact.rel < 0
        ? clamp(1 + contact.rel / 0.65, 0, 1) * 0.55
        : clamp(1 - Math.abs(contact.rel - 0.38) / 0.9, 0.3, 1); // 身前约0.38m最顺手
    var balanceF = clamp(contact.balance === undefined ? 0.85 : contact.balance, 0.45, 1);
    var timingAdj =
      contact.timing === "完美" || contact.timing === "完美时机"
        ? 0.05
        : contact.timing === "早抢"
          ? 0.02
          : contact.timing === "晚"
            ? -0.09
            : 0;
    smashContact = clamp(
      cs * 0.46 +
        heightF * 0.22 +
        frontF * 0.14 +
        balanceF * 0.06 +
        timingAdj +
        (intercept ? 0.03 : 0) +
        opp * 0.12,
      0,
      1,
    );
    var powerCap = opts.smashCap === "point" ? 0.52 : opts.smashCap === "half" ? 0.88 : 1;
    powerCap = Math.min(powerCap, 0.16 + 0.92 * Math.pow(opp, 1.4)); // 机会上限：局面不好发不上力
    powerCap *= Math.pow(posturePower, 0.8); // 侧身杀发力打折：侧身0.8→上限×0.84，身后侧身0.55→×0.62
    if (passive) powerCap = Math.min(powerCap, contact.rel < -0.32 || contact.z < 1.35 ? 0.24 : 0.4); // 深高远身后硬杀发不上力
    if (
      (sit.incomingType === "lift" || sit.incomingType === "clear") &&
      (sit.incomingDepth || 0) > 5.9 &&
      !intercept &&
      !(contact.z >= 2.48 && contact.rel >= 0.03)
    )
      powerCap *= 0.88; // 好挑把人拉到底线：退到底硬杀先掉两成力，软压/拉吊才是正解；挑短了才轮到重杀
    // Either side can snap a short smash without winding up. Contact caps still apply.
    var snapPower = 0.16 + 0.84 * Math.pow(chargeEff, 0.85);
    // Use V28 effort only for recovery, not for initial shuttle speed.
    var effort28 = clamp(0.52 * snapPower + 0.48 * smashContact, 0, powerCap);
    var strike29 = clamp(0.52 + 0.48 * smashContact, 0, powerCap);
    smashPower = strike29 * (0.87 + 0.13 * chargeEff);
    var smashKmh = smashKmhFor(smashPower, smashVertical);
    if (contact.sweet30 && !passive) smashKmh = Math.min(smashVertical ? 462 : 430, smashKmh * 1.035);
    if (bh) smashKmh = Math.min(smashKmh, 148 + 155 * wing.prep);
    if (contact.handDetail === "极限头顶") smashKmh *= 0.93;
    pace = smashKmh / 3.6;
    /* 预期落深（统计/AI估算用，实战落点由轨迹回写）：站位越深落得越深，
   接触越高下压越陡落得越浅，力量越大越深。垂直起跳落点浅而尖，
   站立重杀落点深而沉，点杀最浅。 */
    var sitDepth = clamp((sit.depth !== undefined ? sit.depth : 4.4) - contact.rel, 2.2, 6.6); // 接触点深度=站位深-身前量
    depth = clamp(
      2.95 +
        effort28 * 1.05 +
        Math.max(0, sitDepth - 3.6) * 0.45 -
        Math.max(0, contact.z - 2.55) * 0.8 -
        (opts.smashCap === "point" ? 0.35 : 0),
      2.55,
      5.05,
    );
    recover = lerp(0.38, 1.0, effort28) + (smashDirectional ? 0.2 : smashVertical ? 0.06 : 0); // 越重恢复越慢；带方向跳杀落地要刹横移动量最慢，垂直原地起落只加一点
    netTarget = opts.smashCap === "point" ? 1.56 : smashNetTargetFor(smashPower, smashVertical); // 点杀更贴网更尖；力量小过网更高更飘
    if (passive || opp < 0.45) netTarget = Math.max(netTarget, 1.7);
    durTarget = lerp(0.58, smashVertical ? 0.26 : 0.36, smashPower); // 估计值，实测飞行由积分输出
    var recoverySpeed27 = 156 + 165 * Math.pow(effort28, 1.06) + (smashVertical ? 16 + 17 * effort28 : 0);
    smashClass = passive
      ? "passive"
      : opts.smashCap === "point" || chargeEff < 0.28
        ? "point"
        : recoverySpeed27 >= 278
          ? "heavy"
          : recoverySpeed27 >= 228
            ? "half"
            : "point";
    /* 重心用硬直模拟（玩家/AI 通用），强度要可感：点杀几乎不掉重心；
   半杀明显硬直；重杀、跳杀（尤其后场跳杀）硬直最长，落地后移速
   只剩16%、不能起跳、重心恢复慢，对手挡回来就是仓促球。 */
    /* 硬直按落地动量算，不按跳高算：垂直起跳原地起落、双脚落稳，硬直小；
   带方向跳带着横移动量落地要刹车找回重心，硬直明显更大（后场带方向
   重杀最长约0.56s）。旧版反了：垂直跳硬直最大。 */
    if (smashClass === "point") {
      stun = smashDirectional ? 0.16 : smashVertical ? 0.08 : 0.06;
      balanceCost = stun * 0.7;
    } // 站立/垂直点杀几乎不掉重心
    else if (smashClass === "half") {
      stun = 0.24 + (smashDirectional ? 0.12 : smashVertical ? 0.02 : 0);
      balanceCost = 0.18 + (smashDirectional ? 0.1 : 0);
    } else if (smashClass === "heavy") {
      stun =
        0.4 +
        (smashDirectional ? 0.16 : smashVertical ? 0.04 : 0) +
        (smashDirectional && sitDepth > 5.0 ? 0.06 : 0);
      balanceCost = 0.36 + (smashDirectional ? 0.14 : smashVertical ? 0.04 : 0);
    } else {
      stun = 0.16;
      balanceCost = 0.16;
    } // 被动杀发力不完整，硬直小但站位本来就差
    /* 发力足失误方向：打高了出界，不打半场、不下网。力量越大过网目标
   随机上偏越多（轨迹更平、落点更深冲出界），横向散布同步放大
   （见下方 sigma），下网率反降。被动杀发力不足，不吃这条。 */
    powerF = sstep(0.45, 0.92, smashPower) * (passive ? 0.35 : 1); // 职业杀球失误率11-13%（2025丹麦公开赛决赛乔纳坦/石宇奇，70-76%杀球被挡回）：半杀以上就开始吃攻线失误，满格重杀失误约一成，主要是出界
    if (powerF > 0) {
      netTarget += (Math.abs(randn()) * 0.014 + rand(0, 0.006)) * powerF;
      depth += powerF * 0.2;
      laneTargetX += (laneTargetX < 0 ? -1 : 1) * powerF * 0.16;
    } // 发力杀瞄更贴边线，失误打偏出界（统一k后过网抬高对落深更敏感，随机抬高减半防重杀系统性出界）
    peak = 0;
    apexTarget = null;
    if (q === "weak") netTarget += 0.03;
  }
  if (type === "clear" || type === "lift") {
    /* 职业被动球逻辑（玩家/AI 通用）：被动不等于不到位。普通被动时
   宁可挑得非常高、瞄得更深买回位，失误方向主要是挑出界（见下方
   非对称散布）；只有极端情况——opp 极低、贴网极低点、身后极远、
   斗网控球耗尽或重心崩了——才真挑短被抓。 */
    var strain = strainF; // 受压程度 0..1（与全模型同一系数）
    var duelLift =
      type === "lift" ? clamp(netPressure * 0.16 + (sit.tight || 0) * 0.3 + (1 - control) * 0.45, 0, 1) : 0;
    extremeF =
      clamp(
        Math.max(
          sstep(0.1, 0.02, opp),
          (type === "lift" ? sstep(0.42, 0.22, contact.z) : sstep(0.8, 0.5, contact.z)) * 0.92,
          sstep(-0.95, -1.25, contact.rel),
          type === "lift" ? sstep(0.14, 0.04, control) * (netPressure >= 3 ? 1 : 0.55) : 0,
          sstep(0.32, 0.2, contact.balance === undefined ? 1 : contact.balance),
        ),
        0,
        1,
      ) * 0.72; // 极端门槛大幅收紧+幅度×0.72（爽快优先）：真极端救球才短一截，普通被动高挑深挑必到位
    proDeep = strain * (1 - extremeF * 0.65); // 非极端受压越狠，越往深/出界方向偏
    if (q === "perfect") {
      depth = 6.42;
      peak = type === "clear" ? 6.82 : 8.72;
      apexDepth = type === "clear" ? 2.6 : 4.0;
    } // 完美球略平略快：高远6.82m/挑球8.72m，仍是三档弧顶量级
    else if (q === "weak") {
      if (type === "clear") {
        depth = 6.3;
        peak = 7.3;
        apexDepth = 2.55;
      } // 弱高远：弧顶7.30m更高更慢，但仍压底线，不落中后场送抓
      else {
        depth = 6.32;
        peak = 9.18;
        apexDepth = 4.0;
      } // 弱挑：弧顶9.18m先抬够，仍挑深（旧9.35+快节奏把初速顶上260+，已收）
    } else {
      depth = Math.max(depth, 6.34);
    } // 好球：高远弧顶7.0m / 挑球9.0m（物理反解，弧顶位置是输出，节奏由 λ 压回滑杆值）
    depth += strain * 0.1 + duelLift * 0.06; // 受压/斗网脱离：瞄更深，宁出界不短；但职业被动挑出界是小概率（每100拍总失误4-9个），瞄深幅度收一半，旧版被动挑22%出界太夸张
    peak += strain * (type === "clear" ? 0.6 : 0.45) + duelLift * 0.18; // 被动弧顶再抬：高远冲7.3-7.6m、挑球封顶9.38m（旧冲9.85m+低点陡挑初速破300，已收）
    durTarget *= 1 + strain * 0.09 + duelLift * 0.04;
    if (type === "lift" && netModel) {
      depth -= netModel.liftShort;
      peak += netModel.liftPeakAdd;
      durTarget *= 1 + netModel.liftShort * 0.05;
      if (netModel.liftShort > 0.55) punishable = true;
    } // 高弧慢落，买回位时间
    depth -= extremeF * 1.1; // 真极端才短一截（配合extremeF×0.72，最大短约0.8m，旧版最大1.45m）
    peak = Math.max(peak - extremeF * 0.75, type === "clear" ? 6.85 : 8.45); // 极端也先保高度（高远≥6.85m/挑球≥8.45m），只是深度保不住
    if (extremeF > 0.55) punishable = true;
    apexTarget = peak;
    if (contact.rel < -0.32) {
      depth -= (type === "lift" ? 0.04 : 0.1) * (1 - extremeF * 0.5);
      peak += 0.16;
      apexDepth -= 0.2;
      apexTarget = peak;
    } // 身后被动主要涨高度，深度只让一点
    if (postureWeak > 0.03) {
      depth -= postureWeak * 0.55;
      peak += postureWeak * 0.55;
      apexDepth -= postureWeak * 0.25;
      durTarget *= 1 + postureWeak * 0.2;
      apexTarget = peak;
    } // 侧身高远/挑：更高更慢买回位，深度让一截（封底同步下调，见下）
  }
  if (type === "flatClear") {
    /* 平高质量随局面连续变：主动（opp高）才平快压底线；均势边缘勉强平高
   更高更慢、落点缩短，容易被预判截。弱球送拦截。弧顶位置由方程输出。 */
    var flatF = sstep(0.42, 0.88, opp); // 0=勉强平高 1=主动平高（门槛降后勉强档也要有弧线区分）
    depth = lerp(6.12, 6.42, flatF) + rand(-0.07, 0.07); // 均势平高也压到后场，短只在被动/身后
    // V32 主动平高出球前统一减 0.53m。
    peak = lerp(4.72, 4.5, flatF) + rand(-0.05, 0.08) + (q === "perfect" ? -0.06 : q === "weak" ? 0.12 : 0);
    apexDepth = lerp(2.1, 1.98, flatF);
    if (q === "weak") {
      depth = Math.min(depth, lerp(6.28, 6.02, strainF) + rand(-0.06, 0.06));
      peak = Math.max(peak, 4.62);
    } // 弱接触平高弧顶≥4.62m更高更慢但仍压后场，退深接球更容易；不涨成高远
    durTarget *= lerp(1.04, 0.88, flatF); // 主动平高飞约1.06s压底线，勉强档约1.25s给对手读球退深的时间
    apexTarget = peak;
    if (contact.rel < -0.32) {
      depth -= 0.35;
      apexTarget += 0.12;
      peak = apexTarget;
      apexDepth -= 0.3;
    }
    if (postureWeak > 0.03) {
      depth -= postureWeak * 0.45;
      apexTarget += postureWeak * 0.35;
      peak = apexTarget;
      durTarget *= 1 + postureWeak * 0.26;
    } // 侧身平高：更高更慢更短，容易被退深接/截，逼你正位才有真平高
  }
  if (type === "drop") {
    // Explicit modern input selects soft pressure on the ground or a
    // sliced drop at a jumping high point. Depth aim is applied once below.
    const dropF = sstep(.28,.8,opp);
    var fastDrop =
      opts.dropVariant === "fast" && (gameState.lan || hitter === "you" || (opp >= 0.36 && contact.z >= 1.32 && !passive));
    const cutReady38 = contact.jumpH > 0.095 && contact.z >= 2.12 && !wing.deep && contact.rel > -0.52;
    var chopDrop =
      fastDrop &&
      (gameState.lan || hitter === "you"
        ? (opts.plan?.stroke ? opts.plan.slice : !(opts.plan?.deep > 0))
        : cutReady38 || (opp >= 0.48 && (opts.oppBaseDepth || 0) >= 4.75));
    var slice38 = chopDrop && cutReady38;
    variant = chopDrop ? "chopDrop" : fastDrop ? "fastDrop" : "slowDrop";
    if (chopDrop) {
      pace = (chopDropKmhFor(opp, contact.z, q) / 3.6) * (1 - postureWeak * 0.35); // 速度优先同软压，落点方程输出；侧身快吊降速
      netTarget = lerp(1.78, 1.66, dropF); // 比软压贴网、比慢吊平快：过网后失速陡落发球线后
      depth = lerp(2.35, 2.95, dropF); // 预期落深（发球线后），实战轨迹回写
      durTarget = lerp(0.78, 0.68, dropF);
      durRef = 0.72;
      recover = 0.32;
      stun = 0.04 + dropF * 0.04;
      balanceCost = 0.04 + dropF * 0.03;
      powerF = sstep(0.6, 0.92, opp) * 0.35;
      if (q === "weak") {
        netTarget += 0.04;
        if (Math.random() < clamp(0.01 + strainF * 0.22, 0, 1)) punishable = true;
      }
      peak = contact.z;
      apexDepth = -1.9;
    } else if (fastDrop) {
      pace = (softPressKmhFor(opp, contact.z, q) / 3.6) * (1 - postureWeak * 0.35); // 速度优先：初速定、过网定弧线、落点方程输出；侧身软压降速，限制力打折
      netTarget = lerp(1.9, 1.7, dropF); // 弧线高于杀球(1.63-1.70)：太高会被抽、太低就成半杀
      depth = lerp(3.3, 3.85, dropF); // 预期落深（中场限制区），实战轨迹回写
      durTarget = lerp(0.72, 0.62, dropF);
      durRef = 0.66;
      recover = 0.34;
      stun = 0.06 + dropF * 0.06;
      balanceCost = 0.05 + dropF * 0.04; // 软压不掉重心：打完跟进网前抓回球，这正是它比杀球省的地方
      powerF = sstep(0.55, 0.9, opp) * 0.6; // 发力软压失误偏长/偏边，不下网
      if (powerF > 0) laneTargetX += (laneTargetX < 0 ? -1 : 1) * powerF * 0.08;
      if (opp < 0.24) punishable = true; // 真受迫软压弧线高才可被中场抽/截（爽快口径门槛下移）
      if (q === "weak") {
        netTarget += 0.05;
        if (Math.random() < clamp(0.01 + strainF * 0.28, 0, 1)) punishable = true;
      } // 弱软压回高概率减半
      peak = contact.z;
      apexDepth = -1.55;
    } else {
      depth = lerp(1.1, 0.76, dropF) + rand(-0.04, 0.04); // 慢吊贴网落，逼大步上网
      netTarget = lerp(1.92, 1.66, dropF); // 主动慢吊过网1.66留足余量，主动吊不系统性挂网
      durTarget *= lerp(1.14, 1.02, dropF); // 慢吊降节奏，给双方回位
      pace = 13;
      if (opp < 0.16 || (opp < 0.3 && Math.random() < (0.3 - opp) * 0.35)) punishable = true; // 真极端才回高，普通受压/被动慢吊也基本贴网（爽快口径）
      if (q === "perfect" && opp >= 0.62) {
        depth = 0.72;
        netTarget = 1.64;
      }
      if (q === "weak") {
        var weakDropF = 0.12 + 0.88 * strainF;
        if (Math.random() < clamp(0.01 + strainF * 0.28, 0, 1)) punishable = true; // 弱慢吊回高概率减半
        depth = clamp(depth + 0.16 * weakDropF, 0.72, 1.18);
        netTarget = Math.max(netTarget, lerp(1.7, 1.84, weakDropF));
      }
      if (contact.z < 0.85) {
        punishable = true;
        netTarget = Math.max(netTarget, 1.82);
        depth = clamp(depth, 0.92, 1.25);
      } // 真贴地低点硬吊才回高
      peak = punishable ? 3.05 : 2.82;
      apexDepth = punishable ? -2.05 : -2.6;
    }
  }
  if (type === "net") {
    /* 斗网只按击球质量判：质量=接触质量+接触高度+控球余量+来球松紧。
   质量好（高点、来球松）放网贴网且几乎不失误，斗多少拍都不白送；
   质量差（贴网低点、对方放得太贴）才回高/下网。危险牌按质量亮黄/红。 */
    // A controlled early touch can tumble close to the tape. Reaching
    // late or from below the tape leaves the shuttle further into court.
    netQuality = netModel ? netModel.quality : 0.6;
    const touch = sstep(.28,.93,netQuality);
    const tight = sstep(.72,.95,netQuality) * sstep(1.02,1.50,contact.z);
    depth = lerp(1.34,.72,touch) - .31*tight + rand(-.03,.04);
    netTarget = lerp(1.91,1.65,touch) - .04*tight;
    if (Math.random() < (netModel ? netModel.highP : 0.03)) {
      netHigh = true;
      depth += rand(0.3, 0.58);
      netTarget += rand(0.16, 0.3);
    }
    if (opts.crossNet) {
      depth = Math.max(0.34, depth - 0.03);
      netTarget += 0.025;
    } // 勾对角风险在出界/被读，不在莫名挂网
    if (!netHigh && netModel && Math.random() < netModel.rollP*tight && !(opts.plan?.depthStep>0)) {
      netRoll = true;
      depth = rand(0.32, 0.42);
      netTarget = 1.585; // 滚网预制：过网目标压到网带，轨迹在网平面收速翻滚落网根（buildTrajectory）
      durTarget *= 1.16;
      recover = 0.24; // 滚过去对面很难处理，自己跟进
    } else if (netModel && Math.random() < netModel.rollFailP && netQuality < 0.62) {
      rollFail = true; // 质量不够硬贴网：滚网挂住，判下网（fault 段统一处理）
    }
    peak = 2.3 + (netHigh ? 0.22 : 0) + (1 - netQuality) * 0.16;
    apexDepth = -0.68;
    apexTarget = null;
  }
  if (type === "netKill") {
    // 扑压速度优先：初速公式定、过网定角、落点衰减输出，角度查预制网格
    peak = contact.z;
    apexTarget = null;
    var nkSitDepth = clamp((sit.depth !== undefined ? sit.depth : 1.4) - contact.rel, 0.3, 3.2); // 接触点深度，与网格离网距同口径
    netTarget = netKillNetTargetFor(contact.z, opp);
    if (opts.plan && charge < 0.3) netTarget += 0.09;
    pace = (netKillKmhFor(contact.z, nkSitDepth, opp) / 3.6) * (1 - postureWeak * 0.4); // 侧身扑发力打折（门槛已要求基本正位，这里只管边缘）
    depth = clamp(4.15 - Math.max(0, contact.z - 1.7) * 1.9 + nkSitDepth * 0.22, 2.8, 4.4); // 预期落深，实战轨迹回写
    durTarget = clamp(0.62 - Math.max(0, contact.z - 1.6) * 0.42 - opp * 0.1, 0.24, 0.6);
    recover = 0.5;
    powerF = sstep(0.55, 0.9, opp) * sstep(1.65, 2.05, contact.z); // 高点发力扑压
    if (powerF > 0) {
      netTarget += (Math.abs(randn()) * 0.045 + rand(0, 0.015)) * powerF;
      depth += powerF * 0.25;
      laneTargetX += (laneTargetX < 0 ? -1 : 1) * powerF * 0.16;
    } // 发力扑失误偏打长/打偏出界，不下网
    stun = 0.1 + powerF * 0.16;
    balanceCost = 0.08 + powerF * 0.1; // 扑压前冲硬直，挡回来仓促
    if (q === "weak") {
      pace *= 0.88;
      netTarget += 0.05;
      durTarget /= 0.92;
    }
    if (q === "perfect" && opp >= 0.68) {
      pace *= 1.05;
      netTarget = Math.max(1.57, netTarget - 0.02);
      durTarget /= 1.08;
    }
  }
  if (type === "push") {
    if (opts.farBlock && (gameState.lan || hitter === "you" || pressure < 0.72)) {
      // A flat block travels through the service line. A late or low
      // contact gives up depth and net clearance without changing shot.
      variant = "farBlock";
      var fbQ = netModel ? netModel.quality : clamp(0.35 + cs * 0.55, 0, 1);
      depth = lerp(2.04, 2.78, fbQ) + rand(-.05,.06) - (opts.crossNet ? .09 : 0);
      peak = lerp(1.85, 1.61, fbQ);
      apexDepth = 0.35;
      pace = 11;
      durTarget = lerp(0.66, 0.54, fbQ);
      durRef = 0.72;
      netTarget = lerp(1.82, 1.63, sstep(.2,.78,fbQ));
      recover = 0.24; // 挡完跟进网前抓推，不退回 base
      if (fbQ < 0.42 && Math.random() < 0.3) {
        netHigh = true;
        peak += 0.22;
      } // 红区挡高了可能被扑
      apexTarget = peak;
    } else if (opts.block || (pressure >= 0.62 && !opts.plan?.stroke)) {
      /* 挡远网：对面来球快，借力挡到中场（天然比放网远），来球越快挡得越远；
   控球余量低时散布/出界风险上升。不是推底线，也不是贴网送扑。 */
      variant = "block";
      depth = lerp(2.05, 3.65, sstep(0.45, 0.98, pressure)) + (1 - control) * 0.35;
      peak = lerp(1.92, 2.28, pressure);
      apexDepth = 0.55;
      pace = 18; // pace 按轨迹实测初速标定（旧30估出105km/h，实测约63，面板估算虚高）
      durTarget = lerp(0.86, 0.68, pressure);
      durRef = 0.8;
      recover = 0.3;
    } else {
      variant = contact.z >= 1.37 ? "push" : "pushLift";
      if (variant === "push") {
        depth = 6.16;
        peak = 3.1;
        apexDepth = 2.92;
        pace = 20;
        durTarget = 1.24;
      } // 推压弧顶3.10m（旧2.70m偏低、和吊球弧顶混在一起）：仍是低平推压，介于抽球~2.0m与平高4.5m之间，飞约1.21s初速约75
      else {
        depth = 6.38;
        peak = 3.55;
        apexDepth = 3.35;
        pace = 23;
        durTarget = 1.38;
        durRef = 1.43;
      } // 低点推挑弧顶3.55m：接触越低弧线越要抬够才压得住底线，但仍明显低于挑球9m
      depth -= clamp(0.58 - opp, 0, 0.58) * 0.12; // 受压推挑深度只让一点，失误偏深出界
      peak += clamp(0.58 - opp, 0, 0.58) * 0.65; // 受压改高推挑，弧顶抬高但封在平高4.5m以下
      if (q === "perfect" && opp >= 0.62) depth += 0.1;
      if (q === "weak") {
        depth -= 0.03;
        peak += 0.22;
        apexDepth -= 0.24;
      }
    }
    if (postureWeak > 0.03 && variant !== "block" && variant !== "farBlock") {
      depth -= postureWeak * 0.4;
      peak += postureWeak * 0.45;
      durTarget *= 1 + postureWeak * 0.18;
    } // 侧身推球：推不深、弧线抬高
    apexTarget = peak;
  }
  if (type === "drive") {
    variant = contact.z >= 1.35 && contact.rel >= -0.15 ? "flat" : "high";
    if (variant === "flat") {
      depth = 5.15 + rand(-0.18, 0.18);
      peak = 1.95;
      apexDepth = 0.34;
      pace = 58;
      durTarget = 0.84;
      netTarget = 1.9;
    } else {
      depth = 5.75 + rand(-0.18, 0.18);
      peak = 2.3;
      apexDepth = 1.6;
      pace = 55;
      durTarget = 1.05;
      durRef = 1.07;
      netTarget = 2.15;
    }
    if (q === "perfect" && opp >= 0.62) {
      depth += 0.12;
      peak -= 0.05;
      netTarget -= 0.04;
    }
    if (q === "weak") {
      var weakDriveF = 0.12 + 0.88 * strainF;
      depth -= rand(0.14, 0.3) * weakDriveF;
      peak += 0.16 * weakDriveF;
      apexDepth -= 0.18 * weakDriveF;
      netTarget += 0.14 * weakDriveF;
    } // 弱接触抽球也抽到后场，短/高幅度减半
    netTarget += clamp(0.55 - opp, 0, 0.55) * 0.2; // 受压抽球只略高
    depth -= clamp(0.55 - opp, 0, 0.55) * 0.18;
    if (postureWeak > 0.03) {
      depth -= postureWeak * 0.45;
      netTarget += postureWeak * 0.2;
      durTarget *= 1 + postureWeak * 0.3;
    } // 侧身抽球过渡：更慢更高更短，抽不穿人
    apexTarget = null; // 抽球过网型：落点+过网高反解，弧顶是输出
  }
  if (
    intercept &&
    (type === "smash" || type === "drop" || type === "push" || type === "flatClear" || type === "netKill")
  ) {
    if (type === "smash") depth -= 0.25; // 抢点加成已进杀速公式；硬直恢复不因抢点免除
    if (type === "drop" && opp >= 0.55) {
      if (variant === "fastDrop") {
        pace *= 1.06;
        netTarget = Math.min(netTarget, 1.68);
        depth = 3.8;
      } else if (variant === "chopDrop") {
        pace *= 1.04;
        netTarget = Math.min(netTarget, 1.66);
        depth = 2.95;
      } else {
        depth = 0.7;
        netTarget = 1.64;
        peak = 2.75;
      }
      punishable = false;
    }
    if (type === "push" && variant !== "block") {
      depth = 5.95;
      peak = 2.95;
      apexDepth = 2.85;
      apexTarget = peak;
      variant = "push";
      durTarget = 1.18;
    } // 拦截推更平一档(2.95m)，抢时间
    if (type === "flatClear" && opp >= 0.68) {
      depth = Math.max(depth, 6.3);
      peak = Math.min(peak, 4.42);
      apexDepth = 1.95;
      apexTarget = peak;
    } // 拦截续压平高略平一档：弧顶4.42m
    if (type === "netKill") durTarget /= 1.06;
  }
  if (passive) {
    if (type === "clear") {
      depth += 0.04;
      peak += 0.3;
      apexTarget = peak;
    } // 被动高远：更深更高，错也错出界
    if (type === "lift") {
      depth += 0.04;
      peak += 0.3;
      apexTarget = peak;
    } // 被动挑球同理
    if (type === "drop" && variant === "slowDrop" && (opp < 0.3 || contact.rel < -0.55)) {
      if (opp < 0.18 || contact.rel < -0.75) {
        depth = clamp(depth + 0.06, 0.92, 1.28);
        netTarget = clamp(Math.max((netTarget || 1.63) + 0.04, 1.86), 1.86, 1.98);
        punishable = true;
        peak = 3.05;
      } // 真极端慢吊才高飘可扑
      else {
        depth = clamp(depth + 0.03, 0.85, 1.15);
        netTarget = Math.max(netTarget || 1.63, 1.76);
        peak = 2.92;
      } // 普通被动慢吊只略高略深，不送扑（爽快口径）
    }
    if (type === "flatClear") {
      depth -= 0.08 * (0.5 + 0.5 * strainF);
      apexTarget += 0.1;
      peak = apexTarget;
    } // 被动平高深度只让一点
  }
  if (type === "clear" || type === "lift") {
    peak = Math.min(peak, extremeF > 0.55 ? (type === "clear" ? 7.15 : 8.9) : type === "clear" ? 7.6 : 9.38);
    apexTarget = peak;
  } // 被动高弧封顶：高远7.60m/挑球9.38m；极端情况高度也保不住，封顶降一档
  if (type === "flatClear" || type === "drive") {
    powerF = sstep(0.58, 0.9, opp) * (q === "weak" ? 0.4 : 1); // 主动发力平高/抽球
    depth += powerF * (type === "flatClear" ? 0.03 : 0.12); // 瞄更深，失误偏出界（平高是精度球，只加一点）
    laneTargetX += (laneTargetX < 0 ? -1 : 1) * powerF * (type === "flatClear" ? 0.02 : 0.08);
    if (netTarget) netTarget += Math.abs(randn()) * 0.05 * powerF; // 抽球打高了冲出界
  }
  /* 跳起接触更高能压更深；低点打深球不到位（挑球本就是低点解围，不罚深度） */
  var heightBonus = clamp(contact.z - 2.55, 0, 0.5); // 以站立击球点2.55m为基准，跳起接触才吃深度加成
  var depthFactor =
    {
      clear: 0.3,
      flatClear: 0.3,
      lift: 0.25,
      push: 0.3,
      drive: 0.3,
      smash: 0.2,
      netKill: 0.15,
      drop: 0.08,
      net: 0.05,
    }[type] || 0;
  if (type !== "smash" && type !== "netKill") depth += heightBonus * depthFactor;
  if (type !== "lift" && type !== "smash" && contact.z < 1.6 && depthFactor >= 0.3)
    depth -= (1.6 - contact.z) * 0.14; // 低点打深球只小罚深度
  var depthCap = {
    clear: 6.92,
    flatClear: 6.44,
    lift: 6.92,
    push: 6.58,
    drive: 6.35,
    smash: 5.9,
    netKill: 4.45,
    drop: variant === "fastDrop" ? 4.6 : variant === "chopDrop" ? 3.6 : 2.75,
    net: 1.55,
  }[type];
  if (depthCap) depth = Math.min(depth, depthCap);
  /* 深度封底保到普通被动为止：职业选手被动挑/高远很少不到位，
   封底只在极端情况（extremeF>0.55）放开，半场高挑只剩极端样本。 */
  if (type === "lift")
    depth = Math.max(
      depth,
      (opp >= 0.54 && control >= 0.5 ? 6.3 : extremeF > 0.55 ? 5.35 : 6.24) -
        postureWeak * 0.5 -
        (netModel ? netModel.liftShort : 0),
    ); // 贴网低点/侧身挑球封底让步，不硬凑底线
  if (type === "clear")
    depth = Math.max(depth, (extremeF > 0.55 ? 5.45 : q === "weak" ? 6.28 : 6.3) - postureWeak * 0.5); // 侧身高远封底随发力下调
  if (type === "flatClear" && opp >= 0.42) depth = Math.max(depth, 6.14 - postureWeak * 0.4);
  if (type === "push" && variant !== "block" && variant !== "farBlock" && opp >= 0.4)
    depth = Math.max(depth, 6.08 - postureWeak * 0.4); // 推球深度封底（挡远网落发球线后，不吃这条）
  /* 重心没拉回来仓促回球不到位：上一拍重杀/跳杀硬直后 balance 还低
   就被迫出手，深球落短、吊/放回高可扑，深度封底也救不回来。
   balance≥0.68 算站稳，不罚。 */
  var rush = contact.balance === undefined ? 0 : clamp(0.52 - contact.balance, 0, 0.32); // 重心0.52以上算站稳不罚（爽快口径），仓促不到位只在真没拉回来时
  if (rush > 0.02) {
    if (type === "clear" || type === "lift") {
      depth -= rush * (extremeF > 0.55 ? 0.8 : 0.15); // 仓促挑/高远先挑高挑深，深度几乎不让
      if (apexTarget) {
        apexTarget += rush * 1.05;
        peak = apexTarget;
      }
    } else if (type === "flatClear" || type === "push" || type === "drive") {
      depth -= rush * (type === "push" ? 0.45 : 0.85); // 仓促打进攻球深度罚减半，不轻易送截
      if (apexTarget) {
        apexTarget += rush * 0.55;
        peak = apexTarget;
      }
    } else if (type === "drop" || type === "net") {
      depth += rush * 0.3;
      netTarget = (netTarget || 1.63) + rush * 0.2;
      punishable = punishable || rush > 0.26;
    } else if (type === "smash" || type === "netKill") {
      pace *= 1 - rush * 0.25; // 连杀只小幅掉力
    }
    recover += rush * 0.35;
  }
  if (type === "clear" || type === "lift") {
    if (extremeF <= 0.55)
      depth = Math.max(
        depth,
        6.2 - postureWeak * 0.5 - (type === "lift" && netModel ? netModel.liftShort : 0),
      ); // 仓促也不许普通被动深球掉到中后场（贴网低点/侧身挑球让步）
    peak = Math.min(peak, extremeF > 0.55 ? (type === "clear" ? 7.15 : 8.9) : type === "clear" ? 7.6 : 9.38);
    apexTarget = peak;
  }
  /* 空中出球硬直按球种（玩家/AI 通用）：起跳是筹码不是免费抢点——
   重杀威胁逼对手下蹲，空中改平高/高远/吊球骗过去，但落地都要还账：
   重杀硬直最长（smash 分支已算）、平高/抽次之、高远/吊中等、网前
   小跳最轻；带方向跳(横移动量落地)比垂直跳(原地起落)重一档。站立出球不吃这条。 */
  var airJumpH = contact.jumpH || 0;
  if (airJumpH > 0.12 && type !== "smash" && type !== "netKill") {
    var airVertical = contact.jumpKind === "smash";
    var AIR_STUN = {
      flatClear: [0.09, 0.17],
      drive: [0.08, 0.15],
      clear: [0.07, 0.13],
      drop: [0.06, 0.12],
      lift: [0.04, 0.09],
      push: [0.04, 0.08],
      net: [0.03, 0.06],
    }[type] || [0.05, 0.1]; // [垂直, 带方向]：带方向落地硬直约为垂直两倍
    var airScale = clamp(airJumpH / 0.42, 0.45, 1.2); // 跳得越高落地越沉，刚离地小跳轻罚
    stun = Math.max(stun, AIR_STUN[airVertical ? 0 : 1] * airScale);
    balanceCost = Math.max(balanceCost, stun * 0.95);
    recover += stun * 0.85;
    if (type === "drop") durTarget *= 0.92; // 跳吊/劈吊出手点高、过网更贴，飞行比站立吊更快（向职业快吊靠）
    if (type === "flatClear") durTarget *= 0.97; // 空中平高抢点压得更平
  }
  /* 节奏滑杆=飞行时间目标：引擎按 λ=名义T/目标T 做精确相似变换
   (只缩 g_eff=λ²g、K 不变、V'=λV，λ夹[0.8,1.3]：弧形/落点/弧顶/过网全保，
   名义飞行 T 等于滑杆值)，滑杆±10%微调真实生效。质量微调节奏：完美略快、
   弱球略慢；初速倍率同理整体缩放。杀球不走这条：杀速定初速，飞行是输出。 */
  if (type !== "smash") {
    if (DUR_PARAM[type] && (type === "push" || type === "drive"))
      durTarget *= durNom / Math.max(0.2, def.dur); // 推/抽变体时长随滑杆缩放
    durTarget *=
      (q === "perfect" ? 0.97 : q === "weak" ? 1.07 : 1.0) / clamp(motionConfig.params.ballSpeed, 0.4, 2.0);
    if (apexTarget) {
      apexTarget = Math.max(apexTarget, Math.min(contact.z + 0.12, apexTarget + 0.35));
      peak = apexTarget;
    }
    if (type === "flatClear" && apexTarget) {
      apexTarget = clamp(apexTarget, Math.max(4.15, contact.z + 0.35), 4.95);
      peak = apexTarget;
    } // 平高弧顶夹在4.15-4.95m：反手/被动/仓促的抬高也封顶，不涨成高远7m
  }
  if (type === "clear" || type === "flatClear" || type === "lift") {
    const adj = type === "clear" ? 0 : type === "lift" ? 2.68 : 0.53;
    peak = apexTarget = Math.max(contact.z + 0.2, (apexTarget || peak) - adj);
  }
  var sigmaRisk27 = false;
  if ((type === "flatClear" || variant === "push") && (passive || contact.z < 1.5)) {
    recover += 0.05;
    sigmaRisk27 = true;
  }
  if (type === "push" && variant === "push" && contact.z > 1.55)
    peak = apexTarget = Math.max(contact.z + 0.1, peak - 0.24);
  if (variant === "slowDrop" && !punishable) netTarget = Math.max(1.605, netTarget - 0.025);
  if (type === "clear" && !passive) depth = Math.min(6.41, depth + 0.035);

  /* 落点压边线分级（Victor 反馈落点还是不靠边线后整体外推一档）：
   机会(opp)+击球质量决定敢压多边，但底线抬高——站中轴线(x≈0)选了
   方向也明显往边靠：受压弱球瞄约1.62-1.66m、均势好球(opp0.62)
   约1.94-1.97m、主动(opp0.75)约2.17-2.19m、机会好+完美才压到
   2.34-2.36m贴线（单打边线2.59m）。旧版均势中轴只瞄1.3-1.4m，
   离边线一米多，看着就是不靠边。仍不次次砸线：受压/弱球自动收，
   压线自带横向散布放大(出界风险由瞄点定价)。 */
  recover += postureWeak * 0.14; // 侧身转髋回位慢一截：过渡球打完下一拍更仓促
  var lanePress = clamp(
    sstep(0.42, 0.92, opp) * 0.85 + (q === "perfect" ? 0.24 : q === "good" ? 0.14 : -0.08),
    0,
    1,
  );
  if (intercept) lanePress = Math.min(1, lanePress + 0.15);
  var laneRange =
    {
      clear: [1.62, 2.34],
      flatClear: [1.62, 2.3],
      lift: [1.62, 2.34],
      push: [1.58, 2.32],
      drive: [1.52, 2.28],
      smash: [1.66, 2.36],
      netKill: [1.02, 2.02],
      net: [0.95, 1.85],
    }[type] || (variant === "fastDrop" || variant === "chopDrop" ? [1.62, 2.28] : [1.48, 2.08]); // 慢吊压角、快吊/软压压边逼低点；杀球落点边路，不收中路
  /* 进了某个半场就更靠边、更准（加强版）：sideProx 随 |站位x|
   0.18→1.85m 平滑涨满（旧0.85→2.30，站到半场里大半程都吃不到），
   同侧直线瞄点加成0.62（旧0.55）、横向散布最多收45%（旧30%）：
   均势好球站x=1.0同侧瞄约2.15-2.18m且σ×0.78，x=1.4瞄约2.30-2.32m
   且σ×0.63，贴边x≈1.9瞄满2.34-2.36m且σ×0.55。斜线对角不吃这个
   便宜，瞄点略收、散布略放大。玩家没选方向时站进半场默认同侧
   直线（见 currentDirLane），AI 明确选的中路仍是中路。玩家/AI 同公式。 */
  var hitterX = contact.actorX !== undefined ? contact.actorX : opts.hitterX || 0;
  var sideProx = sstep(0.18, 1.85, Math.abs(hitterX));
  var sameSide = dirLane !== 0 && Math.abs(hitterX) > 0.18 && Math.sign(dirLane) === Math.sign(hitterX);
  var crossSide = dirLane !== 0 && Math.abs(hitterX) > 0.55 && Math.sign(dirLane) !== Math.sign(hitterX);
  var lanePressEff = clamp(
    lanePress +
      (sameSide ? sideProx * 0.62 * (q === "weak" ? 0.65 : 1) : 0) -
      (crossSide ? sideProx * 0.14 : 0),
    0,
    1,
  ); // 杀球压线不打折：大力杀也敢压边线，风险在散布
  if (dirLane !== 0)
    laneTargetX = dirLane * (lerp(laneRange[0], laneRange[1], lanePressEff) + rand(-0.04, 0.04)); // 瞄点抖动±0.06→±0.04，落点更精细
  else laneTargetX = rand(-0.35, 0.35) * (0.6 + lanePress * 0.4) + hitterX * 0.24 * sideProx;
  if (opts.plan) laneTargetX = opts.plan.x;
  var sideSigmaMul = sameSide ? 1 - sideProx * 0.45 : crossSide ? 1 + sideProx * 0.22 : 1;

  if (opts.lineRisk) laneTargetX += (laneTargetX < 0 ? -1 : 1) * opts.lineRisk * 0.22;
  var laneRiskF = clamp((Math.abs(laneTargetX) - 2.02) / 0.42, 0, 1); // 压线程度→出界散布（阈值随瞄点整体外推同步抬高，不然常规边路球全被散布放大吃掉精度）
  /* 杀边线不降速（改回）：压线杀全速，防不住就是防不住，风险只在出界散布 */
  var sigmaMul =
    qFactor *
    motionConfig.params.scatter *
    (1 + postureWeak * 0.65) *
    (bh ? 1 + 0.14 * (1 - wing.prep) : 1) *
    (passive ? 1.15 : 1) * // 侧身散布放大 * (intercept ? 0.85 : 1) * (1 + Math.abs(dirLane) * 0.05) * (hitter === "cpu" ? (type === "net" ? 0.92 : 0.72) : 1)
    (1 + clamp(0.62 - opp, 0, 0.62) * 0.32) * // 受压散布只小幅放大（爽快口径）
    (type === "net"
      ? 1 + (1 - (netQuality === null ? control : netQuality)) * 0.9 + (opts.crossNet ? 0.18 : 0)
      : 1) * // 小球散布看质量不看拍数
    (variant === "block" ? 1 + (1 - control) * 0.55 : 1);
  var sigmaX = def.sigmaX * sigmaMul * sideSigmaMul * (1 + laneRiskF * (type === "smash" ? 0.55 : 0.35)),
    sigmaY = def.sigmaY * sigmaMul; // 压线散布放大再收（爽快口径）：靠边落点不靠出界定价，精度优先
  if (type === "clear" || type === "lift") sigmaY *= 0.55; // 职业深球深度控制本身稳，散布主要靠下方非对称偏向出界
  if (powerF > 0) {
    var pScale = type === "flatClear" ? 0.15 : type === "drive" ? 0.3 : type === "smash" ? 0.72 : 0.55;
    sigmaX *= 1 + powerF * pScale * 1.1;
    sigmaY *= 1 + powerF * pScale * 0.35;
  } // 发力足横向略散（爽快口径减半）：主动平高/抽压边线不送出界
  if (variant === "block") {
    sigmaX *= 1.18;
    sigmaY *= 1.32;
  } // 挡网借力：深度最难控
  if (opts.lineRisk) {
    sigmaX *= 1 + opts.lineRisk * 0.9;
  } // 主动攻线失误：瞄边线打偏出界，不回短（lane 已在压线分级里叠加）
  /* 杀球/软压落点偏移改走发力曲线（见 powerOffsetSigma），覆盖上面通用散布：
   发力大偏移大、敢压边就冒出界；软压/点杀发力小偏移小、落点准。
   不再叠旧的压线散布放大：瞄越边、同一 σ 跨线概率自然越高，
   风险由瞄点位置本身定价，重杀完美接触中轴压2.36m出界约一成半、站进同侧半场σ收小后降到约5%。 */
  var landOffset = null;
  if (type === "smash" || variant === "fastDrop" || variant === "chopDrop") {
    landOffset = powerOffsetSigma(pace * 3.6, q, opp, passive, intercept);
    var offMul = motionConfig.params.scatter * sideSigmaMul * (bh ? 1 + 0.14 * (1 - wing.prep) : 1); // 同侧贴边直线偏移也收小：软压/点杀贴边更准，重杀贴边出界率也降一档
    sigmaX = landOffset.x * offMul;
    sigmaY = landOffset.y * offMul;
  }
  if (sigmaRisk27) {
    sigmaX *= 1.22;
    sigmaY *= 1.2;
  }
  sigmaX *= 0.72;
  sigmaY *= 0.77;
  var actualX = laneTargetX + randn() * sigmaX;

  var depthScatter = randn(),
    raw355 = depthScatter;
  // 被动失误偏向挑出界，短的一侧被压缩（出界侧放大收一档，贴职业小概率）
  if (powerF > 0) {
    var pSc2 = powerF * (type === "flatClear" ? 0.35 : type === "drive" ? 0.7 : 1);
    depthScatter = depthScatter > 0 ? depthScatter * (1 + pSc2 * 0.7) : depthScatter * (1 - pSc2 * 0.5);
  } // 发力足失误偏长出界，短半场一侧压缩
  var actualDepth = depth + depthScatter * sigmaY;
  if (!gameState.lan && variant === "chopDrop" && hitter === "cpu") {
    netTarget = 1.66;
    actualDepth = clamp(actualDepth, 1.45, 2.65);
  }
  if (type === "lift" && opp >= 0.54 && control >= 0.5)
    actualDepth = Math.max(actualDepth, 6.28 - (netModel ? netModel.liftShort : 0)); // 均势好挑散布也不短（贴网低点除外）
  else if ((type === "clear" || type === "lift") && extremeF <= 0.55)
    actualDepth = Math.max(
      actualDepth,
      6.1 - postureWeak * 0.45 - (type === "lift" && netModel ? netModel.liftShort * 0.92 : 0),
    ); // 普通被动不掉进可抓区；贴网低点/侧身挑球让步
  if (
    (type === "flatClear" || (type === "push" && variant !== "block" && variant !== "farBlock")) &&
    opp >= 0.38
  )
    actualDepth = Math.max(actualDepth, 6.05 - postureWeak * 0.4); // 普通受压以上平高/推散布不短（侧身让步）
  else if (type === "flatClear" || (type === "push" && variant !== "block" && variant !== "farBlock"))
    actualDepth = Math.max(actualDepth, 5.9); // 受迫平高/推也至少到后场前沿
  if (type === "drive" && opp >= 0.38) actualDepth = Math.max(actualDepth, 5.02); // 抽球至少到后场前沿
  if (type === "drop" && punishable && variant === "slowDrop") actualDepth = clamp(actualDepth, 0.62, 1.55); // 高飘短落可扑区：散布不短到挂网
  if (type === "net")
    actualDepth = netRoll ? clamp(actualDepth, 0.3, 0.46) : Math.max(actualDepth, opts.crossNet ? 0.3 : 0.28); // 普通小球散布不散到网根；滚网落网根是预制轨迹，单独放行
  if (type === "drop" && variant === "slowDrop") actualDepth = Math.max(actualDepth, 0.55);
  if (type === "drop" && variant === "fastDrop") actualDepth = clamp(actualDepth, 2.7, 4.9); // 软压预期落深夹中场区，实战由轨迹回写
  if (type === "drop" && variant === "chopDrop") actualDepth = clamp(actualDepth, 1.8, 3.6); // 快吊预期落发球线后，实战轨迹回写
  if (variant === "farBlock") actualDepth = clamp(actualDepth, 1.88, 3.05);

  var cost26 = "";
  if (opts.plan) {
    const p = opts.plan,
      dz = p.deep;

    const weakSmash = (type === "smash" || type === "netKill") && !p.canAttack;
    const poor = weakSmash || ((variant === "chopDrop" || variant === "push") && contact.z < 1.22);
    const spread = actualDepth - depth;
    const bias = clamp(spread, -0.65, 0.65);
    if (poor) {
      cost26 = weakSmash ? "下压角度不足" : "低点强攻";
      actualX += randn() * 0.15 * motionConfig.params.scatter;
      recover += 0.14;
      balanceCost += 0.08;
    }
    if (type === "smash" && !poor && (contact.rel < -0.32 || contact.posturePower < 0.68))
      cost26 = "身后杀球 · 发力受限";

    if (variant === "chopDrop") {
      depth = clamp(1.98 + dz * 0.68 + (poor ? 0.72 : 0), 1.18, 3.4);
      actualDepth = depth + bias;
      netTarget = poor ? 1.93 : 1.62 + 0.05 * dz;
    } else if (type === "smash") {
      pace = Math.min((smashVertical ? 462 : 430) / 3.6, pace * (1 + dz * 0.025));
      netTarget += dz < 0 ? -0.018 : dz * 0.052;
      if (poor) {
        netTarget = Math.max(netTarget, 1.63);
        cost26 = contact.hand === "反手" ? "反手发力受限" : contact.z < 1.82 ? "击球点低" : "身位不够";
      }
    } else {
      const deepBall =
        type === "clear" ||
        type === "flatClear" ||
        type === "lift" ||
        variant === "push" ||
        variant === "pushLift";
      const delta = deepBall
        ? dz > 0
          ? 0.12
          : -0.97
        : type === "net"
          ? dz > 0
            ? 0.55
            : -0.2
          : variant === "farBlock"
            ? dz > 0
              ? 0.84
              : -0.52
            : type === "netKill"
              ? dz > 0
                ? 1.15
                : -0.95
              : dz > 0
                ? 0.78
                : -0.25;
      depth = Math.max(type === "drop" ? 0.69 : 0.25, depth + (dz ? delta : 0));
      actualDepth = depth + bias;
      if (type === "net" && dz > 0) netRoll = false;
    }
    if (type === "netKill" && charge < 0.3) {
      depth -= 0.62;
      actualDepth -= 0.62;
    }
    if (dz < 0 && netTarget && type === "netKill") netTarget -= 0.03;
  }
  // One continuous contact cost. Earlier quality rules still control speed, spread and height.
  var flat33 = null;
  if (type === "flatClear") {
    flat33 = flatDepth33(contact, opts.plan?.deep || 0);
    depth = flat33.depth;
    const escape = sstep(1.48, 0.62, contact.z);
    if (escape > 0) {
      peak = apexTarget = lerp(apexTarget || 4.25, 4.93, escape);
      recover += 0.052 * escape;
    }
    actualDepth = depth + clamp(depthScatter * sigmaY, -0.21, 0.37);
    cost26 = flat33.reason;
    if (flat33.penalty > 0.45) {
      recover += 0.06;
      balanceCost += 0.035;
    }
  }
  if (bh) {
    const cross = Math.sign(contact.actorX) !== Math.sign(actualX) && Math.abs(actualX) > 1;
    const weak = 1 - sstep(0.25, 0.78, wing.prep);
    if (type === "clear") {
      peak = apexTarget = clamp(7 + weak * 0.46, 6.85, 7.55);
    }
    if (type === "drop" && poised && variant === "slowDrop") {
      punishable = false;
      netTarget = 1.64 + (cross ? 0.045 : 0) + 0.04 * (1 - wing.prep);
      depth = clamp(0.93 + (opts.plan?.deep || 0) * 0.26 + (cross ? 0.27 : 0), 0.65, 1.6);
      actualDepth = clamp(depth + depthScatter * sigmaY, 0.55, 2.15);
    }
    if (type !== "smash") {
      recover += 0.04 + 0.1 * weak;
      balanceCost += 0.025 + 0.05 * weak;
    }
    if (!cost26) cost26 = poised ? "转肩到位" : wing.prep < 0.44 ? "极限救球" : "反手过渡";
  }
  if (contact.handDetail === "极限头顶") {
    recover += 0.085;
    balanceCost += 0.055;
  }
  let power355 = null,
    netError355 = false;
  const deep355 = type === "clear" || type === "lift";
  if (deep355 || contact.save35) {
    const cross = !!(contact.actorX * actualX < 0 && Math.abs(actualX) > 1);
    const f = (power355 = space355(contact, sit, netModel, type, cross));
    if (deep355) {
      // One depth model for both sides. Height still uses the V35 arc solver.
      const aim = opts.plan?.deep || 0;
      // Aim just inside the singles line. Keep pressure losses and explicit shallow aim.
      const base = type === "clear"
        ? (bh ? 6.52 : q === "perfect" ? 6.60 : 6.56)
        : (bh ? 6.34 : q === "perfect" ? 6.42 : 6.36);
      const offset = aim > 0 ? (type === "clear" ? 0.065 : 0.12) : aim < 0 ? -0.97 : 0;
      const lift36 = type === "lift";
      const cramped36 = lift36
        ? Math.max(sstep(0.48, 0.11, contact.z), sstep(0.35, 0.84, f.body), sstep(0.7, 1, f.loss))
        : 0;
      if (lift36) {
        const nearTape = sstep(1.1, 0.15, Math.abs(contact.actorY || 0) - contact.rel);
        peak = apexTarget = clamp(6.76 + 0.93 * cramped36 + 0.64 * nearTape + 0.35 * cross, 6.7, 8.65);
      }
      const missing = lift36
        ? (0.65 + 0.62 * cramped36) * Math.pow(f.loss, 1.74)
        : (bh && cross ? 1.84 : 1.64) * Math.pow(f.loss, 1.57);
      depth = base + offset - missing + (lift36 ? 0.035 : 0);
      // A full swing under pressure is likelier to go long than land in midcourt.
      const scatter =
        motionConfig.params.scatter * (0.06 + 0.23 * f.wild + 0.12 * f.loss) * (lift36 ? 0.77 : 0.64 + 0.36 * sstep(0.08, 0.58, f.loss));
      const residual = raw355 * scatter * (raw355 < 0 ? 0.72 : 1.12);
      sigmaY = scatter;
      actualDepth = depth + clamp(residual, -0.59, 0.7);
      punishable = actualDepth < 5.48;
      cost26 = (aim < 0 ? "主动打浅 · " : aim > 0 ? "主动打深 · " : "") + f.cause;
    }
    if (contact.save35) {
      const risk = contact.save35.stress;
      const stop = type === "net" || (type === "push" && variant === "block");
      const demand = stop ? 0.29 : type === "drive" ? 1.14 : deep355 ? 1 : 0.78;
      const loss = clamp(demand * (0.55 * f.loss + 0.45 * risk), 0, 1);
      if (!deep355) {
        if (type === "drive") actualDepth -= 1.14 * loss;
        if (type === "push" && variant !== "block" && actualDepth > 4.5) actualDepth -= 0.79 * loss;
        if (type === "flatClear") actualDepth -= 0.86 * loss;
        if (stop) {
          if (type === "net") {
            netTarget = Math.max(netTarget || 1.61, 1.61 + 0.48 * loss);
            actualDepth += 1.23 * loss;
          } else {
            netTarget = Math.max(netTarget || 1.68, 1.69 + 0.68 * loss);
            peak += 0.57 * loss;
            apexTarget = peak;
          }
        }
        if (loss > 0.55) punishable = true;
        cost26 = stop ? "借力挡网" : f.cause;
      }
      // Only a rushed, cramped active swing can catch the tape. No flat miss roll.
      const danger =
        sstep(0.32, 0.79, loss) * sstep(0.18, 0.7, f.body) * sstep(0.3, 0.84, Math.max(f.fast, f.shortTime));
      netError355 =
        (deep355 || type === "drive") &&
        danger > 0.035 &&
        randn() * motionConfig.params.scatter < -(2.95 - 1.87 * Math.sqrt(danger));
      if (netError355) cost26 = f.cause + " · 拍面过低";
      recover += 0.098 * loss;
      balanceCost += 0.105 * loss;
    }
  }
  if (type === "smash" && !cost26) {
    cost26 = bh
      ? "反手发力受限"
      : contact.rel < -0.12
        ? "击球点靠后"
        : contact.z < 1.85
          ? "低点击球"
          : opts.smashCap === "point"
            ? "身位受限 · 点杀"
            : opts.smashCap === "half"
              ? "身位受限 · 半杀"
              : contact.handDetail === "极限头顶"
                ? "极限头顶"
                : "身前发力";
  }
  // Place a single cost on a deep escape. The unused time after contact is paid
  // through trajectory height and recovery, not by chopping metres off every shot.
  const versus37 = sit.incomingType === "push" && ["push", "pushLift"].includes(sit.incomingVariant);
  const behind37 = sstep(0.04, -1.28, contact.rel ?? 0.3);
  const stretch37 = sstep(0.84, 1.78, Math.abs(contact.dx || 0));
  const low37 = sstep(1.92, 0.57, contact.z);
  const late37 = clamp(
    Math.max(
      0.68 * behind37 + 0.28 * stretch37,
      0.6 * low37 + 0.33 * behind37,
      0.55 * stretch37 + 0.26 * low37,
    ),
    0,
    1,
  );
  if (versus37 && type === "clear") {
    const aim = opts.plan?.deep || 0;
    const cap = 6.28 + (aim > 0 ? 0.11 : aim < 0 ? -0.97 : 0) - 0.87 * late37 ** 2 - (bh ? 0.18 : 0) * late37;
    depth = Math.max(depth, cap);
    actualDepth = Math.max(actualDepth, cap + clamp(raw355 * sigmaY, -0.21, 0.44));
    punishable = actualDepth < 5.48;
    if (aim === 0 && late37 > 0.26) cost26 = "被动高远 · 抬高争取回位";
  }
  if (versus37 && type === "drive") {
    netTarget = Math.max(1.79, 1.77 + 0.49 * late37 + 0.16 * low37);
    depth = clamp(5.52 - 0.94 * late37 + (opts.plan?.deep < 0 ? -0.45 : 0), 4.04, 5.62);
    actualDepth = depth + clamp(raw355 * sigmaY, -0.34, 0.4);
    cost26 = late37 > 0.37 ? "过渡抽球 · 抬高过网" : "反抽压后场";
  }
  if (type === "drop") {
    const slow = variant === "slowDrop",
      press = variant === "fastDrop";
    const dir = opts.plan?.deep || 0;
    const transition = clamp(
      Math.max(late37, 0.74 * sstep(1.95, 0.85, contact.z), bh ? 0.64 * (1 - wing.prep) : 0),
      0,
      1,
    );
    const base = slow ? 1.20 : press ? 3.02 : 2.18;
    const offset = slow ? (dir > 0 ? 0.34 : dir < 0 ? -0.22 : 0) : press ? 0 : dir < 0 ? -0.36 : 0;
    depth = base + offset + transition * (slow ? 0.82 : press ? -0.33 : 0.37) + (crossSide ? 0.12 : 0);
    actualDepth = clamp(
      depth + raw355 * clamp(sigmaY, 0.035, 0.22),
      slow ? 0.86 : press ? 2.60 : 1.65,
      slow ? 1.91 : press ? 3.40 : 2.69,
    );
    // A late neutral drop travels further through the forecourt, not a hanging slow drop.
    if (!slice38 && transition > 0.19 && dir >= 0) {
      const u = sstep(0.19, 0.78, transition);
      depth = lerp(depth, press ? 3.24 : slow ? 2.37 : 2.74, u);
      actualDepth = depth + clamp(raw355 * sigmaY, -0.21, 0.23);
    }
    netTarget =
      (slow ? 1.589 : press ? 1.76 : 1.63) + transition * (slow ? 0.165 : 0.19) + (crossSide ? 0.025 : 0);
    if (!slice38 && transition > 0.19) netTarget += 0.086 * sstep(0.19, 0.78, transition);
    punishable = transition > 0.73;
    if (slice38) {
      depth = 2.08 + (dir < 0 ? -0.23 : 0) + (crossSide ? 0.14 : 0) + 0.42 * transition;
      actualDepth = clamp(depth + raw355 * clamp(sigmaY, 0.085, 0.25), 1.05, 2.45);
      netTarget = 1.604 + 0.18 * transition + (crossSide ? 0.025 : 0);
      recover += 0.055;
      cost26 = "跳起劈吊 · 切击减速";
    }
    var bridge36 = !slice38 && transition > 0.36 && dir >= 0;
    if (bridge36) cost26 = "过渡 · 抬弧送深";
  }
  // No effect on blocks or lifts. A flat, early push is interceptable at midcourt.
  // From below the tape the same action gives up time and depth.
  if (type === "push" && (variant === "push" || variant === "pushLift")) {
    const z = contact.z,
      low = sstep(1.6, 0.78, z),
      early = sstep(1.54, 1.98, z);
    const aim = opts.plan?.deep || 0;
    const cross = Math.abs(laneTargetX - (contact.actorX || 0));
    const reach = sstep(0.76, 1.54, contact.dxy || 0);
    const poor = clamp(
      0.44 * low + 0.27 * reach + 0.22 * (1 - cs) + 0.28 * behind37 + 0.13 * sstep(2.25, 4.45, cross),
      0,
      1,
    );
    depth = aim < 0 ? 5.38 - 0.86 * poor ** 1.5 : 6.36 + (aim > 0 ? 0.12 : 0) - 0.135 * poor ** 2;
    actualDepth = depth + clamp(raw355 * sigmaY, aim < 0 ? -0.32 : -0.23, 0.4);
    peak = apexTarget =
      3.04 + 0.52 * low - 0.15 * early + 0.13 * poor + (aim > 0 ? 0.14 : aim < 0 ? -0.19 : 0);
    variant = low > 0.37 ? "pushLift" : "push";
    recover += 0.07 * poor;
    cost26 = low > 0.37 ? "低点推挑 · 回防时间较长" : "平推 · 留意跳截";
  }

  // Classic and modern aim change the requested shot before the trajectory is solved.
  // Keep the offsets from contact quality, pressure and dispersion intact.
  const aim13 = opts.plan?.classic ?? opts.plan?.modernAim;
  if (aim13 && !netRoll) {
    let delta = type === "smash" ? 0 : aim13.offset;
    if (aim13.zone === "guard") {
      if (aim13.slot === 1) {
        peak = apexTarget = (apexTarget || peak) + 0.85;
        delta -= 0.6;
      }
      if (aim13.slot === 3) delta -= 0.55;
      if (aim13.slot === 5) delta += 0.65;
    }
    // Limit the requested depth, retaining the original error and pressure.
    if (opts.plan.modernAim && type !== "smash") delta = Math.min(delta, aim13.ceiling - depth);
    depth = Math.max(0.18, depth + delta);
    actualDepth = Math.max(0.12, actualDepth + delta);
    if (flat33) {
      flat33.depth = depth;
      flat33.delta += delta;
      flat33.aim = aim13.vertical;
    }
    if (type === "netKill" && aim13.depth != null) {
      // Keep the shot-specific scatter. Low contact can still cap the range below.
      actualDepth = Math.max(0.18, aim13.depth + (actualDepth - depth));
      depth = aim13.depth;
    }
    // A shorter smash trades power for a steeper angle. A neutral stroke
    // keeps its original speed, as with the dedicated six-key layout.
    if (type === "smash" && aim13.vertical < 0) pace *= 1 + 0.22 * aim13.vertical;
  }

  /* 初速估计（面板/统计/AI 打分用；出手时由积分轨迹回写精确值） */
  if (type === "smash" || type === "netKill" || variant === "fastDrop" || variant === "chopDrop")
    pace *= motionConfig.params.ballSpeed; // 杀速/扑速/软压公式已含质量/机会，不再叠乘节奏缩放；只有初速滑杆整体缩放
  else {
    pace *= (q === "perfect" ? 1.03 : q === "weak" ? 0.96 : 1.0) * (0.96 + cs * 0.07);
    pace *= clamp(durRef / Math.max(0.15, durTarget), 0.8, 1.45); // 时间缩放 λ 同步初速估计(节奏滑杆/初速倍率/质量)，与引擎同夹[0.8,1.45]
    pace *= Math.exp(
      0.1 *
        clamp(actualDepth + (ORIGIN_DEPTH[type] || 4.5) - ((ORIGIN_DEPTH[type] || 4.5) + def.depth), -2, 2),
    ); // 距离越远初速越高(阻力指数衰减)
    pace *= 1 + Math.min(0.04, gameState.rally * 0.002);
  }
  var speedCap =
    (variant === "fastDrop" ? 196 : variant === "chopDrop" ? 142 : SHOT_SPEED_CAP[type] || 0) *
    motionConfig.params.ballSpeed; // 软压上限196/快吊142（统一k后同落点初速下移），慢吊仍102 // 估计封顶(名义初速+余量)，反解同上限，面板与轨迹同源
  /* 杀球只封总上限432（垂直起跳完美满蓄，站立400），半杀/点杀速度由连续公式决定 */
  var speedKmh = speedKmhOf(pace);
  if (speedCap > 0 && speedKmh > speedCap) {
    pace *= speedCap / speedKmh;
    speedKmh = speedCap;
  }
  var rangeEst = Math.max(0.4, actualDepth + (ORIGIN_DEPTH[type] || 4.5));
  var nominalRangeEst = (ORIGIN_DEPTH[type] || 4.5) + def.depth;
  var durEst =
    variant === "farBlock" ? durTarget * 1.22 : durTarget * Math.pow(rangeEst / nominalRangeEst, 0.35); // 挡远网飞行以轨迹实测为准估算（约0.65-0.8s） // 质量/初速倍率已进 durTarget，不重复叠
  var fault = null;

  // Low, flat attack: keep the requested stroke, but take pace off it and
  // leave a higher, punishable return. Do not force the outcome by threshold alone.
  if (type === "netKill" && contact.z < 1.68 && contact.z >= 1.32) {
    netTarget = 1.68;
    actualDepth = Math.min(actualDepth, 2.5);
    pace *= 0.75;
    punishable = true;
    cost26 = "扑点低 · 回球偏高";
  }
  if (type === "smash" && versus37 && contact.z >= 1.48) {
    const weak = clamp(Math.max(late37, sstep(2.05, 1.56, contact.z)), 0, 1);
    if (weak > 0.15) {
      netTarget = Math.max(netTarget, 1.62 + 0.2 * weak);
      pace = Math.min(pace, 73 - 34 * weak);
      cost26 = "抢点下压 · 发力受限";
    }
  }
  if (type === "smash" && contact.z >= 1.48 && contact.z < 1.82) {
    pace = Math.min(pace, 34 + 32 * sstep(1.65, 1.82, contact.z));
    netTarget = Math.max(netTarget, 1.64);
    punishable = true;
    cost26 = "压不下去 · 减力";
  }
  if ((type === "smash" && contact.z < 1.48) || (type === "netKill" && contact.z < 1.32)) {
    fault = "net";
    cost26 = "击球点过低";
  } else if (rollFail || netError355)
    fault = "net"; // 滚网挂住
  else if (Math.abs(actualX) > COURT.singlesHalf || actualDepth > COURT.halfLen || actualDepth < 0.05)
    fault = "out";
  var sign = hitter === "you" ? -1 : 1;
  const ext373 = contact.ext372,
    effort372 = ext373?.effort || 0;
  if (ext373?.turn > 0.15) {
    recover += 0.124 * ext373.turn;
    balanceCost = (balanceCost || 0) + 0.065 * ext373.turn;
  }
  if (ext373?.diving) {
    recover += 0.32;
    stun = Math.max(stun || 0, 0.24);
    balanceCost = (balanceCost || 0) + 0.15;
  }
  if (effort372 > 0.05) {
    const e = effort372;
    recover += 0.155 * e;
    balanceCost = (balanceCost || 0) + 0.12 * e;
    cost26 = contact.ext372.name + " · " + (e > 0.68 ? "极限救球" : "伸拍过渡");
    if (
      ["lift", "clear", "flatClear"].includes(type) ||
      (type === "push" && ["push", "pushLift"].includes(variant))
    ) {
      // Cap only the surplus length. A late stretched shot may already be short.
      const cap = 6.55 - 1.62 * e ** 1.7 + 0.16 * clamp(contact.balance ?? 1, 0, 1);
      if (actualDepth > cap && fault !== "out") actualDepth = lerp(actualDepth, cap, 0.86);
      if (type === "push" || type === "flatClear")
        peak = apexTarget = Math.max(peak || 0, (type === "push" ? 3.2 : 4.28) + 0.53 * e);
      if (actualDepth < 5.62) punishable = true;
    } else if (
      (["drop", "net"].includes(type) || (type === "push" && ["block", "farBlock"].includes(variant))) &&
      netTarget &&
      fault !== "net"
    ) {
      netTarget += 0.15 * e;
      actualDepth = Math.min(6.7, actualDepth + 0.28 * e);
      if (e > 0.64) punishable = true;
    }
  }
  // A small extra rise compensates for flattening when aiming deeper.
  // Let the existing drag solver determine the entire descent.
  if ((type === "flatClear" || type === "clear") && !fault && apexTarget && !passive)
    peak = apexTarget = apexTarget + (type === "clear" ? 0.10 : 0.085);
  var baseName =
    type === "drive"
      ? variant === "high"
        ? "高抽球"
        : "平抽球"
      : type === "push"
        ? variant === "farBlock"
          ? opts.crossNet
            ? "勾挡远网"
            : "挡远网"
          : variant === "block"
            ? "挡远网借力"
            : variant === "push"
              ? "推压球"
              : "推挑球"
        : type === "drop"
          ? punishable
            ? variant === "fastDrop"
              ? "软压·弧线高可截"
              : variant === "chopDrop"
                ? "快吊·弧线高可截"
                : "被动吊球·回高可扑"
            : variant === "fastDrop"
              ? "软压"
              : variant === "chopDrop"
                ? (slice38 ? "劈吊" : "快吊")
                : "慢吊球"
          : def.name;
  return {
    effort372,
    bridge36: !!bridge36,
    slice38: !!slice38,
    power355,
    wing34: wing,
    flat33: flat33,
    cost26: cost26,
    type: type,
    intercept: intercept,
    variant: variant,
    paceVh: pace,
    paceRef: def.pace,
    netTarget: netTarget,
    apexTarget: apexTarget,
    apexDepth: apexDepth,
    durTarget: durTarget,
    durRef: durRef,
    contactZ: contact.z,
    jumpH: contact.jumpH || 0,
    name:
      (netRoll
        ? "滚网小球"
        : rollFail
          ? "滚网挂住"
          : opts.crossNet && type === "net"
            ? "勾对角细腻小球"
            : intercept && type === "netKill"
              ? "拦截扑球"
              : (intercept && type !== "clear" && type !== "flatClear" ? "抢点·" : "") +
                (slice38 ? "劈吊" : bridge36 ? "过渡·" + baseName : baseName)) +
      (smashClass === "heavy"
        ? "·重杀"
        : smashClass === "point"
          ? "·点杀"
          : smashClass === "half"
            ? "·半杀"
            : smashClass === "passive"
              ? "·被动杀"
              : ""),
    classicSmash: type === "smash" ? aim13?.vertical : undefined,
    targetX: laneTargetX,
    targetDepth: depth,
    actualX: actualX,
    actualDepth: actualDepth,
    toX: actualX,
    toY: sign * actualDepth,
    sigmaX: sigmaX,
    sigmaY: sigmaY,
    deviation: dist2(actualX, actualDepth, laneTargetX, depth),
    speedKmh: speedKmh,
    speedNet: speedKmh * (punishable ? 0.4 : def.netRatio || 0.35),
    speedArrival: speedKmh * (def.arrRatio || 0.25),
    dur: durEst,
    peak: peak || contact.z,
    fault: fault,
    quality: q,
    contactScore: cs,
    smashClass: smashClass,
    smashPower: smashPower,
    smashContact: smashContact,
    smashVertical: smashVertical,
    charge: charge || 0,
    recover: recover,
    stun: stun,
    balanceCost: balanceCost,
    rush: rush,
    extreme: extremeF,
    proDeep: proDeep,
    dirLane: dirLane,
    passive: passive,
    color: def.color,
    tag: def.tag,
    reason: opts.reason || "",
    tactic: opts.tactic || "",
    netStreak: netPressure,
    netHigh: netHigh,
    punishable: punishable,
    crossNet: !!opts.crossNet,
    situation: sit,
    opp: opp,
    pressure: pressure,
    control: control,
    tier: sit.tier,
    posture: contact.posture || "正位",
    posturePower: posturePower,
    netQuality: netQuality,
    netModel: netModel,
    netRoll: netRoll,
    rollFail: rollFail,
    netDanger: netModel ? netModel.danger : null,
    landOffset: landOffset,
    sideProx: sideProx,
    sameSide: sameSide,
    lanePress: lanePressEff,
    sideSigmaMul: sideSigmaMul,
  };
}

export { computeShot, netModelOf, resolveShotIntent };
