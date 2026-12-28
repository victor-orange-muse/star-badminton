import reference from "./r3.json";
import { follow } from "./balance.js";
import { clamp, sstep } from "../src/game/math.js";

// 100 Hz, metres. Right-handed player, net at +Z. Store quaternions relative
// to the parent, but plan support, pelvis and target in one court frame.
const V=(...a)=>new THREE.Vector3(...a), Q=()=>new THREE.Quaternion();
const rad=180/Math.PI, up=V(0,1,0);
const orient=(y,p=0,r=0)=>Q().setFromEuler(new THREE.Euler(p,y,r,"YXZ"));
const forward=q=>V(0,0,1).applyQuaternion(q);
const flat=(v,axis)=>v.clone().addScaledVector(axis,-v.dot(axis)).normalize();
const mix=(a,b,t)=>a.clone().lerp(b,t);
const pulse=(f,a,b,c,d)=>sstep(a,b,f)*(1-sstep(c,d,f));
const raised=(f,a,b)=>Math.sin(Math.PI*clamp((f-a)/(b-a),0,1))**2;
const sides=["bat","free"];
export const count=reference.frames.length;
export const defaults={distance:1.93,height:1.34,timing:0};

function skeleton(bones,source=reference.frames){
  const links={},names=reference.bones;
  for(const n of bones){
    const l=links[n.name]={offset:n.position.clone(),parent:links[n.parent.name],index:names.indexOf(n.name)};
    if(l.index<0)throw Error(n.name);
  }
  function fk(){
    for(const l of Object.values(links)){
      const p=l.parent;
      l.q=p?p.q.clone().multiply(l.local):l.local.clone();
      l.p=p?l.offset.clone().applyQuaternion(p.q).add(p.p):l.offset.clone();
    }
  }
  function rotate(n,q){
    const l=links[n];l.q=q;
    l.local=l.parent?l.parent.q.clone().invert().multiply(q):q.clone();
  }
  function read(f){
    const row=source[f-1];
    links.pelvis.offset.fromArray(row).multiplyScalar(1e-5);
    for(const l of Object.values(links))l.local=Q().fromArray(row,3+l.index*4).normalize();
    fk();
  }
  function pack(){
    const arr=[0,0,0,1,1,1,links.pelvis.p.x,...links.pelvis.p.toArray()];
    for(const l of Object.values(links))arr.push(...l.local.toArray());
    return arr;
  }
  return {links,rotate,fk,read,pack};
}

// Plan around the planted forefoot, not through the support shin. The swing
// passes on the front side of the pivot in court coordinates, then turns back.
function plan(f,p,channels){
  const low=(1.34-p.height)/.64, reach=p.distance-1.93;
  const land=51+p.timing, back=63+p.timing;
  const open=pulse(f,2,17,91,104);
  const step=pulse(f,18,land,back,91);
  const turn=pulse(f,5,42,61,94);
  const transfer=pulse(f,18,land+3,back-3,88);
  const air=raised(f,18,land)+raised(f,back,91);
  const load=raised(f,1,20)+raised(f,83,105);
  const dip=raised(f,land-9,land+13);
  const depth=1.34-p.height;
  const pivot=pulse(f,17,45,64,90);
  const footAngle=.18+1.08*open+.77*pivot;
  const toe=mix(V(.25,.019,.19),V(.338,.019,.035),open);
  toe.y+=.078*(raised(f,2,17)+raised(f,91,104));
  const left=orient(footAngle,.54*pivot);
  const leftAnkle=toe.clone().sub(V(0,-.067,.145).applyQuaternion(left));
  // Support function of the rendered sole, rolling about the metatarsal.
  const c=Math.cos(.54*pivot),sn=Math.sin(.54*pivot);
  leftAnkle.y=toe.y-.019+.06*c+.045*sn+Math.hypot(.025*c,.16*sn);
  const rightAngle=-.16+.54*pulse(f,18,27,80,91)+1.92*step;
  const right=orient(rightAngle,.18*air-.05*raised(f,land-11,land));
  const rightAnkle=mix(V(-.245,.086,.045),V(.995+reach*.56,.086,-.917-.055*low),step);
  rightAnkle.x+=.235*air;
  rightAnkle.z+=.622*air;
  rightAnkle.y+=.118*air;
  const lag=(key,x,rate)=>follow(channels,key,x,rate,.01);
  const yaw=lag("hips",.38*open+2.18*turn,74);
  const shoulder=lag("ribs",.39*open+2.29*turn+.12*raised(f,27,51)-.24*raised(f,49,75),53);
  const hips=orient(yaw,.103+.092*transfer,.04*turn);
  const center=V(lag("x",.196*open+(.389+.70*reach)*transfer+.045*air,79),
    lag("y",.774-.075*load-(.126+.16*depth)*transfer-.022*dip-.022*air,87),
    lag("z",-.058*open-.483*transfer+.137*air,82));
  return {hips,shoulder,center,feet:[rightAnkle,leftAnkle],angles:[right,left],
    planted:[f<=18||f>=91||f>=land&&f<=back,f<=2||f>=104||f>=17&&f<=91],
    phase:f<6?"预备":f<18?"左脚打开":f<33?"左脚支撑 · 转髋":f<land?"右脚绕跨":f<=back?"右脚承重":f<91?"蹬回 · 转身":"收步",
    lean:.14+(.17+.31*depth)*transfer,transfer};
}

