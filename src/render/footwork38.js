import { clamp, lerp, sstep } from "../game/math.js";

import { begin393, landing393, stop393 } from "./motion393.js";
import { balance394 } from "./balance394.js";

// Ground locomotion lives entirely on the render model. Both feet share a
// sequence of landings. The clock and destination of a committed stride
// are independent of later changes in the gameplay root's speed.
const lever=pitch=>.166*Math.cos(pitch)-.085*Math.sin(pitch);
// Transfer the same planted toe back to normal locomotion.
export function adoptFoot(g,i,p,yaw,pitch,lift) {
  const d=lever(pitch), dx=p.x+Math.sin(yaw)*d, dz=p.z+Math.cos(yaw)*d;
  g.feet[i]={x:g.x+dx*g.sx,z:g.y+dz*g.sz,contact:lift<.002,
    height:lift,yaw,pitch,vx:0,vz:0,prev:g.feet[i]?.prev,
    rest:{x:p.x,z:p.z,angle:yaw,pitch,tx:dx,tz:dz}};
}
// Reconstruct the ankle from the planted toe, including heel roll.
export function previousAnkle(g,i) {
  const f=g.feet[i]?.prev;
  if(!f)return null;
  const d=lever(Math.max(0,f.pitch));
  return {x:f.x-Math.sin(f.yaw)*d*g.sx,z:f.z-Math.cos(f.yaw)*d*g.sz,yaw:f.yaw};
}
const ease=(dt,tau)=>1-Math.exp(-dt/tau);
const limit=(x,max)=>clamp(x,-max,max);
const sideOf=i=>i===0?-1:1;

// Keep angles continuous through the +/- pi seam. A shoe can finish a
// rear crossover just past the seam while its next target is just before it.
export const turnBy=(from,to)=>Math.atan2(Math.sin(to-from),Math.cos(to-from));

export function rearFootYaw(previousHip,hip,shoe) {
  // Turn with the hips before opening the toe. Choosing the shortest
  // path to the final stance alone can send the two legs opposite ways.
  return previousHip+limit(turnBy(previousHip,hip),.60)+limit(turnBy(hip,shoe),.48);
}

function startSwing(g,i,seconds,x,z,yaw,height,kind) {
  const f=g.feet[i];
  f.swing={
    t:0, duration:seconds, kind,
    fromX:(f.x-g.prevX)/g.sx,fromZ:(f.z-g.prevZ)/g.sz,
    yaw:f.yaw,pitch:f.pitch,h:f.height,
    x:x+Math.sin(yaw)*lever(.075),z:z+Math.cos(yaw)*lever(.075),
    angle:yaw,height:Math.max(0,height-.5*f.height),
    // Endpoint tangents in the moving frame. A planted toe leaves the
    // court at rest. On interruption inherit the actual foot velocity.
    vx:limit(f.vx-g.vx,6),vz:limit(f.vz-g.vz,6),
    dx:limit(g.vx,6),dz:limit(g.vz,6),lateral:Math.abs(g.dx)
  };
  f.contact=false;
}

