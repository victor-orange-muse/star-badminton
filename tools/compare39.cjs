// Run from the project root after building. Arguments: reference page, output HTML.
const {chromium}=require("playwright");
const {readFileSync,writeFileSync}=require("node:fs");
const {resolve}=require("node:path");
const {pathToFileURL}=require("node:url");
async function sample(browser,file) {
  const page=await browser.newPage();
  const {setupGroundAudit,runGroundAudit}=require("./ground392.cjs");
  await page.addInitScript(setupGroundAudit);
  await page.goto(pathToFileURL(resolve(file)).href);
  await page.waitForFunction(()=>window.motionAudit?.view3.starYou!=null);
  await page.click("#startBtn");
  await page.evaluate(runGroundAudit,{hz:60,capture:true,extended:true});
  const transitions=process.argv.includes("--transitions")
    ? await page.evaluate(require("./transition395.cjs").sampleTransition,{capture:true}) : null;
  const result=await page.evaluate(()=>{
    const {player:a,gameState:g,view3:v,ball,animateStar3}=motionAudit;
    window.__gameTest.scenario("short-high");
    const m=v.starYou, data=[];
    let model, joints;
    // The identical inputs go through the actual two release builds. Only
    // scene geometry and local transforms go into the offline inspector.
    for(const mode of ["jump","approach","lateral","lift","net","short","flick","empty"]) {
      const service=mode==="short"||mode==="flick", net=mode==="net";
      const run=mode==="approach", lateral=mode==="lateral";
      const jumping=["jump","approach","empty"].includes(mode);
      const lead=lateral?0:run?144:service?24:net?49:42;
      const count=lateral?124:lead+(jumping?56:44);
      const target={x:service?1.17:net?.41:.38,y:service?2.18:net?.61:mode==="lift"?4.69:4.42,
        z:service?1.15:net?.88:jumping?3:2.43};
      const feed={type:net?"net":"clear",hitter:"cpu",dur:2.3,pred:{...target,z:net?1.19:2.4,t:1.7}};
      const ret={type:service?(mode==="short"?"serveShort":"serveFlick"):net?"net":mode==="lift"?"clear":"smash",
        hitter:"you",dur:.58,pred:{x:.4,y:-4,z:.6,t:.42}};
      const frames=[];
      m.gait=m.lastCoil=m.splitShot=m.anchor374=null;
      if(m.rig) m.rig.time=undefined;
      for(let i=0;i<count;i++) {
        const t=(i-lead)/100, u=Math.min(1,i/100),hit=t>=0 && !lateral && mode!=="empty";
        const x=lateral?-1.85*Math.cos(Math.PI*u):service?.95:0;
        const y=service?2.5:net?1.52+Math.max(0,-t-.09)*2.3:run?4.9-1.875*(1+Math.cos(Math.PI*u)):4.9;
        const air=jumping && Math.abs(t)<.325;
        const charging=!service&&!net&&!lateral&&(mode==="empty" || t<-.07);
        const shot=lateral||service&&!hit?null:hit?ret:feed;
        if(shot) shot.t=(hit?t:1.7+t)/shot.dur;
        Object.assign(g,{state:service&&!hit?"serveWait":"rally",server:"you",timeNow:12+mode.length+t,shot,
          pendingHit:!service&&!net&&!lateral&&!charging&&!hit?{forShot:feed,until:30,decided:true}:null});
        Object.assign(a,{x,y,vx:lateral?5.81*Math.sin(Math.PI*u):0,vy:run?5.89*Math.sin(Math.PI*u):net&&t<-.09?-2.3:0,
          jumpT:air?t+.325:-1,jumpLock:air?{kind:"smash",dur:.65,amp:.55}:null,
          landSquashT:jumping&&t>=.325?Math.max(.565-t,0):0,charging,charge:charging?.36:0,
          swing:hit?Math.max(0,1-t*3.4):0,stroke30:net?"反手":service?"":"正手",swingKind:ret.type,
          strikeTime30:hit?12+mode.length:-5,impact37:hit?{...target,pivot:{x,y}}:null,
          step372:net&&hit?{pose:.78}:null,brace374:net&&hit?{hold:.13,release:.24}:null});
        Object.assign(ball,{x:target.x,y:target.y+(service?0:net?.98*t:3*t),z:target.z-(service?0:net?3.2*t:4*t)});
        animateStar3(m,a,true,.01);
        if (!model) {
          m.root.updateMatrixWorld(true);
          model=m.root.toJSON();
          joints=[];
          m.root.traverse(n=>{if(n.visible && n.scale.x!==0 && !n.isSkinnedMesh) joints.push(n)});
        }
        const frame=[x,y];
        for(const n of joints) {
          if(n===m.root)continue;
          frame.push(...n.position.toArray(),...n.quaternion.toArray(),...n.scale.toArray());
        }
        frames.push(frame.map(q=>+q.toFixed(6)));
      }
      data.push({lead,frames});
    }
    const {clips,nodes}=window.groundClips;
    const order=joints.slice(1).map(n=>2+nodes.indexOf(n)*10);
    if(order.some(n=>n<2)) throw Error("Missing ground joint");
    for(const name of ["side","reverse","tap","back","cut","diag","walk","stop","downUp","upDown","rightNet","leftNet","rearCross"]) {
      const clip=clips[name];
      clip.ground=true;
      clip.frames=clip.frames.map(src=>{
        const f=src.slice(0,2);
        for(const offset of order) for(let k=0;k<10;k++) f.push(src[offset+k]);
        return f;
      });
      data.push(clip);
    }
    g.paused=true;
    return {model,nodes:joints.slice(1).map(n=>n.uuid),data};
  });
  await page.close();
  if(transitions) result.data=[...result.data.slice(0,8),...transitions];
  return result;
}
(async()=>{
  const [baseline,output]=process.argv.slice(2);
  if(!output)throw Error("Usage: node tools/compare39.cjs previous.html output.html");
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH,channel:process.env.EDGE_PATH?undefined:"chrome",
    args:["--enable-unsafe-swiftshader"]});
  try {
    const [prev,current]=[await sample(browser,baseline),await sample(browser,"index.html")];
    for(const [i,clip] of current.data.entries()) {
      if(!clip.ground) continue;
      const ref=prev.data[i];
      if(clip.frames.length!==ref.frames.length || clip.frames.some(([x,y],j)=>
        x!==ref.frames[j][0] || y!==ref.frames[j][1] || clip.inputs[j]!==ref.inputs[j]))
        throw Error("Gameplay movement or input changed in clip "+i);
      if(!clip.frames.length)throw Error("Empty clip "+i);
      console.log([...new Set(clip.motions.map(q=>q?.[0]))].join(" "));
      const peak=c=>Math.max(...c.steps.map(row=>row[0]));
      console.log(i,"peak sole displacement",peak(ref).toFixed(3),peak(clip).toFixed(3));
    }
    const html=readFileSync("tools/compare39.html","utf8")
      .replace("/*THREE*/",()=>readFileSync("src/vendor/three.iife.js","utf8"))
      .replace("/*DATA*/",()=>JSON.stringify([prev,current]));
    writeFileSync(output,html);
    console.log("Saved",output,html.length);
  } finally {await browser.close()}
})();
