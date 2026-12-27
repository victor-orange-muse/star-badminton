import { clamp, lerp, sstep } from "../game/math.js";
import { foreNet, backNet } from "./net393.js";
import { blend394 } from "./balance394.js";

// Whole-body goal keys, in the player's frame (-X racket, +Z net).
// cm: pelvis xyz, degrees: hip yaw, rib yaw, forward and lateral lean,
// cm: racket and off-hand relative to their shoulders, ankle xz pairs,
// degrees: toe headings. A frame is resolved through the existing rigid
// skeleton. Neither the actor's court position nor the ball is animated.
const deg=Math.PI/180;
const ready=[0,81,-2, 8,4,16,0, -9,-17,44, 25,-19,32, -26,11,26,-10,-10,14];
const press=[0,74,-5, 2,0,24,0, 2,-26,42, 31,-19,29, -36,6,36,-6,-19,19];
const rise=[0,84,0, 5,2,13,0, -6,-14,43, 27,-16,34, -31,6,31,-6,-14,16];
const land=[0,75,-4, 4,1,21,0, -3,-21,45, 32,-21,32, -35,8,35,-7,-18,17];
const backSet=[-3,79,1, -39,-55,7,-4, -30,1,-9, 15,13,43, -24,-29,22,25,-52,-13];
const retreat=[-4,77,-3, -49,-62,6,-6, -30,6,-18, 18,15,44, -25,-40,17,21,-59,-17];
const collect=[2,80,2, -37,-57,7,-3, -25,12,-21, 14,20,46, -23,-19,20,10,-49,-12];
const highSet=[-2,79,0, -51,-73,2,-4, -25,20,-26, 19,24,44, -23,-34,21,29,-61,-20];
const reach=[-3,76,4, 17,10,23,-4, -11,-18,53, 36,-17,1, -21,38,21,-25,-8,34];
const chase=[1,79,0, 7,1,17,1, -9,-12,45, 29,-14,16, -18,20,22,-9,-11,24];
const recover=[-2,75,-1, 19,12,22,-3, -8,-21,49, 39,-22,-8, -22,33,22,-34,-5,36];
const check=[0,73,-5, 5,0,24,0, -7,-20,46, 33,-23,24, -34,11,34,-11,-22,23];

// Key the two sides separately. The racket stays in the playing hand.
// Slow pivot -> open stride -> absorb on the outside foot -> close.
function lateral(d) {
  const wide=d<0 ? [-45,10,26,-9,-30,9] : [-26,9,45,-10,-9,30];
  const narrow=d<0 ? [-19,6,16,-9,-19,8] : [-16,9,19,-6,-8,19];
  const load=[-4*d,75,-4, 10*d,4*d,21,10*d, -8+8*d,-20,43, 31+6*d,-19,26,...wide];
  const drive=[2*d,79,0, 20*d,10*d,15,12*d, -11+10*d,-14,43, 24-10*d,-12,27,...narrow];
  const open=[3*d,79,-2, 24*d,12*d,14,5*d, -15+10*d,-10,42, 30-8*d,-14,23,...wide];
  const plant=[5*d,74,-4, 15*d,6*d,22,-5*d, -8+9*d,-19,47, 36-6*d,-21,23,...wide];
  const pivot=[-6*d,73,-4, -13*d,6*d,23,8*d, -8+6*d,-22,44, 37-7*d,-18,28,...wide];
  return {
    start:[[0,ready],[.26,load],[.64,drive],[1,open]],
    shuffle:[[0,plant],[.28,load],[.58,drive],[.83,open],[1,plant]],
    brake:[[0,open],[.24,plant],[.55,check],[1,ready]],
    cut:[[0,pivot],[.27,load],[.66,drive],[1,open]]
  };
}
const bat=lateral(-1), free=lateral(1);
export const tracks393={
  ready:[[0,ready],[1,ready]], defence:[[0,ready],[1,press]],
  split:[[0,ready],[.21,press],[.54,rise],[.8,land],[1,ready]],
  rightStart:bat.start,leftStart:free.start,right:bat.shuffle,left:free.shuffle,
  brakeRight:bat.brake,brakeLeft:free.brake,cutRight:bat.cut,cutLeft:free.cut,
  backStart:[[0,ready],[.24,land],[.63,backSet],[1,retreat]],
  back:[[0,retreat],[.26,backSet],[.53,collect],[.8,highSet],[1,retreat]],
  backBrake:[[0,retreat],[.31,backSet],[.71,highSet],[1,highSet]],
  front:[[0,reach],[.22,recover],[.51,chase],[.75,ready],[1,reach]],
  frontStart:[[0,ready],[.28,press],[.57,chase],[1,reach]],
  recover:[[0,recover],[.24,reach],[.54,chase],[1,ready]],
  adjust:[[0,ready],[.32,land],[.68,rise],[1,ready]],
  foreNet,backNet
};