function stride(g,i,first=false) {
  const side=sideOf(i), lead=side===g.facing;
  const lateral=sstep(.42,.95,Math.abs(g.dx));
  const pace=sstep(.8,4.7,first ? Math.min(5.4,g.speed*1.8) : g.speed);
  // Carry ordinary travel through the push instead of restarting a
  // running cycle. Keep the original quick exchange at dash speed.
  const carry=sstep(.65,2.9,g.speed)*(1-sstep(4.93,5.4,g.speed));
  const interval=lerp(.315,lerp(.25,lead?.189:.25,lateral),pace)+.030*carry;
  const duration=first ? lerp(.196,.164,pace) :
    Math.max(.135,g.nextLand-g.prevTime);
  let {x,z,yaw}=landing393(g,i,lead,pace);
  if(lead) {
    x+=.055*g.dx*carry;
    z+=.060*g.dz*carry;
  }
  if(lead && g.feet[1-i].swing?.kind==="cross"){
    x=-.36;z=-.22;yaw=-.88;
  }
  const high=lerp(lead?.186:.148,lead?.132:.098,lateral);
  startSwing(g,i,duration,side*Math.max(.125,side*x),z,yaw,
    lerp(lead?.068:.052,high,pace),lead?"reach":"gather");
  // Opening off a standing start uses the next samples of actual speed.
  // Leave a short interval for the trailing foot to catch up, a longer
  // one for the next reach. Both belong to the same landing clock.
  g.feet[i].swing.opening=first;
  g.nextLand=g.prevTime+duration+interval;
  g.next=1-i;
  // At joystick speed the moving foot still has to pass the planted
  // shoe. Free that shoe before the two swing paths crowd together.
  const roll=sstep(.45,2.1,g.speed)*(1-sstep(2.1,4.6,g.speed));
  const stance=lerp(interval+.018,lerp(.157,lead?.072:.101,lateral),pace)-.108*roll*lateral+.021*carry;
  const partner=g.feet[1-i];
  // An interrupted rear crossover can leave the newly leading leg on a
  // long arc when support runs out. Keep its pose and shorten the descent.
  const pending=partner.swing;
  const interrupted=g.phrase?.turning || (g.crossPlant && i===1);
  if(!first && interrupted && pending && pending.duration-pending.t>.138){
    const factor=.138/(pending.duration-pending.t);
    g.nextLand-=pending.duration-pending.t-.138;
    pending.t*=factor;
    pending.duration*=factor;
    pending.vx/=factor;
    pending.vz/=factor;
    pending.dx/=factor;
    pending.dz/=factor;
  }
  const contact=partner.swing ? g.prevTime+partner.swing.duration-partner.swing.t :
    partner.landed??g.prevTime;
  g.release=first ? g.prevTime+lerp(.145,lerp(.087,.055,lateral),pace) : contact+stance;
  g.phase++;
}

function brake(g,i) {
  const f=g.feet[i], rest=f.rest;
  if (!rest) return;
  const dx=(f.x-g.prevX)/g.sx-rest.tx, dz=(f.z-g.prevZ)/g.sz-rest.tz;
  if(!f.swing){
    if(g.time-f.landed<.075 && Math.hypot(dx,dz)<.35) return;
    // A stable, open stop is a valid ready stance. Do not take another
    // corrective step solely to match the idle animation's shoe angle.
    const open=g.phrase?.stop!=null && !g.moving && !g.crossPlant;
    if(Math.hypot(dx,dz)<(open?.285:.155) && Math.abs(turnBy(f.yaw,rest.angle))<(open?.82:.44)) return;
  }
  const sec=clamp(.102+.12*Math.hypot(dx,dz),.12,.245);
  startSwing(g,i,sec,rest.x,rest.z,rest.angle,f.height>.065?.018:.048,"settle");
}

// Finish the lower foot's descent on an interruption. Repeated short
// taps must not restart two arcs and leave both shoes hanging in the air.
function catchWeight(g,i) {
  const f=g.feet[i], k=f.swing;
  if(!k || k.kind==="catch" || k.duration-k.t<=.052) return;
  const x=(f.x-g.prevX)/g.sx-Math.sin(f.yaw)*lever(f.pitch);
  const z=(f.z-g.prevZ)/g.sz-Math.cos(f.yaw)*lever(f.pitch);
  const side=sideOf(i);
  const tx=side*clamp(x*side,.17,.39), tz=limit(z,.32);
  const duration=clamp(.035+f.height*.33+.083*Math.hypot(tx-x,tz-z),.046,.106);
  startSwing(g,i,duration,tx,tz,f.yaw,0,"catch");
}

