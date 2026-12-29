import {clamp,sstep} from "../game/math.js";

// Body coordinates: +X is the free-hand side. Spacing along the belt
// distinguishes a wide stance from two feet on one fore-aft line.
export function laneWidth(bat,free,yaw) {
  return (free.x-bat.x)*Math.cos(yaw)-(free.z-bat.z)*Math.sin(yaw);
}

// Choose the landing slot in the predicted receiving stance. Never
// translate a shoe already planted on the court to enforce width.
export function openLane(point,other,side,yaw,minWidth,share=1) {
  const delta=side*laneWidth(other,point,yaw);
  const d=clamp(minWidth-delta,0,.46)*side*share;
  point.x+=Math.cos(yaw)*d;
  point.z-=Math.sin(yaw)*d;
  return point;
}

export function brakeTravel(speed,decel,seconds) {
  const t=clamp(seconds,0,speed/decel);
  return t*(speed-.5*decel*t);
}

// Signed correction towards the foot line, limited to a small shift
// of the pelvis. Only for a load-bearing stance, not a crossover.
export function settleBase(hip,a,b,weight) {
  const x=b.x-a.x,z=b.z-a.z,d=x*x+z*z;
  if(d<.025 || !(weight>0))return;
  const u=clamp(((hip.x-a.x)*x+(hip.z-a.z)*z)/d,.15,.85);
  const dx=a.x+u*x-hip.x,dz=a.z+u*z-hip.z;
  const t=weight*Math.min(.78,.092/Math.max(.001,Math.hypot(dx,dz)));
  hip.x+=t*dx;hip.z+=t*dz;
}

// Use a fixed contact frame, and a short acceleration window around it.
// dt in 100 Hz samples so both the viewer and live render use the same arc.
export function whipArc(dt,high,fore) {
  const span=dt<0?(high?2.30:fore?1.26:1.58):(high?.81:fore?1.30:.94);
  return {angle:span*Math.tanh(dt*(high?.485:.35)/span),
    twist:(fore?-1:1)*.46*Math.tanh(dt/3.5)};
}

export function receive397(m,gait,pose,age,impact,speed,air) {
  const g=gait.g;
  // The simulation may already have decelerated or pinned the player on
  // the strike sample. Remember the approach, once per simulation time.
  if(m.in397?.g!==g)m.in397={g,t:g.time,pace:speed};
  const r=m.in397;
  if(g.time>r.t){
    r.pace=Math.max(speed,r.pace*Math.exp((r.t-g.time)/.16));
    r.t=g.time;
  }
  if(!pose || pose.net || air || !pose.strength)return null;
  const p=pose.p;
  const w=pose.strength*sstep(.44,1.14,Math.hypot(pose.at.x,pose.at.z))
    *(p.deep?1:1-sstep(1.45,1.79,pose.at.y));
  if(w<=0)return null;
  if(pose.follow && r.impact!==impact){r.impact=impact;r.incoming=r.pace}
  const v=clamp((pose.follow?r.incoming??speed:r.pace)*.245,0,1.21);
  const time=pose.follow?Math.max(0,age):0;
  const hold=1-sstep(.12,.255,time);
  const high=p.deep&&pose.at.y>1.63;
  return {w,high,deep:p.deep,pace:v,
    overrun:w*brakeTravel(v,7.6,time)*hold,
    load:w*sstep(0,.082,time)*hold,
    push:w*sstep(.09,.155,time)*(1-sstep(.155,.255,time))};
}
