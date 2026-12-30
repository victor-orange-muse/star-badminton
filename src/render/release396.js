import {clamp,lerp,sstep} from "../game/math.js";
import {frame383} from "./swing383.js";
import {whipArc} from "./support397.js";

const V=(...p)=>new THREE.Vector3(...p);

// One support clock for the shoulder girdle, counter-arm, grip and feet.
// All inputs are render samples. Never choose a stroke or move the actor.
export function release396(p,at,follow,age,lead,commit,track,forecourt,type,brace) {
  if(!p || !p.load) return null;
  const net=!p.deep && (follow ? type==="net" : forecourt>.01);
  // Keep the handle on the same side when the forecast expires or a
  // close shuttle passes through the centre of the stance.
  const side=p.deep?1:at.x>.035?1:-1;
  const settle=brace ? clamp(brace.hold,.09,.17) : .106;
  const returnAt=brace ? brace.release+.034 : .278;
  // A compact overhead backhand crosses the chest sooner than a
  // stretched recovery in the rear corner.
  const compact=p.deep?sstep(1.05,.60,Math.hypot(at.x,at.z))*sstep(1.73,2,at.y):0;
  const unload=follow ? lerp(sstep(settle-.012,returnAt,age),sstep(.022,.136,age),compact) : 0;
  const send=follow?sstep(0,settle*.80,age):0;
  // Present the strings early enough that a last-instant release does
  // not have to flip a still-vertical guard into a horizontal touch.
  const ready=net?Math.max(track,forecourt*sstep(.30,.11,lead)*
    sstep(1.85,1.25,Math.hypot(at.x,at.z))):p.load;
  const weight=follow ? 1-unload : Math.max(sstep(.10,.86,ready),commit);
  // Finish loading a high backhand before the last 30 ms. The forearm
  // then extends while the racket head is still trailing the hand.
  const uncoil=p.deep ? sstep(.065,.029,lead) : sstep(.046,.001,lead);
  const wind=follow?0:commit*sstep(.10,.050,lead)*(1-uncoil);
  const power=net?.16:type==="push"?.48:type==="drive"?.60:1;
  // While waiting, show the same strings for every intention. A low,
  // delayed contact can keep tracking downwards without a false swing.
  const hold=follow?0:1-commit*(p.deep?sstep(.10,.034,lead):sstep(.052,.002,lead));
  const strength=weight*(follow?1-sstep(1.53,2.05,at.y)*(p.deep?0:1):1);
  return {p,at,side,net,follow,age,power,hold,wind,send,unload,
    strength,reach:p.wide*strength,track};
}

// For fixed strings and fixed bone lengths the grip moves on a circle.
// Solve shaft pitch on that circle. Its reachable pitch depends on the
// height of the final (post clavicle) shoulder, not just the shuttle.
function shaft396(delta,arm,pitch,side) {
  const d=Math.max(.001,delta.length());
  const n=delta.clone().divideScalar(d);
  const cos=clamp((d*d+.36-arm*arm)/(1.2*d),-1,1);
  const sin=Math.sqrt(Math.max(0,1-cos*cos));
  const tangent=V(n.z,0,-n.x);
  if(tangent.lengthSq()<1e-7)tangent.set(1,0,0);
  tangent.normalize();
  const rise=n.clone().cross(tangent);
  const v=clamp((pitch-n.y*cos)/Math.max(.0001,rise.y),-sin,sin);
  return n.multiplyScalar(cos).addScaledVector(rise,v)
    .addScaledVector(tangent,side*Math.sqrt(Math.max(0,sin*sin-v*v))).normalize();
}

// A steep lunge can put an otherwise valid grip behind the cheek.
// Turn the grip around the shoulder-to-cork line, toward a low forward
// hand. This keeps both the arm span and the string centre unchanged.
function presentGrip(rod,delta,tip,rig,front) {
  if(front<=0)return;
  const grip=tip.clone().addScaledVector(rod,-.6);
  const amount=sstep(.48,.26,grip.distanceTo(rig.head.p))*sstep(0,.32,front);
  if(!amount)return;
  const axis=delta.clone().normalize();
  const target=V(0,.9,-1.1).applyQuaternion(rig.collar.q);
  target.addScaledVector(axis,-target.dot(axis));
  if(target.lengthSq()<.001)return;
  const angle=Math.atan2(axis.dot(rod.clone().cross(target)),rod.dot(target));
  rod.applyAxisAngle(axis,angle*amount);
}

