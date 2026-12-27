// Run actual input through the release build, observing the rendered
// skeleton and soles. Test and comparison viewer use the same sequences.
function setupGroundAudit() {
  window.__installMotionAudit=a=>window.motionAudit=a;
  const raf=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=cb=>{
    if(cb.name!=="frame") return raf(cb);
    window.advanceGround=cb;
    return 0;
  };
  let seed=20261224;
  Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

function runGroundAudit({hz=60,capture=false,scenario="deep-clear",mirror=false,extended=false}) {
  const {gameState:g,view3,player:a,input}=motionAudit;
  const api=window.__gameTest;
  const render=view3.renderer3.render;
  view3.renderer3.render=()=>{};
  const paths={
    walk:[[.95,"d",.24]], stop:[[.30,"d"]], reverse:[[.28,"d"],[.82,"a"]],
    diag:[[.38,"sd"],[.85,"wa"]], cut:[[.30,"a"],[.74,"s"]],
    tap:[[.14,"d"],[.24,""],[.39,"a"],[.51,""],[.67,"d"]],
    back:[[.46,"s"]], side:[[.44,"d"]]
  };
  if(extended) Object.assign(paths,{
    downUp:[[.42,"s"],[.91,"w"]], upDown:[[.34,"w"],[.84,"s"]],
    rightNet:[[.20,"w"]], leftNet:[[.20,"w"]]
  });
  if(capture)paths.rearCross=[[.54,"sd"]];
  const m=view3.starYou, trace={}, clips={};
  let t=100,held="";
  function change(cmd){
    const key=(k,down)=>window.dispatchEvent(new KeyboardEvent(down?"keydown":"keyup",
      {key:k,code:"Key"+k.toUpperCase()}));
    for(const k of held) if(!cmd.includes(k)) key(k,false);
    for(const k of cmd) if(!held.includes(k)) key(k,true);
    held=cmd;
  }
  const pos=n=>n.getWorldPosition(new THREE.Vector3());
  const joint=id=>pos(m.root.getObjectByName(id));
  api.start();
  advanceGround(t);
  const nodes=[];
  if(capture) m.root.traverse(n=>{if(n!==m.root)nodes.push(n)});
  for(const [name,seq] of Object.entries(paths)){
    change("");
    const net=name.endsWith("Net");
    api.scenario(net?"net-shot":scenario);
    if(net) api.setPlayer(name==="leftNet"?1.18:-.09,2.55);
    else api.setPlayer(0,3);
    m.gait=null;m.rig.time=undefined;
    if(mirror) a.left372=true;
    let last,airFrames=0;
    const stats=trace[name]={phrases:[],hand:0,frames:0,airFrames:0,sole:0,knee:0,hip:0,width:0,clearance:Infinity};
    const clip=clips[name]={lead:0,frames:[],inputs:[],steps:[],motions:[],feet:[]};
    for(let i=-5;i<Math.round(74*hz/60);i++){
      const [,cmd,joy]=(i<0?[]:seq.find(q=>i/hz<q[0]))||[];
      change(joy?"":cmd||"");input.joyX=joy||0;
      advanceGround(t+=1000/hz);
      if(g.state!=="rally") break;
      const feet=m.limbs.map(l=>pos(l.sole)),knees=["bat","free"].map(s=>joint("knee."+s));
      const hip=joint("pelvis").y, width=feet[0].distanceTo(feet[1]);
      const hands=["bat","free"].map(s=>joint("palm."+s).sub(joint("upper."+s)));
      const now={feet,knees,hip,hands};
      if(i>=0){
        const maxDiff=k=>Math.max(...now[k].map((p,j)=>p.distanceTo(last[k][j])));
        const d=maxDiff("feet");
        const body=m.gait.body393;
        if(body && stats.phrases.at(-1)!==body.name) stats.phrases.push(body.name);
        stats.hand=Math.max(stats.hand,maxDiff("hands"));
        stats.frames++;
        airFrames=feet.every(p=>p.y>.06)?airFrames+1:0;
        stats.airFrames=Math.max(stats.airFrames,airFrames);
        stats.sole=Math.max(stats.sole,d);
        stats.knee=Math.max(stats.knee,maxDiff("knees"));
        stats.hip=Math.max(stats.hip,Math.abs(hip-last.hip));
        stats.width=Math.max(stats.width,width);
        stats.clearance=Math.min(stats.clearance,width);
        if(capture){
          const f=[a.x,a.y];
          for(const n of nodes) f.push(...n.position.toArray(),...n.quaternion.toArray(),...n.scale.toArray());
          clip.frames.push(f.map(v=>+v.toFixed(6)));
          clip.inputs.push(joy?"摇杆轻推":cmd?.toUpperCase()||"松键");
          clip.motions.push(body?[body.name,+body.u.toFixed(3),+body.weight.toFixed(3)] : null);
          clip.steps.push([d,Math.abs(hip-last.hip)]);
          clip.feet.push(m.gait.feet.map(f=>f.contact?"plant":f.swing?.kind||"free"));
        }
      }
      last=now;
    }
  }
  change("");input.joyX=0;
  view3.renderer3.render=render;
  if(capture) window.groundClips={clips,nodes};
  return trace;
}
module.exports={setupGroundAudit,runGroundAudit};
