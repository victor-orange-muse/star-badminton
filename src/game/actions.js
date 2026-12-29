import { sfxHit, tone } from "../audio/sound.js";
import { TUNING, motionConfig } from "./config/defaults.js";
import { KEYMAP } from "./config/shotTypes.js";
import { bufferTriggerRadius, classifyContact, contextOf, evaluateContact } from "./contact.js";
import { launchComputed } from "./launch.js";
import { launchServe } from "./match.js";
import { clamp, dist2 } from "./math.js";
import { effReachOf, playerReachFor, reachTolOf } from "./movement.js";
import { computeShot, netModelOf, resolveShotIntent } from "./shots.js";
import { LONG_PRESS, ball, cpu, gameState, input, netDuel, player, shotKeyHeld, shotPress } from "./state.js";
import { chooseDynamic, preparationWindow } from "./dynamic.js";
import { manualStroke, modernAim, modernIntent, modernStroke } from "../input/modern.js";
import { report26 } from "../input/shotPad.js";
import { addFloat, burst, chargeEffect } from "../render/effects.js";
import { qualityColor, qualityGrade, showBanner, updateHud } from "../ui/battle/hud.js";

function currentDirLane() {
  var mx = input.mx;
  if (Math.abs(mx) > 0.32) return mx < 0 ? -1 : 1;
  if (gameState.timeNow - input.lastDirAt < 0.45 && input.lastDirX !== 0) return input.lastDirX;
  /* 站进左/右半场（|x|≥0.45m）没选方向，默认打同侧直线边线——
   不然跑到一边站稳了松开方向键，出手又变回中路，落点永远不靠边。
   想打对角就按反方向；中轴附近没选方向仍是中路。 */
  if (Math.abs(player.x) >= 0.45) return player.x < 0 ? -1 : 1;
  return 0;
}
function forwardIntent() {
  // 仅供测试钩子读取前压方向采样，不决定球种。平高只看 Z 短按 + 身前高点击球点，与方向键无关。
  if (input.my < -0.32) return true;
  if (input.my > 0.32) return false;
  if (input.dragTarget && input.dragTarget.y < player.y - 0.55) return true;
  return gameState.timeNow - input.lastDirYAt < 0.4 && input.lastDirY < 0;
}
/* ============ 玩家击球 ============ */
function chargeCap() {
  // 蓄力上限由击球点+局面决定：机会好白线才到满格，深高远/受压蓄不满
  if (gameState.shot && gameState.shot.hitter === "cpu") {
    var contact0 = evaluateContact(player, true);
    var cls = classifyContact(player, contact0, gameState.shot, { forPlayer: true });
    if (contact0.hand === "反手") return 0; // 反手抽球不蓄力杀
    if (cls.low || cls.overTopLate) return 0;
    var cap = clamp(0.28 + 0.88 * cls.sit.opp, 0.28, 1); // 白线随机会走
    if ((contact0.posturePower || 1) < 0.72)
      cap = Math.min(cap, 0.35); // 侧身拉满蓄不满：只能点杀/过渡
    else if ((contact0.posturePower || 1) < 0.85) cap = Math.min(cap, 0.62);
    if (cls.canPoint) cap = Math.min(cap, 0.35);
    else if (!cls.canHeavy && cls.canSmash) cap = Math.min(cap, 0.82);
    if (
      (gameState.shot.type === "clear" || gameState.shot.type === "lift") &&
      gameState.shot.actualDepth > 5.55 &&
      player.y > 4.9
    )
      cap = Math.min(cap, 0.62);
    return cap;
  }
  if (player.y > 5.9) return 0.78;
  return 1;
}
function playerHit(key, charge, opts) {
  opts = opts || {};
  /* 意图锁定：站位区（后场/网前）以按键瞬间为准存进缓冲，缓冲期间跑过
   2.45m 分界线球种不翻面——按出来是什么球，按键那一刻就定了。 */
  var lockCtx = opts.ctx || contextOf(player);
  var mkPending = function (until) {
    return {
      plan: opts.plan,
      key: key,
      charge: charge || 0,
      zMode: opts.zMode || (key === "z" ? "long" : null),
      ctx: lockCtx,
      snap: opts.snap || null,
      until: until,
      dropVariant: opts.dropVariant || null,
      forceCross: !!opts.forceCross,
      atk: !!opts.atk,
      decided: opts.decided !== false,
      how: opts.how || null,
      decideUntil: opts.decideUntil || 0,
      pressAt: opts.pressAt || gameState.timeNow,
      // 缓冲绑当前来球：来球换了/回合结束，旧缓冲在 update 里静默作废，
      // 不会残留到下一拍先触发（按高远出吊球的根源）。接发提前按键时
      // 发球还没打出，awaitServe 标记等发球打出后绑到那颗球上。
      forShot:
        gameState.state === "rally" && gameState.shot && gameState.shot.hitter === "cpu"
          ? gameState.shot
          : null,
      awaitServe: gameState.state === "serveWait" && gameState.server !== "you",
    };
  };
  /* 新意图覆盖旧缓冲：pending 的执行走 tryPlayerHit 不经这里，进
   playerHit 的都是新意图，旧 pending 一律作废（先点 X 改主意按 Z，
   X 的缓冲不再抢先触发）。返回值：false=被 whiffCd 吞，其余
   true=已处理（击中/已缓冲/明确忽略）。 */
  gameState.pendingHit = null;
  if (gameState.state === "serveWait") {
    if (gameState.server === "you") {
      if (key === "z") launchServe("flick");
      else if (key === "x") launchServe("short");
      else addFloat(player.x, player.y, 2.1, "请选择长发或短发", "#ffe45e", 24);
    } else {
      gameState.pendingHit = mkPending(gameState.timeNow + 3.2); // 接发提前按键缓冲到球进圈
      if (!opts.plan?.dynamic) player.swing = 1;
    }
    return true;
  }
  if (gameState.state !== "rally") return true; // 非回合按键直接忽略，不留残留到下一分
  if (player.whiffCd > 0) return false;
  if (!gameState.shot || gameState.shot.hitter !== "cpu") return true; // 自己出球飞行中按键不建缓冲：旧版存下过期缓冲，对手回球瞬间必挥空+锁0.18s吞掉下一拍
  if (opts.plan?.dynamic) {
    gameState.pendingHit = mkPending(gameState.timeNow + preparationWindow);
    return true;
  }
  player.swingKind = KEYMAP[lockCtx][key]; // Only the confirmed contact starts a full swing.
  var bufferUntil =
    bufferTriggerRadius(gameState.shot, key, opts.zMode || (key === "z" ? "long" : null), lockCtx) !== null
      ? gameState.timeNow +
        Math.max(motionConfig.params.swingWindow, gameState.shot.dur * (1 - gameState.shot.t) + 0.05)
      : gameState.timeNow + motionConfig.params.swingWindow; // 接短发/平高Z按早了也等球进触发圈（触发时刻可能晚于450ms窗口）
  /* 空中按键缓冲延长到落地后0.15s：旧版X/C缓冲只有450ms，空中提前按
   （球还高于够球点/还没进判定圈）窗口在球降到可打高度前就过期，
   表现为空中按了没反应、落地才能打。腾空期间的意图必须活到落地。 */
  if (player.jumpT >= 0) {
    var jumpRemain = Math.max(0, (player.jumpLock ? player.jumpLock.dur : player.jumpDur) - player.jumpT);
    bufferUntil = Math.max(bufferUntil, gameState.timeNow + jumpRemain + 0.15);
  }
  var trigR = bufferTriggerRadius(gameState.shot, key, opts.zMode || (key === "z" ? "long" : null), lockCtx);
  var sideNow = evaluateContact(player, true);
  var sideReadyNow =
    sideNow.rel <= 0.05 &&
    sideNow.dxy <= playerReachFor(sideNow, gameState.shot.type) &&
    ball.z >= 0.05 &&
    ball.z <= effReachOf(player) + reachTolOf(player, gameState.shot.type); // 球已到身侧/身后且在椭圆判定内：侧身过渡立刻出拍，不等它滑到身后更远
  if (
    trigR !== null &&
    !sideReadyNow &&
    ball.y <= player.y + 0.15 &&
    (dist2(ball.x, ball.y, player.x, player.y) > trigR ||
      ((key === "z" || key === "x") && lockCtx === "back" && ball.y < player.y - 0.45))
  ) {
    // 后场Z：球还在身前0.45m外先缓冲，等进窗口
    gameState.pendingHit = mkPending(bufferUntil);
    return true; // 球还没进触发圈：存缓冲，不提前勉强出拍
  }
  /* C 扑压等高点：球已进圈但还在往身前飞、高度够扑时先缓冲半拍，
   等 rel/高度进扑压几何再出拍；旧版这一刻直接判推球，扑压被吃掉。
   球已低过网带一截则不等，立刻推/挡不让它再掉。 */
  if (
    !opts.plan &&
    key === "c" &&
    lockCtx === "net" &&
    ball.y > -0.05 &&
    ball.y < player.y - 0.05 &&
    ball.z >= 1.62
  ) {
    var cNow0 = evaluateContact(player, true);
    var cls0 = classifyContact(player, cNow0, gameState.shot, { forPlayer: true, ctx: lockCtx });
    if (!cls0.canNetKill && gameState.shot.t < 0.92) {
      gameState.pendingHit = mkPending(bufferUntil);
      return true;
    }
  }
  /* 决策窗：球已进窗口但手指还按着，先缓冲到松手/按满0.18s再出拍——
   松手=快球立刻出，按满=控节奏。点按不加等待（松手即出），
   翻不翻看按钮颜色：金色=快球锁上，青色=控节奏锁上。
   球快过身/掉太低时 update 里提前放行出快球，不为等决策把球等丢。 */
  if (opts.decideUntil && gameState.timeNow < opts.decideUntil && shotKeyHeld[key]) {
    gameState.pendingHit = mkPending(bufferUntil);
    return true;
  }
  opts.ctx = lockCtx;
  if (tryPlayerHit(key, charge, opts)) return true;
  gameState.pendingHit = mkPending(bufferUntil);
  return true;
}
function tryPlayerHit(key, charge, opts) {
  if (gameState.shot?.fault === "net") return false;
  if (typeof opts === "boolean") opts = { zMode: opts ? "short" : "long" }; // 兼容旧调用
  opts = opts || {};
  var contact = evaluateContact(player, true);
  if (ball.z > contact.wing34.ceiling38) return false;
  const quickPush36 = opts.plan?.type === "push" && !opts.plan.far && !opts.plan.block;
  // A prepared far block meets the cork as it crosses to our side.
  // Waiting another 16 cm forces a vertical scoop on a tumbling net shot.
  const farBlock = opts.plan?.far || (opts.plan?.zone==="net" && opts.plan.slot===2);
  if ((farBlock || quickPush36) && ball.y <= 0) return false;
  if (
    quickPush36 &&
    ball.z < 1.6 &&
    ball.y < Math.min(0.2, Math.abs(gameState.shot.toY) * 0.27) &&
    gameState.shot.t < 0.92
  )
    return false;
  if (
    opts.plan?.type === "lift" &&
    ball.y < Math.min(0.2, Math.abs(gameState.shot.toY) * 0.27) &&
    ball.z < 1.84 &&
    gameState.shot.t < 0.93
  )
    return false;
  if (
    !quickPush36 && !farBlock &&
    opts.plan &&
    ball.y < Math.min(opts.plan.type === "netKill" ? 0.045 : 0.16, Math.abs(gameState.shot.toY) * 0.45) &&
    gameState.shot.t < 0.92 &&
    ball.z < 1.8
  )
    return false;
  /* Z/X 按下瞬间球已在身前窗口时，用按下那一刻的击球点判球种：
   缓冲等球进圈期间球会滑到身后，判定仍以按下那一刻为准。
   快照只在 0.45s 内有效，提前按键（球还远）不拍快照，按接触瞬间判。 */
  var snap = null;
  var judgeContact = snap ? snap.contact : contact;
  var judgeActor = snap ? { x: snap.px, y: snap.py } : player;
  if (opts.plan?.dynamic) {
    const intent = chooseDynamic(contact, player, cpu, gameState.shot, opts.plan.direction);
    key = intent.key;
    opts.ctx = intent.ctx;
    opts.plan.x = intent.x;
  }
  var lane0 = opts.plan ? Math.sign(opts.plan.x) : currentDirLane();
  const modern = opts.plan?.modern;
  const manual = modern && !opts.plan.dynamic;
  // Manual shots classify the contact for quality only. Only the automatic
  // mode may substitute a different stroke in response to a late contact.
  var resolved = manual ? manualStroke(opts.plan,
    classifyContact(judgeActor,judgeContact,gameState.shot,{forPlayer:true,ctx:opts.ctx}),
    ball.x,contact) : resolveShotIntent(key, judgeActor, true, judgeContact, gameState.shot, {
    zMode: opts.zMode || "long",
    lane: lane0,
    ctx: opts.ctx,
    dropVariant: opts.dropVariant,
    forceCross: opts.forceCross,
    ...(modern && modernIntent(key, Math.abs(ball.y), contact, gameState.shot, opts.ctx, opts.plan.held)),
  });

  if (modern) {
    if (!manual) resolved = modernStroke(key, gameState.shot, resolved);
    charge = resolved.power;
  } else if (opts.plan) {
    const p = opts.plan,
      cls = resolved.cls;

    p.canAttack = p.type === "netKill" ? cls.canNetKill : cls.canSmash || cls.canPoint;
    const cross = p.x * ball.x < 0 && p.ctx === "net" && key === "x";
    resolved = {
      block: p.block,
      type: p.type,
      cls,
      reason: p.name,
      intercept: cls.intercept,
      crossNet: cross,
      farBlock: p.far,
      dropVariant: p.fast ? "fast" : "slow",
      netModel:
        p.ctx === "net"
          ? netModelOf(contact, cls.sit, { crossNet: cross, contactDepth: Math.abs(ball.y) })
          : null,
      capCharge: p.type === "smash" ? (cls.canPoint ? 0.35 : cls.canHeavy ? 1 : 0.78) : null,
      smashCap: p.canAttack ? (cls.canPoint ? "point" : cls.canHeavy ? null : "half") : "point",
    };
  }
  var type = resolved.type;

  var reach = playerReachFor(contact, gameState.shot && gameState.shot.type); // 侧身椭圆判定：身前1.50/两侧约1.86/身后约1.77m；接短发身前补到1.85m封顶1.95m
  var reachable =
    contact.dxy <= reach &&
    ball.y > -0.05 &&
    ball.z >= 0.05 &&
    ball.z <= effReachOf(player) + reachTolOf(player, gameState.shot && gameState.shot.type);
  if (
    !reachable &&
    contact.dxy <= reach + TUNING.lunge &&
    ball.y > -0.05 &&
    ball.z >= 0.05 &&
    ball.z <= effReachOf(player) + reachTolOf(player, gameState.shot && gameState.shot.type)
  ) {
    // 扑救伸拍+0.10m，只做伸拍动画，绝不瞬移角色位置
    player.lunge = 0.3;
    reachable = true;
  }
  if (!reachable) {
    gameState.lastContact = contact;
    return false;
  }
  if (modern) {
    if (!opts.plan.dynamic) {
      opts.plan.block = !!(resolved.block || resolved.farBlock);
      opts.plan.slice = resolved.slice;
      opts.plan.modernAim = modernAim(opts.plan, type, gameState.shot.type === "smash");
    }
    // Commit only once reachable. Earlier attempts can still fail or change technique.
    Object.assign(opts.plan, {
      name: resolved.reason, type, wind29: charge,
      canAttack: type === "netKill" ? resolved.cls.canNetKill : resolved.cls.canSmash || resolved.cls.canPoint,
    });
  }
  gameState.pendingHit = null;
  contact = judgeContact; // 质量/手位与球种判定同源（快照或接触瞬间）
  player.swing = 1;
  player.swingKind = type;
  gameState.rally++;
  var lane = lane0; // 击球前一瞬间采样并锁定
  if (resolved.crossNet && lane === 0) lane = ball.x > 0 ? -1 : 1; // 勾对角已由方向选定；没选方向不自动勾（挡远网默认直线）
  var intercept = resolved.intercept;
  var c = computeShot("you", type, contact, lane, charge || 0, {
    plan: opts.plan,
    intercept: intercept,
    reason: (contact.hand === "反手" ? "反手·" : "") + resolved.reason,
    capCharge: resolved.capCharge,
    smashCap: resolved.smashCap,
    crossNet: resolved.crossNet,
    netStreak: netDuel.streak,
    hand: contact.hand,
    dropVariant: resolved.dropVariant || opts.dropVariant,
    situation: resolved.cls.sit,
    block: !!resolved.block,
    farBlock: !!resolved.farBlock,
    netModel: resolved.netModel || null,
    oppBaseDepth: Math.abs(cpu.y),
    contactDepth: clamp(Math.abs(player.y) - (contact.rel || 0), 0, 6.7),
    incomingType: gameState.shot ? gameState.shot.type : null,
  });
  player.recover = player.recoverTotal = c.recover;
  if (type === "smash" && c.smashClass === "heavy") gameState.shake = Math.max(gameState.shake, 6);
  var s = launchComputed("you", c, ball.x, ball.y, ball.z, contact);
  if (opts.plan) {
    if (s.review33) s.review33.preview = opts.plan.preview33;
    report26(opts.plan, s);
  }
  sfxHit(type, contact.quality, c.smashClass);
  if (opts.plan && opts.plan.wind29 > 0.6 && (type === "smash" || type === "netKill")) {
    const w = opts.plan.wind29;
    chargeEffect.ring29 = { t: gameState.timeNow, x: ball.x, y: ball.y, z: ball.z, power: w };
    tone(109, 0.14, "sine", 0.3 * w, 42);
    tone(1650, 0.048, "triangle", 0.07 * w, 610, 0.015);
  }
  /* 播报只报质量分级，不报球种名/降级原因（原因留测试面板） */
  if (contact.quality === "perfect") {
    if (type !== "smash") showBanner("完美！", "#ffd23f");
    burst(ball.x, ball.y, ball.z, "#ffd23f", 26, 140);
  } else
    addFloat(
      player.x,
      player.y,
      2.25,
      qualityGrade(contact.quality),
      qualityColor(contact.quality),
      contact.quality === "weak" ? 24 : 21,
    );
  updateHud();
  return true;
}
function startCharge() {
  if (gameState.state === "serveWait") {
    playerHit("c", 0);
    return;
  }
  if (gameState.state !== "rally") return;
  gameState.pendingHit = null; // 新意图覆盖旧缓冲，松手不再被旧意图抢拍
  /* 近网/中前场 C 是扑压意图，不进蓄力：站位深≤3.05m 且来球落点在
   网前区(≤2.75m)或球已进网前时直接走扑压缓冲。旧版只认2.45m分界，
   站深一点按 C 就进蓄力杀球流程，扑压永远出不来。来球落深(高远/挑)
   时中前场 C 仍是蓄力杀，不误抢。 */
  var killIntent =
    contextOf(player) === "net" ||
    (Math.abs(player.y) <= 3.05 &&
      gameState.shot &&
      gameState.shot.hitter === "cpu" &&
      ((gameState.shot.actualDepth !== undefined && gameState.shot.actualDepth <= 2.75) ||
        Math.abs(ball.y) <= 2.6));
  if (killIntent) {
    playerHit("c", 0, { ctx: "net" });
    return;
  }
  if (!player.charging) {
    player.charging = true;
    player.charge = 0;
    player.chargeCtx = contextOf(player);
  } // 单独 C 仅蓄力。Shift 加速配合 C 可抢高点。
}
function releaseCharge() {
  if (!player.charging) return;
  var ch = Math.min(player.charge, chargeCap());
  player.charging = false;
  player.charge = 0;
  playerHit("c", ch, { ctx: player.chargeCtx || "back" }); // 蓄力期间跑到网前，松手仍是杀球意图
  updateHud();
}
/* 点按/长按选球（无双击、无空格）：
     点按=快球：后场 Z平高 X软压 / 网前 Z推球 X勾对角 / C点杀
     长按=控节奏：后场 Z高远 X慢吊 / 网前 Z挑球 X放小球（C按住=蓄力重杀）
   按下先按快球建缓冲，松手/按满二选一定版，不猜：
   - 点按：0.18s 内松手，快球定版（翻金色），球到位立刻出拍；
   - 长按：按满 0.18s，控节奏定版（翻青色、进度条满格），松手不翻回。
   提前按（球还在飞）最好：定版后等球到位自动出拍；球已进窗口才按的，
   决策窗等到松手/按满再出拍，击球点判定用按下瞬间快照，不因等待变差；
   球快过身/掉太低时提前放行出快球——来不及长按的局面本来就该打快球。
   再按同键=重新选（旧定版作废，点按/长按重新判）。
   内部编码：atk=true 快球版，zMode short=平高/推球、long=高远/挑球，
   dropVariant fast=软压/勾对角、slow=慢吊/放小球。 */