function keysAt(track,t,out) {
  let i=1;
  while(i<track.length-1 && track[i][0]<t) i++;
  const a=track[i-1],b=track[i];
  const u=clamp((t-a[0])/(b[0]-a[0]),0,1);
  const mix=u*(1+.48*(1-u)*(2*u-1));
  for(let j=0;j<out.length;j++) out[j]=lerp(a[1][j],b[1][j],mix);
  return out;
}

// Record the instant of the change of direction, not a new timer for
// each limb. An interrupted take-off blends from its last evaluated pose.
export function begin393(g,turning) {
  const d=g.facing;
  g.phrase={start:g.prevTime,turning,side:d,topSpeed:g.speed,stop:null,
    rear:g.dz<-.54,front:g.dz>.54};
}
export function stop393(g) {
  if(g.phrase) g.phrase.stop=g.prevTime;
}

// Pick the lower-body channels of the touchdown key at takeoff. Once
// committed, the step stays in world space until the other foot takes over.
export function landing393(g,i,lead,pace) {
  const p=g.phrase;
  const name=p.rear?"back":p.front?"front":p.side<0?"right":"left";
  const frame=tracks393[name][lead?0:2][1];
  const j=i===0?13:15;
  const dir=i===0?-1:1;
  const depth=Math.abs(g.dz);
  // The body advances while a gathering foot is in flight. Lead the
  // planted key by that travel so it can carry weight before releasing.
  const z=frame[j+1]*.01+(lead?0:.37*g.dz*depth);
  return {
    x:lerp(dir*.209,frame[j]*.01,pace)+.12*g.dx*depth,
    z:lerp(-dir*.068,z,pace),
    yaw:lerp(dir*.18,frame[17+i]*deg,pace)
  };
}

const blank=()=>new Float64Array(ready.length);
function evaluate(g,ctx) {
  const p=g.phrase, now=g.time;
  if(ctx.net>.01) return [ctx.backNet?"backNet":"foreNet",ctx.netTime];
  if(ctx.split>0) return ["split",ctx.splitPhase];
  if(!p || !g.moving && (p.stop==null || now-p.stop>.32))
    return ctx.guard>.01?["defence",ctx.guard]:["ready",0];
  const right=p.side<0;
  if(!g.moving) {
    const name=p.rear && ctx.ready>.32?"backBrake":p.front?"recover":right?"brakeRight":"brakeLeft";
    return [name,clamp((now-p.stop)/.32,0,1)];
  }
  const age=now-p.start;
  const foot=g.feet[right?0:1];
  const other=g.feet[right?1:0];
  p.topSpeed=Math.max(p.topSpeed,g.speed);
  if(p.topSpeed<2.4 && age>.11) return ["adjust",clamp(age/.5,0,1)];
  if(!(foot.landed>=p.start)) {
    const name=p.rear?"backStart":p.front?"frontStart":
      p.turning?(right?"cutRight":"cutLeft"):(right?"rightStart":"leftStart");
    return [name,foot.swing?foot.swing.t/foot.swing.duration:0];
  }
  // A cycle has two contacts. Use the actual touchdown times and the
  // next planned landing, keeping phase tied to the real support swap.
  const second=other.landed>foot.landed;
  const start=second?other.landed:foot.landed;
  const pending=second?foot.swing:other.swing;
  const end=pending?now+pending.duration-pending.t:g.nextLand;
  const u=clamp((now-start)/Math.max(.09,end-start),0,1);
  return [p.rear?"back":p.front?"front":right?"right":"left",.5*(+second+u)];
}

