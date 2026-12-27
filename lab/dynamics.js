import {balance} from "./balance.js";
import {plan} from "./steps.js";
import {clamp,lerp,sstep} from "../src/game/math.js";
import {gait38,placeFoot38} from "../src/render/footwork38.js";
import {solveRig39} from "../src/render/rig39.js";
import {dressFoot} from "../src/render/studio38.js";
import {frame383} from "../src/render/swing383.js";

const T=THREE,V=(...xyz)=>new T.Vector3(...xyz);
const up=V(0,1,0);
const limit=(v,m)=>clamp(v,-m,m);
const gravity=9.81;
export const defaults={modern:true,linked:true,inertia:1,damping:1,push:1};
export const createState=()=>({
  off:V(),speed:V(),vel:V(),acc:V(),lean:V(),leanSpeed:V(),
  height:.783,dy:0,load:.5,twist:0,drive:0,brake:0,roll:0,turn:0,
  pitch:[.11,.11],compression:0
});

// Forefoot marker fixed in court space through toe roll. Sole mesh is
// offset from the ankle. Use its ellipsoid's vertical extent for floor contact.
function feetOf(m,a,gait,s,dt){
  return m.limbs.map((l,i)=>{
    const side=l.side,goal=V(.278*side,.078,-.086*side);
    const ankle=gait.planned?{pitch:gait.g.feet[i].pitch,angle:gait.g.feet[i].yaw}:placeFoot38(gait,goal,side,.08,0,.38,false,0,0);
    const f=gait.g.feet[i];
    const pressure=f.contact?(i===0?s.load:1-s.load):0;
    const toeOff=f.contact?s.drive*(1-s.brake):0;
    const pitchTarget=clamp(ankle.pitch-.108*pressure+.13*toeOff,.025,.48);
    const pitch=s.pitch[i]=lerp(s.pitch[i],pitchTarget,1-Math.exp(-dt/.033));
    const sin=Math.sin(pitch),cos=Math.cos(pitch);
    const lever=.166*cos-.085*sin;
    const h=.06*cos+.045*sin+Math.hypot(.025*cos,.16*sin);
    goal.set(a.x-f.x-lever*Math.sin(ankle.angle),h+f.height,
      a.y-f.z-lever*Math.cos(ankle.angle));
    return {goal,angle:ankle.angle,pitch,on:f.contact};
  });
}

function loadShare(feet,point) {
  const [r,l]=feet;
  if(!r.on || !l.on) return r.on?1:l.on?0:.5;
  const axis=r.goal.clone().sub(l.goal).setY(0);
  return clamp(point.clone().sub(l.goal).dot(axis)/Math.max(.01,axis.lengthSq()),0,1);
}

