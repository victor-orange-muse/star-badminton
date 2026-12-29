// One grounded rear-court transfer, in the same racket-side coordinates
// as the Studio rig. No future input or gameplay writes.
import {clamp,sstep} from "../game/math.js";
import {trajectoryPoint} from "../game/physics/trajectory.js";
import {handDetailOf} from "../game/contact.js";
import {follow} from "../../lab/balance.js";
import {brakeTravel,openLane,whipArc} from "./support397.js";
import {adoptFoot,gait38} from "./footwork38.js";
import {dressFoot} from "./studio38.js";
import {solveRig39} from "./rig39.js";
import {frame383} from "./swing383.js";

const V=(...v)=>new THREE.Vector3(...v);
const Q=()=>new THREE.Quaternion();
const orient=(yaw,lean=0,roll=0)=>Q().setFromEuler(new THREE.Euler(lean,yaw,roll,"YXZ"));
const arc=t=>Math.sin(Math.PI*t)**2;
const local=(p,a,c)=>V((p.x-a.x)*c.sign*c.mirror,p.z,(p.y-a.y)*c.sign).multiplyScalar(1/c.scale);

function begin(m,a,c){
  const {time,left,shot,reading,speed}=c;
  if(!reading || shot.type!=="clear" || !shot.path?.length || !shot.pred ||
    left>.32 || left<.12 || speed>1.6 || a.y<3.8 || !m.gait || time-m.rig.time>.08)return;
  // Is there a late low backhand available? This is a preparation only.
  const p=trajectoryPoint(shot,(shot.pred.t+.11)/shot.dur);
  if(handDetailOf(a,true,a.y-p.y,p.z,p.x)!=="反手")return;
  const at=local(p,a,c);
  if(at.x<.45 || at.z>-.43 || Math.hypot(at.x,at.z)>1.6)return;
  const r=m.rig;
  const old=r.sides.map((l,i)=>({
    ankle:l.ankle.p.clone(),shoe:l.ankle.q.clone(),palm:l.palm.p.clone(),
    pole:l.fore.p.clone(),sh:l.upper.p.clone(),hand:l.palm.q.clone(),
    lift:Math.max(0,m.gait.feet[i]?.height||0)
  }));
  const slot=V(clamp(at.x*.77+.16,.58,.92),0,clamp(at.z*.55,-.69,-.30));
  const support=V(.14,0,.13);
  openLane(slot,support,-1,2.59,.32);
  const start=time,land=start+left+.045;
  return {source:shot,start,land,last:start,old,slot,support,channels:{},at,
    x:a.x,y:a.y,mirror:c.mirror,hips:r.pelvis.q.clone(),center:r.pelvis.p.clone(),
    chest:r.collar.q.clone(),head:r.head.q.clone(),grip:r.grip.q.clone(),
    entrySpeed:clamp(Math.max(m.gait.speed,speed,.65),.65,1.35)};
}

// Adapt the Lab 0.5 forefoot pivot, wrap-around arc and braking distance
// to the entry stance. The support ankle rolls around a fixed forefoot.
function step(m,g,i,s,u,recover,hips,center,offset){
  const bat=i===0, prev=s.old[i];
  const plant=bat?sstep(.23,1,u):sstep(0,.24,u);
  const retract=bat?clamp(recover/.92,0,1):clamp((recover-.59)/.41,0,1);
  const liftOff=sstep(0,1,retract);
  const weight=plant*(1-liftOff), rise=arc(bat?clamp((u-.23)/.77,0,1):clamp(u/.24,0,1)),swing=rise+arc(retract);
  const angle=bat?2.40:1.12+.84*sstep(.25,.91,u)*(1-recover);
  const pitch=bat?.16*swing:.35*sstep(.26,.83,u)*(1-recover);
  const dest=(bat?s.slot:s.support).clone().add(offset);
  if(!bat)dest.addScaledVector(V(Math.sin(angle),0,Math.cos(angle)),-.145*Math.cos(pitch));
  const foot=prev.ankle.clone().lerp(dest,plant);
  foot.lerp(V(bat?-.406:.405,0,bat?.107:-.108),liftOff);
  if(bat){
    foot.x+=.12*rise+.03*arc(retract);
    // Return behind the pivot toe, not through the supporting ankle.
    foot.z+=.28*rise-.145*arc(retract);
  }
  const rot=prev.shoe.clone().slerp(orient(angle,pitch),plant)
    .slerp(orient(bat?-.22:.22,.14),liftOff);
  const o=new THREE.Euler().setFromQuaternion(rot,"YXZ");
  const lift=(1-plant)*prev.lift+(bat?.124:.055)*swing;
  const sin=Math.sin(o.x),cos=Math.cos(o.x);
  foot.y=.06*cos+.045*sin+Math.hypot(.025*cos,.16*sin)+lift;
  const l=m.limbs[i];
  dressFoot(l,foot,o.y,o.x);
  l.ankleGoal=foot;
  l.bearing=lift<.003 && swing<.001;
  l.load=weight;
  adoptFoot(g,i,foot,o.y,o.x,lift);
  const heading=V(0,0,1).applyQuaternion(hips);
  const outward=V(bat?-1:1,0,0).applyQuaternion(hips);
  const knee=V(0,0,1).applyQuaternion(rot).lerp(heading,.33)
    .addScaledVector(outward,.7*arc(recover));
  l.knee.position.copy(center).lerp(foot,.5).addScaledVector(knee,.35);
}