export function grip396(c,sh,limb,racket,pole,rig) {
  const rib=rig.collar.q;
  const {p,net,side,hold,wind,power,strength:w,send}=c;
  if(!w)return;
  const goal=limb.hand.position;
  const tip=c.at.clone();
  // The hand stays out while the racket overtakes it. Small pushes and
  // net touches have less carry than a drive or a lift.
  tip.x-=side*.055*send*power;
  tip.y+=send*(net?.035:p.deep?.06:.115*power)-hold*(net?.035:.085);
  tip.z+=send*(net?.072:.115*power)-hold*(net?.115:.14);
  // On a missed net ball the strings stop above the floor. A late
  // confirmed hit can still use the exact low target.
  if(net && hold)tip.y+=hold*Math.max(0,.16-tip.y);
  const delta=tip.clone().sub(sh),d=delta.length();
  if(d<.12)return;
  const extension=lerp(.465,.657,p.wide);
  const arm=clamp(extension+.009*send-.055*wind-.09*sstep(1.03,.62,d),.29,.666);
  const pitch=net ? -.055-.14*p.low : p.deep ?
    lerp(.81,.10-.24*p.low,(c.base397?.w||0)*(1-sstep(1.15,1.80,c.at.y))):
    .09-.42*p.low+.22*send*power;
  // Preserve the incoming handle height through a late net push.
  // The player can still turn the strings immediately at the cork.
  const elevation=lerp(pitch,-.055-.14*p.low,c.fromNet||0);
  let rod=shaft396(delta,arm,elevation,side);
  // A body shot can run the shaft across the face. Lower the grip on
  // the contact circle only if the original shaft would crowd the head.
  if(!net && !p.deep && d<.72){
    const toFace=tip.clone().sub(rig.head.p);
    toFace.addScaledVector(rod,-clamp(toFace.dot(rod),0,.60));
    const drop=sstep(.72,.47,d)*sstep(.34,.20,toFace.length())*(1-(c.fromNet||0));
    if(drop)rod=shaft396(delta,arm,lerp(elevation,.79,drop),side);
  }
  if(!p.deep)presentGrip(rod,delta,tip,rig,c.at.z);
  const grip=tip.addScaledVector(rod,-.6).sub(sh).clampLength(.13,.669).add(sh);
  // Turn about the shaft independently of pitch. Projecting the upward
  // normal keeps a reachable net shot open even on the opposite wing.
  const normal=net?V(0,1,.14):V(0,.16+(c.power>.8?.25:0),1);
  const across=rod.clone().cross(normal);
  if(across.lengthSq()<.0001)across.set(1,0,0);
  const frame=frame383(rod,across,side*(send*power*.55-wind*.32));
  // Even a late grip change has a short trailing shaft. Use the same
  // angular arc on the approach as on the confirmed backhand so the
  // strings reach the cork at contact rather than waiting there.
  const arcBase=c.base397 || (c.edge ? {w:.52*w,high:true}:null);
  const contact=arcBase?frame.clone():null;
  if(p.deep && !c.follow) {
    // Backhand: elbow leads, forearm coils, racket falls behind the hand.
    // Rotate through an arc so the shaft never lerps through zero.
    const load=sh.clone().add(c.edge ? V(.38,.06,-.30)
      : V(-.19,.065,.42).applyQuaternion(rib));
    // The old wind-up pointed toward the net while the new swing
    // trailed behind. Blending both crossed the long arc at -65 ms.
    const trail=c.base397 ? V(.30,-.55,-.78).normalize():V(.22,-.49,.84).normalize();
    const drop=frame383(trail,V(-1,0,0),.25);
    const prep=frame383(V(.20,.88,.37),V(-1,0,0),.34);
    grip.lerp(load,hold);
    frame.slerp(prep,hold).slerp(drop,c.base397?.43*wind:wind);
  } else if(!net && !c.follow) {
    grip.addScaledVector(V(-.08*side,-.038,-.055),wind);
    frame.premultiply(new THREE.Quaternion().setFromAxisAngle(V(1,0,0),.40*wind));
  }
  // Keep the measured shaft orientation at impact. Do not turn a held
  // button, an AI read, or a late missed shuttle into a practice swing.
  let axial=0;
  if(arcBase && (c.follow || (c.commit>0 && c.leadTime>0))){
    const b=arcBase,dt=100*(c.follow?c.age:-c.leadTime);
    const drive=b.w*power*(c.follow?1-sstep(4,14,dt):c.commit);
    const tangent=V(b.high?-.57:0,b.high?.45:.56,1);
    const axis=rod.clone().cross(tangent);
    if(axis.lengthSq()>.01 && drive){
      const a=whipArc(dt,b.high,!p.back);
      contact.premultiply(new THREE.Quaternion().setFromAxisAngle(axis.normalize(),a.angle));
      contact.multiply(new THREE.Quaternion().setFromAxisAngle(V(0,1,0),a.twist));
      frame.slerp(contact,drive);
      axial=a.twist*drive*.8;
    }
  }
  const prev=racket.quaternion.clone();
  goal.lerp(grip,w);
  racket.quaternion.slerp(frame,w);
  limb.hand.quaternion.premultiply(racket.quaternion.clone().multiply(prev.invert()));
  const guide=p.deep?V(.20,.22+.42*wind,-.82):
    V(-.62,-.86,-.29).applyQuaternion(rib);
  pole.lerp(guide,w);
  limb.roll39=lerp(limb.roll39,side*power*(.93*send-.66*wind)+axial,w);
}
