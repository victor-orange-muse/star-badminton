import { dynamicNetLead } from "../game/dynamic.js";
import { rearTransition } from "./rearTransition.js";
import { makeContactShade } from "./environment/contact.js";
import { flightLeg386, landing386, overhead386 } from "./overhead386.js";
import { solveRig39 } from "./rig39.js";
import { reach395, swing395 } from "./transition395.js";
import { release396 } from "./release396.js";
import { receive397, openLane } from "./support397.js";
import { net385, service385, lowAxis384, stroke383, wrist383, chain383 } from "./swing383.js";
import { ready38 } from "./ready38.js";
import { attachStudio, dressFoot, motion38 } from "./studio38.js";
import { gait38, placeFoot38, previousAnkle, rearFootYaw, retreat392, turnBy } from "./footwork38.js";
import { fullBody393 } from "./motion393.js";
import { handDetailOf, prepPose33 } from "../game/contact.js";
import { clamp, lerp, sstep } from "../game/math.js";
import { jumpHeightOf } from "../game/movement.js";
import { trajectoryPoint } from "../game/physics/trajectory.js";
import { ball, gameState } from "../game/state.js";
import { canvasTex, mat3 } from "./materials.js";

/* 原创星星角色：圆润五角星身体（挤压+倒角）、小手持拍、脚、脸、头带。
   本地朝向 +Z 为正面，持拍手在本地 -X（右手）。 */
function starShape(R, r) {
  var shape = new THREE.Shape(),
    pts = [];
  for (var i = 0; i < 10; i++) {
    var ang = Math.PI / 2 + (i * Math.PI) / 5,
      rad = i % 2 === 0 ? R : r;
    pts.push([Math.cos(ang) * rad, Math.sin(ang) * rad]);
  }
  shape.moveTo((pts[9][0] + pts[0][0]) / 2, (pts[9][1] + pts[0][1]) / 2);
  for (var j = 0; j < 10; j++) {
    var p = pts[j],
      n = pts[(j + 1) % 10];
    shape.quadraticCurveTo(p[0], p[1], (p[0] + n[0]) / 2, (p[1] + n[1]) / 2);
  }
  return shape;
}
function makeRacket3(frameColor) {
  var g = new THREE.Group();
  var handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.028, 0.46, 8), mat3(frameColor, 0.7));
  handle.position.y = 0.23;
  g.add(handle); // 柄+杆合并一根，少2 draw call/拍
  var head = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.018, 10, 36), mat3(frameColor, 0.35, 0.35));
  head.position.y = 0.6;
  head.scale.y = 1.28;
  head.castShadow = true;
  g.add(head);
  var stringTex = canvasTex(96, 128, function (c, w, h) {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = "rgba(255,255,255,0.85)";
    c.lineWidth = 1.6;
    for (var x = 6; x < w; x += 11) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, h);
      c.stroke();
    }
    for (var y = 6; y < h; y += 11) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y);
      c.stroke();
    }
  });
  var strings = new THREE.Mesh(
    new THREE.CircleGeometry(0.15, 28),
    new THREE.MeshBasicMaterial({
      map: stringTex,
      transparent: true,
      side: THREE.DoubleSide,
      alphaTest: 0.05,
      depthWrite: false,
    }),
  );
  strings.position.y = 0.6;
  strings.scale.y = 1.28;
  g.add(strings);
  return g;
}
// Local +Z faces the net. All joints are render-only.
function makeStar3(team, trim, band) {
  const T = THREE,
    root = new T.Group(),
    bodyG = new T.Group(),
    armG = new T.Group(),
    skin = 0xf1ae80,
    navy = 0x182542,
    white = 0xf6faff;
  root.add(bodyG);
  bodyG.add(armG);
  function mesh(geo, col, parent = bodyG) {
    const m = new T.Mesh(geo, mat3(col));
    parent.add(m);
    return m;
  }
  function oval(col, w, h, d, parent, x = 0, y = 0, z = 0) {
    const m = mesh(new T.IcosahedronGeometry(1, 1), col, parent);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    return m;
  }
  const tube = (col, r, t, parent) => mesh(new T.CylinderGeometry(t, r, 1, 8), col, parent);
  const torso = tube(team, 0.17, 0.234);
  torso.scale.z = 0.63;
  const shorts = oval(navy, 0.209, 0.148, 0.139);
  const neck = tube(skin, 0.076, 0.065),
    head = new T.Group();
  bodyG.add(head);
  oval(skin, 0.135, 0.165, 0.137, head);
  oval(0x161d33, 0.15, 0.124, 0.156, head, 0, 0.086, -0.018);
  oval(0x273252, 0.12, 0.072, 0.107, head, -0.042, 0.142, 0.021).rotation.z = 0.3;
  oval(band, 0.152, 0.039, 0.156, head, 0, 0.053, 0);
  const limbs = [];
  for (const side of [-1, 1]) {
    oval(navy, 0.014, 0.023, 0.012, head, side * 0.052, 0.002, 0.125);
    const g = side < 0 ? armG : bodyG;
    limbs.push({
      side,
      thigh: tube(skin, 0.09, 0.071),
      hem: tube(navy, 0.117, 0.105),
      shin: tube(skin, 0.072, 0.047),
      sock: tube(white, 0.064, 0.05),
      shoe: oval(white, 0.081, 0.069, 0.155),
      sole: oval(trim, 0.085, 0.031, 0.16),
      upper: tube(skin, 0.065, 0.053, g),
      sleeve: tube(team, 0.093, 0.079, g),
      fore: tube(skin, 0.055, 0.036, g),
      hand: oval(skin, 0.049, 0.061, 0.05, g),
      wrist: tube(trim, 0.047, 0.048, g),
    });
  }
  const racket = makeRacket3(trim);
  armG.add(racket);
  const blob = makeContactShade();
  root.add(blob);
  return attachStudio({ root, bodyG, armG, limbs, torso, shorts, head, neck, racket, blob }, team, trim, band);
}
// The tactical prediction describes a conventional return. The arm has
// its own clock: the earliest high crossing of the live flight and reach
// envelope, including vertical takeoff. No game state or inputs are changed.
function highWindow(a,shot,jump,sign,mirror,scale) {
  if(!shot.path?.length || !["clear","flatClear","push","lift","serveFlick"].includes(shot.type))return null;
  if(ball.z<1.75 || sign*ball.y>1.8 || shot.dur<=0)return null;
  const lock=a.jumpT>=0?a.jumpLock:null;
  const heightAt=t=>{
    if(!lock)return jump;
    const u=clamp((a.jumpT+t)/lock.dur,0,1);
    return 4*lock.amp*u*(1-u);
  };
  const sample=t=>trajectoryPoint(shot,shot.t+t/shot.dur);
  const ceiling=t=>(a.height||1.78)+.77+heightAt(t)+
    (shot.type==="flatClear"?.055:heightAt(t)>.08?.21:.10);
  // A rising push can be taken in front before it reaches its apex.
  const first=sample(0);
  if(first.vz>0 && shot.type!=="push")return null;
  if(shot.type==="push" && first.vz<=0){
    // On descent the player can run past the interception before the
    // lookahead ends. Use the local relative velocity at shoulder level.
    if(sign*ball.y>0 || ball.z-jump<1.95)return null;
    const rise=lock ? 4*lock.amp/lock.dur*(1-2*a.jumpT/lock.dur) : 0;
    const height=(ball.z-jump)/scale;
    const t=clamp((height-2.60)*scale/Math.max(1,rise-first.vz),0,.15);
    const x=mirror*sign*(ball.x-a.x+(first.vx-a.vx)*t)/scale;
    const z=sign*(ball.y-a.y+(first.vy-a.vy)*t)/scale;
    const w=sstep(.15,.016,t)*sstep(1.98,2.40,height)*
      sstep(1.32,.60,Math.hypot(x,z))*sstep(.84,.28,x);
    return w>0?{w,descendingPush:true,at:new THREE.Vector3(x,Math.min(height,2.60),z)}:null;
  }
  const ahead=t=>{
    const p=sample(t);
    return p.z>ceiling(t) || sign*p.y>0 ||
      Math.hypot(p.x-a.x-a.vx*t,p.y-a.y-a.vy*t)>1.08;
  };
  let lead=0;
  if(first.vz>0){
    // On a short push the net crossing can still be below the shoulder.
    // Aim at the later playable height, even if the shuttle then flies past.
    let best=Infinity;
    for(let i=0;i<=8;i++){
      const t=i*.02, p=sample(t);
      if(p.z>ceiling(t)+.09)break;
      if(sign*p.y>0)continue;
      const gap=Math.hypot(p.x-a.x-a.vx*t,p.y-a.y-a.vy*t,p.z-ceiling(t));
      if(gap<best){best=gap;lead=t}
    }
    if(best>1.28)return null;
  } else if(ahead(0)){
    let lo=0,hi=.04;
    while(hi<.16 && ahead(hi)){lo=hi;hi+=.04}
    if(ahead(hi))return null;
    for(let i=0;i<6;i++){
      const t=(lo+hi)*.5;
      if(ahead(t))lo=t;else hi=t;
    }
    lead=hi;
  }
  const p=sample(lead);
  const x=mirror*sign*(p.x-a.x-a.vx*lead)/scale;
  const z=sign*(p.y-a.y-a.vy*lead)/scale;
  const height=(p.z-heightAt(lead))/scale;
  const w=sstep(.16,.028,lead)*sstep(1.91,2.32,height)*
    sstep(1.42,1.03,Math.hypot(x,z))*(first.vz>0?sstep(1.36,.98,x):sstep(1.02,.57,x));
  return w>0?{lead,w,at:new THREE.Vector3(x,height,z)}:null;
}

