/* ============ 球路模型 ============ */
/* 轨迹模型（2026-12-19 真实物理版）：全部球种同一条方程 a=-g-k|v|v
   （k=g/vt²，vt=6.7m/s 现实终端速度），严谨预制积分表、运行时查表插值。
   出手只解两个未知量（初速 V + 出手角），约束按球种选一对：
   mode=apex 高远/平高/挑/推/高远发球：落点 + 弧顶高度；
   mode=net  吊/小球/短发/抽/扑球：落点 + 过网高度；
   mode=speed 杀球：连续杀速公式定 V + 过网高度（落点是方程输出）。
   弧顶位置、过网高、飞行时间、衰减全是方程输出，不再硬塞控制点——
   羽毛球非对称抛物线自然成立：上升缓、弧顶圆滑、下降陡直且下坠封顶
   在终端速度，水平速度单调衰减，无折线/S形/三角形。
   弧顶位置是方程输出（三档弧顶试行，Victor 定：平高4.5/高远7/挑球9m，
   挑球比高远还高）：高远弧顶7.0m在过网后约2.7m、平高4.5m在过网后
   约2.0m、挑球9.0m在过网后约4.1m，之后缓降、近底线才
   陡落；把弧顶硬推到底线前正是旧版三角形根源。def.dur 是该弧顶下
   自然飞行时间，节奏滑杆默认值更短，差值由时间缩放 λ 压回（见引擎），
   弧形不变、初速同步 ×λ。
   pace/dur/apexDepth 是名义击球点下方程解出的参考值（面板/统计估算用），
   实战初速由反解给出、面板=轨迹合速度×3.6 与画面同源。移速/杀速区间/
   点按/长按选球冻结。 */
