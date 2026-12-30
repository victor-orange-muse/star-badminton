import { kit39 } from "./kit39.js";
import { clearGrip, guideElbow } from "./armClearance.js";
import { grip396 } from "./release396.js";
import { recover395 } from "./transition395.js";
import { settleBase } from "./support397.js";
import { clamp, lerp, sstep } from "../game/math.js";

// Body coordinates only. No gameplay state, time integration or contact decisions here.
const V=(...v)=>new THREE.Vector3(...v);
const Q=()=>new THREE.Quaternion();
const vertical=()=>V(0,1,0);
const rotation=(x,y,z)=>Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));
const perpendicular=(v,n)=>v.addScaledVector(n,-v.dot(n));
const LEG=.44, ARM=.335;

export function createRig39(m, team, trim) {
  const bones=[];
  function bone(name,parent,x,y,z) {
    const node=new THREE.Bone();
    node.name=name;
    node.position.set(x,y,z);
    if (parent) parent.node.add(node);
    const b={node,parent,index:bones.length,p:V(),q:Q()};
    bones.push(node);
    return b;
  }
  const pelvis=bone("pelvis",null,0,0,0);
  const waist=bone("lumbar",pelvis,0,.105,0);
  const chest=bone("thorax",waist,0,.17,0);
  const collar=bone("shoulderLine",chest,0,.205,0);
  const neck=bone("neck",collar,0,.035,0);
  const head=bone("head",neck,0,.151,.034);
  const sides=m.limbs.map(({side})=>{
    const suffix=side<0?".bat":".free";
    const clav=bone("clavicle"+suffix,collar,0,0,0);
    // The outer clavicle carries the scapular frame, which in turn
    // carries the upper-arm socket. The bind span stays at 19.5 cm.
    const scap=bone("scapula"+suffix,clav,side*.145,0,0);
    const upper=bone("upper"+suffix,scap,side*.050,0,0);
    const fore=bone("elbow"+suffix,upper,0,-ARM,0);
    const wrist=bone("wrist"+suffix,fore,0,-.283,0);
    const palm=bone("palm"+suffix,wrist,0,-.052,0);
    const thigh=bone("hip"+suffix,pelvis,side*.103,0,0);
    const shin=bone("knee"+suffix,thigh,0,-LEG,0);
    const ankle=bone("ankle"+suffix,shin,0,-LEG,0);
    const toe=bone("toe"+suffix,ankle,0,-.067,.145);
    return {side,clav,scap,upper,fore,wrist,palm,thigh,shin,ankle,toe};
  });
  const grip=bone("racket",sides[0].palm,0,0,0);
  bone("sweetSpot",grip,0,.6,0);
  const rig={pelvis,waist,chest,collar,neck,head,sides,grip};
  const mesh=kit39(rig,team,trim);
  mesh.add(pelvis.node);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  m.bodyG.add(mesh);
  rig.mesh=mesh;
  const old=[m.torso,m.shorts,m.neck,m.stripe];
  for(const l of m.limbs)
    old.push(l.upper,l.fore,l.sleeve,l.wrist,l.joint,l.elbow,l.thigh,l.shin,l.sock,l.knee,l.hem);
  rig.old=old;
  return rig;
}

// Solve in body space, store only parent-relative rotations. Local offsets
// never change below the pelvis, even when a replay samples between frames.
function turn(b,q) {
  b.q.copy(q);
  if (!b.parent) {
    b.node.quaternion.copy(q);
    b.p.copy(b.node.position);
  } else {
    b.node.quaternion.copy(b.parent.q).invert().multiply(q);
    b.p.copy(b.node.position).applyQuaternion(b.parent.q).add(b.parent.p);
  }
}
function lineUp(dir,heading) {
  const x=perpendicular(V(1,0,0).applyQuaternion(heading),dir);
  if(x.lengthSq()<.0001) x.crossVectors(dir,V(0,0,1));
  x.normalize();
  return rotation(x,dir,x.clone().cross(dir));
}

