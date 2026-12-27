import {clamp, lerp, sstep} from "../game/math.js";
import {frame383} from "./swing383.js";

const V=(...v)=>new THREE.Vector3(...v);

// The game has already selected the technique. This layer only sees body-local
// contact geometry. +X is the non-racket side, +Z points towards the net.
export function reach395(at, hand, court, amount, age, follow, speed) {
  const span=Math.hypot(at.x,at.z);
  const deep=hand==="反手" && court>2.55;
  const back=deep || hand==="反手挡接";
  const net=1-sstep(1.75,2.95,court-at.z);
  const wide=sstep(.42,1.29,span);
  const low=1-sstep(.35,1.63,at.y);
  const late=sstep(.07,.98,-at.z);
  const high=deep?0:sstep(1.53,2.05,at.y);
  const load=amount*(1-high);
  const step=load*wide*clamp(.69+.32*low+.18*net+.10*speed,.6,1);
  const turn=deep?amount*(follow?1-sstep(.045,.235,age):1):0;
  // A wide block can use the near foot. On a forward approach the
  // racket leg crosses in front and the free arm counterbalances it.
  const front=net*sstep(.02,.54,at.z);
  const angle=Math.atan2(at.x,at.z);
  const aim=deep ? lerp(2.32,2.78,late) :
    clamp(angle*.69+front*.55+(back?.22:0),-1.35,1.55);
  return {back,deep,wide,front,turn,aim,load,step,low,late,
    reach:load*(.37+.63*wide),plant:clamp(.40+.28*wide+.09*low,.4,.77)};
}

// Keep the elbow ahead of the handle. The shaft trails until a committed
// release. Waiting with a low racket must never trigger a practice swing.
export function swing395(p,sh,at,hand,pole,racket,roll,follow,age,lead,commit,type) {
  const w=p.load*(follow?1-sstep(.064,.20,age):1);
  if(!w) return roll;
  const side=p.back?1:-1;
  const snap=follow?sstep(0,.059,age):0;
  const lag=follow?0:commit*sstep(.092,.036,lead)*(1-sstep(.034,0,lead));
  const power=type==="net"?.17:type==="push"?.52:type==="drive"?.62:1;
  const depth=p.deep ? -.10 : .04;
  if(!follow) {
    const u=at.clone().sub(sh).normalize();
    const take=sh.clone().addScaledVector(u,.44+.18*p.wide);
    take.y-=.08;
    if(p.deep) {
      const send=commit*sstep(.074,.002,lead);
      take.copy(sh).add(V(.32,.04-.09*lag,-.23));
      take.lerp(sh.clone().addScaledVector(u,.62),send);
      // Follow one arc through the backswing instead of interpolating
      // between opposing frames at the instant their dot product flips.
      const theta=.65*lag;
      const cock=V(.12,Math.cos(theta),Math.sin(theta)).normalize();
      cock.lerp(u,send).normalize();
      racket.quaternion.slerp(frame383(cock,V(-1,0,0),.56*(1-send)),w);
    }
    take.z-=.13*lag;
    hand.lerp(take,w*(p.deep?1:1-commit*sstep(.05,0,lead)));
  } else {
    // Low forehand and backhand use opposite forearm roll, with the same
    // accelerating release. Keep the calibrated head position at impact.
    hand.addScaledVector(V(.075*side,.085,depth),w*snap*power);
    racket.rotateY(side*w*power*snap*.63);
  }
  const extend=p.deep ? (follow?1:commit*sstep(.09,.02,lead)) : 0;
  // Keep the elbow guide off the shoulder-to-grip axis throughout
  // extension. Crossing it would flip the forearm through the wrist.
  pole.lerp(p.deep?V(.28,.61-.37*extend,-1):V(.35*side,-.88,-.47),w);
  racket.position.copy(hand);
  return lerp(roll,side*(snap*power*.92-.38*lag),w);
}

// The two authored returns can be almost antipodal during recovery.
// Shortest-path blending alone then flips from one arc to the other.
// Bound only the return arc, never the whip or the frame of impact.
export function recover395(m,impact,time,age,back) {
  const q=m.racket.quaternion;
  let r=m.return395;
  if(!impact || age<0 || age>.39) {m.return395=null;return}
  if(r?.impact!==impact || time<r.time || time-r.time>.10) {
    m.return395=back?{impact,time,q:q.clone()}:null;
    return;
  }
  if(time>r.time) {
    r.previous=r.q.clone();
    r.dt=time-r.time;
    r.time=time;
  }
  if(age>.048 && r.previous) q.copy(r.previous.clone().rotateTowards(q,22*r.dt));
  r.q.copy(q);
}

// Re-solve AFTER clavicle motion. The grip is on the intersection of two
// spheres (arm reach and shaft length). Never lengthen a bone to reach a miss.
export function fitGrip395(sh,hand,racket,target,amount,wide) {
  const grip=hand.position;
  const old=V(0,1,0).applyQuaternion(racket.quaternion);
  const tip=grip.clone().addScaledVector(old,.60).lerp(target,amount);
  const dir=tip.sub(sh);
  const d=dir.length();
  if(d<.16) return;
  dir.normalize();
  const offset=grip.clone().sub(sh);
  const extension=lerp(offset.length(),.584+.078*wide,amount*sstep(.43,.97,d));
  const len=clamp(extension,Math.min(.669,Math.max(.16,Math.abs(d-.60))),.669);
  const along=clamp((d*d+len*len-.36)/(2*d),-len,len);
  offset.addScaledVector(dir,-offset.dot(dir));
  // A grip lifted towards the face gives a square but folded wrist.
  // Bias the elbow plane towards the court on side reaches, and out
  // beside the body on net lunges so the shaft can reach past the hand.
  const radial=V(dir.x<0?.48:-.48,-.28,.92);
  radial.addScaledVector(dir,-radial.dot(dir));
  if(radial.lengthSq()>.01) {
    offset.normalize().lerp(radial.normalize(),amount*wide*sstep(.67,.19,dir.y)*.94);
  }
  if(offset.lengthSq()<1e-7) {
    offset.set(0,1,0);
    if(Math.abs(dir.y)>.94)offset.set(1,0,0);
    offset.addScaledVector(dir,-offset.dot(dir));
  }
  grip.copy(sh).addScaledVector(dir,along)
    .addScaledVector(offset.normalize(),Math.sqrt(Math.max(0,len*len-along*along)));
  const rod=dir.multiplyScalar(d).add(sh).sub(grip).normalize();
  const delta=new THREE.Quaternion().setFromUnitVectors(old,rod);
  racket.quaternion.premultiply(delta);
  hand.quaternion.premultiply(delta);
}
