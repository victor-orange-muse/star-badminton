import {skeleton,support,upper,measure,V,Q,orient,raised,pulse,mix} from "./turn.js";
import {follow} from "./balance.js";
import {clamp,sstep} from "../src/game/math.js";
import clear from "./clear.json";
import fore from "./fore.json";
import back from "./r3.json";
import {footprint,margin} from "./footprint.js";
import {brakeTravel,openLane,settleBase,whipArc,laneWidth} from "../src/render/support397.js";

export const hit=72,count=145;
export const drills={
 clear:{name:"反手高远",ref:clear,h:[1.85,2.04,2.13],d:[1.33,1.45,1.55],z:-.47},
 back:{name:"反手过渡",ref:back.frames,h:[.70,1.02,1.34],d:[1.72,1.93,2.10],z:-.533},
 fore:{name:"正手过渡",ref:fore,h:[.70,1.02,1.34],d:[1.53,1.69,1.86],z:-.33}
};
export function settings(mode){
 const d=drills[mode];return {mode,height:d.h[1],distance:d.d[1],pace:1,timing:0};
}
// Keep the quick strike at its recorded rate, but allow time to load and brake.
function sourceFrame(f){
 if(f<59)return 1+(f-1)*38/58;
 if(f<=88)return f-20;
 return 68+(f-88)*37/57;
}
function interpolate(ref){
 return Array.from({length:count},(_,i)=>{
  const x=sourceFrame(i+1)-1,k=Math.floor(x),a=ref[k],b=ref[Math.min(104,k+1)],t=x-k;
  const r=a.slice(0,3).map((v,j)=>v+(b[j]-v)*t);
  for(let j=3;j<a.length;j+=4)r.push(...Q().fromArray(a,j).normalize().slerp(Q().fromArray(b,j).normalize(),t).toArray());
  return r;
 });
}
const library=new Map();
const phase=(f,land,stop,lift)=>f<12?"卸重开步":f<26?"压低蓄力":f<40?"支撑腿蹬伸":f<land?"跨步转体":f<stop?"落脚卸力":f<lift?"压实蹬回":f<124?"回转收腿":"回中站稳";
function move(p){
 const high=p.mode==="clear",fh=p.mode==="fore",side=fh?-1:1;
 const info=drills[p.mode],reach=p.distance-info.d[1],low=high?0:(1.34-p.height)/.64;
 const land=(high?69:71)+p.timing;
 const v=(high?.73:.88)*p.pace,brake=high?6.5:6;
 // A constant-deceleration stop gives a travel budget. The hip projection
 // below can shorten it if either leg runs out of reach.
 const seconds=v/brake,stop=land+seconds*100,lift=Math.ceil(stop)+6;
 const extra=v*seconds*.5,travel=(high?.536:fh?.642-.128*low:.595)+.64*reach;
 const stepWidth=(high?.935:fh?1.107:.985)+.49*reach+1.13*extra+.06*low;
 const channels={};
 function plan(f){
  const lag=(k,x,r)=>follow(channels,k,x,r,.01);
  const open=pulse(f,4,23,125,141),foot=pulse(f,27,land,lift,124);
  const swing=raised(f,27,land)+raised(f,lift,124);
  const turn=pulse(f,12,60,stop-3,129);
  const leftPush=raised(f,22,47),load=raised(f,6,33);
  const drive=raised(f,stop-1,lift+12),absorb=raised(f,land-6,stop+10);
  const landing=raised(f,114,142);
  const returnWeight=1-sstep(stop,124,f);
  const t=clamp((f-27)/(land-27),0,1),onward=(land-27)*.01*v;
  const carry=clamp((f-land)*.01,0,seconds);
  // Hermite approach, arrival speed v, then brake past the planted shoe.
  const advance=(travel*t*t*(3-2*t)+onward*t*t*(t-1)+brakeTravel(v,brake,carry))*returnWeight;
  const transfer=advance/(travel+extra),loadDepth=.055+.028*p.pace;
  const leftTurn=pulse(f,24,65,lift,123);
  const liftHeel=(fh?.65:.48)*leftTurn+.10*leftPush;
  const left=orient(.18+(fh?-.68:1.08)*open+(fh?-.72:.77)*leftTurn,liftHeel);
  const toe=mix(V(.25,.019,.19),V(fh?.148:.34,.019,fh?.15:.035),open);
  toe.y+=.035*(raised(f,4,23)+raised(f,125,141));
  // Once the lead foot bears weight a fast approach can unload the
  // trailing foot. Replant it before the lead foot starts recovering.
  const chase=fh?clamp((p.pace-.85)*.26+.14*reach,0,.145):0;
  const reposition=chase>0&&f>land&&f<land+11;
  toe.x-=chase*pulse(f,land,land+11,125,141);
  toe.y+=chase*.46*raised(f,land,land+11);
  const ankle=toe.clone().sub(V(0,-.067,.145).applyQuaternion(left));
  const c=Math.cos(liftHeel),sn=Math.sin(liftHeel);
  ankle.y=toe.y-.019+.06*c+.045*sn+Math.hypot(.025*c,.16*sn);
  const shoe=orient(-.16+(fh?-1.71:2.45)*foot,.22*swing-.085*raised(f,land-12,land));
  const slot=V(side*stepWidth,.086,high?-.71:fh?-.54:-.90-.055*low);
  if(!fh)openLane(slot,V(.25,0,.08),-1,2.65,.365);
  const lead=mix(V(-.245,.086,.045),slot,foot);
  lead.x+=(fh?-.05:.34)*swing;lead.z+=(fh?.068:.69)*swing;lead.y+=(fh?.088:.12)*swing;
  const hipTurn=(fh?-.21:.38)*open+(fh?-1.03:high?2.27:2.18)*turn;
  const unwind=raised(f,high?62:64,93);
  const brace=fh?0:pulse(f,39,land-4,lift-2,lift+18);
  const yaw=lag("hips",hipTurn-side*.16*unwind+brace*(high?.206:.29),66);
  const chest=lag("ribs",hipTurn+side*((fh?.24:.12)*turn+.105*raised(f,40,69)-.29*unwind),49);
  const compression=(high?.04:.064)*p.pace*absorb;
  const y=.78-loadDepth*load+.045*leftPush-.056*landing+
   (high?-.013:-.092-.119*low)*transfer-compression+.044*drive;
  const center=V(lag("x",(fh?-.098:.145)*(open-transfer)+side*advance,84),
   lag("y",y,78),lag("z",-(high?.42:fh?.31-.134*low:.50)*transfer-.041*open+(fh?0:.119)*swing,84));
  const planted=[f<=27||f>=124||f>=land&&f<=lift,f<=4||f>=141||f>=23&&f<=125&&!reposition];
  // Offset the pelvis towards the support line before shoulder and leg IK.
  // Account for the upper body's lateral load on the non-racket side.
  const supportLine=V(.25,0,.08);
  settleBase(center,slot,supportLine,brace);
  if(brace){
    const axis=slot.clone().sub(supportLine).setY(0).normalize();
    const sideLoad=V(-axis.z,0,axis.x);
    const offset=center.clone().sub(supportLine).dot(sideLoad);
    const shift=clamp(.027-offset,0,.18)*brace;
    center.addScaledVector(sideLoad,shift);
  }
  return {center,hips:orient(yaw,.085+(high?0:.12)*transfer,.035*side*turn),feet:[lead,ankle],angles:[shoe,left],
   shoulder:chest,transfer,planted,phase:phase(f,land,stop,lift),
   lean:.11+(high?-.095:.17+.206*low)*transfer+.084*load+.062*absorb-.039*drive,
   elbowBias:fh?.52*low:0,radial:high?V(.32,-1,.18):V(0,-1,.52),faceUp:high?.53:.28};
 }
 return {plans:Array.from({length:count},(_,i)=>plan(i+1)),land,stop:Math.round(stop),lift,extra};
}

