import {clamp,lerp,sstep} from "../src/game/math.js";

// Lab B only. Plan toes in court space (+x right, +z back). Each toe is
// immutable through stance. The hip and shoe roll around that anchor.
const sign=i=>i?-1:1;
const toe=(x,z,yaw)=>({x:x-.158*Math.sin(yaw),z:z-.158*Math.cos(yaw),yaw});
const home=i=>toe(sign(i)*.27,-sign(i)*.06,-sign(i)*.18);
const seconds=(f)=>f.swing?f.swing.duration-f.swing.t:0;
function init(a){
  return {x:a.x,z:a.y,feet:[0,1].map(i=>{
    const p=home(i);
    return {...p,x:a.x+p.x,z:a.y+p.z,contact:true,age:1,
      height:0,pitch:.11,vx:0,vz:0,swing:null};
  })};
}

function lift(f,dt,frames,high,role){
  f.swing={duration:frames*dt,t:0,high,role,angle:f.yaw};
  f.contact=false;
  f.age=0;
}

// Cubic boundary conditions with a shrinking horizon. Update the destination
// during flight without restarting the arc or snapping the foot on a cut.
function fly(f,aim,dt){
  const k=f.swing,left=seconds(f),h=dt/left;
  k.t+=dt;
  const u=Math.min(1,k.t/k.duration);
  const arc=Math.sin(Math.PI*u);
  f.height=k.high*arc**1.35;
  f.pitch=.09+.25*arc*arc;
  f.yaw=lerp(k.angle,aim.yaw,u*u*(3-2*u));
  for(const axis of ["x","z"]){
    const v="v"+axis;
    const delta=aim[axis]-f[axis];
    const step=h*h*(3-2*h)*delta+dt*(1-h)**2*f[v];
    f[axis]+=step;
    f[v]=6*h*(1-h)*delta/left+(1-h)*(1-3*h)*f[v];
  }
  if(u>1-1e-6){
    f.swing=null;f.contact=true;f.height=0;f.vx=f.vz=0;
  }
}

// Predicted support time uses the same envelope as the release decision.
// A side chase has unequal strides: open with the near foot and gather
// underneath with the other. Longitudinal moves use separate parallel lanes.
function room(g,f,i,dx,dz){
  const side=sign(i);
  const x=f.x-g.x+.152*Math.sin(f.yaw)-side*.10;
  const z=f.z-g.z+.152*Math.cos(f.yaw);
  const along=x*dx+z*dz,across=x*dz-z*dx;
  const range=Math.sqrt(Math.max(0,.425**2-across**2))+along;
  return Math.min(range,side*dx>.5?(x*side+.106)/Math.abs(dx):Infinity);
}

export function plan(m,a,t,dt,input,linked){
  const g=m.gait??=init(a);
  const fs=g.feet;
  const vx=(a.x-g.x)/dt,vz=(a.y-g.z)/dt;
  const speed=Math.hypot(vx,vz);
  const dx=vx/(speed||1),dz=vz/(speed||1);
  const active=speed>.45 && dx*input.x+dz*input.z>.35;
  const lateral=sstep(.35,.98,Math.abs(dx));
  const lead=dx>=0?0:1;
  const stride=active && speed>1.8;
  const stop=!active;
  const error=(f,i)=>Math.hypot(f.x-a.x-home(i).x,f.z-a.y-home(i).z);
  const planted=fs.every(f=>f.contact);
  const canOpen=planted && stride && fs.every(f=>f.age>=2*dt);
  const first=lateral>.35?lead:(fs[0].z-fs[1].z)*dz<=0?0:1;
  const worst=error(fs[0],0)>error(fs[1],1)?0:1;
  for(const [i,f] of fs.entries()){
    if(!f.contact)continue;
    const other=fs[1-i];
    const limit=room(g,f,i,dx,dz);
    const behind=(f.x-g.x)*dx+(f.z-g.z+.15)*dz;
    if(stride && (canOpen && i===first || limit<speed*dt-.001 ||
      (planted && !canOpen && behind<-.18 && i===worst))){
      const gather=lateral>.35 && i!==lead;
      const delay=gather?8:Math.abs(dx)>.4?11:12;
      // A stretched support has little travel left for the push. Land
      // earlier instead of letting the hip fall for a full opening stride.
      const quickReturn=other.age>.12 && f.age<.15;
      const opening=room(g,other,1-i,dx,dz)<.12?8:quickReturn?10:11;
      const frames=canOpen?opening:clamp(Math.round(seconds(other)/dt)+delay,9,19);
      lift(f,dt,frames,gather?.076:.105,gather?"垫步":"跨出");
    }else if(stop && planted && i===worst && other.age>.055 &&
      error(f,i)>.17){
      lift(f,dt,clamp(Math.round(6+error(f,i)*10),8,14),.046,"收步");
    }
  }
  const free=fs.map(f=>!f.contact);
  g.x=a.x;g.z=a.y;
  for(const [i,f] of fs.entries()){
    if(f.contact){
      f.age+=dt;
      const release=active?room(g,f,i,dx,dz)/speed:1;
      f.pitch=.08+.23*sstep(.065,0,release)*sstep(0,.05,f.age);
      continue;
    }
    const side=sign(i),k=f.swing;
    const left=Math.max(0,seconds(f)-dt);
    // Freeze most of the reach decision near touchdown. Predict deceleration
    // only from current input, never from a future command in a clip.
    const mix=sstep(.005,.092,left);
    const width=lerp(.202,lead===i?.465:.242,lateral);
    const p=active?toe(side*width,dz*.30-side*.053*lateral,
      -side*.18-dx*.22):home(i);
    const horizon=active?left:Math.min(.017,left);
    const tx=p.x,tz=p.z;
    const w=k.tx==null?1:lerp(.15,1,mix);
    k.tx=lerp(k.tx??tx,tx,w);
    k.tz=lerp(k.tz??tz,tz,w);
    k.yaw=lerp(k.yaw??p.yaw,p.yaw,w);
    let targetZ=a.y+k.tz+vz*horizon;
    // During a fore/aft reversal the controller crosses zero quickly.
    // Start redirecting the airborne foot from the current command. Fade
    // this lead out before contact so the toe still lands on the same spot.
    if(linked && Math.abs(input.z)>.8 && k.role!=="收步"){
      const mismatch=clamp(5.45*input.z-vz,-6,6);
      targetZ+=mismatch*Math.min(.041,left)*sstep(0,.05,left);
    }
    fly(f,{x:a.x+k.tx+vx*horizon,z:targetZ,yaw:k.yaw},dt);
  }
  // Reserve distinct lanes when the feet pass. A toe that was already
  // loaded never moves, even when both legs finish a swing on this tick.
  if(free[0] || free[1]){
    const ankle=fs.map(f=>f.x+.14*Math.sin(f.yaw));
    const gap=ankle[0]-ankle[1];
    const correction=Math.max(0,.25-gap);
    const right=free[0]?(free[1]?.5:1):0;
    fs[0].x+=right*correction;
    fs[1].x-=(1-right)*correction;
  }
  g.moving=stride && !fs.every(f=>f.contact);
  const support=fs.findIndex(f=>f.contact);
  const remaining=support<0 || !stride?1:room(g,fs[support],support,dx,dz)/speed;
  g.release=t+Math.max(0,remaining);
  return {g,planned:true};
}
