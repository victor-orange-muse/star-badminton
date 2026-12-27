// Observe actual match bones and gameplay at a fixed input cadence.
const {setupGroundAudit}=require("./ground392.cjs");
function measure({hz=60,dir="d",mirror=false,reverse=false,hold,scenario="deep-clear"}={}){
  const {player:p,cpu,gameState:g,ball,view3:v}=motionAudit;
  const m=v.starYou,api=window.__gameTest;
  const render=v.renderer3.render;
  v.renderer3.render=()=>{};
  let t=100,held="";
  function press(next){
    const key=(k,down)=>window.dispatchEvent(new KeyboardEvent(down?"keydown":"keyup",
      {key:k,code:"Key"+k.toUpperCase()}));
    if(next!==held){
      for(const k of held)key(k,false);
      for(const k of next)key(k,true);
      held=next;
    }
  }
  const at=node=>node.getWorldPosition(new THREE.Vector3());
  const clip=[];
  try{
    api.start();advanceGround(t);api.scenario(scenario);api.setPlayer(0,3);
    m.gait=null;m.rig.time=undefined;p.left372=mirror;
    const outside=dir.includes("d")!==mirror?0:1;
    for(let i=-Math.ceil(.15*hz);i<Math.ceil(.98*hz);i++){
      const sec=i/hz;
      press(sec<0?"":sec<(hold??(reverse?.28:.42))?dir:reverse && sec<.74?(dir.includes("d")?"a":"d"):"");
      advanceGround(t+=1000/hz);
      if(g.state!=="rally")break;
      const feet=[outside,1-outside].map(j=>{
        const chain=m.rig.sides[j],foot=m.gait.feet[j];
        const toe=chain.ankle.node.localToWorld(new THREE.Vector3(0,-.085,.166));
        const sole=at(m.limbs[j].sole);
        return {x:sole.x,y:sole.y,z:sole.z,tx:toe.x,tz:toe.z,on:foot.contact};
      });
      const hip=at(m.rig.pelvis.node),chest=at(m.rig.collar.node);
      clip.push({i,kind:m.gait.feet[1].swing?.kind,yaw:m.shorts.rotation.y,feet,hip:hip.y,chest:chest.y,span:Math.abs(feet[0].x-feet[1].x),
        game:[p.x,p.y,p.vx,p.vy,cpu.x,cpu.y,ball.x,ball.y,ball.z,g.shot?.type,g.shot?.t]});
    }
  }finally{press("");v.renderer3.render=render}
  return clip;
}
module.exports={measure,setupGroundAudit};

// Optional A/B check: node tools/elastic394.cjs previous.html
if(require.main===module)(async()=>{
  const {chromium}=require("playwright");
  const assert=require("node:assert/strict");
  const url=file=>require("node:url").pathToFileURL(require("node:path").resolve(file)).href;
  if(!process.argv[2])throw Error("Provide the unmodified baseline HTML");
  const browser=await chromium.launch({channel:process.env.EDGE_PATH?undefined:"chrome",
    executablePath:process.env.EDGE_PATH,args:["--enable-unsafe-swiftshader"]});
  try{
    const pages=await Promise.all([process.argv[2],"index.html"].map(async file=>{
      const page=await browser.newPage({offline:true});
      await page.addInitScript(setupGroundAudit);
      await page.goto(url(file));
      await page.click("#startBtn");
      return page;
    }));
    let total=0;
    for(const hz of [30,60,120,144]){
      for(const [dir,mirror,reverse] of [["d",false,false],["a",true,false],["d",false,true],
          ["sd",false,false],["sa",true,false],["sd",false,true],["sa",false,false]]){
        const pair=await Promise.all(pages.map(p=>p.evaluate(measure,{hz,dir,mirror,reverse})));
        assert.deepEqual(pair[0].map(f=>f.game),pair[1].map(f=>f.game),JSON.stringify({hz,dir,mirror,reverse}));
        total+=pair[0].length;
        if(hz===60 && dir==="d" && !reverse)for(const seq of pair){
          const frames=seq.filter(f=>f.i>=0);
          const lead=frames.find(f=>f.feet[0].on);
          const gather=frames.find(f=>f.i>lead.i && f.feet[1].on);
          const range=points=>Math.max(...points)-Math.min(...points);
          console.log({reachCm:100*(lead.feet[0].x-lead.game[0]),lead:lead.i,gather:gather.i,
            closeFrames:frames.filter(f=>f.span<.30).length,hipRangeCm:100*range(frames.map(f=>f.hip)),
            upperRangeCm:100*range(frames.map(f=>f.chest))});
        }
      }
    }
    console.log("Matched simulation samples:",total);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