function advanceFeet(g,dt,active) {
  const turning=active && g.moving && g.headingX*g.dx+g.headingZ*g.dz<.42;
  const begin=active && (!g.moving || turning);
  const releasing=!active && g.moving;
  if (begin) {
    g.distance=0;
    g.headingX=g.dx;
    g.headingZ=g.dz;
    g.facing=Math.abs(g.dx)>.50 ? Math.sign(g.dx) : -1;
    const lead=g.facing>0?1:0;
    begin393(g,turning);
    stride(g,lead,true);
    // A trailing shoe in flight cannot turn into a stationary anchor.
    catchWeight(g,1-lead);
    g.braking=turning;
  } else if (active) {
    if (g.prevTime+dt*.5>=g.release-1e-7 && !g.feet[g.next].swing) stride(g,g.next);
  } else {
    // The first foot takes the stop. Keep the other planted until there
    // is support, unless it was already in flight when the input changed.
    if(releasing) {
      stop393(g);
      g.braking=true;
      const support=g.feet[0].height<=g.feet[1].height ? 0 : 1;
      if(g.feet.every(f=>f.swing)) catchWeight(g,support);
      for(let i=0;i<2;i++) {
        const k=g.feet[i].swing;
        if(k && k.kind!=="catch" && k.duration-k.t>.052) brake(g,i);
      }
    }
    // Let the brake pose finish before stepping toward a new ready
    // position. Otherwise a foot chases the moving rest slot twice.
    const settled=g.phrase?.stop==null || g.time-g.phrase.stop>=.32;
    if(settled && g.feet.every(f=>!f.swing)) {
      const error=f=>f.rest?Math.hypot((f.x-g.x)/g.sx-f.rest.tx,(f.z-g.y)/g.sz-f.rest.tz):0;
      brake(g,error(g.feet[0])>=error(g.feet[1])?0:1);
    }
  }
  if(active)g.distance+=g.speed*dt;
  // A support cannot outlast the leg's reach. Check actual root travel:
  // a dash can accelerate after takeoff, before the scheduled weight swap.
  for(let i=0;i<2;i++){
    const f=g.feet[i];
    if(f.swing) continue;
    const arm=lever(f.pitch);
    const x=(f.x-g.x)/g.sx-Math.sin(f.yaw)*arm;
    const z=(f.z-g.y)/g.sz-Math.cos(f.yaw)*arm;
    const range=Math.hypot(x-.08*sideOf(i),z);
    if(active && i===g.next && range>lerp(.475,.44,sstep(.6,.98,Math.abs(g.dx))) && x*g.dx+z*g.dz<0) stride(g,i);
    else if(!active && range>.508) brake(g,i);
  }
  const loose0=!!g.feet[0].swing, loose1=!!g.feet[1].swing;
  g.moving=active;
  for(let i=0;i<2;i++){
    const f=g.feet[i], k=f.swing;
    const x0=f.x,z0=f.z;
    if(k) {
      const over=Math.max(0,k.t+dt-k.duration);
      k.t=Math.min(k.duration,k.t+dt);
      const u=k.t/k.duration, w=u*u*(3-2*u), arc=Math.sin(Math.PI*u);
      const t0=u*(1-u)**2*k.duration, t1=u*u*(1-u)*k.duration;
      const open=(k.kind==="settle" || k.kind==="catch")?0:k.kind==="gather"?u:1-u;
      // The free foot passes behind only when sustained travel confirms a
      // racket-side retreat. Resolve this early in the existing swing, so
      // a short tap cannot commit a crossover or restart a foot in flight.
      if(i===1 && k.kind==="gather" && u<.38 && g.phrase?.rear &&
          g.facing<0 && g.dx<-.50 && g.dz<-.51 && g.distance>.47 && g.speed>3.15){
        k.kind="cross";
        k.angle=-.61;
        k.x=.085+Math.sin(k.angle)*lever(.075);
        k.z=-.245+Math.cos(k.angle)*lever(.075);
      }
      const lateral=k.kind==="cross"?0:sstep(.48,.95,k.lateral);
      if(k.opening && u<.55){
        const fast=lateral*sstep(1.6,4.8,g.speed);
        const carry=1-sstep(4.93,5.4,g.speed);
        k.x=lerp(k.x,sideOf(i)*(.536+.05*carry),fast*ease(dt,.019));
        k.height=lerp(k.height,.129,fast*ease(dt,.028));
        if(g.next===1-i)g.nextLand=Math.min(g.nextLand,g.time+k.duration-k.t+lerp(.31,.189+.03*carry,fast));
      }
      const clearance=(k.kind==="gather"?.25:.53)*sideOf(i)*lateral*arc*arc*open**2;
      // At 30 Hz the remaining fraction of a frame after touchdown can
      // otherwise erase most of the reach just as the shoe plants.
      const excess=k.opening?lerp(over,Math.min(over,.007),lateral):over;
      let x=lerp(k.fromX,k.x,w)+t0*k.vx+t1*k.dx+clearance-excess*g.vx;
      // The gathering toe passes behind the other leg; leave a separate
      // lateral lane even if the lead shoe lifted a display frame late.
      if(k.kind==="gather") {
        const margin=.088*sstep(.45,.9,k.lateral)*sstep(.44,.74,u)*(1-sstep(.83,.99,u));
        x+=sideOf(i)*margin;
      }
      const behind=k.kind==="cross"?-.07*arc*arc:0;
      const z=lerp(k.fromZ,k.z,w)+t0*k.vz+t1*k.dz-over*g.vz-behind;
      f.yaw=k.yaw+turnBy(k.yaw,k.angle)*w;
      const edgeLift=k.kind==="reach" || k.kind==="gather"?lateral:0;
      f.height=k.h*(1-w)+k.height*arc*lerp(1+.42*(1-arc)**4,1+.65*(1-arc)**4,edgeLift);
      f.pitch=lerp(k.pitch,.075,w)+(k.kind==="catch"?0:k.kind==="settle"?.065:.235)*arc*arc;
      f.x=g.x+g.sx*x;
      f.z=g.y+g.sz*z;
      if(k.t>=k.duration-1e-7){
        if(i===1)g.crossPlant=k.kind==="cross";
        f.swing=null;
        f.height=0;
        f.contact=true;
        f.landed=g.time;
        g.load=sideOf(i);
      }
    } else {
      // A free reach can end in mid-step without a scheduled swing.
      // Land the inherited clearance before declaring a planted foot.
      f.height=Math.max(0,f.height-2.15*dt);
      f.contact=f.height<.001;
      const push=active ? sstep(.09,0,g.release-g.time) : 0;
      f.pitch=lerp(f.pitch,active?.085+.26*push:f.rest?.pitch??.17,ease(dt,.045));
    }
    f.oldX=x0;
    f.oldZ=z0;
  }
  // Resolve foot clearance as a pair. Use sole centres, not toe markers:
  // their headings can be very different in a stop. A planted partner
  // is a hard constraint, and a foot may pass behind in a different lane.
  if(loose0 || loose1) {
    const [a,b]=g.feet;
    const da=lever(a.pitch)-.045, db=lever(b.pitch)-.045;
    const dz=(b.z-a.z)/g.sz+da*Math.cos(a.yaw)-db*Math.cos(b.yaw);
    const width=(b.x-a.x)/g.sx+da*Math.sin(a.yaw)-db*Math.sin(b.yaw);
    const crossing=b.swing?.kind==="cross" || (b.contact && g.crossPlant);
    // Leave enough depth for the passing leg. A negative projected
    // separation on the hip line is intended, but not a knee collision.
    const min=crossing ? Math.max(.265-.38*sstep(.16,.36,-dz),-.24-.78*dz)
      : .265-.105*sstep(.145,.36,Math.abs(dz));
    if(width<min) {
      const need=min-width;
      // Preserve the support constraint through lift-off. Going from
      // 100/0 to 50/50 in one sample made both feet pop at high FPS.
      const mobility=f=>sstep(0,.068,f.swing?.t??.068);
      const wa=loose0?mobility(a):0, wb=loose1?mobility(b):0;
      const left=wa/(wa+wb);
      a.x-=need*left*g.sx;
      b.x+=need*(1-left)*g.sx;
    }
  }
  for(const f of g.feet) {
    f.vx=(f.x-f.oldX)/dt/g.sx;
    f.vz=(f.z-f.oldZ)/dt/g.sz;
  }
}

