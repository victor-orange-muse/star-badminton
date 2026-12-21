import { TUNING, motionConfig } from "../config/defaults.js";
import { clamp } from "../math.js";

/* 全部球种二次阻力公式：a = -g - k|v|v，k = g/vt²，vt=6.7m/s。
   出手初速/角度二分反解落点+弧顶/过网（见轨迹引擎），不手写速度剖面。 */
var PHYS = { g: TUNING.physG, vt: TUNING.terminalVz, k: 9.81 / (TUNING.terminalVz * TUNING.terminalVz) }; // k≈0.2185/m 全球种统一
function physKFor(type) {
  /* 全部球种同一条方程、同一个 k（Claude 审计问题1，已修）：游戏时钟
   λ≈1.11 的相似变换只放大 g_eff=λ²·9.81=12.2，阻力系数保持真实值
   k=9.81/vt²，弧形不变、飞行压缩、初速×λ。旧版高远/平高 k=0.2185、
   杀/吊/抽/挑等 k=0.272 分叉，杀球过网速低约25%、落点浅约0.7m，
   等于藏在 k 里给接杀方放水。放水只走显式滑杆：dragScale=全场阻力、
   downDragScale=杀球/扑球阻力（默认1.0=不放水，想让杀球好接自己拉）。 */
  var K = PHYS.k * (motionConfig.params.dragScale || 1);
  if (type === "smash" || type === "netKill") K *= motionConfig.params.downDragScale || 1;
  return clamp(K, 0.02, 0.6);
}
function speedAfterDecay(v0, type, seconds) {
  // 二次阻力沿速度方向的解析衰减 v(t)=v0/(1+k·v0·t)（忽略重力分量，供面板/钩子估算）
  var k = physKFor(type || "clear");
  return v0 / (1 + k * Math.max(0, v0) * Math.max(0, seconds));
}
function simulateDrag(K, g, z0, V, angDeg, netDist, dt, collect) {
  var vh = V * Math.cos((angDeg * Math.PI) / 180),
    vz = V * Math.sin((angDeg * Math.PI) / 180);
  var t = 0,
    d = 0,
    z = z0,
    apex = z0,
    apexD = 0,
    netZ = null;
  var pts = collect ? [{ t: 0, d: 0, z: z, hs: vh, vz: vz }] : null;
  while (t < 6) {
    var sp = Math.sqrt(vh * vh + vz * vz);
    var ah = -K * sp * vh,
      az = -g - K * sp * vz;
    var vh2 = vh + (ah * dt) / 2,
      vz2 = vz + (az * dt) / 2;
    var sp2 = Math.sqrt(vh2 * vh2 + vz2 * vz2);
    var ah2 = -K * sp2 * vh2,
      az2 = -g - K * sp2 * vz2;
    var pd = d,
      pz = z;
    d += vh2 * dt;
    z += vz2 * dt;
    vh += ah2 * dt;
    vz += az2 * dt;
    t += dt;
    if (z > apex) {
      apex = z;
      apexD = d;
    }
    if (netDist !== null && netZ === null && pd < netDist && d >= netDist) {
      var fn = (netDist - pd) / (d - pd || 1);
      netZ = pz + fn * (z - pz);
    }
    if (z <= 0 && t > 0.04) {
      var fl = pz / (pz - z || 1);
      var landD = pd + fl * (d - pd),
        landT = t - dt + fl * dt;
      if (collect) pts.push({ t: landT, d: landD, z: 0, hs: vh, vz: vz });
      return { T: landT, land: landD, apex: apex, apexD: apexD, netZ: netZ, pts: pts, vhEnd: vh, vzEnd: vz };
    }
    if (collect) pts.push({ t: t, d: d, z: z, hs: vh, vz: vz });
  }
  return { T: t, land: d, apex: apex, apexD: apexD, netZ: netZ, pts: pts, vhEnd: vh, vzEnd: vz };
}
function dragVForRange(K, g, z0, range, ang, netDist, hintV, vCap, fast) {
  // 固定出手角，初速二分到落点=range（落点随初速单调增）。
  // vCap 是硬上限：抽球/扑球高点击球时「落点+过网高」有超高速直线退化解
  // （实测4400km/h、飞行0.03s），角度二分会钻进去——初速封顶后该分支
  // 落点够不着，二分自动回到正常弧线分支，面板永不出现四位数。
  // hint 只作初猜：先把 [lo,hi] 扩到真夹住落点（旧版 lo=hint/2 可能高于
  // 真解，二分收敛到 lo 本身，初速被 hint 抬高一截）。
  var cap = Math.min(vCap || 240, 240); // 绝对天花板240m/s=864km/h，任何滑杆组合不破四位数
  var lo = 0.5,
    hi = Math.min(cap, hintV ? hintV * 1.7 + 8 : Math.max(16, range * 9));
  if (hintV) lo = Math.max(0.5, Math.min(hintV * 0.5, cap * 0.9));
  var sdt = fast ? 0.008 : 0.006; // fast=降弧顶试解专用粗算，落点精度仍在厘米级
  var guard = 0;
  while (lo > 0.5 && simulateDrag(K, g, z0, lo, ang, netDist, sdt, false).land > range && guard++ < 6)
    lo = Math.max(0.5, lo * 0.55);
  guard = 0;
  while (simulateDrag(K, g, z0, hi, ang, netDist, sdt, false).land < range && hi < cap && guard++ < 8)
    hi = Math.min(cap, hi * 1.7);
  for (var i = 0; i < (fast ? 16 : 21); i++) {
    var mid = (lo + hi) / 2;
    if (simulateDrag(K, g, z0, mid, ang, netDist, sdt, false).land < range) lo = mid;
    else hi = mid;
  }
  return Math.min((lo + hi) / 2, cap);
}

export { PHYS, dragVForRange, physKFor, simulateDrag, speedAfterDecay };
