// Record real key events against the fixed simulation clock, independent of draw rate.
const {setupGroundAudit}=require("./ground392.cjs");
const {pathToFileURL}=require("node:url");
const cases=[
  [-1.16,3.62,214],[-1.16,3.79,220],[-.94,3.62,216],
  [-1.25,3.68,222],[-1.28,3.62,216]
];
async function start(browser,file){
  const p=await browser.newPage({offline:true});
  await p.addInitScript(setupGroundAudit);
  await p.goto(pathToFileURL(file).href);
  await p.click("#startBtn");
  await p.evaluate(()=>__gameTest.start());
  return p;
}

function rally({feed,hz=120,repeat=false,film=false,skip=false,drill=false,watch=false,pause=false}){
  const api=__gameTest,{player:a,cpu,gameState:g,view3,animateStar3,readBody,ball}=motionAudit;
  const [x,y,release]=feed;
  const m=view3.starYou;
  const keys=[[114,"s",1],[148,"s",0],[release-24,"k",1],[release,"k",0],
    [262,"w",1],[308,"d",1],[370,"d",0],[380,"w",0],[386,"j",1],[390,"j",0]];
  const send=(key,down)=>dispatchEvent(new KeyboardEvent(down?"keydown":"keyup",{key}));
  let seed=20261224;
  const random=Math.random;
  Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const log=[],frames=[],hits=[],paths=[];
  try{
    if(drill){
      document.getElementById('openPractice').click();
      document.querySelector('[data-practice=rear-transfer]').click();
      keys.splice(0,2);
    }else api.scenario('backhand');
    if(watch)keys.splice(2);
    api.setPaused(false);
    if(!drill){api.setPlayer(x,y);g.scenario=null}
    const initial=g.shot;
    let shot=initial, event=0, nextDraw=0;
    const project=()=>{m.root.updateMatrixWorld(true);return readBody(m,a)};
    const at=()=>[a.x,a.y,a.vx,a.vy,a.jumpT,cpu.x,cpu.y,cpu.vx,cpu.vy,cpu.jumpT,ball.x,ball.y,ball.z,g.shot?.type,g.state,g.scoreYou,g.scoreCpu];
    let nodes;
    const clip=()=>{
      if(!nodes){
        nodes=[m.bodyG,m.blob,m.head,m.racket,...m.rig.mesh.skeleton.bones,
          ...m.limbs.flatMap(l=>[l.shoe,l.panel,l.sole,l.hand])];
        window.reviewNodes=nodes.map(n=>n.uuid);
      }
      const values=[a.x,a.y];
      for(const n of nodes)values.push(...n.position.toArray(),...n.quaternion.toArray(),...n.scale.toArray());
      return values.map(x=>+x.toFixed(6));
    };
    for(let t=0;t<=1800 && g.state==="rally";t++){
      if(t)api.step(1/240);
      while(keys[event]?.[0]*2===t){
        const [,key,down]=keys[event++];
        send(key,down);
      }
      if(shot!==g.shot && g.shot){
        shot=g.shot;
        paths.push(shot.path.map(p=>[p.t,p.x,p.y,p.z]));
        const hit={t,type:shot.type,variant:shot.variant,who:shot.hitter,stroke:shot.stroke30,
          target:[shot.toX,shot.toY],xyz:[shot.fromX,shot.fromZ,shot.fromY],fault:shot.fault};
        if(shot.hitter==="you")hit.tip=project().joints.sweetSpot;
        hits.push(hit);
      }
      log.push(at());
      if(t>860 || t<Math.round(nextDraw*240/hz))continue;
      nextDraw++;
      if(skip && Math.abs(t-(release*2-13))<6)continue;
      animateStar3(m,a,true,1/hz);
      animateStar3(view3.starCpu,cpu,false,1/hz);
      if(repeat)animateStar3(m,a,true,0);
      if(pause && t===400){
        api.setPaused(true);
        for(let n=0;n<6;n++)animateStar3(m,a,true,0);
        api.setPaused(false);
      }
      const f=project();
      frames.push({t,body:f,phase:m.rearAction?.phase,ball:[ball.x,ball.z,ball.y],
        origin:[a.x,0,a.y],rotations:Object.fromEntries([m.rig.pelvis,m.rig.collar,m.rig.sides[0].upper,
          m.rig.sides[0].fore,m.rig.grip].map(b=>[b.node.name,b.q.toArray()])),
        pose:film?clip():undefined});
    }
    return {log,paths,hits,frames,keys,seed};
  }finally{
    for(const [,key] of keys)send(key,false);
    Math.random=random;
  }
}

function metrics(result){
  const {frames,hits}=result;
  const hit=hits[0];
  const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
  const speeds={},peaks={},phases=new Set();
  let slip=0,minFloor=0;
  const clearance={},relative={},angular={};
  const closest=(k,d,t)=>{
    if(!(clearance[k]?.m<=d))clearance[k]={m:+d.toFixed(5),tick:t-hit.t};
  };
  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  for(let i=1;i<frames.length;i++){
    const f=frames[i],p=frames[i-1],dt=(f.t-p.t)/240;
    if(f.t<hit.t-104 || f.t>hit.t+112)continue;
    phases.add(f.phase);
    const j=f.body.joints;
    const rod=sub(j.sweetSpot,j.racket);
    for(const key of ["head","neck","thorax"]){
      const u=Math.min(1,Math.max(0,dot(sub(j[key],j.racket),rod)/dot(rod,rod)));
      closest(key,dist(j[key],j.racket.map((x,i)=>x+u*rod[i])),f.t);
    }
    for(const key of ["knee","ankle"])closest(key,dist(j[key+".bat"],j[key+".free"]),f.t);
    for(const [key,q] of Object.entries(f.rotations)){
      const cos=Math.abs(dot(q,p.rotations[key]));
      angular[key]=Math.max(angular[key]||0,+(2*Math.acos(Math.min(1,cos))/dt).toFixed(2));
    }
    for(const name of ["pelvis","upper.bat","elbow.bat","palm.bat","sweetSpot","ankle.bat","ankle.free"]){
      const local=(frame)=>sub(frame.body.joints[name],frame.origin);
      relative[name]=Math.max(relative[name]||0,+(dist(local(p),local(f))/dt).toFixed(2));
      const speed=dist(p.body.joints[name],f.body.joints[name])/dt;
      if(!Number.isFinite(speed))throw Error(name);
      if(!(speeds[name]>=speed)){
        speeds[name]=+speed.toFixed(2);
        peaks[name]=f.t-hit.t;
      }
    }
    for(const [j,foot] of f.body.feet.entries()){
      const old=p.body.feet[j];
      minFloor=Math.min(minFloor,foot.floor);
      if(foot.on&&old.on)slip=Math.max(slip,dist(foot.sole,old.sole)/dt);
    }
  }
  return {speeds,peaks,relative,angular,clearance,phases:[...phases],slip:+slip.toFixed(2),minFloor:+minFloor.toFixed(4),
    miss:hit.tip?+dist(hit.tip,hit.xyz).toFixed(4):null};
}
module.exports={cases,start,rally,metrics};