// Reach the shuttle with a fixed 60 cm shaft. Rotate the strings about
// the solved handle; let the hand lead the follow-through.
function arm(s,at,reach,recover,age,hit,sh,l,racket,pole){
  const delta=at.clone().sub(sh),d=Math.max(.001,delta.length()),axis=delta.divideScalar(d);
  const along=clamp((d*d+.63**2-.6**2)/(2*d),-.63,.63);
  const radial=V(-.18,-1,.45);
  radial.addScaledVector(axis,-axis.dot(radial)).normalize();
  const grip=sh.clone().addScaledVector(axis,along)
    .addScaledVector(radial,Math.sqrt(Math.max(0,.63**2-along**2)));
  const rod=at.clone().sub(grip).normalize();
  const across=rod.clone().cross(V(0,.4,1)).normalize();
  const face=frame383(rod,across,0);
  const wind=hit?0:1;
  const whip=whipArc(hit?100*age:-.65,false,false);
  const carry=hit?sstep(0,.11,age):0;
  const normal=rod.clone().cross(V(0,.56,1)).normalize();
  face.premultiply(Q().setFromAxisAngle(normal,whip.angle*(hit?.78:1)))
    .multiply(Q().setFromAxisAngle(V(0,1,0),whip.twist));
  grip.addScaledVector(axis,-.021*wind).add(V(.056,.145,.075).multiplyScalar(carry));
  const prep=sh.clone().add(V(.30,-.045,-.43));
  l.hand.position.copy(s.old[0].palm).lerp(prep,sstep(0,.54,s.progress))
    .lerp(grip,reach).lerp(sh.clone().add(V(-.11,-.16,.32)),recover)
    .addScaledVector(V(.17,-.1,.15),arc(recover));
  pole.copy(s.old[0].pole).sub(s.old[0].sh)
    .lerp(V(.21,-.32,.08),sstep(0,.75,s.progress)).lerp(V(-.16,-.4,-.13),recover);
  const guard=frame383(V(.32,.87,-.25),V(-1,0,0),.12);
  const ready=frame383(V(.02,.48,.88),V(-1,0,0),.2);
  racket.quaternion.copy(s.grip).slerp(guard,sstep(0,.52,s.progress)).slerp(face,reach).slerp(ready,recover);
  l.hand.quaternion.copy(racket.quaternion);
  l.roll39=whip.twist*.8*reach*(1-recover);
}