// The Studio exports use metres. Discard absolute path and contact
// coordinates. Arm targets are converted into the court axes here.
function netKey(track,t,k) {
  let i=1;
  while(i<track.length-1 && track[i][0]<t) i++;
  const a=track[i-1],b=track[i],u=clamp((t-a[0])/(b[0]-a[0]),0,1);
  const val=j=>lerp(a[j],b[j],u);
  k[0]=0;k[1]=val(1)*100;k[2]=0;k[3]=val(2);k[4]=val(3);k[5]=val(4);k[6]=val(5);
  const spine=new THREE.Euler(k[5]*deg,k[4]*deg,k[6]*deg,"YXZ");
  for(let s=0;s<2;s++){
    const j=6+s*7;
    new THREE.Vector3(val(j+4),val(j+5),val(j+6)).applyEuler(spine)
      .multiplyScalar(100).toArray(k,7+s*3);
    k[13+s*2]=val(j)*100;k[14+s*2]=val(j+2)*100;k[17+s]=val(j+3);
  }
}

// Motion state is render-only. The previous sample is held across
// duplicate draws; jumps and committed shots own their original targets.
export function fullBody393(gait,ctx) {
  const {g,dt}=gait;
  const [name,u]=evaluate(g,ctx);
  const net=name==="foreNet" || name==="backNet";
  const active=ctx.rally && !ctx.dive && !gait.airborne && !ctx.service;
  const stop=g.phrase?.stop;
  const settle=stop==null ? 0 : 1-sstep(.06,.32,g.time-stop);
  const move=g.moving?sstep(.18,3.2,g.speed)*.68+.32:settle;
  const amount=net ? Math.max(.75*move,ctx.net) : Math.max(move,ctx.split,ctx.guard*.75,ctx.ready>.1 ? 0 : .35);
  const key=g.body393 ??= {pose:blank(),sample:blank(),time:null,weight:0};
  if(key.time!==g.time){
    const track=tracks393[name];
    if(net) netKey(track,u,key.sample);
    else keysAt(track,u,key.sample);
    const w=key.time===null?1:1-Math.exp(-dt/(net ? .043 : .052));
    for(let i=0;i<ready.length;i++) key.pose[i]=lerp(key.pose[i],key.sample[i],w);
    key.weight=active?lerp(key.weight,amount,w):0;
    key.time=g.time;
    key.name=name;
    key.u=u;
  }
  const a=key.pose;
  // The authored shot has priority through contact. Blend away on
  // approach as the player commits and back in during the recovery.
  const free=active ? (1-ctx.follow)*(1-ctx.release)*(1-ctx.takeoff) : 0;
  const weight=key.weight*free*(1-.55*ctx.guard)*(1-(net ? .38 : .65)*ctx.lunge);
  const carrying=ctx.ready*(.25+.75*ctx.raised);
  const poseWeight=weight*(1-.75*carrying);
  return blend394(gait,{
    name:key.name,phase:key.u,weight,poseWeight,
    armWeight:poseWeight*(1-ctx.guard)*(1-ctx.lunge)*(1-.42*ctx.net)*(1-ctx.close),
    hips:a[3]*deg,ribs:a[4]*deg,lean:a[5]*deg,side:a[6]*deg,
    x:a[0]*.01,y:a[1]*.01,z:a[2]*.01,pose:a,net,
    arm(i){return new THREE.Vector3().fromArray(a,7+3*i).multiplyScalar(.01)}
  },ctx);
}
