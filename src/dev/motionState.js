import {footprint, margin} from "../../lab/footprint.js";

// Read the matrices already produced by the renderer. No animation, IK or
// updateMatrixWorld calls here. World coordinates in metres, Y is height.
const position = node => new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
const along = (node,x,y,z) => new THREE.Vector3(x,y,z).transformDirection(node.matrixWorld);
const point = v => v.toArray();
export function readBody(model, actor) {
  const bones=model.rig.mesh.skeleton.bones;
  const p={};
  for (const bone of bones) p[bone.name]=position(bone);
  const com=p.pelvis.clone().lerp(p.shoulderLine,.48).multiplyScalar(.5).addScaledVector(p.head,.08);
  // Same segment weights and shoe geometry as the lab. A low toe is
  // evidence of contact only when the gait also marks this leg as loaded.
  const feet=model.rig.sides.map(({ankle},i)=>{
    const suffix=i===0?".bat":".free";
    const add=(a,b,m)=>com.addScaledVector(p[a+suffix],m/2).addScaledVector(p[b+suffix],m/2);
    add("hip","knee",.1);add("knee","ankle",.046);add("ankle","toe",.014);
    add("upper","elbow",.028);add("elbow","palm",.022);
    const limb=model.limbs[i], mat=limb.sole.matrixWorld.elements;
    const floor=mat[13]-Math.hypot(mat[1],mat[5],mat[9]);
    const bearing=!!limb.bearing;
    return {pos:p["ankle"+suffix],dir:along(ankle.node,0,0,1),floor,bearing,
      on:bearing && floor<.025,sole:point(position(limb.sole))};
  });
  const hull=footprint(feet);
  return {
    root:point(position(model.root)),com:point(com),margin:margin(hull,com),hull:hull.map(point),
    feet:feet.map(({floor,on,bearing,sole})=>({floor,on,bearing,sole})),
    joints:Object.fromEntries(Object.entries(p).map(([key,v])=>[key,point(v)])),
    hand:actor.left372?"左":"右",stroke:actor.stroke30||"",hitTime:actor.strikeTime30,
    airborne:actor.jumpT>=0, jumpT:actor.jumpT, lift:model.bodyG.position.y, velocity:[actor.vx,actor.vy],
  };
}

const delta=(a,b)=>a.map((v,i)=>v-b[i]);
const span=(a,b)=>Math.hypot(...delta(a,b));
const dist=(a,b,k)=>span(a.joints[k],b.joints[k]);
const sliding=(f,g)=>f.on && g.on ? Math.hypot(f.sole[0]-g.sole[0],f.sole[2]-g.sole[2]) : 0;

// Diagnostic thresholds are triage rules, never constraints on gameplay.
// Require neighbours on both sides so smooth fast motion isn't classified
// as a discontinuity just because it has a high peak speed.
export function measureFrame(prev,frame,side) {
  const a=frame[side], b=prev?.[side],dt=prev?frame.t-prev.t:0;
  a.flags=[];
  if(!b || frame.segment!==prev.segment || dt<=0 || dt>.085 || b.hand!==a.hand ||
     span(a.root,b.root)>.8) return;
  const com=delta(a.com,b.com);
  const projected={x:a.com[0]+.06*com[0]/dt,z:a.com[2]+.06*com[2]/dt};
  a.future=margin(a.hull.map(([x,y,z])=>({x,y,z})),projected);
  const grip=dist(a,b,"palm.bat"), hip=dist(a,b,"pelvis");
  const relative=span(delta(a.joints["palm.bat"],a.root),delta(b.joints["palm.bat"],b.root));
  const slip=Math.max(...a.feet.map((f,i)=>sliding(f,b.feet[i])));
  const speed={};
  for(const k of ["pelvis","shoulderLine","upper.bat","elbow.bat","palm.bat","sweetSpot"])
    speed[k]=dist(a,b,k)/dt;
  const next=(test,key)=>test?(b.metrics?.[key]||0)+dt:0;
  const drift=next(slip/dt>.60,"drift");
  const unbalanced=next(a.margin!=null && a.margin<-.08 && a.future<-.08 &&
    a.feet.every(f=>f.on) && !a.airborne && span(a.root,b.root)/dt<.75,"unbalanced");
  a.metrics={dt,grip,hip,relative,slip,tipSpeed:speed.sweetSpot,speed,drift,unbalanced};
  if(drift>=.05 && b.metrics?.drift<.05) a.flags.push("承重脚滑动");
  if(unbalanced>=.1 && b.metrics?.unbalanced<.1) a.flags.push("支撑偏移");
  if(hip>.055 && hip/dt>6) a.flags.push("骨盆突移");
}

function checkPeak(before,center,after){
  const a=before?.metrics, b=center?.metrics,c=after?.metrics;
  if(!a||!b||!c)return;
  if(b.relative>.12 && b.relative/b.dt>Math.max(8,2.4*a.relative/a.dt,2.4*c.relative/c.dt))
    center.flags.push("持拍手突移");
}

// Bounded history, duplicate draws and pauses never advance the timeline.
// Preserve the last rally until the first frame of the next one.
export function createMotionStream(limit=900) {
  let frames=[], segment=0, interrupted=true;
  function append(t,shot,bodies){
    const prev=frames.at(-1);
    if(!interrupted && prev && t===prev.t)return;
    if(interrupted || (prev && t<prev.t)){
      frames=[]; segment++; interrupted=false;
    }
    const frame={t,segment,shot,...bodies};
    for(const side of Object.keys(bodies)){
      measureFrame(frames.at(-1),frame,side);
      checkPeak(frames.at(-2)?.[side],frames.at(-1)?.[side],frame[side]);
    }
    frames.push(frame);
    while(frames.length>limit || frames[0].t<t-8) frames.shift();
  }
  return {append, frames:()=>frames, end:()=>{interrupted=true},
    clear:()=>{frames=[];interrupted=true}};
}

const stream=createMotionStream();
export const motionCapture={
  enabled:false,
  frames:stream.frames,
  clear:stream.clear,
  capture(g,view,player,cpu,ball){
    if(!this.enabled || g.paused)return;
    if(g.state!=="rally" || !view.starYou?.studio || !view.starCpu?.studio){
      stream.end();return;
    }
    const t=g.timeNow;
    if(stream.frames().at(-1)?.t===t)return;
    const s=g.shot;
    stream.append(t,{hitter:s?.hitter,type:s?.type,rally:g.rally,variant:s?.variant,
      depth:s?.actualDepth,netHeight:s?.netZ,flightTime:s?.t*s?.dur,
      ball:ball?[ball.x,ball.z,ball.y]:null,pred:s?.pred?[s.pred.x,s.pred.z,s.pred.y,s.pred.t]:null,
      from:s?[s.fromX,s.fromZ,s.fromY]:null,queued:g.pendingHit?.plan?.name},{
      you:readBody(view.starYou,player),cpu:readBody(view.starCpu,cpu)
    });
  }
};
