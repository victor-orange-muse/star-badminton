const {chromium}=require("playwright");
const {pathToFileURL}=require("node:url");
const fs=require("node:fs");
const {setupGroundAudit}=require("./ground392.cjs");
const {sampleTransition}=require("./transition395.cjs");

// Run the existing fixture on the actual rig. The callback follows the solve,
// with a matrix refresh only because this particular harness skips rendering.
async function sample(page,hz,mirror=false,names=["头顶临时变反手"]){
  await page.evaluate(()=>{
    const a=motionAudit, original=a.animateStar3;
    window.traces=[];
    let stream, last=-Infinity;
    a.animateStar3=(model,actor,...args)=>{
      original(model,actor,...args);
      const t=a.gameState.timeNow;
      if(t-last>.2||t<last){
        stream=a.createMotionStream();
        traces.push(stream);
      }
      last=t;
      model.root.updateMatrixWorld(true);
      stream.append(t,{type:a.gameState.shot.type},{you:a.readBody(model,actor)});
    };
    window.restore=()=>{a.animateStar3=original};
  });
  try{
    const clips=await page.evaluate(sampleTransition,{hz,mirror,stance:true,extra:true});
    const samples=[];
    for(const name of names){
      const i=clips.findIndex(c=>c.name===name);
      if(i<0) throw Error("missing transition fixture "+name);
      const frames=await page.evaluate(i=>traces[i].frames(),i);
      samples.push({name,frames,lead:clips[i].lead});
    }
    return {...samples[0],samples};
  }finally{await page.evaluate(()=>{restore();delete window.restore;delete window.traces})}
}

async function demo(output,baseline) {
  const {build}=await import("vite");
  const b=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader","--mute-audio"]});
  try{
    const p=await b.newPage({offline:true});
    await p.addInitScript(setupGroundAudit);
    const samples=[];
    for(const [file,version] of [["index.html","40.1"],[baseline,"40.0"]]){
      if(!file)continue;
      await p.goto(pathToFileURL(file).href);
      await p.click("#startBtn");await p.evaluate(()=>{__gameTest.start();__gameTest.scenario("short-high")});
      const result=await sample(p,120,false,["头顶临时变反手","反手过渡","后场反手","正手推球"]);
      for(const s of result.samples)samples.push({...s,version});
    }
    const {frames,lead}=samples[0];
    console.log("grip mm",frames.slice(lead-1,lead+2).map(f=>Math.round(1000*f.you.metrics.grip)),frames[lead].you.flags);
    const result=await build({configFile:false,build:{write:false,lib:{entry:"src/dev/motionViewer.js",formats:["iife"],name:"Viewer"}}});
    const read=f=>fs.readFileSync(f,"utf8");
    fs.writeFileSync(output,`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>V40.1 · 头顶临时变反手</title>
      <style>body{background:#081423;margin:0}#motion400 [hidden]{display:none}
      #motion400[open]{position:relative;margin:3vh auto}
      ${read("src/ui/styles/motion.css")}</style>
      ${read("src/dev/motion.html")}
      <script>${(Array.isArray(result)?result[0]:result).output[0].code}
        const samples=${JSON.stringify(samples,(_,v)=>typeof v==="number"?+v.toFixed(6):v)};
        Viewer.initMotionViewer({samples},{enabled:true},true);
      </script></html>`);
    await p.goto(pathToFileURL(output).href);
    await p.waitForSelector("#mPose circle");
    console.log(await p.innerText("#mAlert"));
  } finally {await b.close()}
}
module.exports={sample};
if(require.main===module)demo(process.argv[2]||"dist/Star401-review.html",process.argv[3]);