// A reduced model in the moving player's local frame. Root acceleration
// is a prescribed disturbance, not a force the legs must literally supply.
// Spring states are never written to the gameplay actor.
export function simulate(m,s,a,t,dt,params,input){
  m.root.position.set(a.x,0,a.y);
  m.root.rotation.y=Math.PI;
  m.useStudio(true);
  const vel=V(-a.vx,0,-a.vy),speed=vel.length(),pace=sstep(.16,5.4,speed);
  const accel=vel.clone().sub(s.vel).divideScalar(dt);
  const stop=clamp(-accel.dot(s.vel)/305,0,1);
  const launch=clamp(accel.dot(vel)/270,0,1);
  s.acc.lerp(accel,1-Math.exp(-dt/.064));
  s.brake=Math.max(stop,s.brake*Math.exp(-dt/.119));
  s.drive=Math.max(launch,s.drive*Math.exp(-dt/.096));
  s.vel.copy(vel);
  const gait=params.modern?plan(m,a,t,dt,input,params.linked):gait38(m,a,t,"rally",pace,-1,1,1,false,0,0);
  const feet=feetOf(m,a,gait,s,dt);
  const contacts=feet.filter(f=>f.on).length;
  const center=s.off.clone().addScaledVector(s.acc,-.007);
  const share=loadShare(feet,center);
  const anchor=feet[0].goal.clone().lerp(feet[1].goal,1-share).setY(0);
  const linked=params.modern && params.linked;
  const target=anchor.clone().multiplyScalar(contacts ? .105 : 0).clampLength(0,.046);
  const turn=clamp(vel.x/5.45,-1,1);
  const retreat=sstep(.7,4.7,-vel.z);
  const body=linked?balance(s,dt,params,feet,share,turn,pace,retreat):null;
  if(!linked){
    s.load=lerp(s.load,share,1-Math.exp(-dt/.06));
    s.turn=lerp(s.turn,turn,1-Math.exp(-dt/.08));
    s.roll=lerp(s.roll,2*s.load-1,1-Math.exp(-dt/.045));
    s.twist=lerp(s.twist,.09+.37*turn-.89*retreat+.105*s.roll,1-Math.exp(-dt/.098));

  }
  const stride=body?.stride??pace,back=body?.back??retreat;
  const braking=body?.brake??s.brake;
  // Unilateral ground reaction. Compress on braking and touchdown,
  // then release into the next step. No upward impulse in free flight.
  // The swing clock predicts time to next contact. Build the vertical
  // takeoff speed during support, not after the last toe leaves the court.
  let until=1,flight=0;
  if(contacts===1 && gait.g.moving){
    const support=feet[0].on?0:1;
    const next=gait.g.feet[1-support].swing;
    const reach=feet[support].goal.clone().setY(0);
    const range=(.455+reach.dot(vel)/Math.max(.01,speed))/Math.max(1,speed);
    until=Math.max(0,Math.min(gait.planned?1:range,gait.g.release-t));
    if(next) flight=clamp(next.duration-next.t-until,0,.165);
  }
  const toeDrive=sstep(.095,.01,until)*sstep(0,.038,flight)*(1-s.brake)*sstep(.838,.79,s.height);
  s.compression=lerp(s.compression,s.brake,1-Math.exp(-dt/.058));
  const rest=linked?.783-.025*stride-.041*s.compression+.006*s.drive*params.push:
    .783-.022*pace-.053*s.compression+.009*s.drive*params.push;
  const desiredLean=vel.clone().multiplyScalar(.014);
  desiredLean.addScaledVector(s.acc,.0024*params.inertia);
  desiredLean.z+=.128+.052*s.brake;
  if(linked)desiredLean.copy(body.lean);
  desiredLean.clampLength(0,.245);
  let normal=0;
  for(let i=0;i<4;i++){
    const h=dt/4, w=21/Math.sqrt(params.inertia);
    const bend=target.clone().sub(s.off).multiplyScalar(w*w)
      .addScaledVector(s.speed,-2*.87*w*params.damping)
      .addScaledVector(linked?s.acc:accel,-.42*params.inertia);
    s.speed.addScaledVector(bend,h).clampLength(0,2.55);
    s.off.addScaledVector(s.speed,h).clampLength(0,.128);
    const tilt=desiredLean.clone().sub(s.lean).multiplyScalar(20*20)
      .addScaledVector(s.leanSpeed,-33*params.damping);
    s.leanSpeed.addScaledVector(tilt,h);
    s.lean.addScaledVector(s.leanSpeed,h);
    const k=linked?23*23:26*26;
    const support=gravity+k*(rest-s.height)-(linked?33:37)*params.damping*s.dy;
    const launch=gravity+(.5*gravity*flight*params.push-s.dy)/Math.max(.02,until);
    const drive=lerp(support,Math.max(support,launch),toeDrive);
    // Smooth unilateral spring cutoff so unloading does not abruptly
    // switch the load indicator between fully planted and zero.
    normal=contacts?Math.min(4*gravity,.5*(drive+Math.hypot(drive,1.8))):0;
    if(linked)s.height+=h*(s.dy+.5*h*(normal-gravity));
    s.dy+=h*(normal-gravity);
    if(!linked)s.height+=s.dy*h;
    if(s.height<.59 || s.height>.849){
      s.height=clamp(s.height,.59,.849);
      s.dy=0;
    }
  }

  // Yield through the hip before asking a bearing leg to stretch.
  const pelvis=V(s.off.x,s.height,s.off.z);
  const hipQ=new T.Quaternion().setFromAxisAngle(up,s.twist);
  const hipAt=i=>V((i?1:-1)*.103,0,0).applyQuaternion(hipQ).add(pelvis);
  let ceiling=.85;
  for(let i=0;i<2;i++){
    if(!feet[i].on) continue;
    const hip=hipAt(i),f=feet[i].goal;
    const r2=(hip.x-f.x)**2+(hip.z-f.z)**2;
    ceiling=Math.min(ceiling,f.y+Math.sqrt(Math.max(.18,.861**2-r2)));
  }
  if(s.height>ceiling){
    pelvis.y=s.height=ceiling;
    s.dy=Math.min(s.dy,0);
  }
  m.shorts.position.copy(pelvis);
  m.shorts.quaternion.copy(hipQ);
  const ribYaw=linked?body.yaw:.65*s.twist-.165*s.roll-.24*retreat;
  const torsoGoal=V(s.lean.x,Math.sqrt(Math.max(.10,.25-s.lean.lengthSq())),s.lean.z);
  const rib=new T.Quaternion().setFromUnitVectors(up,torsoGoal.clone().normalize())
    .multiply(new T.Quaternion().setFromAxisAngle(up,ribYaw));
  m.torso.quaternion.copy(rib);
  const chest=pelvis.clone().add(torsoGoal);
  m.head.position.copy(chest).add(V(0,.19,.044));
  m.head.rotation.set(-.07-.1*back,ribYaw*.32,0);
  m.blob.position.set(pelvis.x,.015,pelvis.z);
  for(let i=0;i<2;i++){
    const l=m.limbs[i],side=l.side,f=feet[i],hip=hipAt(i);
    const offset=f.goal.clone().sub(hip);
    if(!f.on && offset.length()>.861) f.goal.copy(hip).add(offset.setLength(.861));
    const angle=lerp(s.twist,f.angle,.42)+side*.15;
    const pole=V(Math.sin(angle),0,Math.cos(angle));
    // Project a knee guide onto the bend plane. Longer extension
    // naturally straightens the leg without locking its knee backwards.
    const axis=f.goal.clone().sub(hip).normalize();
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    l.knee.position.lerpVectors(hip,f.goal,.5).addScaledVector(pole,.23);
    l.ankleGoal=f.goal;
    l.bearing=f.on;
    dressFoot(l,f.goal,f.angle,f.pitch);
    const shoulder=chest.clone().add(V(.188*side,-.022,0).applyQuaternion(rib));
    l.joint.position.copy(shoulder);
    const counter=side*(body?.arms??s.roll);
    const arm=i ? V(.292-.09*s.turn,-.205-.055*counter,.27+.105*counter-.115*stride)
                : V(-.063-.06*s.turn,-.178+.054*counter,.438-.061*counter);
    arm.y+=.055*braking+.057*back;
    if(linked){
      arm.z+=side*.084*body.wind;
      arm.x+=.045*body.arms;
    }
    arm.applyQuaternion(rib);
    const elbow=V(side*.38,-.34,-.095).applyQuaternion(rib);
    l.elbow.position.copy(shoulder).add(elbow);
    l.hand.position.copy(shoulder).add(arm);
    l.roll39=0;
    l.hand.quaternion.setFromUnitVectors(up,arm.clone().sub(elbow).normalize());
    if(i===0){
      const rod=V(-.26+.045*s.turn,.66+.24*back-.08*braking,.66-.24*back)
        .applyQuaternion(new T.Quaternion().slerp(rib,.56));
      m.racket.quaternion.copy(frame383(rod,V(-1,0,0).applyQuaternion(rib),-1.36));
      l.hand.quaternion.copy(m.racket.quaternion);
    }
  }
  solveRig39(m,{time:t,state:"rally",mirror:1,air:0,transfer:s.roll*.5,service:0,
    drive:0,windUp:0,guide:0,across:0,reach:0,lunge:0,direction:V(0,0,1),
    travel:V(),guard:0,opening:0,net:0});
  return {normal:normal/gravity,share,contacts,brake:s.brake,acc:s.acc.clone()};
}