// A braking player keeps the racket prepared until the body settles.
// Read from the previous display sample only; a repeated draw is inert.
export function retreat392(m,now,target,shot) {
  const last=m.retreatPose;
  if(!m.gait || !last || !shot || last.shot!==shot || now<last.time || now-last.time>.16) {
    m.retreatPose={time:now,shot,value:target};
  } else if(now>last.time) {
    const tau=target>last.value?.073:.14;
    last.value=lerp(last.value,target,ease(now-last.time,tau));
    last.time=now;
  }
  return m.retreatPose.value;
}

export function gait38(m,a,time,state,run,sign,mirror,scale,airborne,lunge,split,releasing=false) {
  let g=m.gait;
  const sx=sign*mirror*scale, sz=sign*scale;
  // Finish unweighting a braced lunge before the walking planner can
  // reclaim a shoe. Otherwise a long trailing leg snaps into the rest slot.
  const free=airborne || releasing || lunge>.30 || split>.01;
  if(!g || time<g.time || time-g.time>.16 || state!==g.state ||
     g.sx!==sx || g.sz!==sz || Math.hypot(a.x-g.x,a.y-g.y)>1.35){
    g=m.gait={time,state,sx,sz,x:a.x,y:a.y,feet:[],phase:0,facing:1,
      lagX:0,lagZ:0,leanX:0,leanZ:0,motion:0,flex:0,shift:0,load:0,
      brake:0,speed:0,dx:0,dz:0,moving:false};
  }
  if(!airborne && lunge>.23) {
    if(g.lungeStart==null) g.lungeStart=time;
  } else { g.lungeStart=null;g.lead=null; }
  const dt=time-g.time;
  if(dt>0){
    g.prevTime=g.time;g.time=time;
    for(const f of g.feet){
      f.prev={x:f.x,z:f.z,yaw:f.yaw,pitch:f.pitch,h:f.height};
    }
    g.prevX=g.x;g.prevZ=g.y;
    g.x=a.x;g.y=a.y;
    g.vx=(a.x-g.prevX)/sx/dt;g.vz=(a.y-g.prevZ)/sz/dt;
    const oldSpeed=g.speed;
    g.speed=Math.hypot(g.vx,g.vz);
    const active=g.speed>(g.moving?.14:.24) && !free;
    if(active) {g.dx=g.vx/g.speed;g.dz=g.vz/g.speed}
    g.braking=false;
    if(free) {g.moving=false;g.load=0;g.phrase=null;g.crossPlant=false}
    else if(g.feet.length===2) advanceFeet(g,dt,active);
    // A single change of support drives the hips, opposite shoulder,
    // guard arm and trunk. No separate oscillator for the arms.
    const pace=active?sstep(.18,4.8,g.speed):0;
    g.brake=Math.max(g.brake*Math.exp(-dt/.116),g.braking?g.motion:
      clamp((oldSpeed-g.speed)/dt/115,0,1)*g.motion);
    g.motion=lerp(g.motion,pace,ease(dt,active?.065:.118));
    const press=active?g.load:0;
    g.shift=lerp(g.shift,press*pace,ease(dt,.09));
    g.leanX=lerp(g.leanX,g.dx*pace,ease(dt,.087));
    g.leanZ=lerp(g.leanZ,g.dz*pace,ease(dt,.087));
    g.lagX=g.leanX*.038;
    g.lagZ=g.leanZ*.038;
    const push=g.feet.some(f=>f.contact);
    const sink=.038*pace+.033*g.brake+.012*(push?1:-1)*pace;
    g.flex=lerp(g.flex,sink,ease(dt,.085));
    balance394(g,dt,free,pace);
  }
  const weight=airborne?0:(1-sstep(.12,.68,lunge))*g.motion;
  return {g,weight,free,scale,sign,mirror,lift:0,dip:airborne?0:g.flex*(1-sstep(.2,.6,lunge)),
    transfer:free?0:(1-lunge)*g.shift,airborne,dt};
}

