import { trajectoryPoint } from "../game/physics/trajectory.js";

export const opposite = side => side === "you" ? "cpu" : "you";
export function rotate(p) {
  if (!p) return p;
  const q = {...p};
  for (const k of ["x","y","vx","vy","fromX","fromY","toX","toY","actualX","targetX",
    "dirLane","apexY","px373","py373","airVx","airVy","face"]) {
    if (Number.isFinite(p[k])) q[k] = -p[k];
  }
  return q;
}

export function actorView(a) {
  const obj = {};
  for (const k of ["x","y","vx","vy","face","swing","swingKind","recover","recoverTotal","stunT",
    "balance","lunge","crouch","height","strikeTime30","strikeZ30","stroke30","slice38","load34",
    "step372","left372","stepAge373","plant373","brace374","px373","py373","recoverSmash28"]) obj[k] = a[k] ?? null;
  obj.impact37 = a.impact37 ? {...rotate(a.impact37),pivot:rotate(a.impact37.pivot)} : null;
  return rotate(obj);
}

// Send a bounded, time-indexed flight once per stroke, including the resolved net roll.
// No guest-side resampling of randomness, no guest verdicts.
export function flightView(s) {
  const shot = {hitter:opposite(s.hitter), pred:rotate(s.pred)};
  for (const k of ["type","name","color","variant","dur","fromX","fromY","fromZ","toX","toY",
    "actualX","actualDepth","maxZ","netT","netZ","netRoll","netDanger","netQuality","fault",
    "speedKmh","quality","charge","apexT","apexY","stroke30","rallyNo","slice38"]) shot[k] = s[k];
  const n = Math.min(200,Math.max(24,Math.ceil(s.dur*60)));
  shot.path = Array.from({length:n+1},(_,i) => {
    const p = rotate(trajectoryPoint(s,i/n));
    return [p.x,p.y,p.z,p.vx,p.vy,p.vz].map(v=>Math.round(v*10000));
  });
  return rotate(shot);
}

export function decodeFlight(s) {
  const path = s.path.map((row,i) => {
    const [x,y,z,vx,vy,vz] = row.map(v=>v/10000);
    return {x,y,z,vx,vy,vz,t:s.dur*i/(s.path.length-1),speed:Math.hypot(vx,vy,vz),hSpeed:Math.hypot(vx,vy)};
  });
  return {...s,path};
}