var SHOT_DEFS = {
  clear: {
    name: "高远球",
    depth: 6.38,
    laneX: 2.14,
    peak: 7.0,
    apexDepth: 2.66,
    dur: 2.01,
    pace: 52.5,
    ang0: 38,
    sigmaX: 0.105,
    sigmaY: 0.12,
    netFault: 0.002,
    recover: 0.3,
    color: "#37e0ff",
    tag: "防守高远·弧顶7.0m过网后缓降·近底线陡落两角·飞约1.92s初速约198",
    intercept: 5.95,
    jitter: 0.08,
    mode: "apex",
    netTarget: null,
    netRatio: 0.26,
    arrRatio: 0.15,
  },
  flatClear: {
    name: "平高球",
    depth: 6.32,
    laneX: 2.16,
    peak: 4.05,
    apexDepth: 1.98,
    dur: 1.5,
    pace: 44,
    ang0: 21,
    sigmaX: 0.105,
    sigmaY: 0.12,
    netFault: 0.004,
    recover: 0.38,
    color: "#ffb340",
    tag: "平高弧顶4.5m试行·出手角约21°·主动飞约1.06s初速约224·中场球高约4.2m跳截够不着，退后场下降段才截得到",
    intercept: 3.06,
    jitter: 0.08,
    mode: "apex",
    netTarget: null,
    netRatio: 0.33,
    arrRatio: 0.14,
  },
  drop: {
    name: "吊球",
    depth: 0.8,
    laneX: 1.9,
    peak: 2.82,
    apexDepth: -2.6,
    dur: 1.04,
    pace: 14,
    ang0: 15,
    sigmaX: 0.085,
    sigmaY: 0.11,
    netFault: 0.002,
    recover: 0.34,
    color: "#51ff9e",
    tag: "慢吊约45贴网落0.75m/快吊88-125落发球线后打退深/软压约140压中场3.6m限制回球·弱吊回高被扑",
    intercept: 0.85,
    jitter: 0.14,
    mode: "net",
    netTarget: 1.63,
    netRatio: 0.46,
    arrRatio: 0.41,
  },
  smash: {
    name: "杀球",
    depth: 4.3,
    laneX: 2.08,
    peak: 0,
    dur: 0.4,
    pace: 98,
    ang0: -12,
    sigmaX: 0.15,
    sigmaY: 0.24,
    netFault: 0.004,
    recover: 0.55,
    color: "#ff5e3a",
    tag: "杀速连续区间·站立满格400/垂直起跳432·落点衰减由方程输出",
    intercept: 2.35,
    jitter: 0.2,
    mode: "speed",
    netTarget: 1.64,
    netRatio: 0.3,
    arrRatio: 0.09,
  },
  drive: {
    name: "抽球",
    depth: 5.15,
    laneX: 2.1,
    peak: 1.95,
    apexDepth: 0.34,
    dur: 0.88,
    pace: 55,
    ang0: 6,
    sigmaX: 0.135,
    sigmaY: 0.26,
    netFault: 0.006,
    recover: 0.4,
    color: "#ff9f43",
    tag: "后场低手位平抽/高抽过渡",
    intercept: 4.15,
    jitter: 0.2,
    mode: "net",
    netTarget: 1.9,
    netRatio: 0.32,
    arrRatio: 0.1,
  },
  lift: {
    name: "挑球",
    depth: 6.42,
    laneX: 2.1,
    peak: 6.55,
    apexDepth: 4.08,
    dur: 2.44,
    pace: 56.4,
    ang0: 61,
    sigmaX: 0.115,
    sigmaY: 0.08,
    netFault: 0.002,
    recover: 0.3,
    color: "#37e0ff",
    tag: "挑球弧顶9.0m试行（比高远7m还高）·挑深底线两角·飞约2.32s初速约208（放慢飞行压球速，不再破300）·好球必到位",
    intercept: 5.85,
    jitter: 0.06,
    mode: "apex",
    netTarget: null,
    netRatio: 0.52,
    arrRatio: 0.15,
  },
  net: {
    name: "小球",
    depth: 0.42,
    laneX: 1.55,
    peak: 2.33,
    apexDepth: -0.68,
    dur: 1.04,
    pace: 6,
    ang0: 60,
    sigmaX: 0.085,
    sigmaY: 0.12,
    netFault: 0.012,
    recover: 0.28,
    color: "#51ff9e",
    tag: "贴网过失速慢落·斗网有来回",
    intercept: 0.45,
    jitter: 0.1,
    mode: "net",
    netTarget: 1.615,
    netRatio: 0.86,
    arrRatio: 1.0,
  },
  push: {
    name: "推挑球",
    depth: 6.1,
    laneX: 2.08,
    peak: 3.1,
    apexDepth: 2.92,
    dur: 1.27,
    pace: 20,
    ang0: 31,
    sigmaX: 0.115,
    sigmaY: 0.18,
    netFault: 0.005,
    recover: 0.36,
    color: "#ffd23f",
    tag: "网前推球弧顶3.1m（低点推挑3.55m）压底线两角·飞约1.21s初速约75·低于平高4.5m、高于抽球/挡远网",
    intercept: 5.9,
    jitter: 0.18,
    mode: "apex",
    netTarget: null,
    netRatio: 0.61,
    arrRatio: 0.24,
  },
  netKill: {
    name: "扑球",
    depth: 3.2,
    laneX: 1.6,
    peak: 2.0,
    apexDepth: -1.2,
    dur: 0.4,
    pace: 24,
    ang0: -15,
    sigmaX: 0.11,
    sigmaY: 0.22,
    netFault: 0.018,
    recover: 0.42,
    color: "#ff5e3a",
    tag: "网前高点扑压下压·近距离抢时间",
    intercept: 1.3,
    jitter: 0.16,
    mode: "net",
    netTarget: 1.62,
    netRatio: 0.62,
    arrRatio: 0.28,
  },
  serveShort: {
    name: "网前短球发球",
    depth: 2.28,
    laneX: 1.0,
    peak: 1.64,
    apexDepth: -0.13,
    dur: 0.85,
    pace: 12,
    ang0: 22,
    sigmaX: 0.1,
    sigmaY: 0.12,
    netFault: 0,
    recover: 0.3,
    color: "#ffe45e",
    tag: "对角网前",
    intercept: 2.2,
    jitter: 0.12,
    mode: "net",
    netTarget: 1.64,
    netRatio: 0.48,
    arrRatio: 0.48,
  },
  serveFlick: {
    name: "高远发球",
    depth: 6.22,
    laneX: 1.35,
    peak: 4.9,
    apexDepth: 3.44,
    dur: 1.71,
    pace: 40,
    ang0: 42,
    sigmaX: 0.14,
    sigmaY: 0.2,
    netFault: 0,
    recover: 0.32,
    color: "#37e0ff",
    tag: "对角底线·高弧缓降陡落",
    intercept: 5.5,
    jitter: 0.2,
    mode: "apex",
    netTarget: null,
    netRatio: 0.49,
    arrRatio: 0.16,
  },
};
/* 各球种初速上限 km/h（λ=1 名义口径）：面板估计封顶与轨迹反解共用。
   反解必须有上限——抽球/扑球高点击球时「落点+过网高」存在超高速直线
   退化解（4400km/h、飞行0.03s），无上限二分会钻进去显示四位数球速。
   上限抬高约13%（抽260→300/高远310→350/扑120→138/平高295→335/
   吊90→102/挑165→188/推115→130）：旧上限在低点高远、平抽、弱扑时
   顶死，落点够不着靠水平拉伸硬凑（面板速超上限5-15%），抬高后拉伸
   样本大减；杀球432是垂直起跳完美满蓄上限（站立400）、小球/发球无拉伸，不动。 */
