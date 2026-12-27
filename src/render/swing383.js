import { clamp, lerp, sstep } from "../game/math.js";
import { backhand, smash } from "./strokes383.js";

const V = (x,y,z) => new THREE.Vector3(x,y,z);
const Q = () => new THREE.Quaternion();
const up = () => V(0,1,0);
const rad = Math.PI / 180;

// The Studio grip is defined about the shaft relative to a lateral reference.
// setFromUnitVectors(up, shaft) alone loses this reference, especially when low.
export function frame383(shaft, lateral, roll) {
  const y = shaft.clone().normalize();
  const x = lateral.clone().addScaledVector(y, -lateral.dot(y)).normalize().applyAxisAngle(y, roll);
  return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,x.clone().cross(y)));
}

export function sample383(clip, ms) {
  let i = 1;
  while (i < clip.length-1 && clip[i][0] < ms) i++;
  const a = clip[i-1], b = clip[i];
  const u = clamp((ms-a[0])/(b[0]-a[0]), 0, 1);
  const vec = k => V().fromArray(a,k).lerp(V().fromArray(b,k),u);
  return { hand:vec(1), pole:vec(4), q:Q().fromArray(a,7).normalize()
    .slerp(Q().fromArray(b,7).normalize(),u), twist:lerp(a[11],b[11],u)*rad };
}

// Three links with the elbow on the shoulder-to-contact circle. Solve the
// forearm + shaft triangle first, so nearer hits fold the elbow instead of
// kinking the wrist. Metres, side-normalized local frame.
export function chain383(shoulder, point, shaft, back, age) {
  const reach = point.clone().sub(shoulder);
  const d = reach.length(), upper = .335, fore = .335, bat = .60;
  if (d < .72 || age > .10) return null;
  const n = reach.clone().normalize();
  const angle = lerp(38,18,sstep(.84,1.24,d))*rad;
  const span = clamp(Math.sqrt(fore**2 + bat**2 + 2*fore*bat*Math.cos(angle)),
    d-upper+.0002, Math.min(fore+bat,d+upper-.0002));
  const along = clamp((d*d + upper**2 - span**2)/(2*d),-upper,upper);
  const pole = V(back ? .78 : -.55,-.38,-.94);
  pole.addScaledVector(n,-pole.dot(n)).normalize();
  const elbow = n.clone().multiplyScalar(along)
    .addScaledVector(pole,Math.sqrt(Math.max(0,upper**2-along**2)));
  const line = point.clone().sub(shoulder).sub(elbow);
  const len = line.length();
  line.normalize();
  const c = clamp((len*len+bat*bat-fore*fore)/(2*bat*len),-1,1);
  const lateral = V(back ? -.85 : .85,.22,-.28);
  lateral.addScaledVector(line,-lateral.dot(line)).normalize();
  const rod = line.multiplyScalar(c).addScaledVector(lateral,Math.sqrt(1-c*c));
  const w = sstep(.72,.91,d)*sstep(1.56,1.95,point.y)*(1-sstep(.03,.10,age));
  shaft.lerp(rod,w).normalize();
  const extend = back ? 0 : sstep(.88,1.055,d)*sstep(1.78,2.04,point.y)*(1-sstep(.018,.085,age));
  if (extend > 0) {
    // Set elbow flexion from reach first. The shaft takes up the remaining
    // angle in the swing plane. Blend continuously into lower contacts.
    const flex = lerp(63,12,sstep(.91,1.18,d))*rad;
    const arm = 2*upper*Math.cos(.5*flex);
    const cosine = clamp((d*d+bat*bat-arm*arm)/(2*d*bat),-1,1);
    const plane = V(.94,.08,.21);
    plane.addScaledVector(n,-plane.dot(n)).normalize();
    const highRod = n.clone().multiplyScalar(cosine).addScaledVector(plane,Math.sqrt(1-cosine*cosine));
    shaft.lerp(highRod,extend).normalize();
    const grip = reach.addScaledVector(shaft,-bat);
    const out = V(-.54,-.1,-.88);
    out.addScaledVector(grip,-out.dot(grip)/grip.lengthSq()).normalize();
    const rise = Math.sqrt(Math.max(0,upper**2-.25*grip.lengthSq()));
    elbow.lerp(grip.multiplyScalar(.5).addScaledVector(out,rise),extend);
  }
  return w > .01 ? elbow.normalize() : null;
}