// Two equal links. The selected bend is in the plane normal to the reach axis.
// Build the same basis on both links so the knee can flex on only one axis.
function chain(sk,top,mid,end,bend,L,twist=0){
  const start=sk.links[top].p;
  const axis=end.clone().sub(start),len=clamp(axis.length(),.2,2*L-.001);
  axis.normalize();
  const pole=flat(bend,axis),x=pole.clone().cross(axis).normalize();
  const u=pole.multiplyScalar(Math.sqrt(L*L-.25*len*len)).addScaledVector(axis,len*.5);
  const basis=y=>Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,x.clone().cross(y)));
  const v=u.clone().addScaledVector(axis,-len);
  sk.rotate(top,basis(u.negate().normalize()));
  sk.rotate(mid,basis(v.normalize()).multiply(orient(twist)));
}
function support(sk,s){
  const {links:b,rotate,fk}=sk;
  rotate("pelvis",s.hips);
  // Project pelvis into both legs' reachable volume before solving knees.
  // Keep the foot targets in court space throughout this solve.
  for(let j=0;j<8;j++){
    for(const [i,side] of sides.entries()){
      const delta=b["hip."+side].offset.clone().applyQuaternion(s.hips).add(s.center).sub(s.feet[i]);
      const length=delta.length();
      s.center.addScaledVector(delta,clamp(length,.485,.865)/length-1);
    }
  }
  b.pelvis.offset.copy(s.center);
  fk();
  for(const [i,side] of sides.entries()){
    const axis=s.feet[i].clone().sub(b["hip."+side].p).normalize();
    const foot=flat(forward(s.angles[i]),axis);
    const hip=flat(forward(s.hips),axis);
    const angle=Math.atan2(axis.dot(foot.clone().cross(hip)),foot.dot(hip));
    const bend=foot.applyAxisAngle(axis,clamp(.39*angle,-.29,.29));
    chain(sk,"hip."+side,"knee."+side,s.feet[i],bend,.44);
    rotate("ankle."+side,s.angles[i]);rotate("toe."+side,s.angles[i]);
  }
  fk();
}