export function placeFoot38(ctx,foot,side,yaw,speed,threat,lead,lunge,air,flight){
  const {g,free}=ctx,i=side<0?0:1;
  let toeYaw=yaw+side*(.15+.12*threat)*(1-lunge);
  let pitch=lerp(.19-.09*threat,lead?-.065:.47,lunge);
  pitch=lerp(pitch,.34,air);
  if(flight){
    toeYaw+=turnBy(toeYaw,flight.yaw)*flight.weight;
    pitch+=flight.pitch;
  }
  if(ctx.service) pitch=lerp(pitch,.035,ctx.service);
  let f=g.feet[i];
  if(!f || free) {
    const prev=f?.prev;
    // Enter a reach from the actual supporting foot. Switching from
    // pursuit to lunge must not teleport either shoe to its final slot.
    if(free && !ctx.airborne && prev && g.prevTime!=null) {
      const dt=g.time-g.prevTime;
      const anchor=previousAnkle(g,i);
      const px=(anchor.x-g.x)/g.sx, pz=(anchor.z-g.y)/g.sz;
      const dist=Math.hypot(foot.x-px,foot.z-pz);
      const t=Math.min(1,dt*(lead?8.7:6.6)/Math.max(.001,dist));
      foot.x=lerp(px,foot.x,t);foot.z=lerp(pz,foot.z,t);
      // Both the crossover and the travelling shoe specify absolute lift.
      // Carry velocity-limited clearance, never integrate a height per draw.
      const clearance=.047*sstep(.42,2.4,dist/dt);
      const lift=Math.max(foot.y-.078,clearance);
      foot.y=.078+prev.h+clamp(lift-prev.h,-2.15*dt,1.85*dt);
    }
    // A scissor kick changes the target, not the ankle's angular speed.
    // Store the visible pose so the first landing sample inherits it.
    if(free && prev && g.prevTime!=null) {
      const dt=g.time-g.prevTime;
      toeYaw=prev.yaw+limit(turnBy(prev.yaw,toeYaw),dt*(ctx.airborne?13:12));
      pitch=prev.pitch+limit(pitch-prev.pitch,dt*(ctx.airborne?6:5));
    }
    const d=lever(Math.max(0,pitch));
    f=g.feet[i]={prev,x:g.x+(foot.x+Math.sin(toeYaw)*d)*g.sx,
      z:g.y+(foot.z+Math.cos(toeYaw)*d)*g.sz,
      contact:!free,vx:0,vz:0,yaw:toeYaw,pitch,height:free&&!ctx.airborne?Math.max(0,foot.y-.078):0};
  }
  f.rest={x:foot.x,z:foot.z,angle:toeYaw,pitch,
    tx:foot.x+Math.sin(toeYaw)*lever(.075),tz:foot.z+Math.cos(toeYaw)*lever(.075)};
  if(!free) {
    pitch=f.pitch;
    const d=lever(Math.max(0,pitch));
    foot.x=(f.x-g.x)/g.sx-Math.sin(f.yaw)*d;
    foot.z=(f.z-g.y)/g.sz-Math.cos(f.yaw)*d;
    foot.y=Math.max(foot.y,.078+f.height);
  }
  const sin=Math.sin(pitch),cos=Math.cos(pitch);
  foot.y+=.06*cos+.045*sin+Math.hypot(.025*cos,.16*sin)-.078;
  return {angle:f.yaw,pitch,lift:f.height,planned:!free && (g.moving || !!f.swing),planted:!free && f.contact};
}
