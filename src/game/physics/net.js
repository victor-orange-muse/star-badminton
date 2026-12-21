import { COURT } from "../config/defaults.js";
import { lerp } from "../math.js";

function resolveNet(s, got, ux, uy, last, terminalVz) {
  /* 统一过网检查：网平面高度低于网高+球半径余量=下网，在网前截断并
   贴网下落，不许穿网继续飞（预定下网与自然下网同一条路径）。
   旧阈值只到网高-1mm：球心1.53m擦着网带过去、画面上明明撞网，
   判定却算过网得分（勾对角斜穿网面最明显）。现在加0.035m球体
   余量，靠网柱处网面更高(1.524→1.55)再按横向位置抬阈值。 */
  var crossedNet = false;
  for (var ni = 1; ni < s.path.length; ni++) {
    var pa = s.path[ni - 1],
      pb = s.path[ni];
    if ((pa.y <= 0 && pb.y >= 0) || (pa.y >= 0 && pb.y <= 0)) {
      crossedNet = true;
      var nf = Math.abs(pa.y) / (Math.abs(pa.y) + Math.abs(pb.y) || 1);
      var netZc = lerp(pa.z, pb.z, nf);
      var netXc = lerp(pa.x, pb.x, nf);
      var netFaultZ = s.netRoll
        ? COURT.netH - 0.005
        : COURT.netH + 0.018 + 0.02 * Math.pow(Math.min(Math.abs(netXc) / 3.05, 1), 2); // 滚网擦网带：球心贴网高滚过去算过 // 判线=网高+球头半径级余量(靠边网面更高)；旧+0.035比主动吊目标还高，等于系统性判挂网
      if (netZc < netFaultZ) {
        s.fault = "net";
        var cross = {
          t: lerp(pa.t, pb.t, nf),
          x: lerp(pa.x, pb.x, nf),
          y: 0,
          z: netZc,
          vx: lerp(pa.vx, pb.vx, nf) * 0.15,
          vy: lerp(pa.vy, pb.vy, nf) * 0.15,
          vz: Math.min(lerp(pa.vz, pb.vz, nf), 0),
          hSpeed: lerp(pa.hSpeed, pb.hSpeed, nf) * 0.15,
        };
        cross.speed = Math.sqrt(cross.hSpeed * cross.hSpeed + cross.vz * cross.vz);
        var cut = s.path.slice(0, ni);
        cut.push(cross);
        var fx = cross.x,
          fy = cross.y,
          fz = cross.z,
          fvz = cross.vz,
          fhs = cross.hSpeed,
          ft = cross.t;
        while (fz > 0 && cut.length < ni + 42) {
          ft += 0.03;
          fvz = Math.max(fvz - got.g * 0.03, -terminalVz);
          fz += fvz * 0.03;
          fx += ux * fhs * 0.03;
          fy -= uy * fhs * 0.012;
          fhs *= 0.7;
          cut.push({
            t: ft,
            x: fx,
            y: fy,
            z: Math.max(0, fz),
            vx: ux * fhs,
            vy: -uy * fhs * 0.4,
            vz: fvz,
            hSpeed: fhs,
            speed: Math.sqrt(fhs * fhs + fvz * fvz),
          });
        }
        cut[cut.length - 1].z = 0;
        s.path = cut;
        last = cut[cut.length - 1];
        s.toX = last.x;
        s.toY = last.y;
        s.actualX = last.x;
        s.actualDepth = Math.abs(last.y);
      }
      break;
    }
  }
  /* 没真过网绝不判击球方得分：本应过网却没有过网段，或落点还在
   自己半场，一律下网。接触点已探过网面(|fromY|≤0.20)不算。 */
  if (Math.abs(s.fromY) > 0.2 && ((s.fromY > 0 && last.y > 0.02) || (s.fromY < 0 && last.y < -0.02))) {
    if (s.fault !== "out") s.fault = "net";
  } else if (!crossedNet && Math.abs(s.fromY) > 0.2 && s.fromY * s.toY < 0 && s.fault !== "out") {
    s.fault = "net";
  }
  /* 滚网预制轨迹：球到网平面擦网带，水平速度被网带吃掉大半、在网带
   上翻滚一瞬（时间拉长约0.1s、高度贴网带），然后贴网根陡落。
   落点已在 computeShot 定到网根0.2-0.3m，这里只改网后段形状，
   不改落点/不穿网。滚网挂住走 fault=net 截断，不进这里。 */
  if (s.netRoll && s.fault !== "net" && crossedNet) {
    var rollT = 0;
    for (var ri = 1; ri < s.path.length; ri++) {
      var rp = s.path[ri];
      var pastNet = Math.abs(rp.y);
      if ((s.fromY > 0 ? rp.y < 0 : rp.y > 0) && pastNet < 0.42) {
        var rf = 1 - pastNet / 0.42; // 越贴网根翻滚越明显
        rp.z = Math.min(rp.z, COURT.netH + 0.035 - rf * 0.02 + Math.max(0, pastNet - 0.12) * 0.55);
        rp.hSpeed *= 1 - rf * 0.55;
        rp.vx *= 1 - rf * 0.55;
        rp.vy *= 1 - rf * 0.55;
        rp.speed = Math.sqrt(rp.hSpeed * rp.hSpeed + rp.vz * rp.vz);
        rollT = Math.max(rollT, rf * 0.1);
        rp.t += rollT;
      } else if (rollT > 0) rp.t += rollT;
    }
    last = s.path[s.path.length - 1];
    last.z = 0;
  }
  return last;
}

export { resolveNet };