export function rearTransition(m,a,c){
  const {time,age,shot,ball,rally,scale,mirror,sign}=c;
  if(m.rearDone!==shot || !rally)m.rearDone=null;
  let s=m.rearAction;
  if(!rally || a.jumpT>=0 || !shot || !m.gait ||
     (s && (time<s.last || time-s.last>.12 || s.mirror!==mirror))){
    m.rearAction=null;
    return false;
  }
  if(!s && c.reading)s=m.rearAction=begin(m,a,c);
  if(!s)return false;
  const hit=shot!==s.source;
  if((hit && (shot.hitter!=="you" || !a.impact37 || a.strikeTime30<s.start || a.stroke30!=="反手" || a.step372?.diving || age>.34)) ||
     (!hit && (Math.hypot(a.x-s.x,a.y-s.y)>.26 || time>s.land+.32))){
    m.rearAction=null;
    return false;
  }
  if(s.lastShot===shot && s.last===time)return true;
  const dt=time-s.last;
  s.last=time;s.lastShot=shot;
  if(hit && !s.impact){
    s.impact=a.impact37;
    m.rearDone=shot;
    // The contact clock must not fast-forward the whole planted leg.
  }
  const u=s.progress=clamp((time-s.start)/(s.land-s.start||.001),0,1);
  const after=Math.max(0,time-s.land);
  const recover=hit?sstep(.068,.336,age):0;
  const reach=hit?1:sstep(.42,1,u);
  const weight=1-recover;
  s.phase=hit?(age<.03?"contact":age<.09?"brake":"return"):u<.23?"open":u<1?"cross":"reach";
  const offset=V((s.x-a.x)*mirror*sign/scale,0,(s.y-a.y)*sign/scale);
  const at=hit?local(s.impact,a,c):s.at.clone().add(offset);
  if(!hit){
    const live=local(ball,a,c);
    live.y=Math.min(1.85,live.y);
    at.lerp(live,sstep(s.land-.15,s.land-.035,time));
  }
  const g=gait38(m,a,time,"rally",0,sign,mirror,scale,false,1,0,true).g;
  const load=sstep(.15,1,u)*weight;
  const spring=arc(sstep(0,.17,after));
  const brake=brakeTravel(s.entrySpeed,6,after)*weight;
  const lag=(key,target,rate)=>follow(s.channels,key,target,rate,dt);
  const yaw=lag("pelvis",2.62*sstep(.04,.87,u)*weight,48);
  const ribs=lag("chest",(2.57*sstep(.1,.94,u)-.26*spring)*weight,42);
  const blend=sstep(0,.47,u);
  const hips=s.hips.clone().slerp(orient(yaw,.10*load,.04*load),blend);
  const lean=.11+(.18+.17*clamp(1.4-at.y,0,1))*load+.09*spring;
  const rib=s.chest.clone().slerp(orient(ribs,lean),blend);
  const center=s.center.clone().lerp(V(.33*load+brake,.79-.106*load-.055*spring-.075*arc(u),-.23*load-brake),blend);
  center.addScaledVector(offset,weight);
  m.bodyG.position.y=0;
  m.bodyG.scale.set(mirror*scale,scale,scale);
  m.blob.position.x=0;
  m.blob.material.opacity=.34;
  m.shorts.position.copy(center);
  m.shorts.quaternion.copy(hips);
  m.torso.quaternion.copy(rib);
  const collar=center.clone().add(V(0,.48,0).applyQuaternion(rib));
  m.head.quaternion.copy(s.head).slerp(orient(ribs*.85,.17*load),blend);
  m.head.position.copy(collar).add(V(0,.19,0).applyQuaternion(m.head.quaternion));
  for(const [i,l] of m.limbs.entries()){
    step(m,g,i,s,u,hit?clamp((age-.055)/.275,0,1):0,hips,center,offset);
    const sh=collar.clone().add(V(l.side*.195,0,0).applyQuaternion(rib));
    l.joint.position.copy(s.old[i].sh).lerp(sh,blend);
    l.elbow.position.copy(l.joint.position).add(V(l.side*.25,-.19,.08).applyQuaternion(rib));
    l.hand.position.copy(s.old[i].palm).lerp(sh.clone().add(i?
      V(.325,-.21,-.355).applyQuaternion(rib):V(.22,-.08,-.26)),blend);
    if(i){
      l.hand.position.lerp(sh.clone().add(V(.14,-.33,.20)),recover)
        .addScaledVector(V(-.16,0,-.22),arc(recover));
      l.hand.quaternion.copy(s.old[i].hand).slerp(rib,blend);
      l.roll39=0;
    }
  }
  m.lastCoil=null;m.return395=null;
  solveRig39(m,{time,state:"rally",mirror,air:0,transfer:0,service:0,windUp:0,guide:0,across:0,
    reach,drive:0,lunge:0,direction:V(0,0,1),travel:V(0,0,0),guard:0,opening:0,
    continuous:true,age:hit?age:-1,impact:s.impact,
    gripTarget:(...args)=>arm(s,at,reach,recover,age,hit,...args)});
  return true;
}
