// Usage: node tools/compareMovement400.cjs ../Star397.html ../Star398.html index.html
const {chromium}=require("playwright");
const {pathToFileURL}=require("node:url");
const assert=require("node:assert/strict");
const audit=require("./ground392.cjs");

async function compare(files){
  assert.ok(files.length>=2,"Supply a baseline and at least one candidate HTML");
  const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader","--mute-audio"]});
  try{
    for(const hz of [30,60,120]){
      let base;
      const builds=files.map(file=>({file,on:false}));
      builds.push({file:files.at(-1),on:true});
      for(const {file,on} of builds){
        const p=await browser.newPage({offline:true});
        await p.addInitScript(audit.setupGroundAudit);
        await p.goto(pathToFileURL(file).href);
        await p.click("#startBtn");
        await p.evaluate(on=>{
          const a=motionAudit,step=window.advanceGround;
          if(on)a.motionCapture.enabled=true;
          window.path=[];
          const wrapped=window.advanceGround=t=>{
            step(t);
            const {x,y,vx,vy,jumpT}=a.player;
            window.path.push([x,y,vx,vy,jumpT]);
            // The controlled game loop re-registers its callback every tick.
            window.advanceGround=wrapped;
          };
        },on);
        const info=await p.evaluate(audit.runGroundAudit,{hz,extended:true});
        const trace=await p.evaluate(()=>window.path);
        await p.close();
        assert.equal(Object.keys(info).length,12);
        assert.ok(trace.length>300);
        base??=trace;
        assert.equal(trace.length,base.length);
        const max=Math.max(...trace.flatMap((frame,i)=>frame.map((v,j)=>Math.abs(v-base[i][j]))));
        console.log({file,hz,on,frames:trace.length,max});
        assert.equal(max,0);
      }
    }
  }finally{await browser.close()}
}
compare(process.argv.slice(2));