function aim384(type, lane, depth) {
  const rise = {smash:-.26, netKill:-.36, clear:.42, lift:.52, net:.29, drop:-.06};
  return V(clamp(lane / Math.max(1,depth),-.68,.68),rise[type] ?? .09,1).normalize();
}

// Use the elbow's spare reach to turn the shaft across a low incoming ball.
// Project onto the reachable cone instead of twisting a forward-pointing rod.
export function lowAxis384(axis,dir,d,type,lane,depth,weight) {
  if (d < .09 || d >= 1.27) return;
  const aim = aim384(type,lane,depth);
  const target = dir.clone().addScaledVector(aim,-dir.dot(aim));
  if (target.lengthSq()<.006) target.set(dir.x<0 ? -1 : 1,-.26,0);
  target.normalize();
  const cos = clamp((d*d+.6**2-.665**2)/(1.2*d),-1,1);
  if (target.dot(dir)<cos) {
    target.addScaledVector(dir,-target.dot(dir)).normalize()
      .multiplyScalar(Math.sqrt(1-cos*cos)).addScaledVector(dir,cos);
  }
  axis.lerp(target,weight).normalize();
}

// Reproduce the existing launch point with the three links of the arm.
// The server holds the shuttle there while waiting. A flick travels farther
// after contact, so the preparation does not reveal the selected serve.
export function service385(sh, point, waiting, age, flick, lane) {
  const carry = waiting ? 0 : sstep(0, flick ? .125 : .085, age);
  const tip = point.clone().add(waiting ? V(0,-.026,-.102)
    : V(.055, flick ? .30 : .095, flick ? .325 : .17).multiplyScalar(carry));
  const normal = V(lane, .24 + carry*(flick ? .58 : .23),1);
  // Start with a downward shaft in the diagonal string plane. Only let
  // the plane yield if the follow-through would overextend the arm.
  const down = .155 - (flick ? .195 : .075)*carry;
  const rod = V(.92,-down,-.92*lane+down*normal.y).normalize();
  const hand = tip.clone().addScaledVector(rod,-.6).sub(sh).clampLength(.14,.653).add(sh);
  rod.subVectors(tip,hand).normalize();
  return {hand,pole:V(-1,.015,-.21),q:frame383(rod,rod.clone().cross(normal),0)};
}

// Keep the forearm and shaft connected while following a low shuttle.
// Solve the elbow first, then find the grip on the forearm/racket circle.
function compact385(sh,tip,bend,normal,guide) {
  const line = tip.clone().sub(sh);
  const d = clamp(line.length(),.02,1.265);
  line.normalize();
  tip.copy(sh).addScaledVector(line,d);
  guide.addScaledVector(line,-guide.dot(line)).normalize();
  const elbowSpan = clamp(.755,Math.abs(d-.335)+.002,d+.333);
  const x = clamp((d*d+.335**2-elbowSpan**2)/(2*d),-.335,.335);
  const elbow = line.multiplyScalar(x).addScaledVector(guide,Math.sqrt(.335**2-x*x));
  const toTip = tip.clone().sub(sh).sub(elbow).normalize();
  bend.addScaledVector(toTip,-bend.dot(toTip)).normalize();
  const c = clamp((elbowSpan**2+.36-.335**2)/(1.2*elbowSpan),-1,1);
  const rod = toTip.multiplyScalar(c).addScaledVector(bend,Math.sqrt(1-c*c));

  return { hand:tip.addScaledVector(rod,-.6), pole:elbow.normalize(),
    q:frame383(rod,rod.clone().cross(normal),0) };
}

export function net385(sh, point, age, follow, track) {
  // Keep a small gap before a real hit. Merely waiting cannot play the ball.
  const tip = point.clone();
  if (follow) tip.add(V(0,.054,.095).multiplyScalar(sstep(0,.089,age)));
  else tip.add(V(0,.035*(1-track),-.085));
  const bend = V(1-2*sstep(-.47,-.87,point.x),.18,0);
  return compact385(sh,tip,bend,V(0,.72,1),V(-.65,-.8,-.46));
}