// A cached bend plane remains defined through arm extension. Limit the
// rotation of that plane, never blend the contact point away from the ball.
function bendPlane(chain,axis,pole,dt,arm,head,start,span) {
  const next=perpendicular(pole,axis);
  // A second draw or a contact capture at the same time must reuse the
  // previous simulation sample, not feed the current solve back into itself.
  if (dt!==0) {
    chain.previous=dt===null ? null : chain.bend;
    chain.interval=dt;
  }
  const prev=chain.previous ? perpendicular(chain.previous.clone(),axis) : null;
  if(next.lengthSq()<1e-7) {
    if(prev?.lengthSq()>.01) next.copy(prev);
    else next.crossVectors(axis,Math.abs(axis.x)<.8 ? V(1,0,0) : vertical());
  }
  next.normalize();
  if(prev?.lengthSq()>.005) {
    prev.normalize();
    const angle=Math.atan2(axis.dot(prev.clone().cross(next)),prev.dot(next));
    const max=(arm ? (chain.fast ? 109 : 30) : 21)*chain.interval;
    next.copy(prev).applyAxisAngle(axis,clamp(angle,-max,max));
  }
  if (head) guideElbow(next,axis,span,ARM,start,head,prev);
  chain.bend=next.clone();
  return next;
}

function hinge(a,b,start,goal,pole,length,dt,twist=0,rate=0,head=null) {
  const axis=goal.clone().sub(start);
  const d=clamp(axis.length(),.065,2*length);
  if(axis.lengthSq()<1e-8) axis.set(0,-1,0);
  axis.normalize();
  const bend=bendPlane(a,axis,pole,dt,length===ARM,head,start,d);
  const mid=axis.clone().multiplyScalar(.5*d)
    .addScaledVector(bend,Math.sqrt(Math.max(0,length*length-.25*d*d)));
  const x=bend.clone().cross(axis).normalize();
  const y1=mid.clone().normalize().negate();
  const y2=mid.addScaledVector(axis,-d).normalize();
  // Passing the shoulder can invert the IK axis even when the palm is
  // travelling slowly. Bound the upper arm's swing, preserving axial roll,
  // then point the forearm from the corrected elbow towards the handle.
  const upper=rotation(x,y1,x.clone().cross(y1));
  if(length===ARM && dt!==0)a.lastAxis=dt===null?null:vertical().applyQuaternion(a.q);
  if(rate && a.lastAxis) {
    const delta=Q().setFromUnitVectors(y1,a.lastAxis);
    const angle=delta.angleTo(Q());
    if(angle>rate*a.interval) {
      upper.premultiply(Q().slerp(delta,1-rate*a.interval/angle));
      const elbow=vertical().applyQuaternion(upper).multiplyScalar(-length).add(start);
      const dir=elbow.sub(goal);
      if(dir.lengthSq()>.001) {
        dir.normalize();
        x.applyQuaternion(Q().setFromUnitVectors(y2,dir));
        y2.copy(dir);
      }
    }
  }
  turn(a,upper);
  const q=rotation(x,y2,x.clone().cross(y2));
  if(twist) q.multiply(Q().setFromAxisAngle(vertical(),-twist));
  turn(b,q);
}

function socket(parent,bone) {
  return bone.node.position.clone().applyQuaternion(parent.q).add(parent.p);
}

function limitTurn(bone,target,dt,speed,damping=0) {
  if(!speed || dt===null)return target;
  // A replay can sample the strike immediately after the live frame.
  // No time has passed for the spine or the supporting shoulder.
  if(dt===0)return bone.q.clone();
  if(damping)target=bone.q.clone().slerp(target,1-Math.exp(-dt/damping));
  return bone.q.clone().rotateTowards(target,speed*dt);
}