// Drive the shaft through a single tangent at contact. The hand leads;
// the head trails until the final turn, then decelerates on the other side.
function whip(sk,p,contact,f){
 const fh=p.mode==="fore",high=p.mode==="clear",dt=f-hit;
 const w=pulse(f,55,65,77,fh?109:92);
 if(!w)return;
 const rod=V(0,1,0).applyQuaternion(contact);
 const tangent=V(high?-.57:0,high?.45:.56,1);
 const axis=rod.clone().cross(tangent).normalize();
 const {angle,twist}=whipArc(dt,high,fh);
 const aim=Q().setFromAxisAngle(axis,angle).multiply(contact).multiply(Q().setFromAxisAngle(V(0,1,0),twist));
 const grip=sk.links["palm.bat"].q.clone().slerp(aim,w);
 // Carry part of the roll on the forearm around its long axis.
 const elbow=sk.links["elbow.bat"],hand=sk.links["palm.bat"];
 const roll=Q().setFromAxisAngle(hand.p.clone().sub(elbow.p).normalize(),w*twist*.8);
 const distal=roll.multiply(elbow.q);
 sk.rotate("elbow.bat",distal);sk.rotate("wrist.bat",distal);
 sk.rotate("palm.bat",grip);sk.rotate("racket",grip);sk.fk();
}
export function simulate(bones,p=settings("clear")){
 const type=drills[p.mode];
 if(!library.has(type))library.set(type,interpolate(type.ref));
 const sk=skeleton(bones,library.get(type));
 const target=V((p.mode==="fore"?-1:1)*p.distance,p.height,type.z);
 const {plans,land,stop,lift,extra}=move(p);
 function strike(f,s,rotation){
  support(sk,s);
  return upper(sk,s,p,f-20,target,rotation);
 }
 sk.read(hit);
 const correction=strike(hit,{...plans[hit-1],center:plans[hit-1].center.clone()});
 const contact=correction.clone().multiply(sk.links.racket.q);
 const samples=plans.map((s,i)=>{
  sk.read(i+1);
  const a=measure(sk,s,target),legacy=sk.pack();
  for(const foot of a.feet)foot.on=foot.floor<.008;
  strike(i+1,s,correction);
  whip(sk,p,contact,i+1);
  const b=measure(sk,s,target),pose=new Float32Array([...legacy,...sk.pack()]);
  const hand=sk.links["palm.bat"].p.clone();
  return {x:0,z:3.35,target,phase:s.phase,pair:[a,b],pose,hand};
 });
 // Read the resulting pose, not the planner target.
 for(let i=0;i<count;i++){
  const a=samples[Math.max(i-1,0)],b=samples[Math.min(count-1,i+1)];
  const scale=i===0||i===count-1?100:50;
  for(const k of [0,1]){
   const r=samples[i].pair[k];
   r.hull=footprint(r.feet);
   r.projected=b.pair[k].com.clone().sub(a.pair[k].com).multiplyScalar(.06*scale).add(r.com).setY(.016);
   r.margin=margin(r.hull,r.com);
   r.future=margin(r.hull,r.projected);
   r.width=laneWidth(r.feet[0].pos,r.feet[1].pos,r.yaw*Math.PI/180);
   r.speed=a.pair[k].tip.distanceTo(b.pair[k].tip)*scale;
   r.travel=b.pair[k].hip.clone().sub(a.pair[k].hip).setY(0).length()*scale;
  }
 }
 return Object.assign(samples,{land,stop,lift,extra});
}
