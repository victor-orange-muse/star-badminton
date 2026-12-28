import {makeStar3,animateStar3} from "../src/render/character.js";
import {savePose39,replayRig39,seekPose39} from "../src/render/pose39.js";
import {moveActor} from "../src/game/movement.js";
import {player,gameState} from "../src/game/state.js";
import {motionConfig} from "../src/game/config/defaults.js";
import {simulate,createState} from "./dynamics.js";

export const HZ=60;
const dt=1/HZ;
const V=(...v)=>new THREE.Vector3(...v);
export const drills=[
  {name:"左右折返",steps:[[16,""],[33,"d"],[64,"a"],[82,"d"],[125,""]]},
  {name:"右移急停",steps:[[14,""],[39,"d"],[92,""]]},
  {name:"斜向变向",steps:[[12,""],[32,"sd"],[62,"wa"],[80,"sd"],[124,""]]},
  {name:"前后场",steps:[[14,""],[39,"w"],[90,"s"],[116,"w"],[158,""]]},
  {name:"连续点按",steps:[[10,""],[19,"d"],[25,""],[34,"a"],[41,""],[51,"d"],[61,""],[72,"a"],[116,""]]}
];
export function commands(id){
  const seq=drills[id].steps;
  return Array.from({length:seq.at(-1)[0]},(_,n)=>seq.find(([end])=>n<end)[1]);
}

// Coarse relative segment masses for visualization. Not anthropometric
// measurements. Read solved joint positions, not requested IK targets.
function measure(m) {
  const r=m.rig;
  const com=r.pelvis.p.clone().lerp(r.collar.p,.48).multiplyScalar(.5)
    .addScaledVector(r.head.p,.08);
  const feet=r.sides.map((c,i)=>{
    const mix=(a,b,mass)=>com.addScaledVector(a.p,mass/2).addScaledVector(b.p,mass/2);
    mix(c.thigh,c.shin,.10);mix(c.shin,c.ankle,.046);mix(c.ankle,c.toe,.014);
    mix(c.upper,c.fore,.028);mix(c.fore,c.palm,.022);
    const u=c.shin.p.clone().sub(c.thigh.p),v=c.ankle.p.clone().sub(c.shin.p);
    const pos=c.ankle.p.clone().add(V(0,-.06,.045).applyQuaternion(c.ankle.q));
    const toe=c.ankle.p.clone().add(V(0,-.085,.166).applyQuaternion(c.ankle.q));
    const on=m.gait.feet[i].contact;
    const up=V(0,1,0).applyQuaternion(c.ankle.q);
    const sole=pos.y-Math.hypot(.025*up.y,.16*Math.sqrt(Math.max(0,1-up.y**2)));
    return {pos,toe,on,sole,phase:on?"触地":m.gait.feet[i].swing?.role||"摆动",knee:u.angleTo(v)*180/Math.PI};
  });
  return {com,feet,hip:r.pelvis.p.clone()};
}

export function createSession(){
  const models=[makeStar3(0x3957bd,0xfab964,0xff9676),makeStar3(0x038379,0xffd57a,0x21e2bb)];
  const rigs=models.map(m=>{
    m.useStudio(true);
    const map=new Map();
    m.root.traverse(n=>map.set(n,n));
    return replayRig39(m,map);
  });
  let s,a,t,previousHeight,previousPose;
  const groups=models[1].rig.mesh.skeleton.bones.map(b=>{
    if(/^(pelvis|lumbar|thorax|neck|head|shoulderLine)$/.test(b.name))return "ribAngle";
    if(/^(elbow|upper|clavicle|scapula|wrist|palm|racket)/.test(b.name))return "armAngle";
  });
  const prevQ=new THREE.Quaternion(),nextQ=new THREE.Quaternion();
  const tmp=V();
  function reset(){
    a={...player,x:0,y:3.53,vx:0,vy:0,crouch:.22};
    s=createState();
    t=0;previousHeight=previousPose=null;
    Object.assign(gameState,{state:"rally",shot:null,pendingHit:null,timeNow:0});
    for(const m of models){
      m.rig.time=undefined;m.gait=null;m.retreatPose=null;
      m.lastCoil=null;m.splitAt=-1;
    }
  }
  function advance(keys,params){
    const x=+keys.includes("d")-keys.includes("a");
    const z=+keys.includes("s")-keys.includes("w");
    const n=Math.hypot(x,z)||1;
    t++;
    gameState.timeNow=t*dt;
    moveActor(a,a.x+3*x/n,a.y+3*z/n,motionConfig.params.playerSpeed,dt,true);
    animateStar3(models[0],a,true,dt);
    const load=simulate(models[1],s,a,t*dt,dt,params,{x:x/n,z:z/n});
    const pair=models.map(measure);
    const state=load.contacts===0?"腾空":load.normal<.08?"触地卸力":load.brake>.29?"制动缓冲":
      Math.hypot(a.vx,a.vy)<.05?(load.contacts===2?"站稳":"收脚"):
      s.drive>.35?"蹬伸":"换步";
    const pose=savePose39(models);
    const angles={ribAngle:0,armAngle:0};
    if(previousPose)groups.forEach((name,j)=>{
      if(!name)return;
      const k=pose.length/2+10+4*j;
      prevQ.fromArray(previousPose,k).normalize();
      nextQ.fromArray(pose,k).normalize();
      angles[name]=Math.max(angles[name],prevQ.angleTo(nextQ)*180/Math.PI);
    });
    const height=pair[1].com.y;
    const vertical=previousHeight==null?0:(height-previousHeight)/dt;
    previousHeight=height;previousPose=pose;
    return {keys,x:a.x,z:a.y,vx:a.vx,vz:a.vy,state,pair,load,pose,vertical,...angles};
  }
  function start(params,seed){
    reset();
    if(seed)Object.assign(a,{x:seed.x,y:seed.y});
    for(let i=0;i<22;i++) advance("",params);
    if(seed)Object.assign(a,seed);
  }
  function show(frame){
    for(const m of models){
      m.root.position.set(frame.x,0,frame.z);
      m.root.rotation.y=Math.PI;
    }
    seekPose39(rigs,frame.pose,frame.pose,0,tmp);
    models.forEach((m,i)=>{
      m.blob.position.z=frame.pair[i].hip.z;
      m.root.updateMatrixWorld(true);
    });
  }
  return {models,start,advance,show};
}