function animateStar3(m, a, me, dt) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z),
    up = V(0, 1, 0),
    sign = me ? -1 : 1,
    scale = (a.height || 1.78) / 1.78;
  function link(o, p, q) {
    const axis = q.clone().sub(p);
    o.position.lerpVectors(p, q, 0.5);
    o.scale.y = axis.length() + 0.024;
    o.quaternion.setFromUnitVectors(up, axis.normalize());
  }
  function joint(p, q, pole, len) {
    const axis = q.clone().sub(p),
      half = axis.length() * 0.5;
    axis.normalize();
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    return p
      .clone()
      .lerp(q, 0.5)
      .addScaledVector(pole, Math.sqrt(Math.max(0.0004, len * len - half * half)));
  }
  const studio = motion38.enabled;
  m.useStudio(studio);
  m.root.position.set(a.x, 0, a.y);
  m.root.rotation.y = me ? Math.PI : 0;
  const jump = jumpHeightOf(a),
    air = sstep(0, 0.23, jump),
    speed = Math.hypot(a.vx, a.vy),
    run = sstep(0.15, 4, speed) * (1 - air);
  const mirror = a.left372 ? -1 : 1;
  const facing = V(mirror * sign * a.vx, 0, sign * a.vy).normalize(),
    phase = gameState.timeNow * 15;
  const receiving = gameState.shot && (gameState.shot.hitter === "cpu") === me;
  const forecast = gameState.shot?.pred ? gameState.shot.pred.t - gameState.shot.t * gameState.shot.dur : Infinity;
  const buffered = me && receiving && gameState.pendingHit?.forShot === gameState.shot &&
    gameState.pendingHit.plan?.dynamic && gameState.pendingHit.decided !== false;
  const left = buffered && ["drop", "net", "serveShort"].includes(gameState.shot.type)
    ? Math.min(forecast, dynamicNetLead(gameState.shot)) : forecast;
  const classicSplit =
    !receiving && gameState.state === "rally" && left > 0 && left < 0.16
      ? Math.sin((Math.PI * left) / 0.16) * (1 - run)
      : 0;
  // Start just before the expected hit. A shot change starts the landing
  // tail only if the opponent actually caught us in the air.
  const shot = gameState.shot;
  const elapsed = shot ? shot.t * shot.dur : 0;
  const rally = gameState.state === "rally";
  // Never start a second split in mid-landing. If the predicted reply
  // does not arrive, let the preparatory hop finish its arc anyway.
  const grounded = a.jumpT>=0 ? 0 : 1-sstep(0,.155,a.landSquashT || 0);
  const before = rally && !receiving && left > -.055 && left < .135
    ? Math.sin(Math.PI * (.135-left) / .19) * (1-run) * grounded * sstep(.16,.22,elapsed) : 0;
  if (studio && (m.splitShot !== shot || !rally)) {
    m.landFrom = rally && receiving && gameState.timeNow - m.splitAt < .09 ? m.splitLift : 0;
    m.splitShot = shot;
  }
  const split = studio ? (receiving ? (m.landFrom || 0)*(1-sstep(0,.065,elapsed)) : before) : classicSplit;
  if (studio) {
    m.splitLift = split;
    m.splitAt = gameState.timeNow;
  }
  const land = studio ? (receiving && rally ? sstep(.015,.075,elapsed)*(1-sstep(.08,.185,elapsed))*(1-run) : 0) : receiving ? 1 - sstep(0, 0.095, gameState.shot.t * gameState.shot.dur) : 0;
  const age = gameState.timeNow - (a.strikeTime30 ?? -1),
    pose = a.step372;
  const dive = !!pose?.diving,
    hold = dive ? 0.23 : pose?.pose > 0.22 ? 0.105 : 0.042,
    release = dive ? 0.63 : pose?.pose > 0.22 ? 0.415 : 0.32;
  const brace = a.brace374,
    poseEnd = brace ? brace.release + 0.045 : release;
  const serving = studio && gameState.state === "serveWait" && gameState.server === (me ? "you" : "cpu");
  const served = studio && rally && !receiving && a.impact37 &&
    (shot?.type === "serveShort" || shot?.type === "serveFlick") && age >= 0;
  const service = serving ? 1 : served ? 1-sstep(.105,.33,age) : 0;
  const recovered = studio && me && m.rearDone && m.rearDone===shot;
  const follow = recovered || serving || served || (studio && receiving && !dive && (elapsed>.07 || shot.type==="push")) ? 0 :
    brace && age >= 0 && age < poseEnd
      ? 1 - sstep(brace.hold, poseEnd, age)
      : a.impact37 &&
          age >= 0 &&
          age < release &&
          !brace &&
          (a.swing > 0 || a.plant373 > 0 || (gameState.state === "rally" && pose?.pose > 0.22))
        ? 1 - sstep(hold, release, age)
        : 0;
  // Preparation is independent of the strike. A waiting racket never follows
  // the predicted contact point, even if the player lets the shuttle pass.
  const reading = receiving && !follow && gameState.state === "rally" && (me || a.react <= 0);
  const windowHigh=studio && reading && !dive ? highWindow(a,shot,jump,sign,mirror,scale):null;
  // The grounded rear transition owns the entire transfer, including
  // recovery. Never run the older stroke, lunge and grip stack after it.
  if (studio && me && rearTransition(m,a,{shot,ball,rally,reading,scale,mirror,
    time:gameState.timeNow,left,age,speed,sign})) return;
  const highTrack=windowHigh?.w||0;
  const prep = reading ? prepPose33(a, me) : null;
  const rear = reading && shot.pred && !["smash", "netKill", "drive"].includes(shot.type)
    ? sstep(2.65, 4.4, Math.abs(shot.pred.y)) * sstep(1.56, 2.22, shot.pred.z) *
      sstep(0.02, 0.19, elapsed) * sstep(0.95, 1.85, ball.z) : 0;
  const rawRetreat = reading ? sstep(0.35, 3.1, -sign * a.vy) : 0;
  const retreat = studio && a.jumpT<0 && !follow && !gameState.pendingHit
    ? retreat392(m,gameState.timeNow,rawRetreat,reading?shot:null) : rawRetreat;
  // Backing out of the forecourt is a recovery, not an overhead preparation.
  const frontCourt = studio && !dive ? (1-air)*(1-sstep(1.65,2.95,Math.abs(a.y))) : 0;
  // Reuse the game's handedness test. A genuine late rear backhand can
  // turn while approaching, without requiring a shot key or a new AI read.
  // Evaluate the predicted *contact*, not the shuttle several frames
  // before it gets there. Mixing those can flip a rear turn twice.
  // A deep feed predicts a high contact (about 2.25 m). A beaten
  // player may meet it a little later. Check the existing trajectory
  // for that option, without moving the ball or changing the shot.
  const lateRead=studio && reading && shot.pred && shot.path && left<.32 && left>-.23 &&
    Math.abs(a.y)>2.55 && sign*(a.y-shot.pred.y)>.58 && mirror*sign*(shot.pred.x-a.x)>.39 &&
    shot.pred.z>1.95 && a.jumpT<0;
  // Stay with a falling shuttle when the nominal intercept is already past.
  const chasingLow=studio && reading && shot.path && left<0 && ball.y*sign<0 ?
    sstep(1.85,1.55,ball.z)*sstep(2.36,1.68,Math.hypot(ball.x-a.x,ball.y-a.y)) : 0;
  const prediction = chasingLow ? ball : lateRead ? (left<-.07 ? ball : trajectoryPoint(shot,(shot.pred.t+.07)/shot.dur)) :
    reading && shot.pred && left < .32 && left>-.10 ? (left<0 ? ball : shot.pred) : null;
  // The low point 70 ms after the normal intercept belongs to a
  // different stance. Fade it out along with the approaching high ball.
  const pick=windowHigh && prediction ? {
    x:lerp(prediction.x,a.x+mirror*sign*windowHigh.at.x*scale,highTrack),
    y:lerp(prediction.y,a.y+sign*windowHigh.at.z*scale,highTrack),
    z:lerp(prediction.z,jump+windowHigh.at.y*scale,highTrack)
  } : prediction;
  const predictedHand = follow ? a.stroke30 : pick ?
    handDetailOf(a,me,sign*(pick.y-a.y),pick.z,pick.x) : prep?.hand;
  // A shuttle already wide and behind the grounded shoulder may fall
  // through the round-the-head window. Open towards that corner early
  // enough to see it. The actual grip still comes from the contact event.
  const coverCorner=studio && !follow && predictedHand==="极限头顶" && pick &&
    !highTrack && !dive && a.jumpT<0 && Math.abs(a.y)>2.55 &&
    sign*(a.y-pick.y)>.48*scale && mirror*sign*(pick.x-a.x)>.88*scale &&
    pick.z<2.24*scale;
  const detail=coverCorner ? "反手" : predictedHand;
  const winding = studio && detail==="反手" && pick && !dive && a.jumpT<0 ?
    (1-highTrack)*sstep(.32,.075,left)*(lateRead?sstep(-.23,-.11,left):sstep(-.10,0,left))*
      sstep(2.35,1.58,Math.hypot(pick.x-a.x,pick.y-a.y)) : 0;
  const ready = studio ? (1-winding)*Math.max(rear,retreat*.85*(1-frontCourt)*sstep(1.25,1.95,ball.z)) :
    Math.max(rear, retreat * 0.72 * sstep(1.4, 2.2, ball.z));
  const timeToTurn = shot?.pred?.t ?? 0;
  const coil = ready * lerp(0.49, 1, sstep(0.52, 1.36, timeToTurn));
  const defend = !receiving && shot?.pred && gameState.state === "rally"
    ? sstep(0.10, 0.32, elapsed) * (1 - follow) * (1 - air) * (1 - run * 0.85) : 0;
  const threat = defend * sstep(1.44, 2.15, shot?.pred?.z || 0);
  const stagger = defend - threat;
  const lane = mirror * sign * (shot?.pred?.x || 0);
  // Racket foot trails for a normal lateral feed, leads for the high
  // non-racket corner. Local X is already mirrored for a left-handed actor.
  const roundHead = sstep(0.48, 1.35, lane) * sstep(1.74, 2.18, shot?.pred?.z || 0);
  const leadSign = lerp(-Math.tanh(lane * 4), 1, roundHead);
  const span372 = receiving ? Math.hypot(ball.x - a.x, ball.y - a.y) : 0;
  // A press, a jump and even a buffered selection are not a swing. Only
  // anticipate the last few frames of a committed stroke within reach.
  const pending = gameState.pendingHit;
  const queued = me && reading && !a.charging && pending?.forShot === shot &&
    pending.decided !== false && pending.until >= gameState.timeNow;
  const swingLead=windowHigh?.lead??left;
  const close = queued && swingLead >= -.025 && swingLead < .085
    ? Math.max(highTrack,sstep(1.22,.77,span372)*sstep(2.93,2.61,(ball.z-jump)/scale)) : 0;
  const releaseIntent = close && ball.z > 1.8 ? close*sstep(.039,.002,swingLead) : 0;
  const anticipate =
    reading &&
    ball.y * sign < 0 &&
    left < 0.24 &&
    span372 < 2.75 &&
    ball.z < 2.36
      ? sstep(2.75, 1.73, span372) * sstep(0.24, -0.01, left) * 0.87
      : 0;
  const fastHead = sstep(-.17,.38, mirror * sign * ((shot?.pred?.x ?? a.x) - a.x));
  const full = sstep(.65,1.36,timeToTurn);
  const autoAngle = lerp(1.53 - .75 * fastHead, 1.63, full);
  // Explicit Studio presets retain their separate silhouettes. In automatic
  // mode the shoulders turn more than the pelvis on a rushed forehand.
  const sideAngle = motion38.pose === "side" ? .64 : motion38.pose === "low" ? 1.63 : autoAngle;
  const hipAngle = motion38.pose === "auto" ? sideAngle * lerp(.55,.79,full) : .79*sideAngle;
  const backPrep = studio && prep?.hand === "反手" && close ? close*sstep(.085,.025,left) : 0;
  const releaseWeight = studio ? releaseIntent : 0;
  const jumpPhase = a.jumpT >= 0 ? clamp(a.jumpT/Math.max(.1,a.jumpLock?.dur || a.jumpDur || .45),0,1) : 0;
  // Charging may raise the guard. The racket only trails the accelerating
  // elbow after release. No speculative drop on an empty jump or AI read.
  const attackLoad = studio && close && ball.z > 1.8 ? ready*close*sstep(.073,.048,swingLead) : 0;
  const chargeRaise = a.charging ? sstep(0,.14,a.charge || 0) : 0;
  const carryRacket = studio ? .62*retreat*sstep(.065,.31,elapsed) : 0;
  const raised = ready ? Math.max(chargeRaise,carryRacket,sstep(.68,.33,left))*sstep(.085,.36,elapsed) : 0;
  const stored = studio && ready > 0 ? ready38(motion38.pose,timeToTurn,ready,
    -sideAngle*(1-.76*releaseWeight),raised) : null;
  const lowGuard = studio && receiving && rally && ["smash","netKill","drive"].includes(shot.type)
    ? (1-sstep(.06,.21,elapsed)) * (1-air) : 0;
  const guardWeight = studio ? Math.max(threat,lowGuard)*(1-ready)*(1-follow) : 0;
  // Show the racket first, then transfer weight as the shuttle comes into
  // reach. A player who waits can follow it down without committing a shot.
  // Track a missed net shot until the rally ends, including the last centimetres.
  // Once past the forecast, use the live depth for both the reach and
  // the net grip. A stale near-net prediction can otherwise turn the grip
  // off entirely for several frames before a late block.
  const netDepth=reading && shot.pred ? lerp(Math.abs(shot.pred.y),Math.abs(ball.y),
    shot.path ? sstep(0,-.12,left) : 0) : 0;
  const forecourt = studio && reading && shot.pred && !air &&
    ["net","drop","serveShort","push"].includes(shot.type)
    ? (1-sstep(1.75,2.72,netDepth)) * (1-ready) *
      sstep(.48,.19,left) * sstep(3.4,1.58,Math.hypot(shot.pred.x-a.x,shot.pred.y-a.y)) : 0;
  const track = forecourt ? forecourt*sstep(.24,-.01,left)*sstep(2.25,1.15,span372) : 0;
  const mix = follow || Math.max(highTrack,winding,anticipate * (studio ? 1 - ready : 1), (prep?.mix || 0) * (1 - ready),track*.91);
  const target = follow ? a.impact37 : winding ? pick : studio && releaseWeight ? ball : forecourt ? shot.pred : anticipate ? ball : prep ? gameState.shot.pred : null;
  const origin = follow && brace ? a.impact37.pivot : a;
  const at = target
    ? V(mirror * sign * (target.x - origin.x), target.z - jump, sign * (target.y - origin.y)).multiplyScalar(
        1 / scale,
      )
    : V(-0.46, 1.46, 0.7);
  if(windowHigh)at.lerp(windowHigh.at,highTrack);
  if (forecourt) {
    const live = sstep(.21,.025,left);
    at.lerp(V(mirror*sign*(ball.x-a.x),ball.z,sign*(ball.y-a.y)).multiplyScalar(1/scale),live);
  }
  // launchServe uses the same world X offset on both sides. Match that
  // point while waiting too, including for a left-handed server.
  // The fixed world-space feed alternates sides in the player's frame.
  // Place the stance under the held shuttle and recover via normal foot anchors.
  const serveShift = (mirror*sign*.22/scale-.215)*service;
  const feed = service ? (serving ? V(mirror*sign*.22,1.15,.32)
    : V(mirror*sign*(a.impact37.x-a.x),a.impact37.z,sign*(a.impact37.y-a.y))).multiplyScalar(1/scale) : null;
  const touch = studio && follow && shot?.type === "net" && !receiving && !dive
    ? follow*(1-sstep(.092,.23,age)) : forecourt;
  const receive =
    gameState.state === "serveWait" && (me ? gameState.server === "cpu" : gameState.server === "you");
  const diveMix = dive ? follow : 0;
  const low = mix * (1 - sstep(0.35, 1.44, at.y)),
    high = mix * sstep(1.5, 2.24, at.y),
    turn = (follow && a.stroke30 === "反手" ? 1 : 0) * follow * (studio ? sstep(1.32,1.98,at.y) : 1);
  const span = Math.hypot(at.x, at.z),
    ux = at.x / (span || 1),
    uz = at.z / (span || 1);
  const extend = (1 - air) * mix * sstep(0.43, 1.44, span) * (1 - sstep(1.66, 2.36, at.y));
  const commit395=studio && queued && a.jumpT<0 ?
    sstep(.10,.04,left)*sstep(1.88,1.34,span372)*sstep(-.09,0,left) : 0;
  const approach=(1-highTrack)*Math.max(track,winding,commit395,reading && pick ? mix*Math.max(chasingLow,sstep(-.10,0,left)) : 0);
  const reachPose=studio && !service && !dive && a.jumpT<0 && target && (follow || approach)
    ? reach395(at,detail,Math.abs(a.y)/scale,follow || approach,age,follow,run) : null;
  // At the boundary between round-the-head and backhand the two preparations
  // used to put the hand on opposite sides of the head. Use the same reach
  // before the decision, without predicting which stroke will be played.
  const edge=studio && me && pick && !follow && !dive && a.jumpT<0 && !service &&
    detail==="极限头顶" && Math.abs(a.y)>2.55 ?
    sstep(.235,.055,left)*sstep(.32,.64,sign*(a.y-pick.y))*
    sstep(.5,1,mirror*sign*(pick.x-a.x))*sstep(-.08,0,left) : 0;
  const outsideReach=edge*(.58+.42*(queued?sstep(.1,.024,left):0));
  const outsideTarget=outsideReach ? V(mirror*sign*(pick.x-a.x),pick.z,sign*(pick.y-a.y)).multiplyScalar(1/scale) : null;
  const releasePose=release396(reachPose,at,follow,age,left,commit395,Math.max(track,chasingLow*mix),forecourt,
    follow && !receiving ? shot?.type ?? a.swingKind : null,brace);
  const stretch=reachPose?.reach || 0;
  const rearTurn=reachPose?.turn || 0;
  const step = Math.max(extend, low * sstep(0.26, 1.04, span) * (1 - air), follow * (pose?.pose || 0),
    reachPose?.step || 0,.56*rearTurn);
  // The incoming net read and the confirmed lunge need not have
  // identical depth. Absorb the difference after planting, never delay
  // the actual stroke or the racket target.
  const lastApproach = studio && follow && releasePose && !dive &&
    (m.lastCoil?.forecourt || m.lastCoil?.lunge>.28) && m.lastCoil.mirror===mirror &&
    Math.abs(a.strikeTime30-m.lastCoil.time)<.085 ? m.lastCoil : null;
  if(lastApproach?.forecourt && !releasePose.net && !releasePose.p.deep)
    releasePose.fromNet=lastApproach.forecourt*(1-sstep(0,.056,age+Math.max(0,a.strikeTime30-lastApproach.time)));
  const lunge = lastApproach ? lerp(lastApproach.lunge,clamp(step,0,1),sstep(0,.083,age)) : clamp(step, 0, 1),
    side = ux,
    front = uz;
  const netRecovery = frontCourt * (1-ready) * (1-high);
  const checkReach = touch * (1-sstep(.84,1.48,span)) * sstep(.22,.66,at.y);
  const back = sstep(0.08, -0.93, at.z) * mix;
  const overhead = high * (1 - lunge);
  const reverse = follow && a.stroke30 === "反手" ? -1 : 1;
  const wind = follow ? reverse * (overhead + 0.48 * turn * (1 - overhead)) *
    lerp(-0.24, 0.68, sstep(0, 0.11, age)) : -Math.max(1.32 * coil, overhead) * (1 - 0.78 * releaseIntent);
  const guardYaw = Math.atan2(lane, 4.6) * defend + (studio ? 0.33 * stagger : 0);
  const baseYaw = Math.atan2(ux, uz) * (0.72 * lunge + 0.19 * back) + 0.78 * wind + guardYaw;
  const backStroke = follow && a.stroke30 === "反手";
  const backBlend = backStroke ? follow * (1-sstep(.09,.28,age)) * (studio ? sstep(1.32,1.98,at.y) : 1) : backPrep;
  const torsoTurn = stored ? lerp(baseYaw,stored.yaw,ready) : baseYaw+.32*wind;
  // The racket foot drives the hip before the shoulder unwinds. Share the
  // same impulse with knee extension and the scissor, never the charge bar.
  const drive = studio && close && ball.z > 1.8 ? ready*close*sstep(.070,.044,left) : 0;
  const directional = (a.jumpLock?.kind || a.jumpKind) === "hop";
  const gap = a.strikeTime30 - (m.lastCoil?.time ?? -Infinity);
  const previous = studio && follow && m.lastCoil?.mirror === mirror && overhead > .35 &&
    gap > 0 && gap < .09 && !backStroke ? m.lastCoil : null;
  const settle = previous ? 1-sstep(0,.061,age+gap) : 0;
  const action = overhead386(jumpPhase,air,directional,studio && !backPrep ? ready : 0,
    studio && follow && !backStroke ? overhead : 0,age,drive,attackLoad,releaseWeight);
  if (previous) {
    // A last-moment hit still uses the exact contact pose, but its legs,
    // chest and free arm need not snap from preparation to full follow.
    action.tuck = lerp(action.tuck,previous.tuck,settle);
    action.exchange = lerp(action.exchange,previous.exchange,settle);
    action.windUp = action.tuck*action.jump;
  }
  const unwind = stored ? .14*sstep(.21,.03,left) + .38*drive : 0;
  const hipTurn = stored ? lerp(baseYaw,-hipAngle*(1-unwind)*(1-.91*releaseWeight),ready) : baseYaw;
  let yaw = studio ? lerp(hipTurn + action.hipLead*(1-follow),1.52,backBlend) : baseYaw;
  let chestYaw = studio ? lerp(torsoTurn + .32*attackLoad*(1-releaseWeight),1.87,backBlend) : baseYaw+.32*wind;
  // Keep the previously planted hip angle across the change of shot. A late
  // press may accelerate the arm immediately but cannot teleport the feet.
  if (studio && rally && !follow) {
    m.lastCoil = { yaw, chestYaw, time:gameState.timeNow, mirror, attackLoad, drive, forecourt, lunge,rearTurn,
      tuck:action.tuck, exchange:action.exchange };
  } else if (previous) {
    yaw = lerp(previous.yaw, yaw, sstep(0,.093,age+gap));
    chestYaw = lerp(previous.chestYaw, chestYaw, sstep(0,.069,age+gap));
  } else if (!rally) m.lastCoil = null;
  if (netRecovery) {
    // A low backhand uses the forearm. Don't rotate the whole pelvis
    // through a rear-court backhand as the lunge comes off the floor.
    yaw = lerp(yaw,clamp(yaw,-.74,.74),netRecovery);
    chestYaw = lerp(chestYaw,clamp(chestYaw,-1.04,1.04),netRecovery);
  }
  if (service) {
    // Face the diagonal service box with the racket foot forward.
    // Same address for both serves, independent of the future landing.
    const diagonal = Math.atan2(-2*mirror*sign*a.x,4.8);
    const send = serving ? 0 : sstep(0,.13,age);
    yaw = lerp(yaw,diagonal*.8+.17,service);
    chestYaw = lerp(chestYaw,diagonal*.75+.09+.13*send,service);
  }
  const takeoff = previous
    ? Math.max(previous.drive,sstep(0,.044,age))*high*(1-sstep(.055,.17,age)) : drive;
  // Reuse the same staggered release for a planted forecourt touch
  // even if gameplay did not impose a braking lock. Never hold the root.
  const netPlant=lastApproach?.forecourt && !brace && a.impact37?.pivot &&
    lastApproach.lunge>.38 && age<.245;
  const supportEnd=netPlant?.245:poseEnd;
  const supportHold=netPlant?.087:brace?.hold;
  const gait = studio ? gait38(m, a, gameState.timeNow, gameState.state, run, sign, mirror,
    scale, a.jumpT >= 0, lunge, split, !!(reachPose && follow && age>supportHold)) : null;
  const base397=studio && rally && !diveMix && !service && !forecourt &&
    Math.abs(a.y)/scale-at.z>2.25
    ? receive397(m,gait,releasePose,age,a.impact37,speed,air) : null;
  // The player can still be in a block or round-the-head stance when
  // the contact turns out to be a backhand. Don't swap feet under load.
  const late397=studio && backStroke && !air && !diveMix &&
    m.lastCoil?.mirror===mirror && gap>=0 && gap<.09 && m.lastCoil.rearTurn<.33;
  if(base397){
    releasePose.base397=base397;
    releasePose.leadTime=left;
    releasePose.commit=commit395;
  }
  // Coordinate the braking lean and counter-swing from the supporting
  // leg. During a committed stroke the authored overhead takes priority.
  const ground = studio && !gait.free ? (1-service)*(1-follow)*(1-releaseWeight) : 0;
  const transfer = studio ? gait.transfer*ground*(1-ready*.62) : 0;
  const travel = studio ? V(gait.g.leanX,0,gait.g.leanZ).multiplyScalar(ground) : facing.clone().multiplyScalar(run);
  const moving = studio && !gait.airborne ? gait.weight : run;
  if(ground) {
    const square=ground*gait.weight*(1-guardWeight)*Math.abs(gait.g.leanX);
    yaw=lerp(yaw,travel.x*.28,square*.62);
    chestYaw=lerp(chestYaw,travel.x*.13,square*.31);
  }
  yaw += .095*transfer;
  chestYaw -= .07*transfer;
  // Carry the same approach into recovery after a low contact. New
  // movement, a new feed or another committed stroke can interrupt it.
  const recovering=studio && !receiving && a.impact37?.z<1.48 && !served && !dive &&
    age>=0 && age<.65 && m.net393 && m.net393.time>=a.strikeTime30-.14;
  if(studio && forecourt>.01) {
    const dx=sign*mirror*(shot.pred.x-a.x);
    if(m.net393?.shot!==shot) m.net393={shot,back:dx>.05};
    m.net393.time=gameState.timeNow;
  }
  const returnWeight=recovering?(1-run)*(1-sstep(.32,.65,age)):0;
  const body=studio ? fullBody393(gait,{
    rally,service,dive:diveMix,ready,raised,guard:guardWeight,split,
    splitPhase:receiving?.70+.3*sstep(0,.065,elapsed):clamp((.135-left)/.19,0,1),
    lunge,follow,release:Math.max(releaseWeight,attackLoad),close,
    takeoff:Math.max(air,sstep(0,.14,a.landSquashT||0)),
    net:Math.max(forecourt,returnWeight),netTime:recovering ? age*1000 : -1000*Math.max(.022,left),
    backNet:m.net393?.back
  }) : null;
  if(body) {
    yaw=lerp(yaw,body.hips,body.poseWeight);
    chestYaw=lerp(chestYaw,body.ribs,body.poseWeight);
    if(reachPose) {
      const p=reachPose;
      const weight=p.deep?rearTurn:stretch;
      // Load the support hip first; the sternum and counter arm follow.
      const drive=releasePose?.send || 0;
      const opening=p.deep ? .29*drive : .13*drive*(p.back?1:-1);
      const coil=(releasePose?.wind || 0)*(p.back?1:-1);
      yaw=lerp(yaw,p.aim*.81-opening-.055*coil,weight);
      chestYaw=lerp(chestYaw,p.aim-.56*opening+.105*coil,weight);
      // A late change of grip cannot spin the whole player in one frame.
      const prev=m.lastCoil;
      if(follow && prev?.mirror===mirror && gap>=0 && gap<.08 && weight>0) {
        const hold=(1-sstep(0,.092,age+gap))*weight;
        yaw=lerp(yaw,prev.yaw,hold);
        chestYaw=lerp(chestYaw,prev.chestYaw,hold);
      }
    }
    if(late397) {
      const prev=m.lastCoil;
      const keep=1-sstep(.125,poseEnd,age);
      const shift=sstep(0,.125,age);
      yaw=lerp(yaw,prev.yaw+.23*shift,keep);
      chestYaw=lerp(chestYaw,prev.chestYaw+.36*shift,keep);
    } else if(base397?.deep) {
      // Let the hips finish turning before loading the racket foot.
      const facingBack=clamp(reachPose.aim+.16,2.55,2.80);
      yaw=lerp(yaw,facingBack-.09*base397.push,base397.w*rearTurn);
      chestYaw=lerp(chestYaw,facingBack+.095-.24*base397.load,base397.w*rearTurn);
    }
    if(rally && !follow) Object.assign(m.lastCoil,{yaw,chestYaw});
  }
  const shoulderAxis = V(Math.cos(chestYaw), 0, -Math.sin(chestYaw));
  const forward = V(ux, 0, uz),
    cross = V(uz, 0, -ux);
  // Translate the racket-side shoulder with the clavicle. Share this
  // offset between the reach solver and the rendered upper arm.
  const reaching = Math.max(highTrack,ready*releaseWeight*(1-backPrep));
  const elevate = Math.max(ready*(.58+.42*raised),high);
  const reachOut = follow ? high*(1-sstep(.055,.22,age)) : Math.max(highTrack,releaseWeight);
  const shoulderOffset = s => {
    const offset = shoulderAxis.clone().multiplyScalar(.182*s)
      .add(V(0,-.02,.085*s*Math.max(high,reaching))).addScaledVector(forward,-s*.13*lunge);
    if (studio) {
      offset.y -= s*(.054*elevate+.056*action.across);
      // Prepare the rear shoulder on the approach. Waiting until impact
      // would reverse the chest while the feet are still supporting it.
      offset.z -= s*(.088*Math.max(reachOut,high*rearTurn)-.10*checkReach);
      // Rotate the clavicle with the chest. Bound the shoulder socket
      // to the jersey even when lunging or lifting the hitting elbow.
      if (s < 0) offset.addScaledVector(shoulderAxis,-.026*elevate);
      offset.clampLength(.14,.205);
    }
    return offset;
  };
  const hipAxis = V(Math.cos(yaw), 0, -Math.sin(yaw));
  const stride = clamp(0.28 + 0.35 * span, 0.25, 0.98) * lunge;
  const splitLift=.012*split;
  if (studio && follow) at.y -= (gait.lift + splitLift)/scale;
  if (studio) gait.service = service;
  if (studio && gait.dt>0) {
    const facing=V(0,0,1).applyQuaternion(m.rig.pelvis.q);
    gait.g.previousHipYaw=Math.atan2(facing.x,facing.z);
  }
  // Preload before the opponent strikes. The bounce never changes physical jump height.
  const preload = studio && !receiving && rally && left > 0.13 && left < 0.25
    ? Math.sin(Math.PI * (left - 0.13) / 0.12) * (1 - run) * grounded : 0;
  const pushOff = studio && ready && Number.isFinite(left)
    ? ready*(1-air)*sstep(.68,.53,left)*(1-sstep(.51,.34,left)) : 0;
  const landing = studio && rally ? landing386(a.landSquashT) : 0;
  const sink = .064*pushOff - .051*service + .022*touch +
    0.105 * (studio ? guardWeight : threat) + 0.09 * (a.crouch || 0) + 0.06 * land + (studio ? .087*landing : a.landSquashT > 0 ? .07 : 0) + (receive ? 0.085 : 0);
  m.bodyG.position.y = jump + (studio ? splitLift + gait.lift : 0.044 * split);
  m.bodyG.scale.set(mirror * scale, scale, scale);
  m.blob.position.x = serveShift*mirror*scale;
  m.blob.material.opacity = 0.34 - 0.16 * air;
  let h =
    0.87 - (studio ? 0.022 * moving + gait.dip + 0.056 * preload + 0.031 * guardWeight : 0) +
    0.012 * Math.cos(gameState.timeNow * 3) * (studio ? 1-Math.max(moving,service) : 1) -
    0.22 * lunge -
    0.19 * lunge * low -
    sink -
    0.04 * moving +
    0.055 * (studio ? Math.max(high, ready*(.65*air+.35*releaseWeight)) : high);
  if (studio && !diveMix) {
    // During a lunge the reaching shoe plants before the deepest knee bend.
    // Let the centre of mass travel over that foot, then push off to recover.
    const absorb = follow ? sstep(0,.091,age)*(1-sstep(.10,.255,age)) : 0;
    h += .045*lunge*(1-1.75*absorb);
    h -= .035*ready*sstep(.014,.075,jumpPhase)*(1-sstep(.075,.22,jumpPhase));
    h += .044*air*(1-sstep(.49,.82,jumpPhase));
    h += .028*takeoff*(1-air);
  }
  const pelvis = V(0, lerp(h, 0.205, diveMix), 0).addScaledVector(forward,
    lerp(.37-.17*netRecovery,.16,stretch)*stride + .17*diveMix);
  if (studio) {
    // Hips stay inside the support base. Let the hand and leading foot
    // take up the last part of the distance before moving the trunk.
    pelvis.x += serveShift;
    if(stretch) pelvis.y=lerp(pelvis.y,.71-.19*reachPose.low-.049*reachPose.wide,stretch);
    if(releasePose && !reachPose.deep) {
      // Leave room for the forearm and racket, especially on a near net
      // feed. Keep both feet in court space while the hip absorbs load.
      const room=sstep(1.54,.92,span)*releasePose.reach;
      pelvis.addScaledVector(forward,-.11*room);
    }
    pelvis.z -= .142*service + .19*checkReach;
    pelvis.x += .032*transfer - gait.g.lagX;
    pelvis.z += .039*takeoff - gait.g.lagZ;
    const load=body.weight*(1-lunge);
    pelvis.x=lerp(pelvis.x,body.x,load);
    pelvis.z=lerp(pelvis.z,body.z,load);
    pelvis.y=lerp(pelvis.y,body.y,.84*load*(1-land));
    if(base397){
      const b=base397;
      pelvis.addScaledVector(forward,b.overrun-.037*b.push);
      pelvis.y+=.034*b.push-(.02+.046*b.pace)*b.load;
    }
    // A predicted touch can become a push or a lift. Carry the load
    // into that contact even when the racket changes technique.
    const entry=late397?m.lastCoil:lastApproach?.forecourt?lastApproach:null;
    if(entry?.pelvis) pelvis.lerp(entry.pelvis,1-sstep(0,.092,age+gap));
    if(rally && !follow)m.lastCoil.pelvis=pelvis.clone();
  }
  const tilt = clamp(0.12 + 0.76 * lunge * low + 0.22 * lunge + 0.34 * diveMix, 0, 1.42)*(1-.47*checkReach);
  const shoulder = pelvis
    .clone()
    .add(
      V(
        0.046 * travel.x,
        0.49 * Math.cos(tilt),
        0.07 * (1 - lunge) + 0.048 * travel.z - 0.09 * high,
      ),
    )
    .addScaledVector(studio && (!target || stored) ? V(0, 0, 1) : forward, 0.49 * Math.sin(tilt));
  if (studio) {
    // Loading opens the chest while the hips move forward. The shoulders
    // pass the pelvis during follow-through, before the legs absorb landing.
    const loaded = previous?.attackLoad ?? attackLoad;
    const extendAir = action.windUp;
    const arch = (1-backBlend) * (follow
      ? (.095*air + .025*loaded)*high*(1-sstep(0,.075,age))
      : ready*(.078+.104*extendAir+.014*attackLoad)*(1-.38*releaseWeight));
    const fold = backStroke ? overhead*sstep(0,.105,age)*(1-sstep(.115,.27,age)) : action.compress;
    const crush = fold*(.115 + .081*air) + .058*landing;
    shoulder.z += .115*guardWeight + crush - arch - .045*raised*ready + .015*service;
    if (service) shoulder.x -= .054*service;
    shoulder.x += .095*fastHead*ready*(1-reaching) + .12*Math.max(high,reaching)*ux + .07*fold + .094*action.across;
    shoulder.z -= .077*reaching;
    shoulder.y -= .077*fold;
    pelvis.z += .09*arch - .035*fold;
    if (netRecovery) {
      const incline = pelvis.z + .095 + .10*lunge*(1-checkReach);
      shoulder.z = lerp(shoulder.z, Math.max(shoulder.z,incline),netRecovery);
    }
    if(body.poseWeight>0){
      const lean=V(Math.sin(body.side),Math.cos(body.lean),Math.sin(body.lean));
      shoulder.lerp(lean.setLength(.5).add(pelvis),body.poseWeight*(1-lunge));
    }
    if(stretch) {
      const tilt=.13+.47*reachPose.low+.10*reachPose.wide;
      shoulder.lerp(pelvis.clone().addScaledVector(forward,.5*Math.sin(tilt))
        .add(V(0,.5*Math.cos(tilt),0)),stretch);
    }
    shoulder.sub(pelvis).setLength(.50).add(pelvis);
    if(late397 && m.lastCoil.spine) {
      shoulder.lerp(m.lastCoil.spine.clone().add(pelvis),1-sstep(0,.085,age+gap));
    }
    if (previous?.spine) {
      shoulder.lerp(previous.spine.clone().add(pelvis),settle);
      shoulder.sub(pelvis).setLength(.50).add(pelvis);
    }
    if (rally && !follow) m.lastCoil.spine = shoulder.clone().sub(pelvis);
    // If the point lies outside arm + shaft reach, drive the sternum
    // towards it before solving the elbow. Keep the planted feet and root.
    if ((follow && high > 0) || reaching > 0) {
      const reach = at.clone().sub(shoulder).sub(shoulderOffset(-1));
      const adjustment = follow ? high*(1-sstep(.015,.155,age)) : reaching;
      const extra = clamp(reach.length()-1.26,0,.21)*adjustment;
      if (extra > 0) {
        reach.setLength(extra);
        shoulder.add(reach).sub(pelvis).clampLength(.50,.54).add(pelvis);
        const shift = reach.clone().multiplyScalar(.48);
        pelvis.add(shift);
        shoulder.add(shift);
      }
    }
  }
  // Plant wider when opening the chest. In flight the legs are free to
  // scissor. On the ground the load passes through a bent supporting knee.
  const braceWidth = studio ? (1-air)*(1-lunge)*Math.max(
    .46*coil, sstep(-.015,.16,pelvis.z-shoulder.z)) : 0;
  pelvis.y -= .038*braceWidth;
  shoulder.y -= .038*braceWidth;
  m.shorts.position.copy(pelvis);
  m.shorts.rotation.y = yaw;
  link(m.torso, pelvis, shoulder);
  if (studio) {
    // The shoulder seam and both sockets share an axis, even in side bend.
    const spine = shoulder.clone().sub(pelvis).normalize();
    const seam = shoulderOffset(1).sub(shoulderOffset(-1));
    const front = seam.clone().cross(spine).normalize();
    seam.crossVectors(spine,front);
    m.torso.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(seam,spine,front));
  } else m.torso.rotateY(chestYaw);
  if (studio) {
    m.stripe.position.lerpVectors(pelvis, shoulder, .805);
    m.stripe.quaternion.copy(m.torso.quaternion);
  }
  const chin = shoulder
    .clone()
    .add(V(0, (studio ? 0.183 : 0.215) - 0.095 * lunge, 0.047))
    .addScaledVector(forward, 0.11 * lunge);
  if (studio) chin.z += .11*(shoulder.z-pelvis.z);
  link(m.neck, shoulder, chin);
  m.head.position.copy(chin);
  // Pitch about the player's local right axis, even past a quarter turn.
  m.head.rotation.set(-.33*high+.22*low-(studio ? .30*ready : 0),
    (studio ? yaw*.29 : yaw)+.38*turn+.22*side*mix,0,studio ? "YXZ" : "XYZ");
  // A late switch keeps the planted stance. Looking over the other shoulder
  // as if the player had already turned their back would snap the neck.
  if(rearTurn && !late397) m.head.rotation.y=lerp(m.head.rotation.y,reachPose.aim-.38,rearTurn);
  if (late397 && m.lastCoil.look) {
    m.head.quaternion.slerp(m.lastCoil.look,1-sstep(0,.14,age+gap));
  }
  if (studio && rally && !follow) m.lastCoil.look=m.head.quaternion.clone();
  if (service) {
    m.head.rotation.y = lerp(m.head.rotation.y,Math.atan2(-2*mirror*sign*a.x,4.8),service);
    m.head.rotation.x += .16*service;
  }
  for (const l of m.limbs) {
    const s = l.side,
      r = s < 0,
      step = studio ? s*.52*transfer : s*Math.sin(phase)*run;
    const hip = pelvis.clone().addScaledVector(hipAxis, 0.103 * s);
    const foot = V(
      s * (0.245 + 0.14 * threat + 0.09 * split + 0.052 * land),
      0.078 + (studio ? 0 : 0.145) * run * Math.max(0, s * Math.cos(phase)) + (r ? 0.04 : 0.2) * air,
      -s * (0.078 + 0.19 * air),
    ).addScaledVector(facing, studio ? 0 : 0.32 * step);
    // Non-racket foot supports the first push; weight transfers to the lead foot.
    let racketLead = !(Math.abs(ux) > 0.69 && ux > 0 && uz > -0.35);
    if(reachPose && (reachPose.front>.20 || reachPose.deep)) racketLead=true;
    if(late397)racketLead=false;
    if(studio && gait.g.lungeStart!=null && !diveMix){
      // Commit to one receiving leg, even as the shuttle crosses the
      // left/right selection threshold during the same reach.
      gait.g.lead ??= racketLead;
      racketLead=gait.g.lead;
    }
    const lead = r === racketLead;
    const plant = forward
      .clone()
      .multiplyScalar(lead ? clamp(0.42 + 0.34 * span, 0.63, 1.04) : -0.28)
      .addScaledVector(cross, 0.108 * s);
    if(stretch) {
      // Open the stance from both ends. Keep the trailing leg under
      // its own hip, with the leading heel pointing down the approach.
      const reach=reachPose.plant*lerp(.86,1,Math.max(follow,commit395,reachPose.front));
      const goal=forward.clone().multiplyScalar(lead?reach+.035:-reach*(.73+.16*reachPose.front))
        .addScaledVector(hipAxis,s*.112);
      plant.lerp(goal,stretch);
    }
    foot.z -= s * leadSign * (0.20 * stagger + 0.08 * threat);
    if (studio) {
      // The racket foot leads against a low contact and turns back into the rear court.
      foot.z += s * (leadSign * 0.20 - 0.29) * stagger;
      foot.x += s * (0.035 * threat - 0.048 * coil);
      foot.z += s * 0.082 * coil;
      foot.z *= 1 - 0.66 * gait.weight;
    }
    if (receive) foot.z += s * (studio ? -0.18 : 0.18);
    foot.z -= s * wind * 0.19 * (1 - air);
    let flightGuide;
    if (studio) {
      // The foot line rotates with the pelvis. Exchange depth during a
      // scissor kick, never swap which side of the hip line a foot occupies.
      const turnWeight = Math.max(ready,air,backBlend,overhead);
      const width = .295 + .084 * air + .108*braceWidth;
      const stance = hipAxis.clone().multiplyScalar(s*width);
      const change = Math.max(.27*takeoff, follow ? sstep(0,.125,age) : 0);
      const depth = -.055 + air * lerp(.10,-.17,change);
      stance.addScaledVector(V(Math.sin(yaw),0,Math.cos(yaw)),s*depth);
      const tuck = sstep(0,.23,jumpPhase)*(1-sstep(.38,.78,jumpPhase));
      const exchange = change;
      stance.z -= .18*tuck*air*(1-.32*takeoff);
      stance.y = .078 + air * (.076 + .16*tuck + .058*s*(1-2*exchange));
      foot.lerp(stance,turnWeight);
      if (action.jump > 0) flightGuide = flightLeg386(foot,hip,hipAxis,s,action,jumpPhase);
      if (service) {
        foot.lerp(V(.189*s,.078,-.155*s).applyAxisAngle(up,yaw),service);
        foot.x += serveShift;
      }
      foot.x += .10*s*Math.max(0,guardWeight-threat);
      foot.z += .052*landing*(1-lunge);
      // Only the next rest slot may change under load. The actual
      // support remains at its world-space anchor until liftoff.
      if(!gait.g.moving && !gait.free && body.weight>0){
        const offset=r?13:15;
        const w=body.poseWeight*(1-lunge);
        foot.x=lerp(foot.x,body.pose[offset]*.01,w);
        foot.z=lerp(foot.z,body.pose[offset+1]*.01,w);
      }
      // The trailing foot absorbs the first load after a scissor.
      // The racket foot is still finishing its step when the root lands.
      if (r && rally && !diveMix && a.impact37?.z > 1.95 && age >= 0 && age < .65) {
        const fly = a.jumpT >= 0 ? sstep(.81,.97,jumpPhase) : 0;
        const arrive = sstep(.16,.24,a.landSquashT || 0);
        foot.y += .088*(1-run)*(1-lunge)*Math.max(fly,arrive)*(1-sstep(.48,.65,age));
      }
    }
    if (diveMix)
      plant.lerp(
        forward
          .clone()
          .multiplyScalar(lead ? -0.04 : -0.24)
          .addScaledVector(cross, 0.2 * s),
        diveMix,
      );
    plant.y = 0.08;
    if (follow && !brace && a.impact37.pivot) {
      const anchor = a.impact37.pivot;
      const delta = V(
        ((anchor.x - a.x) * sign * mirror) / scale,
        0,
        ((anchor.y - a.y) * sign) / scale,
      ).clampLength(0, 0.24);
      plant.addScaledVector(delta, 1 - sstep(0.05, 0.19, age));
    }
    // Reach on the lead heel, trail on the forefoot. Don't lift the entire
    // player for a short adjustment or send both feet into the lunge at once.
    const footReach = studio && !diveMix ? (lead ? 1-(1-lunge)**1.45 : lunge*lunge) : lunge;
    if (lead && checkReach) plant.addScaledVector(forward,-.18*checkReach);
    foot.lerp(plant, footReach);
    if(!lead && stretch && reachPose.front>0) {
      // Finish a deep forward lunge on the trailing toe. Determine how
      // far it can stay back from the current hip height, not a fixed pose.
      const trailing=hip.clone().addScaledVector(forward,-.82).addScaledVector(hipAxis,s*.08);
      const radius=Math.sqrt(Math.max(.04,.87**2-(hip.y-.135)**2));
      trailing.sub(hip).setLength(radius).add(hip).setY(.078);
      foot.lerp(trailing,stretch*reachPose.front);
    }
    if(base397 && gait.free) {
      // Resolve the two intended slots before the court anchor is set.
      // A fast entry needs room to plant and then roll onto the front leg.
      const b=base397;
      const aim=b.deep&&!late397?clamp(reachPose.aim+.16,2.55,2.80):yaw;
      const stride=(b.high?.50:.58)+.092*b.pace;
      const slot=forward.clone().multiplyScalar(lead?stride:-stride*.74);
      slot.addScaledVector(hipAxis,s*.106);
      const other=forward.clone().multiplyScalar(lead?-stride*.74:stride)
        .addScaledVector(hipAxis,-s*.106);
      openLane(slot,other,s,aim,.38,.5);
      const w=b.w*sstep(.24,.66,lunge);
      foot.x=lerp(foot.x,slot.x,w);
      foot.z=lerp(foot.z,slot.z,w);
      if(b.deep && r && !follow){
        const arc=sstep(.30,.14,left)*(1-sstep(.14,.015,left));
        foot.z+=.29*arc*w;
        foot.y+=.09*arc*w;
      }
    }
    let plantedAngle=null;
    if (follow && (brace || netPlant)) {
      // Pin shoes to court coordinates. Unload the back foot first, lift to recover.
      const swap = lerp(supportHold,supportEnd,.44);
      let off = studio && !diveMix
        ? sstep(lead ? swap : supportHold,lead ? supportEnd : swap,age)
        : sstep(supportHold + (lead ? .032 : 0),poseEnd - (lead ? 0 : .03),age);
      if(netPlant){
        const pivot=a.impact37.pivot;
        off=Math.max(off,sstep(.025,.23,Math.hypot(a.x-pivot.x,a.y-pivot.y)));
      }
      if (m.anchor374 !== a.impact37) {
        m.anchor374 = a.impact37;
        m.plants374 = [];
      }
      if (!m.plants374[+r]) {
        // A last-second change of grip cannot also swap the planted feet.
        // Hold the existing court anchor until that foot actually unloads.
        const prev=(late397 || netPlant) && previousAnkle(gait.g,r?0:1);
        const keep=prev && Math.hypot(prev.x-a.x,prev.z-a.y)<(netPlant?.98:.64)*scale;
        m.plants374[+r]=keep ? {x:prev.x,y:.078,z:prev.z,yaw:prev.yaw} :
          V(a.x + foot.x * sign * mirror * scale, 0.078, a.y + foot.z * sign * scale);
      }
      const q = m.plants374[+r];
      if(q.yaw!=null) plantedAngle={yaw:q.yaw,off};
      foot.lerp(V(((q.x - a.x) * sign * mirror) / scale, q.y, ((q.z - a.y) * sign) / scale), 1 - off);
      const hop = studio && !diveMix ? (lead ? .052 : .023) : (lead ? .103 : .071);
      foot.y += Math.sin(off*Math.PI)*hop;
    }
    let shoeYaw = yaw + (lead ? 0 : 0.56 * lunge);
    if(stretch) {
      const heading=Math.atan2(ux,uz);
      const target=heading+(lead?0:(racketLead?1:-1)*1.03);
      shoeYaw+=turnBy(shoeYaw,target)*stretch;
    }
    if(studio && !diveMix && !air && gait.free && gait.g.previousHipYaw!=null &&
       (reachPose?.deep || at.z<-.20)){
      shoeYaw=rearFootYaw(gait.g.previousHipYaw,yaw,shoeYaw);
    }
    if(plantedAngle) {
      const {yaw:start,off}=plantedAngle;
      shoeYaw=start+off*turnBy(start,shoeYaw);
    }
    if(body?.net && !netPlant && !brace && gait.free && !diveMix) {
      const j=r?13:15;
      // Guide the entry lane without changing the planted contact or
      // transferring the Studio actor's court path to the gameplay root.
      const lane=body.weight*(1-follow);
      foot.x=lerp(foot.x,body.pose[j]*.01,.27*lane);
      foot.z=lerp(foot.z,body.pose[j+1]*.01,.21*lane);
      shoeYaw=lerp(shoeYaw,body.pose[r?17:18]*Math.PI/180,.45*lane);
    }
    const flight=flightGuide && {yaw:yaw*.46+.22*s,weight:action.jump,pitch:.69*action.windUp};
    const ankle = studio ? placeFoot38(gait, foot, s, shoeYaw, run, threat, lead, lunge, air, flight) : null;
    if (!studio) l.shoe.rotation.y = l.sole.rotation.y = shoeYaw;
    if (studio && !gait.free && !ankle.planted) {
      // Only constrain an airborne foot. Never pull a planted toe along with the root.
      const f = gait.g.feet[r ? 0 : 1];
      const dx = foot.x - hip.x, dz = foot.z - hip.z;
      const span = Math.hypot(dx, dz);
      const limit = Math.sqrt(Math.max(.04, .865 ** 2 - (hip.y - foot.y) ** 2));
      if (span > limit) {
        // Keep the moving shoe within leg reach through turns.
        f.contact = false;
        foot.x = hip.x + dx * limit / span;
        foot.z = hip.z + dz * limit / span;
      }
    }
    const kneePole = V(.26*s,0,1).applyAxisAngle(up,studio ? ankle.angle : 0).lerp(forward,lunge*.93);
    if (studio && !diveMix) {
      // Preserve hip separation on jumps. Planned steps use their own court lanes.
      const sideGap = foot.clone().sub(pelvis).dot(hipAxis)*s;
      const pad = (.12+.055*air)*(1-lunge);
      if (sideGap < pad && !brace && !ankle.planted && !ankle.planned) {
        foot.addScaledVector(hipAxis,s*(pad-sideGap));
        gait.g.feet[r ? 0 : 1].contact = false;
      }
      const heading = V(Math.sin(yaw),0,Math.cos(yaw)).addScaledVector(hipAxis,.36*s);
      kneePole.lerp(heading,(1-lunge)*.9);
      if (ankle.planned) {
        // During a crossover the knees follow the feet, not a rigid
        // pelvis half-plane. Keep separate lanes on the court.
        const outward=lerp(.19*s+.38*gait.g.leanX,.36*s+Math.sin(body.hips),body.weight);
        const course=V(outward,0,1-.28*body.weight);
        kneePole.lerp(course,.80);
      }
    }
    if (flightGuide) kneePole.lerp(flightGuide,action.jump);
    const knee = joint(hip, foot, kneePole, .43);
    if (studio && !diveMix) {
      const distance = s*knee.clone().sub(pelvis).dot(hipAxis);
      const gap = .09*(1-lunge);
      if (!ankle.planned && distance < gap) knee.addScaledVector(hipAxis,s*(gap-distance));
    }
    link(l.thigh, studio ? hip.clone().lerp(knee, .43) : hip, knee);
    link(l.hem, studio ? hip.clone().add(V(0, .045, 0)) : hip, hip.clone().lerp(knee, 0.52));
    link(l.shin, knee, foot);
    link(l.sock, knee.clone().lerp(foot, 0.61), foot);
    if (studio) {
      l.knee.position.copy(knee);
      l.ankleGoal = foot;
      l.bearing = !air && !diveMix && (ankle.planted || (!ankle.planned && ankle.lift < .025));
      l.load = air || diveMix || ankle.planned&&!ankle.planted ? 0 : sstep(.065,.005,ankle.lift);
      dressFoot(l, foot, ankle.angle, ankle.pitch);
    } else {
      l.shoe.position.copy(foot);
      l.shoe.position.z += 0.041;
      l.sole.position.copy(l.shoe.position);
      l.sole.position.y -= 0.043;
    }
    const sh = shoulder.clone().add(shoulderOffset(s));
    const arm = !r && stored?.arm(s);
    const hand = sh.clone().add(V(s * 0.235, -0.29 + 0.12 * high, 0.34 - 0.16 * step));
    if (studio) {
      hand.z+=s*.158*transfer;
      hand.x-=.067*travel.x*(1-ready);
      hand.y+=.053*gait.g.brake*ground*(1-ready);
    }
    const pole = V(s * 0.64, -1 + 1.18 * Math.max(overhead, ready), -0.6);
    let foreRoll = 0;
    if (r) {
      const swing = follow * sstep(0.018, 0.132, age) * (1 - 0.78 * lunge);
      const whip = follow * sstep(0, 0.059, age) * (1 - 0.72 * lunge);
      const load = follow ? 0 : Math.max(ready, overhead);
      const backhand = reverse < 0;
      const guard = me ? 0 : (receiving ? shot?.view35?.cover : shot?.coverSide) || 0;
      if (receive) hand.add(V(0.09, 0.24, 0.08));
      if (studio || !follow) hand.add(V(.13,.21,.09).multiplyScalar(defend));
      if (!follow) {
        if (guard && !reading) hand.lerp(sh.clone().add(V(0.18 + guard * mirror * 0.28, -0.31, 0.30)), 0.9);
        if (!studio) hand.lerp(sh.clone().add(V(-0.29, 0.34, -0.13)), load);
      }
      const dir = at.clone().sub(sh),
        dist = dir.length();
      dir.normalize();
      // Aim the string bed at the measured point with a bent elbow when close.
      const length = clamp(dist - 0.59, 0.26, studio ? .67 : .68);
      const cos = clamp((dist * dist + 0.36 - length * length) / (1.2 * Math.max(0.001, dist)), -1, 1);
      const bend = V(0.27, 1, 0.07);
      bend.addScaledVector(dir, -bend.dot(dir)).normalize();
      const axis = dir
        .clone()
        .multiplyScalar(cos)
        .addScaledVector(bend, Math.sqrt(Math.max(0, 1 - cos * cos)))
        .normalize();
      const elbowGuide = studio && (follow || reaching) && at.y > 1.56
        ? chain383(sh,at,axis,backStroke,follow ? age : 0) : null;
      const lane = shot && !receiving ? mirror*sign*((shot.toX ?? at.x)-(shot.fromX ?? at.x)) : 0;
      const depth = Math.abs((shot?.toY ?? 0)-(shot?.fromY ?? 0));
      const type = follow && !receiving ? shot?.type ?? a.swingKind : forecourt ? "net" : a.swingKind;
      if (studio && (follow || forecourt) && at.y < 1.95)
        lowAxis384(axis,dir,dist,type,lane,depth,sstep(1.95,1.56,at.y));
      const hit = at.clone().addScaledVector(axis, -0.6);
      // Separate hip recovery, arm braking and fast forearm roll. Mirror the
      // release on backhands without reversing the actual contact solution.
      const strike = follow || Math.max(forecourt*(.59+.30*track),releaseIntent * 0.74, mix * (1 - load) * (1 - sstep(1.38, 2.05, at.y)));
      const recovery = follow ? sstep(0.12, 0.27, age) : 0;
      if (studio) {
        foreRoll = stroke383({hand,sh,pole,racket:m.racket,stored,ready,guard:guardWeight,
          release:releaseWeight,back:backStroke ? 1 : backPrep,follow,age,
          high:sstep(1.54,2.07,at.y),strike,axis,hit,type,lunge,lane,depth,
          attackLoad, lead:swingLead, slice:!!a.slice38, shortLoad:close && !ready ? close*sstep(.085,.026,left) : 0});
        const carry=body.armWeight*(1-strike);
        if(carry>0) {
          hand.lerp(body.arm(0).add(sh),carry);
          pole.lerp(V(-.60,-.75,-.50),carry);
          m.racket.position.copy(hand);
          // Carry the racket with the torso, retaining the original
          // grip roll. Yield to both the guard and the authored swing.
          const turn=carry*(1-ready)*(1-forecourt);
          const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(
            (body.pose[8]+16)*.012*turn,body.ribs*.55*turn,-body.side*.48*turn,"YXZ"));
          m.racket.quaternion.premultiply(q);
        }
        if (elbowGuide) pole.lerp(elbowGuide,follow ? 1-sstep(.006,.085,age) : reaching);
        if (service || touch) {
          const arm = service
            ? service385(sh,feed,serving,age,shot?.type === "serveFlick",mirror*sign*(-2*a.x-.22)/4.8)
            : net385(sh,at,age,follow,track);
          const blend = service || touch;
          hand.lerp(arm.hand,blend);
          pole.lerp(arm.pole,blend);
          m.racket.position.copy(hand);
          m.racket.quaternion.slerp(arm.q,blend);
        }
        if(reachPose && reachPose.load) {
          foreRoll=swing395(reachPose,sh,at,hand,pole,m.racket,foreRoll,follow,age,left,commit395,type);
        }
        if(windowHigh && !outsideReach) {
          // Guide the elbow up first. Only a committed interception closes
          // the final distance. The face stays in preparation until then.
          const drive=queued||!me;
          const carry=highTrack*(windowHigh.descendingPush ? (queued?1:.92) :
            drive ? .62+.38*sstep(.058,.005,swingLead) : shot.type==="push" ? .94 : .76);
          hand.lerp(hit,carry);
          if(elbowGuide)pole.lerp(elbowGuide,carry);
          m.racket.position.copy(hand);
          const lift=new THREE.Quaternion().setFromUnitVectors(up.clone().applyQuaternion(m.racket.quaternion),axis);
          // Retain the authored shaft lag on a committed overhead.
          const square=queued && stored && !windowHigh.descendingPush ? sstep(.025,.002,swingLead) : 1;
          m.racket.quaternion.premultiply(new THREE.Quaternion().slerp(lift,carry*square));
        }
        if(outsideReach) {
          // Give the clavicle the same shaft pitch as the final hand solver.
          const rod=outsideTarget.clone().sub(sh).setY(0).setLength(Math.sqrt(1-.81**2)).setY(.81);
          const leadHand=outsideTarget.clone().addScaledVector(rod,-.6);
          hand.lerp(leadHand,outsideReach);
          m.racket.position.copy(hand);
          m.racket.quaternion.slerp(new THREE.Quaternion().setFromUnitVectors(up,rod),outsideReach);
        }
        if(backStroke && rearTurn) {
          // Do not fold the hand across the chest while the back is
          // still facing the net. Allow the elbow to brake out to the side.
          const hold=rearTurn*sstep(.012,.092,age);
          hand.lerp(sh.clone().add(V(.41,.015,.21)),hold);
          m.racket.position.copy(hand);
        }

      } else {
        const rest = recovery ? hand.clone() : null;
        hand.lerp(hit, strike).lerp(sh.clone().add(V(0.43 * reverse, -0.21, 0.29)), swing);
        if (rest) hand.lerp(rest, recovery);
        hand.sub(sh).clampLength(0.12, 0.685).add(sh);
        const rod = V(-0.18, 0.79, 0.54)
          .lerp(V(0.17, 0.84, -0.53), load)
          .lerp(axis, follow || strike * strike)
          .lerp(V(-0.68 * reverse, -0.28, 0.68), whip)
          .lerp(V(0.59 * reverse, -0.73, 0.37), swing)
          .lerp(V(-0.18, 0.79, 0.54), recovery)
          .normalize();
        m.racket.position.copy(hand);
        m.racket.quaternion.setFromUnitVectors(up, rod);
        const roll = (backhand ? -1 : 1) * (1.30 * whip - 0.54 * swing);
        m.racket.rotateY(roll * (1 - recovery) - .84 * load * (1 - releaseIntent));
      }
    } else {
      hand.add((studio ? V(-0.025, 0.56, 0.17) : V(0.02, 0.52, 0.09)).multiplyScalar(ready));
      hand.add(V(0.17 * mix, 0.38 * high, -0.41 * mix)).addScaledVector(forward, -0.19 * lunge);
      if (stored) {
        hand.lerp(sh.clone().add(arm.offset),stored.weight);
        pole.lerp(arm.pole,stored.weight);
        const pointUp = V(.12,.29,.45).lerp(V(.305,.264,.51),action.windUp);
        hand.lerp(sh.clone().add(pointUp),raised*ready);
        pole.lerp(V(.45,-.85,.16),raised*ready);
        hand.lerp(sh.clone().add(V(.37,.263,.482)),action.windUp);
        hand.lerp(sh.clone().add(V(.195,-.085,.292)),ready-action.guide);
      }
      if (studio) {
        const closeArm = sstep(0,.075,age);
        hand.lerp(sh.clone().add(V(.16-.12*closeArm,-.19-.08*closeArm,.265-.055*closeArm)),follow*high);
        // As the racket shoulder rises, fold the guide elbow down and out.
        hand.lerp(sh.clone().add(V(.23,.135,.225)),action.across);
        pole.lerp(V(.47,-1,-.22),action.across);
        hand.lerp(sh.clone().add(V(.26,-.23,.22)),guardWeight);
        // During travel the free arm balances the turn. Let it rise to
        // point at the shuttle only as the overhead preparation develops.
        const balance=ground*(1-guardWeight)*(1-forecourt)*(1-raised)*(1-lunge);
        if(balance>0) {
          const guide=V(.135-.10*travel.x,-.162+.18*ready+.06*gait.g.brake,
            .385+.09*transfer-.05*travel.z);
          const weight=balance*Math.max(.72*ready,.62*moving);
          hand.lerp(sh.clone().add(guide),weight);
          pole.lerp(V(.54,-.87,-.23),weight);
        }
      }
      if (service) {
        const pull = serving ? 0 : sstep(0,.084,age);
        const fingers = feed.clone().add(V(-Math.sign(feed.x)*.084/scale,.11/scale,0));
        hand.lerp(fingers.lerp(sh.clone().add(V(.25,-.18,.18)),pull),service);
        pole.lerp(V(1,-.8,-.42),service);
      }
      if(body && body.armWeight>0) {
        hand.lerp(body.arm(1).add(sh),body.armWeight);
        pole.lerp(V(.54,-.78,-.46),body.armWeight);
      }
      if (studio && rally && !follow) {
        m.lastCoil.guide = hand.clone().sub(sh);
        m.lastCoil.pole = pole.clone();
      } else if (previous?.guide || (late397 && m.lastCoil.guide)) {
        const entry=previous || m.lastCoil;
        const carry=previous ? settle : 1-sstep(0,.135,age+gap);
        hand.lerp(entry.guide.clone().add(sh),carry);
        pole.lerp(entry.pole,carry);
      }
      if (diveMix) hand.lerp(sh.clone().addScaledVector(cross, 0.24).setY(0.072), diveMix);
    }

    const elbow = joint(sh, hand, pole, 0.335);
    if (studio) {
      l.elbow.position.copy(elbow);
      l.joint.position.copy(sh);
    }
    link(l.upper, sh, elbow);
    link(l.sleeve, sh, sh.clone().lerp(elbow, 0.53));
    const yieldWrist = follow ? sstep(0,.042,age) : served ? sstep(0,.052,age) : 1-service;
    const wrist = studio && r
      ? wrist383(l,m.racket,elbow,hand,yieldWrist*(1-touch),Math.max(guardWeight,service*.8),attackLoad)
      : hand;
    link(l.fore, elbow, wrist);
    link(l.wrist, elbow.clone().lerp(wrist, .72), elbow.clone().lerp(wrist,.94));
    if (r) {
      const twist = reverse * follow * sstep(0, 0.059, age) * (1 - 0.72 * lunge);
      l.fore.rotateY(studio ? foreRoll*.75 : .88*twist);
      l.wrist.rotateY(studio ? foreRoll : 1.30*twist);
    }
    if (studio && !r) l.hand.quaternion.setFromUnitVectors(up,hand.clone().sub(elbow).normalize());
    l.roll39 = r ? foreRoll : 0;
    l.hand.position.copy(hand);
  }
  if (studio) solveRig39(m, {
    time:gameState.timeNow, state:gameState.state, mirror, air, transfer, service,drive:attackLoad,
    windUp:action.windUp, guide:action.guide, across:action.across, reach:reachOut,
    lunge:lunge*(1-air)*(1-diveMix), direction:forward,
    travel:travel.clone().multiplyScalar(1-ready),
    guard:guardWeight, opening:1-Math.max(follow,releaseWeight,forecourt), net:touch,
    trackingPush:!!windowHigh?.descendingPush,continuous:rally && !!shot?.path && !service && !diveMix,
    stretch,releasePose:outsideTarget ? {
      edge:true,leadTime:left,commit:queued?sstep(.080,.031,left):0,
      at:outsideTarget,p:{deep:true,wide:1,low:0},strength:outsideReach,side:1,
      hold:0,wind:0,send:0,power:1,follow:false
    } : releasePose,impact:a.impact37,age,backStroke
  });
}

export { animateStar3, makeStar3, makeRacket3 };