// The eyes can track the shuttle ahead of the chest. Keep the head in a
// cone around the *solved* ribs and share rotation along the neck. A second
// render at the same time must use the same previous frame as the first.
function aimHead(m,r,rib,dt,reach) {
  const desired=rib.clone().rotateTowards(m.head.quaternion,1);
  const gaze=limitTurn(r.head,desired,dt,12.8,.023);
  const base=socket(r.collar,r.neck);
  const axis=m.head.position.clone().sub(base);
  const up=vertical().applyQuaternion(rib);
  if(axis.lengthSq()<1e-8)axis.copy(up);
  // Give a raised racket shoulder room by inclining the neck a little
  // towards the free side. Keep the gaze independent of that inclination.
  axis.normalize().lerp(up,.22)
    .addScaledVector(V(1,0,0).applyQuaternion(rib),.365*reach).normalize();
  const heading=rib.clone().slerp(gaze,.58);
  const neck=lineUp(axis,heading).multiply(Q().setFromAxisAngle(V(1,0,0),-.20));
  turn(r.neck,limitTurn(r.neck,rib.clone().rotateTowards(neck,.80),dt,13));
  turn(r.head,gaze);
  m.head.position.copy(r.head.p);
  m.head.quaternion.copy(gaze);
}

// Brake a rear backhand on the racket side. Carry the elbow round with
// the chest before lowering the palm into guard. A straight world-space
// blend from behind the player to the guard cuts through the face.
function backhandFinish(rib,base,age,high) {
  const weight=sstep(.046,.172,age)*(1-sstep(.206,.295,age));
  if(!weight)return null;
  const lower=sstep(.128,.266,age);
  const offset=V(-.49,.015+.33*high,.07).lerp(V(-.30,-.135,.42),lower);
  return {weight,point:offset.applyQuaternion(rib).add(base),
    pole:V(-.62,-.46-.37*lower,-.30).applyQuaternion(rib)};
}

// Approximate shoulder girdle motion in the thorax frame. Estimate lift
// from the upper arm (not the racket), so bending only the wrist does not
// shrug the shoulder. Reduce secondary rotation at full extension to keep
// the hand on its already determined target.
function shoulderGirdle(chain,rib,socketDir,upperDir,aim,base,goal,dt,speed) {
  const {clav,scap,upper,side}=chain;
  const local=upperDir.applyQuaternion(rib.clone().invert()).normalize();
  const lift=sstep(-.67,.78,local.y);
  const roll=clamp(local.z,-1,1);
  const sideAxis=V(side,0,0).applyQuaternion(rib);
  const neutralQ=Q().setFromUnitVectors(sideAxis,socketDir).multiply(rib);
  const slack=.67-aim.clone().addScaledVector(socketDir,-.195).length();
  const room=sstep(.001,.046,slack);
  const blade=Q().setFromEuler(new THREE.Euler(
    -.21*lift, -side*(.34*roll-.09*lift),side*.59*lift,"ZYX"));
  const collar=Q().setFromEuler(new THREE.Euler(
    -.10*lift,side*(.125*lift-.085*roll),side*.085*lift,"ZYX"));
  const cq=neutralQ.clone().multiply(collar);
  const sq=cq.clone().multiply(blade);
  const end=base.clone().add(clavOffset(scap,cq)).add(clavOffset(upper,sq));
  const extra=end.distanceTo(goal)-.67;
  const mix=slack<=0 ? 0 : extra>0 ? Math.min(room,.95*slack/(slack+extra)) : room;
  turn(clav,limitTurn(clav,neutralQ.clone().slerp(cq,mix),dt,speed));
  turn(scap,limitTurn(scap,neutralQ.clone().slerp(sq,mix),dt,speed));
  return socket(scap,upper);
}
function clavOffset(bone,q) {
  return bone.node.position.clone().applyQuaternion(q);
}