var SHOT_SPEED_CAP = {
  smash: 462,
  flatClear: 310,
  clear: 320,
  drop: 102,
  drive: 262,
  lift: 232,
  push: 130,
  netKill: 152,
  net: 42,
  serveShort: 62,
  serveFlick: 165,
}; // 挑球弧顶9m在游戏时钟λ≈1.05下初速约208，上限232（×λ后约244）封死贴网陡挑的超速退化解，极端贴网宁可落短也不破300；高远7m低点约214，上限300→320留余量
/* 职业球速对照锚点（初速 km/h）：面板速是游戏压缩时钟下的合速度，非杀球球种折算真实约÷1.11（λ相似变换）；杀速由公式直接定。精英头顶球研究 Tsai 等经 Chen et al. 2009 转引——
   杀198-252(均224)/跳杀198-270(均245)/高远151-184(均172)/吊79-104(均90)，旧测速口径偏低；
   现代 BWF Hawk-Eye 比赛杀速男单顶尖约400+、重杀常见340-380。平高/抽/挑/推/网前无同口径
   系统研究，取职业比赛常见区间作参考。游戏节奏是压缩过的（飞行时间短于真实），初速系统性
   偏高一档换可玩性，对照表在统计报告里逐球种列游戏实测 vs 职业区间。 */