// Shoulder-local hand and racket are retargeted together. The target is an
// already adjudicated contact, never an input to the gameplay reach test.
export function stroke383({hand, sh, pole, racket, stored, ready, guard, release, back,
  follow, age, high, strike, axis, hit, type, lunge, lane, depth, attackLoad=0, lead=.04, slice=false, shortLoad=0}) {
  const q = racket.quaternion;
  const neutral = frame383(V(-.24,.62,.74),V(-1,0,0),-78*rad);
  // In a singles guard the backhand bevel presents the strings towards
  // the incoming shuttle, slightly open. The shaft crosses the body.
  const guardRod = V(.68,-.55,.21).normalize();
  const block = frame383(guardRod, guardRod.clone().cross(V(0,.24,1)), 0);
  q.copy(neutral).slerp(block, guard);
  let twist = 0;
  if (!follow) {
    hand.lerp(sh.clone().add(V(.035,-.345,.36)),guard);
    pole.lerp(V(-.64,-.34,-.93),guard);
    if (stored) {
      const arm = stored.arm(-1);
      const orient = frame383(stored.rod,stored.lateral,stored.roll);
      const load = ready * (1-back);
      hand.lerp(sh.clone().add(arm.offset),load);
      pole.lerp(arm.pole,load);
      q.slerp(orient,load);
      // Raise the elbow during the approach. No forward stroke on a missed ball.
      const draw = V(.31,.935,-.21).normalize();
      const face = draw.clone().cross(V(.16,.07,1));
      const w = load * stored.raise;
      hand.lerp(sh.clone().add(V(-.265,.208,-.284)),w);
      pole.lerp(V(-.84,-.64,-.68),w);
      q.slerp(frame383(draw,face,0),w);
      // Elbow leads a cocked forearm. Hold the head outside and behind
      // the shoulder until the late release, never sweep on a missed feed.
      const lag = attackLoad*(1-back);
      hand.lerp(sh.clone().add(V(-.267,.235,-.239)),lag);
      pole.lerp(V(-.285,.815,.78),lag);
      const trail = V(-.105,-.965,-.24).normalize();
      // In this body frame +X is inward for the racket arm. Keep the
      // striking side facing in during the drop, not away from the ear.
      q.slerp(frame383(trail,trail.clone().cross(V(1,0,0)),0),lag);
      twist = -.44*lag;
    }
    if (stored && !back && release > 0) {
      // In the last arc the elbow extends before the shaft catches up.
      // Aim from the live shuttle only. No outgoing direction is known.
      const w = ready*release;
      hand.lerp(hit,w*(1.28-.28*w));
      // Transport the Studio motion into the contact frame on both sides
      // of impact. Keeping the same string side avoids a half-turn at t=0.
      const right = axis.clone().cross(V(0,0,1));
      const square = frame383(axis,right.lengthSq()>.001 ? right : V(1,0,0),0);
      const snap = sample383(smash,-Math.max(0,lead)*1000*(1.52-.25*sstep(0,.018,lead)));
      snap.q.premultiply(square.clone().multiply(sample383(smash,0).q.invert()));
      // Preserve the sampled shaft path. Parallel-transport the contact
      // frame to the shaft, then unwind the palm before pronation.
      const rod=up().applyQuaternion(snap.q);
      const aligned=Q().setFromUnitVectors(axis.clone().normalize(),rod).multiply(square);
      const inward=frame383(rod,rod.clone().cross(V(1,0,0)),0);
      snap.q.copy(aligned).slerp(inward,sstep(.001,.024,lead));
      // Lead away from the face while the forearm folds behind the elbow.
      // Release the guide before the contact IK takes over.
      const out=sstep(.054,.024,lead)*sstep(.002,.019,lead)*ready*attackLoad;
      hand.x-=.064*out;
      pole.lerp(V(-.94,.13,.65),out);
      const arc = ready*sstep(.041,.016,lead);
      q.slerp(snap.q,arc);
      twist = lerp(twist,snap.twist,arc);
    } else if (back || release) {
      const pose = sample383(back ? backhand : smash, lerp(-130,-14,release));
      const weight = Math.max(back,release);
      hand.lerp(sh.clone().add(pose.hand),weight);
      pole.lerp(pose.pole,weight);
      q.slerp(pose.q,back ? weight : weight*weight);
      twist = pose.twist * weight;
    }
  }
  // A short block has almost no follow-through. Keep the strings across the
  // path without forcing the longer overhead stroke onto low defensive balls.
  const aim = aim384(type,lane,depth);
  const across = axis.clone().cross(aim);
  const contact = frame383(axis, across.lengthSq() > .01 ? across : V(-1,0,0), 0);
  if (strike > 0) {
    const w = follow ? follow * (1-sstep(.08,.25,age)) : strike*(1-ready);
    const compact = type==="net" ? .24 : type==="push" ? .52 : type==="lift" ? 1 : .43;
    const carry = follow ? sstep(0,.085,age)*(1-.45*lunge)*compact : 0;
    hand.lerp(hit.clone().add(V(0,.07,.1).multiplyScalar(carry)),w);
    // Short strokes still have a late release. The frame at age zero is
    // always square. Push and net blocks use only a small fraction of a lift.
    const flick = follow ? carry : -shortLoad*.62;
    const hinge = axis.clone().cross(aim);
    if (hinge.lengthSq()>.001)
      contact.premultiply(Q().setFromAxisAngle(hinge.normalize(),flick*.48));
    q.slerp(contact,w);
    twist += flick*.38;
    pole.lerp(V(back ? -.35 : -.72,-.65,-.42),w);
  }
  if (follow && high > 0) {
    // All forehand overheads share the same chain. Geometry and string
    // orientation come from contact and the outgoing lane.
    const clip = back ? backhand : smash;
    // The head overtakes the grip first. Keep the longer recovery clock.
    const ms = age*1000;
    const frame = sample383(clip,ms + (back ? .14 : .45)*Math.min(ms,76)
      + (back ? 0 : 32*sstep(.009,.089,age)));
    const ref = sample383(clip,0);
    const adapt = 1-sstep(0,.094,age);
    const weight = high * (1-sstep(.15,.30,age));
    const lateral = axis.clone().cross(aim);
    const delta = lateral.lengthSq()>.01
      ? frame383(axis,lateral,slice ? .36 : 0).multiply(ref.q.clone().invert())
      : Q().setFromUnitVectors(up().applyQuaternion(ref.q),axis);
    frame.q.premultiply(Q().slerp(delta,1-sstep(.031,.145,age)));
    if (!back && age<.13) {
      // The source roll grows during pronation. The right-handed model
      // uses -X as the hitting side, so positive source roll is -Y here.
      const rod=up().applyQuaternion(frame.q);
      const roll=Q().setFromUnitVectors(axis.clone().normalize(),rod)
        .multiply(delta.clone().multiply(ref.q))
        .multiply(Q().setFromAxisAngle(up(),ref.twist-frame.twist));
      frame.q.slerp(roll,1-sstep(.042,.13,age));
    }
    frame.hand.add(sh).addScaledVector(hit.clone().sub(sh).sub(ref.hand),adapt);
    if (back) {
      // Finish supination out from the shoulder, then let the elbow fold
      // across the body as the chest comes back towards the net.
      const fold = sstep(.055,.14,age);
      frame.hand.lerp(sh.clone().add(V(-.20,.02,.46)),fold);
      frame.q.slerp(frame383(V(-.68,-.34,.64),V(-1,0,0),-.48),fold);
    }
    hand.lerp(frame.hand,weight);
    q.slerp(frame.q,weight);
    pole.lerp(frame.pole,weight);
    twist = frame.twist * weight;
  }
  hand.sub(sh).clampLength(.14,.67).add(sh);
  racket.position.copy(hand);
  return twist;
}

// An offset palm connects the arm to the handle. Limit the angle of the
// shaft relative to the forearm, not world vertical. This is an animation
// envelope, not a clinical wrist angle. Preserve the authored axial roll.
export function wrist383(limb, racket, elbow, grip, free, guard, load=0) {
  const fore = grip.clone().sub(elbow).normalize();
  const rod = up().applyQuaternion(racket.quaternion);
  const angle = fore.angleTo(rod);
  const limit = lerp(68,82,guard)*rad + load*12*rad;
  if (angle > limit && free > 0) {
    const correction = Q().setFromUnitVectors(rod,fore);
    racket.quaternion.premultiply(Q().slerp(correction,free*(angle-limit)/angle));
    rod.copy(up()).applyQuaternion(racket.quaternion);
  }
  // The knuckles wrap the diagonal handle. Palm and shaft do not share
  // the same long axis. The hand bridges the wrist and the grip centre.
  const palm = fore.clone().lerp(rod,.21).normalize();
  const wrist = grip.clone().addScaledVector(palm,-.052);
  limb.hand.quaternion.copy(racket.quaternion)
    .premultiply(Q().setFromUnitVectors(rod,palm));
  return wrist;
}
