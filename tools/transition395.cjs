// Fixed body-relative feeds isolate animation from input timing. The two
// builds receive the same impact coordinate, incoming path and support time.
function sampleTransition({mirror=false,hz=100,capture=false,extra=false,stance=false}={}) {
  const {player:a,gameState:g,view3:v,ball,animateStar3}=motionAudit;
  const m=v.starYou, clips=[], sign=mirror?-1:1;
  const pos=n=>n.getWorldPosition(new THREE.Vector3());
  const deg=180/Math.PI;
  const cases=[
    ["正手过渡",1.25,.26,1.34,4.1,"正手","clear"],
    ["反手挡接",-1.17,.47,1.06,3.5,"反手挡接","drive"],
    ["后场反手",-1.09,-.72,1.79,5.06,"反手","clear"],
    ["正手深弓步",.82,1.16,.53,1.99,"正手","lift"],
    ["反手深弓步",-.83,1.13,.57,2.03,"反手挡接","net"],
    ["贴身过渡",.47,.34,1.34,4.1,"正手","clear"]
  ];
  if(extra)cases.push(
    ["正手放网",.65,.94,1.42,1.99,"正手","net"],
    ["反手放网",-.65,.94,1.42,1.99,"反手挡接","net"],
    ["正手低放",.65,.94,.53,1.99,"正手","net"],
    ["反手低放",-.65,.94,.53,1.99,"反手挡接","net"],
    ["正手推球",.65,.94,1.42,1.99,"正手","push"],
    ["反手挑球",-.65,.94,1.42,1.99,"反手挡接","lift"]
  );
  const nodes=[];
  if(stance)cases.push(
    ["反手过渡",-1.13,-.67,1.02,4.7,"反手","lift"],
    ["反手高远",-.74,-1.14,2.04,4.8,"反手","clear"],
    ["正手低点",1.21,-.28,.82,4.6,"正手","lift"],
    ["临时变反手",-1.05,-.56,1.02,4.7,"反手","lift"],
    ["头顶临时变反手",-1.05,-.64,2.04,4.8,"反手","clear"]
  );
  if(capture)m.root.traverse(n=>{if(n!==m.root && n.visible && n.scale.x!==0 && !n.isSkinnedMesh)nodes.push(n)});
  for(const [name,x,front,z,y,hand,type] of cases) {
    const target={x:x*sign,y:y-front,z};
    const net=y<2.2,rear=hand==="反手";
    const feed={type:net?"drop":rear?"flatClear":"drive",hitter:"cpu",dur:1.4,pred:{...target,t:1}};
    const ret={type,hitter:"you",dur:1.3,fromX:target.x,fromY:target.y,toX:-x*sign,toY:-4,
      pred:{x:-x*sign,y:-4,z:1,t:.91}};
    const impact={...target,pivot:{x:0,y}}, frames=[],metrics=[];
    m.gait=m.lastCoil=m.splitShot=m.anchor374=m.net393=null;
    m.rig.time=undefined;
    const lead=Math.round(.42*hz);
    let previousFace,previousFree;
    for(let j=-lead;j<=Math.round(.42*hz);j++) {
      const t=j/hz,hit=t>=0,shot=hit?ret:feed;
      shot.t=(hit?t:1+t)/shot.dur;
      // Reuse the same idle/breathing phase when comparing alternatives
      // to a net shot at the same position.
      const base=100+(clips.length>=10?clips.length-4:clips.length)*2;
      Object.assign(g,{state:"rally",timeNow:base+t,shot,
        pendingHit:!hit&&t>=-.10?{forShot:feed,until:base+.12,decided:true}:null});
      Object.assign(a,{x:0,y,vx:0,vy:0,jumpT:-1,jumpLock:null,landSquashT:0,charging:false,charge:0,
        swing:hit?Math.max(0,1-t*3):0,stroke30:hit?hand:"",swingKind:type,left372:mirror,
        strikeTime30:hit?base:-5,impact37:hit?impact:null,plant373:hit?.24:0,
        step372:hit?{pose:net?.95:rear?.58:Math.abs(x)>.8?.71:.12}:null,
        brace374:hit&&Math.abs(x)>.8?{hold:.14,release:.25}:null});
      Object.assign(ball,{x:target.x,y:target.y+t*(net?1.3:3.7),z:z-t*(rear?5.1:2.2)});
      animateStar3(m,a,true,1/hz);
      m.root.updateMatrixWorld(true);
      const [arm,other]=m.rig.sides;
      const tip=pos(m.root.getObjectByName("sweetSpot"));
      const d=pos(arm.upper.node).distanceTo(pos(arm.palm.node));
      const hips=pos(m.rig.pelvis.node),feet=pos(arm.ankle.node).distanceTo(pos(other.ankle.node));
      const seam=pos(arm.upper.node).sub(pos(other.upper.node));
      const axis=new THREE.Vector3(0,0,1).transformDirection(m.root.getObjectByName("racket").matrixWorld);
      const face=Math.acos(Math.min(1,Math.abs(axis.y)))*deg;
      const rod=tip.y-pos(arm.palm.node).y;
      metrics.push({face,rod,feet,elbow:Math.asin(Math.min(1,d/.67))*2*deg,
        yaw:Math.abs(Math.atan2(seam.z,seam.x*sign)*deg),hip:Math.hypot(hips.x,hips.z-y),
        miss:tip.distanceTo(new THREE.Vector3(target.x,z,target.y)),tip:tip.toArray()});
      if(stance){
        const p=m.rig.pelvis;
        const lateral=new THREE.Vector3(1,0,0).applyQuaternion(p.q).setY(0).normalize();
        const width=other.ankle.p.clone().sub(arm.ankle.p).dot(lateral);
        // Measure the visible head and hand, including mirrored body scale.
        // Position alone misses a head that swivels in place at contact.
        const forward=node=>new THREE.Vector3(0,0,1).transformDirection(node.matrixWorld);
        const faceDir=forward(m.head),head=pos(m.head),free=pos(other.palm.node);
        const handPos=pos(arm.palm.node),elbow=pos(arm.fore.node);
        const spacing=(a,b)=>new THREE.Line3(a,b)
          .closestPointToPoint(head,true,new THREE.Vector3()).distanceTo(head);
        const movement={
          gazeStep:previousFace?faceDir.angleTo(previousFace)*deg:0,
          neckTurn:faceDir.angleTo(forward(m.rig.collar.node))*deg,
          guideSpeed:previousFree?previousFree.distanceTo(free)*hz:0,
          forearmGap:spacing(elbow,handPos),shaftGap:spacing(handPos,tip)
        };
        previousFace=faceDir;
        previousFree=free;
        Object.assign(metrics.at(-1),{width,feetLocal:m.rig.sides.map(l=>l.ankle.p.toArray()),
          pelvis:p.p.toArray(),shoulder:arm.upper.p.toArray(),grip:arm.palm.p.toArray(),...movement});
      }
      if(capture){
        const f=[0,y];
        for(const n of nodes)f.push(...n.position.toArray(),...n.quaternion.toArray(),...n.scale.toArray());
        frames.push(f.map(q=>+q.toFixed(6)));
      }
    }
    clips.push({name,lead,frames,metrics,target:[-target.x,z,front]});
  }
  return clips;
}
module.exports={sampleTransition};
if(require.main===module)(async()=>{
  const browser=await require("playwright").chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{
    for(const file of process.argv.slice(2)){
      const page=await browser.newPage();
      await page.addInitScript(require("./ground392.cjs").setupGroundAudit);
      await page.goto(require("url").pathToFileURL(require("path").resolve(file)).href);
      await page.click("#startBtn");
      await page.evaluate(()=>{__gameTest.start();__gameTest.scenario("short-high")});
      for(const mirror of [false,true]){
        const rows=await page.evaluate(sampleTransition,{mirror});
        console.log(file,mirror);
        for(const c of rows){
          const {feet,elbow,yaw,hip,miss}=c.metrics[c.lead];
          console.log(c.name,...[feet,elbow,yaw,hip,miss].map(q=>q.toFixed(3)));
        }
      }
      await page.close();
    }
  }finally{await browser.close()}
})();