var PRO_SPEED_REF = {
  smashJump: {
    label: "垂直跳杀",
    pro: "340-410(顶尖400+)",
    note: "游戏上限432≈单打比赛顶尖读数（428级），只在完美满蓄出现；吉尼斯纪录565是工厂实验室测试、正式双打比赛约500，都不拿来对标单打",
  },
  smash: { label: "站立重杀", pro: "320-390", note: "与现代比赛口径同档" },
  half: { label: "半杀", pro: "260-330", note: "" },
  point: { label: "点杀", pro: "220-290", note: "" },
  flatClear: { label: "平高球", pro: "游戏参考", note: "主动弧顶约4m，低平抢时间" },
  drive: { label: "平抽球", pro: "160-230", note: "双打抽挡更快" },
  clear: { label: "高远球", pro: "游戏参考", note: "普通防守高远弧顶约7m，过网后继续上升，后场陡落" },
  lift: {
    label: "挑球",
    pro: "约90-180(无系统实测)",
    note: "文献里挑球=网前低下手高远(Cohen et al. 2015)，没有单独的弧顶/初速数据集；精英高远初速151-184(Tsai等经Chen et al. 2009转引)、高远弧顶约7.0m飞约2.34s(Zhou 2024)。游戏9.0m弧顶是试行夸张档，飞行放慢到约2.32s后初速约208，仍高于职业但不再是杀球量级的300+",
  },
  push: {
    label: "网前推球",
    pro: "约65-110(深推)",
    note: "推球无弧顶实测数据集，教练口径是网带附近低平弧线快速推到后场两角；同落点+弧顶反解下深推初速本就只有约65-85(双打中场平推更快)。弧顶3.1m介于抽球约2.0m与平高4.5m之间",
  },
  drop: {
    label: "慢吊",
    pro: "精英研究吊球79-104含快吊",
    note: "游戏慢吊约45km/h落0.6-1.5m降节奏（贴网慢吊本就慢，研究口径是全部吊球均值）",
  },
  chopDrop: {
    label: "快吊/劈吊",
    pro: "79-104(精英研究)",
    note: "游戏88-125km/h落发球线后2.3-3.0m，对方退深等杀时自动出，补慢吊与软压之间的速度带",
  },
  softPress: {
    label: "软压",
    pro: "杀球五六成力(教练口径)",
    note: "游戏约140km/h压中场限制回球、跟进网前（统一阻力k后同落点初速下移，轨迹不变）",
  },
  netKill: { label: "扑球", pro: "90-160", note: "" },
  net: { label: "小球", pro: "15-35", note: "" },
};
/* 职业男单失误统计锚点（2026-12-19 查）：
   - 奥运男单决赛1992-2012共6场537回合（J Sports Sci Med 2015 纵向研究）：
     直接得分36% / 受迫失误23% / 非受迫失误41%，平均每回合约10.3拍
     → 每拍终结性失误约6%，其余九成以上球都打进且基本到位。
   - GGAB 65场职业男单逐拍统计：每100拍制胜分2.1-5.5个、失误4.1-9.0个
     （业余玩家平均5.64/10.57，失误明显更多）。
   - 2025丹麦公开赛男单决赛乔纳坦 vs 石宇奇104分：非受迫失误54.8% /
     杀球制胜22.1% / 其他制胜13.5% / 受迫失误9.6%；杀球直接得分率
     11-19%、被挡回70-76%、杀球失误率11-13%。
   模型据此定调：不到位（短/回高）只在被动/受迫时明显出现，主动/均势
   几乎不短；失误以攻边线出界为主、杀球失误约一成、被动挑出界小概率。 */
var PRO_ERROR_REF = [
  "奥运男单决赛(1992-2012,537回合)：直接得分36% / 受迫失误23% / 非受迫失误41%，约10.3拍/回合",
  "职业男单逐拍(GGAB 65场)：每100拍制胜2.1-5.5个、失误4.1-9.0个——九成以上球打进且到位",
  "2025丹麦赛决赛(乔纳坦/石宇奇104分)：非受迫失误54.8% / 杀球制胜22.1% / 受迫失误9.6%；杀球失误11-13%、70-76%被挡回",
];
var KEYMAP = {
  // 点按=快球(labels)，长按=控节奏(ctrlLabels)；按钮随锁定状态翻面：金色=快球锁上，青色=控节奏锁上
  back: {
    z: "flatClear",
    x: "drop",
    c: "smash",
    labels: ["平高", "软压", "杀球"],
    subs: ["长按 高远控节奏", "长按 慢吊贴网", "点按点杀·按住蓄力"],
    fastSubs: ["已锁定·平高快球", "已锁定·软压快球", "点按点杀·按住蓄力"],
    ctrlLabels: ["高远", "慢吊", "杀球"],
    ctrlSubs: ["已锁定·高远控节奏", "已锁定·慢吊降节奏", "点按点杀·按住蓄力"],
    zone: "中后场",
  },
  net: {
    z: "push",
    x: "net",
    c: "push",
    labels: ["推球", "挡远网", "扑球"],
    subs: ["长按 挑球压底线", "长按 细腻小球", "高点扑压·低点挡远"],
    fastSubs: ["已锁定·推球快球", "已锁定·挡远网快球", "高点扑压·低点挡远"],
    ctrlLabels: ["挑球", "细腻小球", "扑球"],
    ctrlSubs: ["已锁定·挑球控节奏", "已锁定·细腻小球控节奏", "高点扑压·低点挡远"],
    zone: "近网",
  },
};

export { KEYMAP, PRO_ERROR_REF, PRO_SPEED_REF, SHOT_DEFS, SHOT_SPEED_CAP };