function fastNameOf(key, ctx) {
  return KEYMAP[ctx].labels[key === "z" ? 0 : 1];
}
function ctrlNameOf(key, ctx) {
  return KEYMAP[ctx].ctrlLabels[key === "z" ? 0 : 1];
}
function lockPendingControl(key) {
  // 长按满0.18s：快球缓冲改控节奏定版
  if (!gameState.pendingHit || gameState.pendingHit.key !== key || gameState.pendingHit.decided) return false;
  gameState.pendingHit.atk = false;
  gameState.pendingHit.decided = true;
  gameState.pendingHit.how = "长按";
  gameState.pendingHit.decideUntil = 0;
  if (key === "z") gameState.pendingHit.zMode = "long";
  else {
    gameState.pendingHit.dropVariant = "slow";
    gameState.pendingHit.forceCross = false;
  }
  addFloat(player.x, player.y, 2.35, ctrlNameOf(key, gameState.pendingHit.ctx) + "·控节奏", "#7df9ff", 24);
  tone(760, 0.07, "sine", 0.07);
  updateHud(); // 按钮立刻翻青色控节奏标签，锁没锁上不用猜
  return true;
}
function pressElapsed(key) {
  // 本次按下已持续多久：真实时间与游戏时间取大（慢动作/暂停时手指的真实时长也算，帧间松手不被帧量化吞掉）
  var pr = shotPress[key];
  if (!pr) return 0;
  return Math.max(
    gameState.timeNow - pr.at,
    performance.now() / 1000 - (pr.atReal || performance.now() / 1000),
  );
}
function clearAtkInput() {
  shotKeyHeld.z = shotKeyHeld.x = false;
  shotPress.z = shotPress.x = null;
}
function pressShotKey(key) {
  if (gameState.state === "serveWait" && gameState.server === "you") {
    gameState.pendingHit = null;
    clearAtkInput();
    playerHit(key, 0);
    return;
  } // 你发球：点按 Z 远球 / X 近球，长按不参与
  if (gameState.state !== "rally" && gameState.state !== "serveWait") return; // 接发也可提前按键缓冲
  shotKeyHeld[key] = true;
  var now = gameState.timeNow;
  gameState.pendingHit = null; // 新意图覆盖旧缓冲：再按同键重新选，先点过 X 再按 Z，X 缓冲不再抢先触发
  if (player.charging) {
    player.charging = false;
    player.charge = 0;
  } // 蓄力中改按 Z/X，松开 C 不再补一记杀球
  var snap = null;
  if (gameState.state === "rally" && gameState.shot && gameState.shot.hitter === "cpu") {
    var c0 = evaluateContact(player, true);
    if (
      c0.dxy <= playerReachFor(c0, gameState.shot.type) + 0.3 &&
      ball.y > -0.05 &&
      ball.z >= 0.05 &&
      ball.z <= effReachOf(player) + 0.3
    )
      snap = { contact: c0, px: player.x, py: player.y, at: gameState.timeNow };
  }
  var ctx = contextOf(player);
  /* 按下先建快球版缓冲、未定版：松手=点按快球定版，按满0.18s=长按控节奏定版 */
  if (key === "z")
    playerHit("z", 0, {
      zMode: "short",
      ctx: ctx,
      snap: snap,
      atk: true,
      decided: false,
      decideUntil: now + LONG_PRESS,
      pressAt: now,
    });
  else
    playerHit("x", 0, {
      ctx: ctx,
      snap: snap,
      dropVariant: "fast",
      forceCross: false,
      atk: true,
      decided: false,
      decideUntil: now + LONG_PRESS,
      pressAt: now,
    }); // 网前轻点=挡远网（方向选对侧才勾），长按=细腻小球
  shotPress[key] = { at: now, atReal: performance.now() / 1000, pending: gameState.pendingHit };
  updateHud();
}
function releaseShotKey(key) {
  var heldFor = pressElapsed(key); // 先量时长再清状态：帧间按满0.18s松手也算长按，不等下一帧
  shotKeyHeld[key] = false;
  shotPress[key] = null;
  if (gameState.pendingHit && gameState.pendingHit.key === key && !gameState.pendingHit.decided) {
    if (heldFor >= LONG_PRESS)
      lockPendingControl(key); // 按满0.18s=长按控节奏
    else {
      gameState.pendingHit.decided = true;
      gameState.pendingHit.how = "点按";
      gameState.pendingHit.decideUntil = 0;
    } // 0.18s内松手=点按快球定版
  }
  updateHud();
}

export {
  chargeCap,
  clearAtkInput,
  currentDirLane,
  forwardIntent,
  lockPendingControl,
  playerHit,
  pressElapsed,
  pressShotKey,
  releaseCharge,
  releaseShotKey,
  startCharge,
  tryPlayerHit,
};