// The shoulder has moved since the authored net pose. Extend the grip
// using the final socket, rotating about the original string centre.
function extendNet(shoulder,hand,racket,weight) {
  const grip=hand.position;
  const old=vertical().applyQuaternion(racket.quaternion);
  const tip=grip.clone().addScaledVector(old,.6);
  const axis=tip.clone().sub(shoulder);
  const d=axis.length(), span=grip.distanceTo(shoulder);
  if(d<.65 || span>=.649) return;
  const len=lerp(span,.649,weight*sstep(.65,.92,d));
  axis.normalize();
  const radial=perpendicular(grip.clone().sub(shoulder),axis);
  if(radial.lengthSq()<1e-8) return;
  const along=(d*d+len*len-.36)/(2*d);
  grip.copy(shoulder).addScaledVector(axis,along)
    .addScaledVector(radial.normalize(),Math.sqrt(Math.max(0,len*len-along*along)));
  const align=Q().setFromUnitVectors(old,tip.sub(grip).normalize());
  racket.quaternion.premultiply(align);
  hand.quaternion.premultiply(align);
}

// Support contacts are fixed before the chest is aimed. Yield through the
// pelvis instead of stretching a shank or dragging a planted foot.
function support(m,r,base,q) {
  const root=base.clone();
  for(let n=0;n<3;n++) for(let i=0;i<2;i++) {
    const l=m.limbs[i];
    if(!l.bearing) continue;
    const hip=r.sides[i].thigh.node.position.clone().applyQuaternion(q).add(root);
    const to=l.ankleGoal.clone().sub(hip);
    const error=to.length()-2*LEG+.003;
    if(error>0) root.add(to.setLength(error));
  }
  return root;
}

