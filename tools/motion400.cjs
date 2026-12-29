const {chromium}=require("playwright");
const {pathToFileURL}=require("node:url");
const fs=require("node:fs");
const {setupGroundAudit}=require("./ground392.cjs");
const {sampleTransition}=require("./transition395.cjs");

// Run the existing fixture on the actual rig. The callback follows the solve,
// with a matrix refresh only because this particular harness skips rendering.
async function sample(page,hz,mirror=false){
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
    const i=clips.findIndex(c=>c.name==="头顶临时变反手");
    if(i<0) throw Error("missing transition fixture");
    const frames=await page.evaluate(i=>traces[i].frames(),i);
    return {frames,lead:clips[i].lead};
  }finally{await page.evaluate(()=>{restore();delete window.restore;delete window.traces})}
}

async function demo(output) {
  const {build}=await import("vite");
  const b=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader","--mute-audio"]});
  try{
    const p=await b.newPage({offline:true});
    await p.addInitScript(setupGroundAudit);
    await p.goto(pathToFileURL("index.html").href);
    await p.click("#startBtn");await p.evaluate(()=>{__gameTest.start();__gameTest.scenario("short-high")});
    const {frames,lead}=await sample(p,120);
    console.log("grip mm",frames.slice(lead-1,lead+2).map(f=>Math.round(1000*f.you.metrics.grip)),frames[lead].you.flags);
    const result=await build({configFile:false,build:{write:false,lib:{entry:"src/dev/motionViewer.js",formats:["iife"],name:"Viewer"}}});
    const read=f=>fs.readFileSync(f,"utf8");
    fs.writeFileSync(output,`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>V40.0 · 头顶临时变反手</title>
      <style>body{background:#081423;margin:0}#motion400 [hidden]{display:none}
      #motion400[open]{position:relative;margin:3vh auto}
      ${read("src/ui/styles/motion.css")}</style>
      ${read("src/dev/motion.html")}
      <script>${(Array.isArray(result)?result[0]:result).output[0].code}
        const frames=${JSON.stringify(frames,(_,v)=>typeof v==="number"?+v.toFixed(6):v)};
        Viewer.initMotionViewer({frames:()=>frames},{enabled:true},true);
      </script></html>`);
    await p.goto(pathToFileURL(output).href);
    await p.waitForSelector("#mPose circle");
    console.log(await p.innerText("#mAlert"));
  } finally {await b.close()}
}
module.exports={sample};
if(require.main===module)demo(process.argv[2]||"dist/Star400-review.html");