function upper(sk,s,p,f,target,correction){
  const {links:b,rotate,fk}=sk;
  const base=s.shoulder;
  rotate("lumbar",orient(.5*base+.5*Math.atan2(forward(s.hips).x,forward(s.hips).z),s.lean*.78));
  rotate("thorax",orient(base,s.lean,-.066*s.transfer));
  rotate("shoulderLine",b.thorax.q.clone());
  rotate("neck",orient(.86*base,s.lean*.35));
  rotate("head",orient(.74*base,(-.09+.37*(1.34-p.height))*s.transfer));
  fk();
  // Preserve R3 elbow, forearm roll and racket timing. Only warp the
  // final reach. Project the hand onto the two-sphere intersection at impact.
  const w=pulse(f,39,52,52,71);
  if(!w)return;
  const shoulder=b["upper.bat"].p,arm=b["palm.bat"].p.clone().sub(shoulder);
  const reach=target.clone().sub(shoulder);
  const d=clamp(reach.length(),.45,1.263),axis=reach.normalize();
  const length=clamp(.617+.11*(d-1),Math.max(.34,d-.598),.665);
  const along=(length**2+d*d-.36)/2/d;
  const radial=s.radial||V(0,-1,.52);
  const goal=flat(radial,axis).multiplyScalar(Math.sqrt(Math.max(0,length**2-along**2))).addScaledVector(axis,along);
  const rod=axis.clone().multiplyScalar(d).sub(goal).normalize();
  const grip=b.racket.q.clone();
  if(!correction){
    const face=flat(V(0,s.faceUp??.26,1),rod);
    if(face.dot(forward(grip))<0)face.negate();
    return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(rod.clone().cross(face),rod,face)).multiply(grip.invert());
  }
  const offset=mix(arm,goal,w);
  const oldElbow=b["elbow.bat"].p.clone().sub(shoulder);
  const hint=flat(oldElbow,arm.clone().normalize()).applyQuaternion(Q().setFromUnitVectors(arm.clone().normalize(),offset.clone().normalize()));
  // Rotate the existing arm onto the new ray, retaining its authored axial roll.
  const ray=offset.clone().normalize(),half=Math.min(.334,offset.length()/2);
  if(s.elbowBias)hint.lerp(flat(V(0,0,-1),ray),w*s.elbowBias).normalize();
  const first=hint.multiplyScalar(Math.sqrt(.335**2-half**2)).addScaledVector(ray,half);
  const adjust=(n,a,v)=>rotate(n,Q().setFromUnitVectors(a.clone().normalize(),v.normalize()).multiply(b[n].q));
  adjust("upper.bat",oldElbow,first.clone());
  adjust("elbow.bat",arm.sub(oldElbow),offset.sub(first));
  rotate("wrist.bat",b["elbow.bat"].q.clone());
  rotate("palm.bat",Q().slerp(correction,w).multiply(grip));
  rotate("racket",b["palm.bat"].q.clone());
  fk();
}


function measure(sk,plan,target){
  const b=sk.links;
  const hip=b.pelvis.p.clone();
  const com=hip.clone().lerp(b.shoulderLine.p,.48).multiplyScalar(.50).addScaledVector(b.head.p,.08);
  const feet=sides.map((side,i)=>{
    const get=n=>b[n+"."+side].p;
    const start=get("hip"),mid=get("knee"),end=get("ankle"),q=b["ankle."+side].q;
    const add=(a,d,mass)=>com.addScaledVector(get(a).clone().lerp(get(d),.5),mass);
    add("hip","knee",.1);add("knee","ankle",.046);add("ankle","toe",.014);
    add("upper","elbow",.028);add("elbow","palm",.022);
    const axis=end.clone().sub(start).normalize(),bend=flat(mid.clone().sub(start),axis);
    const angle=bend.angleTo(flat(forward(q),axis))*rad;
    const knee=mid.clone().sub(start).angleTo(end.clone().sub(mid))*rad;
    const toe=get("toe").clone(),sole=end.clone().add(V(0,-.06,.045).applyQuaternion(q));
    const y=up.clone().applyQuaternion(q).y;
    const floor=sole.y-Math.hypot(.025*y,.16*Math.sqrt(Math.max(0,1-y*y)));
    return {on:plan.planted[i],pos:end.clone(),toe,mid:mid.clone(),bend,dir:forward(q),angle,knee,floor};
  });
  return {feet,hip,com,tip:b.sweetSpot.p.clone(),gap:b.sweetSpot.p.distanceTo(target),yaw:Math.atan2(forward(b.pelvis.q).x,forward(b.pelvis.q).z)*rad};
}

export {skeleton,support,upper,measure,V,Q,orient,raised,pulse,mix};

export function simulate(bones,params={}){
  const p={...defaults,...params},channels={},sk=skeleton(bones);
  const target=V(p.distance,p.height,-.533);
  const frames=[],plans=reference.frames.map((_,i)=>plan(i+1,p,channels));
  sk.read(52);support(sk,plans[51]);
  const correction=upper(sk,plans[51],p,52,target);
  for(let f=1;f<=count;f++){
    const s=plans[f-1];
    sk.read(f);
    const a=measure(sk,s,target),legacy=sk.pack();
    support(sk,s);
    upper(sk,s,p,f,target,correction);
    const experiment=measure(sk,s,target);
    frames.push({x:0,z:3.35,target,phase:s.phase,pair:[a,experiment],pose:new Float32Array([...legacy,...sk.pack()])});
  }
  return frames;
}