export function solveRig39(m,{time,state,mirror,air,transfer,service,windUp,guide,across,reach,drive,
  lunge, direction, travel, guard, opening, net=0, stretch=0, releasePose,impact,age,backStroke,trackingPush,continuous,gripTarget}) {
  const r=m.rig;
  const elapsed=time-r.time;
  // A pose preview may replace the initial sample without running a
  // clock. Only freeze a duplicate once a timed step actually exists.
  const timed=elapsed>0 || (elapsed===0 && r.interval>0);
  const dt=timed && elapsed<.13 && r.state===state && r.mirror===mirror &&
    r.origin.distanceToSquared(m.root.position)<1 ? elapsed : null;
  r.time=time; r.state=state; r.mirror=mirror; r.origin=m.root.position.clone();

  // Use one angular budget along the spine and shoulder girdle when
  // switching between travel, anticipation, and recovery. Keep the
  // measured contact and the final whip free to reach their target.
  const strike=impact && age>=0 && age<.04;
  const rate=continuous && !strike ? (drive>0 || reach>.4 ? 32 : 13) : 0;
  const hips=m.shorts.quaternion.clone();
  // Through a transfer one hip drops, while the ribs counterbalance.
  const roll=.068*transfer+.045*direction.x*lunge;
  hips.multiply(Q().setFromAxisAngle(V(0,0,1),roll));
  // The racket may accelerate at impact, but the hips, head and balance
  // arm still have inertia. Use elapsed simulation time even on a new feed.
  hips.copy(limitTurn(r.pelvis,hips,dt,14));
  // Shift over the outside foot during the last approach, keeping the
  // collision root and both planted toes at their original coordinates.
  const weight=m.shorts.position.clone().addScaledVector(direction,.058*lunge*(1-stretch));
  const base397=releasePose?.base397;
  // Roll weight onto a descending foot instead of switching the pelvis
  // correction on in full at a threshold. Pitch can lift the ankle even
  // while the toe is planted, so use sole clearance in the foot planner.
  const load=Math.min(m.limbs[0].load,m.limbs[1].load);
  const goal=weight.clone();
  if(base397 && load) settleBase(goal,m.limbs[0].ankleGoal,m.limbs[1].ankleGoal,base397.w*load);
  const offset=goal.sub(weight);
  if(dt==null || air || service || r.balanceGait!==m.gait){
    r.balanceGait=m.gait;
    r.balance=offset;
  } else if(dt>0){
    r.balance.lerp(offset,1-Math.exp(-dt/.038));
  }
  weight.add(r.balance);
  // Limit sudden *local* posture changes when the incoming prediction
  // expires or is replaced by a new shot. Jump height and court travel
  // live in parents and must never be damped here. Reapply hard foot IK.
  if(dt!==0){
    r.previousHip=dt===null?null:r.pelvis.p.clone();
    r.interval=dt;
  }
  if(r.previousHip && !service) {
    const delta=weight.clone().sub(r.previousHip);
    weight.copy(r.previousHip).add(delta.clampLength(0,4.1*r.interval));
  }
  const root=support(m,r,weight,hips);
  r.pelvis.node.position.copy(root);
  turn(r.pelvis,hips);
  const sockets=m.limbs.map(l=>l.joint.position.clone());
  const center=sockets[0].clone().lerp(sockets[1],.5);
  const mid=center.clone();
  mid.addScaledVector(travel,.055).addScaledVector(direction,.074*lunge);
  mid.x-=.018*transfer;
  const axis=mid.clone().sub(root).normalize();
  const targetRib=hips.clone().rotateTowards(lineUp(axis,m.torso.quaternion),1.24);
  const rib=limitTurn(r.collar,targetRib,dt,16);
  // Split the bend and rotation along the spine. Lumbar leads the
  // shoulders in the wind-up and the thorax carries through at release.
  const bow=.086*windUp-.052*across;
  const lower=hips.clone().slerp(rib,.49).multiply(Q().setFromAxisAngle(V(1,0,0),bow));
  turn(r.waist,limitTurn(r.waist,lower,dt,15));
  const chestBase=socket(r.waist,r.chest);
  const thorax=lineUp(mid.clone().sub(chestBase).normalize(),rib);
  // Distribute side bends instead of folding at a single vertebra.
  const bend=lower.angleTo(thorax);
  if(bend>.78) thorax.slerp(lower,1-.78/bend);
  turn(r.chest,limitTurn(r.chest,thorax,dt,16));
  turn(r.collar,rib);
  aimHead(m,r,rib,dt,reach);

  for(let i=0;i<2;i++) {
    const chain=r.sides[i], l=m.limbs[i], s=chain.side;
    const hip=socket(r.pelvis,chain.thigh);
    const knee=l.knee.position.clone().sub(hip);
    const heading=V(.28*s,0,1).applyQuaternion(hips);
    knee.addScaledVector(heading,.035*(1-air));
    // Align a loaded lunge, not the free leg opening for a crossover.
    // The latter needs its own lane to clear the opposite knee.
    if(base397 || (l.bearing && lunge>.30 && air<1)) {
      const axis=l.ankleGoal.clone().sub(hip).normalize();
      const toe=perpendicular(V(0,0,1).applyQuaternion(l.shoe.quaternion),axis);
      if(toe.lengthSq()>.02){
        toe.normalize();
        const angle=dir=>Math.atan2(axis.dot(toe.clone().cross(dir)),toe.dot(dir));
        if(base397) {
          const thigh=perpendicular(heading,axis);
          const lead=clamp(.39*angle(thigh),-.29,.29);
          knee.lerp(toe.clone().applyAxisAngle(axis,lead),base397.w);
        }
        // Compare the bend plane with the toe around the hip-to-ankle
        // axis. Steer the knee, never rotate a planted foot under it.
        const pole=perpendicular(knee.clone(),axis);
        const max=.51+.52*(1-l.load)+air;
        if(air<1 && pole.lengthSq()>.00001){
          const turn=angle(pole);
          if(Math.abs(turn)>max)knee.copy(toe).applyAxisAngle(axis,clamp(turn,-max,max));
        }
      }
    }
    // A new step planner can choose a different swing lane mid-flight.
    // Move the free ankle along that lane without dragging a planted shoe.
    if(dt!==0)chain.lastAnkle=dt===null?null:chain.ankle.p.clone();
    const target=l.ankleGoal.clone();
    if(continuous && !l.bearing && chain.lastAnkle) {
      target.sub(chain.lastAnkle).clampLength(0,12*r.interval).add(chain.lastAnkle);
    }
    hinge(chain.thigh,chain.shin,hip,target,knee,LEG,dt);
    turn(chain.ankle,l.shoe.quaternion);
    turn(chain.toe,l.shoe.quaternion);
    const correction=chain.ankle.p.clone().sub(l.ankleGoal);
    if(correction.lengthSq()>1e-14)
      for(const part of [l.shoe,l.sole,l.panel]) part.position.add(correction);
    l.knee.position.copy(chain.shin.p);

    const goal=l.hand.position;
    const base=r.collar.p;
    const finish=s<0 && backStroke && !gripTarget ?
      backhandFinish(rib,base,age,sstep(1.32,2,releasePose?.at.y??1.3)) : null;
    if(finish)goal.lerp(finish.point,finish.weight);
    const socketDir=sockets[i].clone().sub(center).normalize();
    if(s>0) {
      // The balance arm opens against the lunge. The guide hand starts
      // folding before the racket is released, then settles at the ribs.
      const balance=base.clone().add(V(.53,-.10,-.23).applyQuaternion(hips))
        .addScaledVector(direction,-.24);
      goal.lerp(balance,.86*lunge*(1-service));
      // Spread the balance arm behind an approaching net stroke.
      const wing=base.clone().add(V(.67,-.31,-.27).applyQuaternion(hips))
        .addScaledVector(direction,-.14);
      if(stretch) wing.lerp(base.clone().add(V(.33,-.13,-.07).applyQuaternion(hips))
        .addScaledVector(direction,-.65),stretch);
      const counter=releasePose?.reach || 0;
      if(counter) {
        wing.addScaledVector(direction,-counter*.055*(1-releasePose.send));
        wing.y+=.085*counter*(1-releasePose.send);
      }
      goal.lerp(wing,Math.max(lunge,net,stretch,counter)*(1-service));
      goal.lerp(base.clone().add(V(.38,-.07,.46).applyQuaternion(rib)),guard*.46);
      goal.addScaledVector(V(.04,.035,.078).applyQuaternion(hips),windUp*guide);
      goal.addScaledVector(travel,-.082);
    } else {
      goal.addScaledVector(travel,.044*opening);
    }
    // Both clavicles follow the same rib cage. Roll the hitting shoulder
    // into a long reach before using the elbow's remaining extension.
    const aim=goal.clone().sub(base);
    const loading=sstep(.66,.86,aim.length());
    const assist=s<0 ? Math.max(reach,loading) : loading;
    socketDir.lerp(aim.clone().normalize(),.14*assist*(1-net)).normalize();
    if(s<0 && releasePose?.edge) {
      // A possible grip change can lead the shoulder a little. Save the
      // rest of its reach for the actual stroke, not the prediction.
      const toward=releasePose.at.clone().sub(base).normalize();
      const delta=Q().setFromUnitVectors(socketDir,toward);
      socketDir.applyQuaternion(Q().slerp(delta,.25*sstep(.18,1,releasePose.strength)));
    }
    const length=aim.length();
    if(length>.475) {
      const alpha=socketDir.angleTo(aim);
      const max=Math.acos(clamp((length*length+.195**2-.6698**2)/(.39*length),-1,1));
      if(alpha>max) {
        const delta=Q().setFromUnitVectors(socketDir,aim.clone().normalize());
        socketDir.applyQuaternion(Q().slerp(delta,1-max/alpha));
      }
    }
    // Keep the shoulder socket outside the side of the head in deep
    // lunges. Allow a little more elevation for a fully extended strike.
    const cap=.435+.13*sstep(.65,.82,length);
    const headDir=r.head.p.clone().sub(base).normalize();
    if(socketDir.dot(headDir)>cap){
      perpendicular(socketDir,headDir).normalize()
        .multiplyScalar(Math.sqrt(1-cap*cap)).addScaledVector(headDir,cap);
    }
    const upperDir=l.elbow.position.clone().sub(sockets[i]);
    const sh=shoulderGirdle(chain,rib,socketDir,upperDir,aim,base,goal,dt,s>0?17:rate*1.45);
    if (s<0 && net && !releasePose) extendNet(sh,l.hand,m.racket,net);
    if (s>0 && (net || lunge)) {
      const length=goal.distanceTo(sh);
      const span=lerp(length,.645,Math.max(net,lunge)*(1-service));
      goal.sub(sh).setLength(span).add(sh);
    }
    const pole=l.elbow.position.clone().sub(sh);
    if(s<0 && gripTarget)gripTarget(sh,l,m.racket,pole);
    else if(s<0 && releasePose)grip396(releasePose,sh,l,m.racket,pole,r);
    if(finish){
      goal.lerp(finish.point,finish.weight);
      pole.lerp(finish.pole,finish.weight);
    }
    // Bound the final return arc after all grip blends, keeping palm
    // and handle together when two recovery poses oppose each other.
    if(s<0 && !gripTarget && (backStroke || releasePose?.follow || m.return395)) {
      const before=m.racket.quaternion.clone();
      recover395(m,impact,time,age,backStroke || (releasePose?.follow && releasePose.p.back));
      l.hand.quaternion.premultiply(m.racket.quaternion.clone().multiply(before.invert()));
    }
    // During a grip change don't collapse the hand into the shoulder.
    // At zero span the elbow can reverse even if the hand barely moves.
    if(s<0 && !strike && !service) {
      const fold=sstep(.33,.105,goal.distanceTo(sh));
      if(fold)goal.lerp(V(-.195,.04,.15).applyQuaternion(rib).add(sh),fold);
    }
    // Keep a continuous guard across reaction, shot and recovery changes.
    // Leave the actual contact sample and the fast release untouched.
    if(dt!==0) {
      chain.lastHand=dt===null?null:chain.palm.p.clone();
      if(s<0)r.lastGrip=dt===null?null:r.grip.q.clone();
    }
    const predicting=releasePose?.edge;
    if((s>0 || ((continuous || predicting) && !strike)) && chain.lastHand) {
      const offset=goal.clone().sub(chain.lastHand);
      const speed=s>0 ? 7.2 : predicting ? 7.4 : trackingPush ? 12 : 14;
      goal.copy(chain.lastHand).add(offset.clampLength(0,speed*r.interval));
      if(s<0) {
        const before=m.racket.quaternion.clone();
        m.racket.quaternion.copy(r.lastGrip).rotateTowards(before,(drive>0?110:46)*r.interval);
        l.hand.quaternion.premultiply(m.racket.quaternion.clone().multiply(before.invert()));
      }
    }
    if(s>0) {
      // Reuse the input, not a rounded IK result fed through IK again.
      if(dt===0)goal.copy(chain.balanceGoal);
      else chain.balanceGoal=goal.clone();
    }
    if(s<0 && !strike && !service)
      clearGrip(goal,sh,r.head.p,rib,m.racket.quaternion,chain.lastHand);
    if(s>0 && !service)
      pole.addScaledVector(V(.22,-.75,.12).applyQuaternion(rib),.09+.075*across+.12*lunge);
    chain.upper.fast = s<0 && (drive>0 || strike || (!continuous && reach>0));
    hinge(chain.upper,chain.fore,sh,goal,pole,ARM,dt,l.roll39,rate ? 42 : 0,r.head.p);
    turn(chain.wrist,chain.fore.q);
    turn(chain.palm,l.hand.quaternion);
    goal.copy(chain.palm.p);
    l.joint.position.copy(sh);
    l.elbow.position.copy(chain.fore.p);
    if(s<0) {
      turn(r.grip,m.racket.quaternion);
      m.racket.position.copy(goal);
    }
  }
}
