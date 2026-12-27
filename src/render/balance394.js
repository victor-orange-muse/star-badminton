import {clamp,lerp,sstep} from "../game/math.js";

// Adapted from Human Motion Lab 0.3. Critical damping preserves velocity
// when a new target interrupts a movement. All distances are rig-local.
function follow(s,key,target,rate,dt){
  const q=s[key]??={x:target,v:0};
  const error=q.x-target, slope=q.v+rate*error, decay=Math.exp(-rate*dt);
  q.x=target+(error+slope*dt)*decay;
  q.v=(q.v-rate*slope*dt)*decay;
  return q.x;
}

export function balance394(g,dt,free,pace){
  if(free || g.state!=="rally" || g.feet.length<2){
    g.elastic=null;
    return;
  }
  const s=g.elastic??={height:.798,vy:0,vx:0,vz:0,bias:0,channels:{}};
  const [bat,other]=g.feet;
  const contacts=+bat.contact + +other.contact;
  // Preserve the support impulse in flight. A new contact transfers
  // weight through the knee before turning the shoulders.
  if(contacts)s.bias=contacts===2?0:bat.contact?-1:1;
  const lag=(key,target,rate)=>follow(s.channels,key,target,rate,dt);
  const press=lag("press",s.bias*g.motion,32);
  s.counter=lag("counter",press,37);
  const accelX=clamp((g.vx-s.vx)/dt,-80,80);
  const accelZ=clamp((g.vz-s.vz)/dt,-80,80);
  s.vx=g.vx;s.vz=g.vz;
  s.x=lag("lateral",.026*press-.00078*accelX,29);
  s.z=lag("depth",-.00075*accelZ,29);
  const turn=lag("turn",clamp(g.vx/5.45,-1,1),32);
  const retreat=lag("back",sstep(.7,4.7,-g.vz),29);
  s.hips=lag("hip",.31*turn-.78*retreat+.095*press,33);
  s.ribs=lag("rib",.68*s.hips-.14*s.counter-.21*retreat,44);
  s.arm=lag("arm",s.counter+.42*(s.hips-s.ribs),32);
  s.lean=lag("lean",.014*g.vx+.0009*accelX,26);
  const brake=lag("stop",g.brake,33);
  const stride=lag("pace",pace,32);
  s.mix=lag("mix",Math.max(stride,brake),40);
  // Estimate time to toe-off using remaining support reach. Predict
  // touchdown from the other foot's committed swing, never the shuttle.
  let until=1,flight=0;
  if(contacts===1 && g.moving){
    const f=bat.contact?bat:other;
    const k=(bat.contact?other:bat).swing;
    const x=(f.x-g.x)/g.sx-.15*Math.sin(f.yaw)-(bat.contact?-.1:.1);
    const z=(f.z-g.y)/g.sz-.15*Math.cos(f.yaw);
    const reach=(.43+x*g.dx+z*g.dz)/Math.max(1,g.speed);
    until=Math.max(0,Math.min(reach,g.release-g.time));
    if(k)flight=clamp(k.duration-k.t-until,0,.14);
  }
  const drive=sstep(.085,.012,until)*sstep(.01,.05,flight)*(1-.8*brake);
  const rest=.798-.034*stride-.032*brake;
  const count=Math.ceil(dt*240),h=dt/count;
  for(let i=0;i<count;i++){
    const load=9.81+23**2*(rest-s.height)-34*s.vy;
    const push=9.81+(.5*9.81*flight-s.vy)/Math.max(.022,until);
    const support=contacts?clamp(lerp(load,Math.max(load,push),drive),0,39.24):0;
    const ay=support-9.81;
    s.height+=h*(s.vy+.5*h*ay);
    s.vy+=h*ay;
  }
  // Emergency reach envelope for long interruptions; never move the actor.
  if(s.height<.665 || s.height>.842){
    s.height=clamp(s.height,.665,.842);
    s.vy=0;
  }
}

export function blend394(gait,body,ctx){
  const s=gait.g.elastic;
  if(!s || gait.free || body.net || !body.weight || ctx.dive || ctx.service)return body;
  const w=s.mix*(1-ctx.lunge)*(1-ctx.guard)*(1-ctx.close);
  if(w<=0)return body;
  const side=sstep(.25,.92,Math.abs(gait.g.leanX));
  const upper=w*(1-ctx.ready);
  const add=body.arm;
  body.arm=i=>{
    const hand=add(i);
    hand.z+=upper*(i?-.063:.038)*s.arm;
    hand.x+=upper*.028*s.arm;
    return hand;
  };
  body.x=lerp(body.x,s.x,.86*w);
  body.z=lerp(body.z,s.z,.74*w);
  body.y=lerp(body.y,s.height,.95*w);
  body.hips=lerp(body.hips,s.hips,.75*upper);
  body.ribs=lerp(body.ribs,s.ribs,.72*upper);
  body.side=lerp(body.side,s.lean,.78*upper);
  body.lean=lerp(body.lean,.26+.04*side,.62*upper);
  return body;
}
